"""A small wardrobe: the fewest pieces that make the most outfits.

An outfit is a top, trousers and shoes, with or without a layer, where every
piece goes with every other. Pieces are bought one at a time, each time the
one that adds the most outfits, within budget. Pieces the person already owns
count towards outfits and cost nothing. Free: no model is called.
"""

from __future__ import annotations

import hashlib
from collections import Counter
from collections.abc import Iterator
from itertools import product
from typing import Any

from deal_finder import brands
from deal_finder.db import DB
from deal_finder.deals import Filters, sale_shares, score_row, search
from deal_finder.style import rule_style
from deal_finder.stylist import COLOURS, Plan, family, plan_free, style_bonus

ROLES = {
    "top": ["Shirts", "Polos", "T-shirts", "Knitwear", "Sweats"],
    "trousers": ["Trousers", "Jeans", "Shorts"],
    "shoes": ["Shoes"],
    "layer": ["Tailoring", "Outerwear"],
}
NEEDED = ("top", "trousers", "shoes")
ROLE_OF = {category: role for role, categories in ROLES.items() for category in categories}
NOT_BOUGHT = {"Sweats", "Shorts"}  # they count when owned, but go with too little to buy
MOST = {"top": 5, "trousers": 3, "shoes": 2, "layer": 2}  # of each to buy
SHARE = {"top": 1.5, "trousers": 1.5, "shoes": 2.5, "layer": 2.5}  # of an even split of the money left
OWNED_CAP = 40
EXAMPLES = 12

Outfit = tuple[dict, ...]


# ── Owned pieces ──────────────────────────────────────────────


def owned(db: DB) -> list[dict]:
    """Shop pieces marked as owned, and pieces the person described."""
    shares, ranks, out = sale_shares(db), brands.tiers(db), []
    for entry in db.get("wardrobe:owned", []):
        if "category" in entry:
            out.append(entry)
        elif row := db.product(entry["id"]):
            out.append(score_row(row, shares, ranks=ranks))
    return out


def own(db: DB, entry: dict) -> None:
    entries = [e for e in db.get("wardrobe:owned", []) if e["id"] != entry["id"]]
    if len(entries) >= OWNED_CAP:
        raise ValueError(f"A wardrobe holds {OWNED_CAP} owned pieces. Remove one first.")
    db.put("wardrobe:owned", [*entries, entry])


def disown(db: DB, pid: str) -> None:
    db.put("wardrobe:owned", [e for e in db.get("wardrobe:owned", []) if e["id"] != pid])


def own_product(db: DB, row: dict) -> None:
    if row["category"] not in ROLE_OF:
        raise ValueError(f"{row['category']} are not part of these outfits.")
    own(db, {"id": row["id"]})


def describe(text: str) -> dict:
    """ "navy chinos" as an owned piece."""
    title = " ".join(text.split())
    plan = plan_free(title)
    slot = next((s for s in plan.slots if s.category in ROLE_OF), None) if plan.source == "keywords" else None
    if slot is None:
        raise ValueError("Name a top, trousers, a jacket or shoes, such as “navy chinos”.")
    colour = next((c for c in COLOURS if c in title.lower().split()), "")
    return {
        "id": "own:" + hashlib.sha256(title.lower().encode()).hexdigest()[:12],
        "title": title[:1].upper() + title[1:],
        "brand": "Yours",
        "store": "own",
        "category": slot.category,
        "colour": colour,
        "image": None,
        "price": 0,
        "style": rule_style(slot.category, title, colour, "", "", "unknown"),
    }


# ── Outfits ───────────────────────────────────────────────────


def goes(a: dict, b: dict) -> bool:
    """One pattern, one bright colour, and nothing far dressier than the rest."""
    x, y = a["style"], b["style"]
    return (
        not (x["patterned"] and y["patterned"])
        and not (x["loud"] and y["loud"])
        and abs(x["formality"] - y["formality"]) <= 2
    )


def role(d: dict) -> str:
    return ROLE_OF[d["category"]]


def outfits(pieces: list[dict], including: dict | None = None) -> Iterator[Outfit]:
    """Every outfit the pieces make, or only those that use one of them."""
    by_role = {r: [d for d in pieces if role(d) == r] for r in ROLES}
    if including:
        by_role[role(including)] = [including]
    layers = by_role["layer"] if including and role(including) == "layer" else [None, *by_role["layer"]]
    for top, trousers in product(by_role["top"], by_role["trousers"]):
        if not goes(top, trousers):
            continue
        for shoes in by_role["shoes"]:
            if not (goes(top, shoes) and goes(trousers, shoes)):
                continue
            for layer in layers:
                if layer is None:
                    yield (top, trousers, shoes)
                elif all(goes(layer, d) for d in (top, trousers, shoes)):
                    yield (top, trousers, shoes, layer)


def examples(made: list[Outfit]) -> list[Outfit]:
    """A few outfits that between them show as many different pieces as possible."""
    shown: list[Outfit] = []
    used: Counter[str] = Counter()
    left = list(made)
    while left and len(shown) < EXAMPLES:
        best = min(left, key=lambda o: sum(used[d["id"]] for d in o) / len(o))
        left.remove(best)
        shown.append(best)
        used.update(d["id"] for d in best)
    return shown


# ── Choosing what to buy ──────────────────────────────────────


def _colour(d: dict) -> str:
    words = f"{d['colour'] or ''} {d['title']}".lower().split()
    return next((c for c in COLOURS if c in words), "")


def _worth(d: dict, have: list[dict]) -> float:
    """Deal and look, less for pieces that are hard to match or much like one already there."""
    pts = d["fit"] - 15 * d["style"]["loud"] - 8 * d["style"]["patterned"]
    for h in have:
        if h["category"] == d["category"] and _colour(h) == _colour(d):
            pts -= 20
        if family(h) == family(d):
            pts -= 30
    return pts


class _Shopper:
    def __init__(self, pools: dict[str, list[dict]], have: list[dict], budget: float, pieces: int) -> None:
        self.pools, self.have, self.left, self.pieces = pools, list(have), budget, pieces
        self.bought: list[dict] = []

    def missing(self) -> list[str]:
        got = {role(d) for d in self.have}
        return [r for r in NEEDED if r not in got]

    def affordable(self, r: str, keep: float = 0) -> list[dict]:
        """In budget with `keep` left over; a fair share of the money, if anything costs that little."""
        ids = {d["id"] for d in self.have}
        within = [d for d in self.pools[r] if d["id"] not in ids and d["price"] <= self.left - keep]
        fair = SHARE[r] * self.left / max(1, self.pieces - len(self.bought))
        return [d for d in within if d["price"] <= fair] or within

    def buy(self, d: dict) -> None:
        self.bought.append(d)
        self.have.append(d)
        self.left -= d["price"]

    def buy_needed(self) -> None:
        """A first top, trousers and shoes, so there is an outfit to build on."""
        for r in self.missing():
            later = [x for x in self.missing() if x != r]
            keep = sum(min((d["price"] for d in self.pools[x]), default=0) for x in later)
            options = self.affordable(r, keep)
            matching = [d for d in options if all(goes(d, h) for h in self.bought)] or options
            if matching and len(self.bought) < self.pieces:
                self.buy(max(matching, key=lambda d: _worth(d, self.have)))

    def buy_next(self) -> bool:
        """The piece that adds the most outfits; the better deal decides a tie."""
        adds: dict[tuple, int] = {}  # pieces of the same role and style add the same number
        best: tuple[tuple[int, float], dict] | None = None
        counts = Counter(role(d) for d in self.bought)
        for r in (r for r in ROLES if counts[r] < MOST[r]):
            for d in self.affordable(r):
                st = d["style"]
                key = (r, st["formality"], st["patterned"], st["loud"])
                if key not in adds:
                    adds[key] = sum(1 for _ in outfits(self.have, including=d))
                value = (adds[key], _worth(d, self.have))
                if adds[key] and (best is None or value > best[0]):
                    best = (value, d)
        if best:
            self.buy(best[1])
        return best is not None


def build(  # noqa: PLR0913
    db: DB,
    budget: float,
    pieces: int,
    *,
    aesthetic: str | None = None,
    sizes: dict[str, str] | None = None,
    base: Filters | None = None,
) -> dict[str, Any]:
    """What to buy, and the outfits it makes with what is already owned."""
    base = base or Filters()
    plan = Plan(look="Wardrobe", slots=[], aesthetic=aesthetic, occasion=None)
    pools: dict[str, list[dict]] = {}
    for r, categories in ROLES.items():
        f = Filters(
            categories=[c for c in categories if c not in NOT_BOUGHT],
            fabric=base.fabric,
            min_tier=base.min_tier,
            my_sizes=base.my_sizes,
            limit=400,
        )
        items = search(db, f, sizes)["items"]
        for d in items:
            d["fit"] = d["score"] + style_bonus(d, plan)
        pools[r] = sorted(items, key=lambda d: -d["fit"])[:150]

    mine = owned(db)
    shopper = _Shopper(pools, mine, budget, pieces)
    shopper.buy_needed()
    while not shopper.missing() and len(shopper.bought) < pieces and shopper.buy_next():
        pass
    made = list(outfits(shopper.have))
    total = round(sum(d["price"] for d in shopper.bought), 2)
    return {
        "buy": shopper.bought,
        "owned": mine,
        "total": total,
        "budget": budget,
        "saved": round(sum(d["saving"] for d in shopper.bought), 2),
        "outfits": len(made),
        "outfits_before": sum(1 for _ in outfits(mine)),
        "examples": [[d["id"] for d in outfit] for outfit in examples(made)],
        "missing": shopper.missing(),
    }
