"""JSON API and the static front end."""

from __future__ import annotations

import logging
import time
from datetime import timedelta
from pathlib import Path
from typing import TYPE_CHECKING, Annotated, Literal

from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from deal_finder import analytics, auth, brands, details, extra, foryou, photo, style, stylist, themes, wardrobe
from deal_finder.db import DB, ON_VERCEL
from deal_finder.deals import COLOUR_WORDS, SIZE_GROUPS, Filters, sale_shares, score_row, search
from deal_finder.normalize import CATEGORIES, Product
from deal_finder.stores import BY_KEY, SEARCHED, STORES, Store
from deal_finder.sync import LABEL_BUDGET, Syncer, normalise

log = logging.getLogger(__name__)

STATIC = Path(__file__).parent / "static"
VENDOR = Path(__file__).parent / "vendor"
DEFAULT_SETTINGS = {"sizes": {g: "" for g in SIZE_GROUPS}}
OPEN_PATHS = ("/login", "/api/login", "/static/", "/vendor/", "/favicon.ico")


class SavedLook(BaseModel):
    title: str = Field("", max_length=80)
    why: str = Field("", max_length=200)
    ids: list[str] = Field(min_length=1, max_length=8)


class Settings(BaseModel):
    sizes: dict[str, str] = Field(default_factory=dict)


if TYPE_CHECKING:  # type checkers cannot read a Literal built from a dict
    Look = Occasion = Theme = str
else:
    Look = Literal[("", *style.AESTHETICS)]
    Occasion = Literal[("", *style.OCCASIONS)]
    Theme = Literal[("", *themes.THEMES)]


Tier = Literal["S", "A", "B", "C", "D", ""]


class BrandRank(BaseModel):
    tier: Tier


class OutfitOptions(BaseModel):
    budget: float = Field(gt=0, le=20_000)
    my_sizes: bool = True
    premium_only: bool = False
    min_tier: Tier = ""
    fabric: Literal["any", "natural", "stretch"] = "any"
    include_storewide: bool = True
    stores: list[str] = Field(default_factory=list)


class PhotoRequest(OutfitOptions):
    image: str = Field(max_length=4_200_000)  # base64 JPEG


class ShopPage(BaseModel):
    products: list[dict] = Field(max_length=250)


class ShopRead(BaseModel):
    products: list[Product]


def feed_of(key: str) -> Store:
    s = BY_KEY.get(key)
    if s is None or s.kind == "search":
        raise HTTPException(404, "No such shop")
    return s


class WardrobeRequest(BaseModel):
    budget: float = Field(gt=0, le=20_000)
    pieces: int = Field(8, ge=3, le=12)
    aesthetic: Look = ""
    my_sizes: bool = True
    min_tier: Tier = ""


class OwnedPiece(BaseModel):
    text: str = Field(min_length=2, max_length=60)


class OutfitRequest(OutfitOptions):
    brief: str = Field("", max_length=400)
    aesthetic: Look = ""
    occasion: Occasion = ""
    theme: Theme = ""
    use_ai: bool = False

    @model_validator(mode="after")
    def wants_something(self):
        if len(self.brief.strip()) < 2 and not (self.aesthetic or self.occasion or self.theme):
            raise ValueError("Describe what you need, or pick a theme, a look or an occasion")
        return self


class Login(BaseModel):
    password: str = Field(max_length=200)


def create_app(db: DB | None = None, syncer: Syncer | None = None, page_get: details.Get = details._get) -> FastAPI:  # noqa: C901, PLR0915
    db = db or DB()
    syncer = syncer or Syncer(db)
    db.retire(list(BY_KEY))
    app = FastAPI(title="Deal Finder", docs_url=None if ON_VERCEL else "/api/docs", redoc_url=None)
    # Shops refresh only when you ask (Refresh Deals), never on a schedule.

    @app.middleware("http")
    async def require_login(request: Request, call_next):
        path = request.url.path
        if path.startswith(OPEN_PATHS):
            return await call_next(request)
        if not auth.configured():
            if auth.required():
                return HTMLResponse(auth.SETUP_PAGE, status_code=503)
            return await call_next(request)
        if auth.valid(request.cookies.get(auth.COOKIE)):
            return await call_next(request)
        if path.startswith("/api/"):
            return JSONResponse({"detail": "Sign in first"}, status_code=401)
        return RedirectResponse("/login", status_code=303)

    def settings() -> dict:
        s = db.get("settings", DEFAULT_SETTINGS)
        return {"sizes": {**DEFAULT_SETTINGS["sizes"], **s.get("sizes", {})}}

    def item(pid: str) -> dict:
        row = db.product(pid)
        if row is None:
            raise HTTPException(404, "No such product")
        return score_row(row, sale_shares(db), ranks=brands.tiers(db))

    # ── Sign in ───────────────────────────────────────────────

    @app.get("/login", include_in_schema=False)
    def login_page() -> FileResponse:
        return FileResponse(STATIC / "login.html")

    @app.post("/api/login", status_code=204)
    def login(body: Login, response: Response) -> None:
        if not auth.configured():
            return
        if not auth.check_password(body.password):
            time.sleep(1)  # slow down guessing
            raise HTTPException(401, "Wrong password")
        auth.set_cookie(response)

    @app.post("/api/logout", status_code=204)
    def logout(response: Response) -> None:
        response.delete_cookie(auth.COOKIE, path="/")

    # ── Status and syncing ────────────────────────────────────

    @app.get("/api/status")
    def status() -> dict:
        syncs = db.syncs()
        counts = {
            r["store"]: (r["n"], r["deals"])
            for r in db.query(
                "SELECT store, COUNT(*) n, COUNT(was_price) deals FROM products "
                "WHERE active = 1 AND in_stock = 1 GROUP BY store"
            )
        }
        shares = sale_shares(db)
        stale = {s.key for s in syncer.stale()}
        stores = []
        for s in STORES:
            sync = syncs.get(s.key)
            n, deals = counts.get(s.key, (0, 0))
            stores.append(
                {
                    "key": s.key,
                    "name": s.name,
                    "tier": s.tier,
                    "kind": s.kind,
                    "domain": s.domain,
                    "products": n,
                    "on_sale": deals or 0,
                    "storewide": shares.get(s.key, 0) >= 0.6,
                    "synced_at": sync["at"] if sync else None,
                    "ok": bool(sync["ok"]) if sync else None,
                    "error": sync["error"] if sync else None,
                    "syncing": s.key in syncer.running,
                    "stale": s.key in stale,
                }
            )
        return {
            "stores": stores,
            "categories": CATEGORIES,
            "size_groups": {g: cats for g, cats in SIZE_GROUPS.items()},
            "settings": settings(),
            "ai": stylist.ai_available(),
            "ai_model": stylist.ai_model(),
            "aesthetics": style.AESTHETICS,
            "occasions": style.OCCASIONS,
            "themes": themes.listing(),
            "looks": foryou.LOOKS,
            "labels": {
                **style.counts(db),
                "ai": style.available(),
                "model": style.LABEL_MODEL,
                "used_today": style.used_today(db),
                "cap": style.LABEL_CAP,
            },
            "photos": {"used_today": photo.used_today(db), "cap": photo.DAILY_CAP},
            "extra": extra.available(),
            "extra_used_today": extra.used_today(db),
            "extra_cap": extra.DAILY_CAP,
            "syncing": bool(syncer.running),
            "empty": not counts,
            "hosted": ON_VERCEL,
            "persistent": db.persistent,
            "signed_in": auth.configured(),
        }

    @app.post("/api/sync/{store}")
    def sync_store(store: str) -> dict:
        """Refresh one shop and wait for it. The page calls this shop by shop."""
        return syncer.sync_store(feed_of(store))

    @app.post("/api/sync/{store}/page")
    def tidy_page(store: str, body: ShopPage) -> list[Product]:
        """The menswear on one page of a shop's feed that the browser read."""
        return normalise(feed_of(store), body.products)

    @app.post("/api/sync/{store}/save")
    def save_shop(store: str, body: ShopRead) -> dict:
        """Store a whole shop that the browser read, page by page."""
        s = feed_of(store)
        if not body.products or any(p.store != s.key for p in body.products):
            raise HTTPException(400, "Those are not this shop's items")
        return syncer.save(s, body.products)

    @app.post("/api/label")
    def label() -> dict:
        """Label some new items with the model, if a key is set. The page asks again until none are left."""
        return style.label_new(db, budget_s=LABEL_BUDGET)

    # ── Deals ─────────────────────────────────────────────────

    @app.get("/api/deals")
    def deals(  # noqa: PLR0913, PLR0917
        q: str = "",
        category: Annotated[list[str], Query()] = [],  # noqa: B006
        store: Annotated[list[str], Query()] = [],  # noqa: B006
        min_discount: Annotated[int, Query(ge=0, le=95)] = 0,
        min_price: Annotated[float | None, Query(ge=0)] = None,
        max_price: Annotated[float | None, Query(ge=0)] = None,
        fabric: Literal["any", "natural", "stretch"] = "any",
        my_sizes: bool = False,
        premium_only: bool = False,
        brand: Annotated[list[str], Query()] = [],  # noqa: B006
        min_tier: Tier = "",
        colour: Annotated[list[str], Query()] = [],  # noqa: B006
        theme: Annotated[list[Theme], Query()] = [],  # noqa: B006
        include_storewide: bool = True,
        look: Annotated[Look, Query(alias="style")] = "",
        occasion: Occasion = "",
        sort: Literal["score", "discount", "price", "price_desc", "newest"] = "score",
        limit: Annotated[int, Query(ge=1, le=200)] = 48,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> dict:
        f = Filters(
            q=q[:100],
            categories=[c for c in category if c in CATEGORIES],
            stores=store,
            min_discount=min_discount,
            min_price=min_price,
            max_price=max_price,
            fabric=fabric,
            my_sizes=my_sizes,
            premium_only=premium_only,
            brands=brand,
            min_tier=min_tier,
            colours=[c for c in colour if c in COLOUR_WORDS],
            include_storewide=include_storewide,
            style=look,
            occasion=occasion,
            themes=theme,
            sort=sort,
            group_colours=True,
            limit=limit,
            offset=offset,
        )
        result = search(db, f, settings()["sizes"])
        saved = db.saved()
        for d in result["items"]:
            d["saved"] = d["id"] in saved
        return result

    @app.get("/api/brands")
    def brand_list() -> dict:
        return brands.listing(db)

    @app.put("/api/brands/{key}")
    def rank_brand(key: str, body: BrandRank) -> dict:
        if not any(b["key"] == key for b in brands.listing(db)["brands"]):
            raise HTTPException(404, "No such brand")
        brands.move(db, key, body.tier)
        return brands.listing(db)

    @app.get("/api/analytics")
    def insights() -> dict:
        result = analytics.summary(db)
        saved = db.saved()
        for d in [*result["recent_drops"], *result["top_deals"]]:
            d["saved"] = d["id"] in saved
        return result

    @app.get("/api/products/{pid:path}")
    def product(pid: str) -> dict:
        row = db.product(pid)
        if row is None:
            raise HTTPException(404, "No such product")
        d = score_row(row, sale_shares(db), ranks=brands.tiers(db))
        d["active"] = bool(row["active"])
        d["checked_at"] = db.checked([pid]).get(pid)
        saved = db.saved().get(pid)
        d["history"] = db.history(pid)
        d["saved"] = bool(saved)
        d["saved_price"] = saved["saved_price"] if saved else None
        return d

    @app.post("/api/check/{pid:path}")
    def check_product(pid: str) -> dict:
        """The item as its shop shows it now."""
        row = db.product(pid)
        if row is None:
            raise HTTPException(404, "No such product")
        details.check(db, row, page_get)
        return product(pid)

    @app.get("/api/details")
    def details_progress() -> dict:
        total = search(db, Filters(stores=details.LISTINGS, min_discount=1, limit=1))["total"]
        return {"read": total - len(details.missing(db)), "total": total}

    @app.post("/api/details")
    def fill_details() -> dict:
        return details.fill(db, page_get)

    @app.get("/api/saved")
    def saved_items() -> list[dict]:
        out = []
        shares, ranks = sale_shares(db), brands.tiers(db)
        for pid, s in db.saved().items():
            row = db.product(pid)
            if row is None:
                continue
            d = score_row(row, shares, ranks=ranks)
            d["saved"] = True
            d["saved_price"] = s["saved_price"]
            d["saved_at"] = s["saved_at"]
            d["change"] = round(d["price"] - s["saved_price"], 2)
            d["active"] = bool(row["active"])
            out.append(d)
        return out

    @app.put("/api/saved/{pid:path}", status_code=204)
    def save(pid: str) -> None:
        try:
            db.save(pid)
        except KeyError:
            raise HTTPException(404, "No such product") from None

    @app.delete("/api/saved/{pid:path}", status_code=204)
    def unsave(pid: str) -> None:
        db.unsave(pid)

    @app.get("/api/settings")
    def get_settings() -> dict:
        return settings()

    @app.put("/api/settings")
    def put_settings(body: Settings) -> dict:
        sizes = {g: (body.sizes.get(g) or "").strip()[:60] for g in SIZE_GROUPS}
        db.put("settings", {"sizes": sizes})
        return settings()

    def fill_outfit(plan: stylist.Plan, body: OutfitOptions) -> dict:
        base = Filters(
            stores=body.stores,
            fabric=body.fabric,
            my_sizes=body.my_sizes,
            premium_only=body.premium_only,
            min_tier=body.min_tier,
            include_storewide=body.include_storewide,
        )
        result = stylist.build_outfit(db, plan, body.budget, settings()["sizes"], base)
        saved = db.saved()
        for d in [p for s in result["slots"] for p in (s["pick"], *s["alternates"])] + [
            p for look in result["looks"] for p in look["picks"]
        ]:
            if d:
                d["saved"] = d["id"] in saved
        return result

    @app.post("/api/outfit")
    def outfit(body: OutfitRequest) -> dict:
        plan = stylist.plan_for(
            body.brief,
            db,
            use_ai=body.use_ai,
            aesthetic=body.theme or body.aesthetic or None,
            occasion=body.occasion or None,
        )
        return fill_outfit(plan, body)

    @app.post("/api/photo")
    def match_photo(body: PhotoRequest) -> dict:
        """One paid call reads the photo; filling the outfit is free."""
        try:
            plan = photo.read(db, body.image)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from None
        except Exception:
            log.warning("reading a photo failed", exc_info=True)
            raise HTTPException(502, "The photo could not be read. Try again in a minute.") from None
        return fill_outfit(plan, body)

    # ── Wardrobe ──────────────────────────────────────────────

    @app.post("/api/wardrobe")
    def build_wardrobe(body: WardrobeRequest) -> dict:
        base = Filters(my_sizes=body.my_sizes, min_tier=body.min_tier)
        result = wardrobe.build(
            db, body.budget, body.pieces, aesthetic=body.aesthetic or None, sizes=settings()["sizes"], base=base
        )
        mark_saved(result["buy"])
        return result

    @app.get("/api/wardrobe/owned")
    def owned_pieces() -> list[dict]:
        return wardrobe.owned(db)

    @app.post("/api/wardrobe/owned")
    def add_owned(body: OwnedPiece) -> list[dict]:
        try:
            wardrobe.own(db, wardrobe.describe(body.text))
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from None
        return wardrobe.owned(db)

    @app.put("/api/wardrobe/owned/{pid:path}")
    def mark_owned(pid: str) -> list[dict]:
        row = db.product(pid)
        if row is None:
            raise HTTPException(404, "No such product")
        try:
            wardrobe.own_product(db, row)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from None
        return wardrobe.owned(db)

    @app.delete("/api/wardrobe/owned/{pid:path}")
    def remove_owned(pid: str) -> list[dict]:
        wardrobe.disown(db, pid)
        return wardrobe.owned(db)

    # ── For You ───────────────────────────────────────────────

    def mark_saved(items) -> None:
        saved = db.saved()
        for d in items:
            if d:
                d["saved"] = d["id"] in saved

    @app.get("/api/foryou/profile")
    def foryou_profile() -> dict:
        p = foryou.get_profile(db)
        return {"profile": p.model_dump() if p else None, "disliked": len(foryou.disliked(db)["ids"])}

    @app.put("/api/foryou/profile")
    def put_foryou_profile(body: foryou.Profile) -> dict:
        p = foryou.put_profile(db, body)
        if not p.ready:
            raise HTTPException(422, "Pick at least one theme, look or occasion")
        return {"profile": p.model_dump(), "disliked": len(foryou.disliked(db)["ids"])}

    @app.get("/api/foryou")
    def foryou_looks(round: Annotated[int, Query(ge=0, le=50)] = 0) -> dict:  # noqa: A002
        p = foryou.get_profile(db)
        if not p or not p.ready:
            return {"profile": None, "looks": []}
        result = foryou.looks(db, p, settings()["sizes"], round)
        mark_saved(d for look in result["looks"] for s in look["slots"] for d in (s["pick"], *s["alternates"]))
        saved_ids = {x["id"] for x in foryou.saved_looks(db)}
        for look in result["looks"]:
            ids = sorted(s["pick"]["id"] for s in look["slots"] if s["pick"])
            look["saved_look"] = "-".join(ids)[:200] in saved_ids
        return result

    @app.post("/api/foryou/dislike/{pid:path}", status_code=204)
    def foryou_dislike(pid: str) -> None:
        foryou.dislike(db, pid, item(pid))

    @app.delete("/api/foryou/dislikes", status_code=204)
    def foryou_reset_dislikes() -> None:
        db.put("foryou:disliked", {"ids": [], "families": []})

    @app.get("/api/foryou/samples")
    def foryou_samples() -> dict:
        """A few pictures per look, for choosing your style."""
        cached = db.get("foryou:samples2", max_age=timedelta(hours=12))
        if cached:
            return cached
        out = {}
        for key in foryou.LOOKS:
            items, cats = [], set()
            f = Filters(themes=[key], limit=80) if key in themes.THEMES else Filters(style=key, limit=80)
            for d in search(db, f, None)["items"]:
                if d["image"] and d["category"] not in cats:
                    cats.add(d["category"])
                    items.append({"id": d["id"], "image": d["image"], "title": d["title"], "category": d["category"]})
                if len(items) == 3:
                    break
            out[key] = items
        if any(out.values()):
            db.put("foryou:samples2", out)
        return out

    @app.get("/api/foryou/saved")
    def foryou_saved() -> list[dict]:
        shares, ranks = sale_shares(db), brands.tiers(db)
        out = []
        for look in foryou.saved_looks(db):
            pieces = []
            for pid in look["ids"]:
                row = db.product(pid)
                if row is not None:
                    pieces.append({**score_row(row, shares, ranks=ranks), "active": bool(row["active"])})
            mark_saved(pieces)
            live = [d for d in pieces if d["in_stock"] and d["active"]]
            out.append(
                {
                    **look,
                    "pieces": pieces,
                    "total": round(sum(d["price"] for d in live), 2),
                    "gone": len(look["ids"]) - len(live),
                }
            )
        return out

    @app.post("/api/foryou/saved")
    def foryou_save(body: SavedLook) -> list[dict]:
        if any(db.product(pid) is None for pid in body.ids):
            raise HTTPException(404, "No such product")
        return foryou.save_look(db, body.title, body.why, body.ids)

    @app.delete("/api/foryou/saved/{look_id:path}", status_code=204)
    def foryou_unsave(look_id: str) -> None:
        foryou.unsave_look(db, look_id)

    @app.get("/api/extra")
    def extra_search(q: Annotated[str, Query(min_length=2, max_length=120)]) -> dict:
        try:
            return extra.search(db, q)
        except RuntimeError as exc:
            raise HTTPException(400, str(exc)) from None
        except Exception as exc:
            raise HTTPException(502, f"Search failed: {exc}") from None

    @app.get("/api/searched-stores")
    def searched_stores() -> list[dict]:
        return [{"key": s.key, "name": s.name} for s in SEARCHED]

    @app.get("/", include_in_schema=False)
    def index() -> FileResponse:
        return FileResponse(STATIC / "index.html")

    app.mount("/static", StaticFiles(directory=STATIC), name="static")
    app.mount("/vendor", StaticFiles(directory=VENDOR), name="vendor")
    return app
