"""For You: complete looks picked from today's deals for one saved style profile.

The profile says which looks and occasions you dress for, the colours you
like and never wear, your budget per outfit and shops to skip. Each look and
occasion pair becomes one outfit, built by the Outfit builder (`stylist.py`)
from pieces in your sizes. Pieces you mark "not for me" never come back.
Everything here is free: no model calls.
"""

from __future__ import annotations

import re
from itertools import product

from pydantic import BaseModel, Field

from deal_finder.db import DB, now
from deal_finder.deals import Filters
from deal_finder.stores import BY_KEY
from deal_finder.style import AESTHETICS, OCCASIONS
from deal_finder.stylist import COLOURS, build_outfit, family, plan_free
from deal_finder.themes import THEMES

# Themes first; old money is both a theme and a look, so it appears once.
LOOKS = {**{key: t.name for key, t in THEMES.items()}, **AESTHETICS}
MAX_LOOKS = 6
MAX_DISLIKED = 500
MAX_SAVED_LOOKS = 30
PROFILE_KEY = "foryou:profile"
SAVED_KEY = "foryou:saved"


class Profile(BaseModel):
    aesthetics: list[str] = Field(default_factory=list, max_length=3)  # looks and themes, from LOOKS
    occasions: list[str] = Field(default_factory=list, max_length=5)
    colours: list[str] = Field(default_factory=list, max_length=12)  # colours you like
    avoid: list[str] = Field(default_factory=list, max_length=12)  # colours you never wear
    budget: float = Field(600, ge=100, le=20_000)
    skip_shops: list[str] = Field(default_factory=list)

    def clean(self) -> Profile:
        """Drop anything outside the vocabulary, keeping the order you chose."""

        def keep(xs, ok):
            return list(dict.fromkeys(x for x in xs if x in ok))

        return self.model_copy(
            update={
                "aesthetics": keep(self.aesthetics, LOOKS),
                "occasions": keep(self.occasions, OCCASIONS),
                "colours": keep(self.colours, COLOURS),
                "avoid": keep(self.avoid, COLOURS),
                "skip_shops": keep(self.skip_shops, BY_KEY),
            }
        )

    @property
    def ready(self) -> bool:
        return bool(self.aesthetics or self.occasions)


def get_profile(db: DB) -> Profile | None:
    raw = db.get(PROFILE_KEY)
    return Profile.model_validate(raw) if raw else None


def put_profile(db: DB, profile: Profile) -> Profile:
    profile = profile.clean()
    db.put(PROFILE_KEY, profile.model_dump())
    return profile


def disliked(db: DB) -> dict:
    return db.get("foryou:disliked", {"ids": [], "families": []})


def dislike(db: DB, pid: str, item: dict) -> None:
    """Never show this piece again, nor its other colours."""
    d = disliked(db)
    d["ids"] = [pid, *[x for x in d["ids"] if x != pid]][:MAX_DISLIKED]
    fam = family(item)
    d["families"] = [fam, *[x for x in d["families"] if x != fam]][:MAX_DISLIKED]
    db.put("foryou:disliked", d)


def pairs(profile: Profile) -> list[tuple[str | None, str | None]]:
    """Each look you like with each occasion you dress for, alternating so the
    first few outfits cover different looks and occasions."""
    looks: list[str | None] = [*profile.aesthetics] or [None]
    occasions: list[str | None] = [*profile.occasions] or [None]
    grid = list(product(looks, occasions))
    # Diagonal order: (a1,o1), (a2,o2), (a1,o2), (a2,o1)…
    grid.sort(
        key=lambda p: ((looks.index(p[0]) - occasions.index(p[1])) % max(len(looks), len(occasions)), looks.index(p[0]))
    )
    return grid[:MAX_LOOKS]


def _avoids(item: dict, avoid: list[str]) -> bool:
    text = f"{item.get('colour') or ''} {item['title']}".lower()
    return any(re.search(rf"\b{re.escape(c)}\b", text) for c in avoid)


def _why(profile: Profile, look: dict, sized: bool) -> str:
    """What makes this look yours, beyond its name: colours, budget, fit."""
    picks = [p for p in look["picks"] if p]
    matched = [
        c
        for c in profile.colours
        if any(re.search(rf"\b{c}\b", f"{p.get('colour') or ''} {p['title']}".lower()) for p in picks)
    ]
    parts = [f"In {' and '.join(matched[:2])}" if matched else f"{len(picks)} pieces"]
    over = look["total"] - profile.budget
    parts.append(f"under your ${profile.budget:,.0f}" if over <= 0 else f"${over:,.0f} over budget")
    if sized:
        parts.append("all in your sizes")
    return ", ".join(parts)


def looks(db: DB, profile: Profile, sizes: dict[str, str], round_: int = 0) -> dict:
    """One outfit per look and occasion pair. `round_` steps through each pair's
    alternative outfits, for "Show different looks"."""
    skip = disliked(db)
    skip_ids, skip_families = set(skip["ids"]), set(skip["families"])
    sized = any(v.strip() for v in sizes.values())
    stores = [k for k in BY_KEY if k not in set(profile.skip_shops)] if profile.skip_shops else []

    def allowed(d: dict) -> bool:
        return d["id"] not in skip_ids and family(d) not in skip_families and not _avoids(d, profile.avoid)

    out = []
    used: set[str] = set()  # families already in the feed, so each look brings new pieces
    for aesthetic, occasion in pairs(profile):
        plan = plan_free("", aesthetic, occasion)
        plan = plan.model_copy(
            update={"slots": [s.model_copy(update={"colours": profile.colours or s.colours}) for s in plan.slots]}
        )
        base = Filters(stores=stores, my_sizes=sized)
        built = build_outfit(db, plan, profile.budget, sizes, base, allowed=allowed, used=used, strict_look=True)
        if not built["looks"]:
            continue
        look = built["looks"][round_ % len(built["looks"])]
        slots = []
        for i, s in enumerate(built["slots"]):
            pick = look["picks"][i]
            # Alternatives are other pieces, not the same piece in another colour.
            seen = {family(pick)} if pick else set()
            alts = []
            for a in ([s["pick"]] if s["pick"] else []) + s["alternates"]:
                if family(a) not in seen:
                    seen.add(family(a))
                    alts.append(a)
            slots.append({"category": s["slot"]["category"], "pick": pick, "alternates": alts[:8]})
        if not any(s["pick"] for s in slots):
            continue
        used |= {family(s["pick"]) for s in slots if s["pick"]}
        out.append(
            {
                "key": f"{aesthetic or 'any'}:{occasion or 'any'}",
                "title": plan.look,
                "aesthetic": aesthetic,
                "occasion": occasion,
                "why": _why(profile, look, sized),
                "total": look["total"],
                "saved": look["saved"],
                "shops": look["shops"],
                "slots": slots,
            }
        )
    return {"profile": profile.model_dump(), "budget": profile.budget, "sized": sized, "round": round_, "looks": out}


# ── Saved looks ─────────────────────────────────────────────


def saved_looks(db: DB) -> list[dict]:
    return db.get(SAVED_KEY, [])


def save_look(db: DB, title: str, why: str, ids: list[str]) -> list[dict]:
    ids = [i for i in dict.fromkeys(ids) if i][:8]
    entry = {"id": "-".join(sorted(ids))[:200], "title": title[:80], "why": why[:200], "ids": ids, "saved_at": now()}
    rest = [x for x in saved_looks(db) if x["id"] != entry["id"]]
    db.put(SAVED_KEY, [entry, *rest][:MAX_SAVED_LOOKS])
    return saved_looks(db)


def unsave_look(db: DB, look_id: str) -> list[dict]:
    db.put(SAVED_KEY, [x for x in saved_looks(db) if x["id"] != look_id])
    return saved_looks(db)
