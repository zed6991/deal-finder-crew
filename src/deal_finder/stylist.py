"""Turn a style brief into a shopping list, then fill it from the catalogue.

Reading the brief is free by default (presets and keyword rules). With an
Anthropic API key (or an OpenRouter key) it can use one small Claude call
instead, cached per brief so asking again costs nothing.

A look ("old money") and an occasion ("office") can come from the brief or be
picked directly. They steer which pieces rank first, using each product's
style labels (`style.py`). Up to three different looks are built, each within
budget, mixing shops, and avoiding clashes: two patterned pieces, two loud
colours, or one piece far more formal than the rest.
"""

from __future__ import annotations

import hashlib
import logging
import os
import re
from collections.abc import Callable
from dataclasses import replace
from typing import TYPE_CHECKING, Any, Literal

from pydantic import BaseModel, Field
from pydantic.json_schema import SkipJsonSchema

from deal_finder import garments, themes
from deal_finder.brands import key_of
from deal_finder.db import DB
from deal_finder.deals import Filters, search
from deal_finder.normalize import _RULES_RE, _SLEEVE, CATEGORIES, category_of
from deal_finder.style import AESTHETICS, OCCASIONS, formality_range

log = logging.getLogger(__name__)

Category = Literal[
    "Suits",
    "Tailoring",
    "Shirts",
    "Polos",
    "T-shirts",
    "Knitwear",
    "Sweats",
    "Outerwear",
    "Trousers",
    "Jeans",
    "Shorts",
    "Swim",
    "Shoes",
    "Accessories",
]
MODEL = os.environ.get("DEAL_FINDER_MODEL", "claude-opus-5")
OPENROUTER_URL = "https://openrouter.ai/api"
if TYPE_CHECKING:  # type checkers cannot read a Literal built from a dict
    Aesthetic = Occasion = str
else:
    Aesthetic = Literal[tuple(AESTHETICS)]
    Occasion = Literal[tuple(OCCASIONS)]
LOOKS = 3
REUSED = 25  # points against repeating a piece from an earlier look
SAME_BRAND = 8  # points against a brand already in a themed outfit, so one label does not fill it
EVERYTHING = 100_000  # a named garment may be a poor deal, so look past the best few
LOOK_FIRST = 40  # extra points, in For You, for a piece labelled with the chosen look


class Slot(BaseModel):
    category: Category
    keywords: list[str] = Field(
        default_factory=list, description="Words to look for in product names, e.g. 'linen', 'loafer'"
    )
    colours: list[str] = Field(default_factory=list)
    garment: str = Field(
        default="",
        description="The exact kind of garment, only when one is named or seen, e.g. 'puffer vest' or 'chelsea boots'. "
        "Only that kind will be shown.",
    )


class Plan(BaseModel):
    look: str = Field(description="A short name for the look, e.g. 'Smart casual'")
    slots: list[Slot] = Field(description="3 to 7 pieces, most important first")
    fabric: Literal["any", "natural", "stretch"] = "any"
    aesthetic: Aesthetic | None = Field(None, description="The overall look, if the brief suggests one")
    occasion: Occasion | None = Field(None, description="What it is for, if the brief says")
    brands: list[str] = Field(
        default_factory=list, description="Up to 10 real brands that people who dress this way are known to wear"
    )
    # Set by us, so the model is not asked for them.
    theme: SkipJsonSchema[str | None] = None
    understood: SkipJsonSchema[bool] = True  # False when nothing in the brief was recognised
    source: Literal["preset", "keywords", "ai"] = "preset"


def S(category: Category, *keywords: str) -> Slot:
    return Slot(category=category, keywords=list(keywords))


PRESETS: list[tuple[str, str, list[Slot]]] = [
    (
        r"wedding|formal|black tie|cocktail|race ?day|gala",
        "Wedding guest",
        [
            S("Suits", "suit"),
            S("Shirts", "white", "dress", "business"),
            S("Shoes", "derby", "oxford", "loafer"),
            S("Accessories", "tie"),
            S("Accessories", "pocket square"),
        ],
    ),
    (
        r"office|work|business|corporate|interview",
        "Office",
        [
            S("Shirts", "business", "shirt"),
            S("Trousers", "trouser", "wool"),
            S("Tailoring", "blazer", "sport"),
            S("Shoes", "derby", "loafer"),
            S("Knitwear", "merino"),
            S("Accessories", "belt"),
        ],
    ),
    (
        r"\bdate\b|night out|evening",
        "Date night",
        [
            S("Shirts", "linen", "oxford", "knit"),
            S("Trousers", "trouser", "chino", "pleat"),
            S("Knitwear", "merino", "polo", "fine"),
            S("Shoes", "loafer", "suede", "chelsea"),
            S("Outerwear", "jacket", "suede", "overshirt"),
        ],
    ),
    (
        r"smart|dinner|drinks|party|lunch",
        "Smart casual",
        [
            S("Shirts", "oxford", "linen"),
            S("Knitwear", "merino", "knit"),
            S("Trousers", "chino", "trouser"),
            S("Tailoring", "blazer", "unstructured"),
            S("Shoes", "loafer", "suede"),
        ],
    ),
    (
        r"summer|beach|holiday|resort|tropic|linen|hot",
        "Summer",
        [
            S("Shirts", "linen", "resort", "camp"),
            S("Shorts", "linen", "chino"),
            S("Polos", "knit", "polo"),
            S("Trousers", "linen", "drawstring"),
            S("Shoes", "loafer", "espadrille", "sneaker"),
        ],
    ),
    (
        r"winter|cold|snow|layer|autumn",
        "Winter",
        [
            S("Outerwear", "coat", "overcoat", "wool"),
            S("Knitwear", "merino", "cashmere", "wool"),
            S("Trousers", "wool", "flannel"),
            S("Shirts", "oxford", "flannel"),
            S("Shoes", "boot", "chelsea"),
        ],
    ),
    (
        r"weekend|casual|relaxed|street|errand|travel",
        "Weekend",
        [
            S("T-shirts", "tee"),
            S("Jeans", "denim"),
            S("Knitwear", "knit"),
            S("Outerwear", "jacket", "overshirt"),
            S("Shoes", "sneaker"),
        ],
    ),
]
DEFAULT = PRESETS[3]  # smart casual
PRESET_OCCASION = {
    "Wedding guest": "wedding",
    "Office": "office",
    "Date night": "date_night",
    "Summer": "holiday",
    "Weekend": "weekend",
}
OCCASION_PRESET = {o: next(p for p in PRESETS if p[1] == name) for name, o in PRESET_OCCASION.items()}

AESTHETIC_WORDS = {
    "old_money": r"old money|quiet luxury|preppy|\bivy\b|country club",
    "tailored": r"tailored|sharp|dapper",
    "minimalist": r"minimal|understated|clean lines",
    "coastal": r"coastal|riviera|amalfi|mediterranean",
    "rugged": r"rugged|workwear|heritage|outdoorsy",
    "streetwear": r"streetwear|street style|\bstreet\b|hype",
    "smart_casual": r"smart casual",
}
# Pieces for a look picked on its own, with no occasion or brief.
AESTHETIC_PIECES = {
    "old_money": [
        S("Knitwear", "cashmere", "merino", "cable"),
        S("Shirts", "oxford", "linen"),
        S("Trousers", "chino", "pleat", "linen"),
        S("Tailoring", "blazer", "linen"),
        S("Shoes", "loafer", "suede"),
    ],
    "smart_casual": DEFAULT[2],
    "tailored": [
        S("Suits", "suit"),
        S("Shirts", "business", "dress"),
        S("Shoes", "derby", "oxford", "loafer"),
        S("Accessories", "tie"),
    ],
    "minimalist": [
        S("T-shirts", "heavyweight", "tee"),
        S("Trousers", "relaxed", "trouser"),
        S("Knitwear", "crew", "knit"),
        S("Outerwear", "jacket", "coat"),
        S("Shoes", "sneaker", "leather"),
    ],
    "coastal": PRESETS[4][2],
    "rugged": [
        S("Shirts", "flannel", "overshirt", "chambray"),
        S("Jeans", "selvedge", "denim"),
        S("Outerwear", "chore", "field", "jacket"),
        S("Shoes", "boot"),
    ],
    "streetwear": [
        S("Sweats", "hood", "sweat"),
        S("T-shirts", "tee", "graphic"),
        S("Trousers", "cargo", "jogger"),
        S("Outerwear", "bomber", "puffer"),
        S("Shoes", "sneaker"),
    ],
}

COLOURS = [
    "navy",
    "black",
    "white",
    "grey",
    "gray",
    "charcoal",
    "blue",
    "sky",
    "green",
    "olive",
    "khaki",
    "stone",
    "beige",
    "sand",
    "tan",
    "brown",
    "cognac",
    "camel",
    "cream",
    "ecru",
    "burgundy",
    "red",
    "pink",
    "rust",
    "orange",
    "yellow",
    "purple",
    "lilac",
]


def aesthetic_in(text: str) -> str | None:
    return next((k for k, rx in AESTHETIC_WORDS.items() if re.search(rx, text, re.I)), None)


def theme_slots(theme: str) -> list[Slot]:
    t = themes.THEMES[theme]
    return [Slot(category=cat, keywords=words, colours=list(t.colours)) for cat, *words in t.pieces]  # type: ignore[arg-type]


def _split_pick(picked: str | None, named: str | None) -> tuple[str | None, str | None]:
    """The look and the theme meant by what was picked and what the brief names. Old money is both."""
    theme = picked if picked in themes.THEMES else named
    aesthetic = picked if picked in AESTHETICS else None
    return aesthetic or (theme if theme in AESTHETICS else None), theme


# Words that describe the garment after them, though alone each names one too.
_DESCRIBES = re.compile(r"knit\w*|merino|cashmere|hooded|fleece|denim|quilted", re.I)
_FILLER = re.compile(r"^(?:an?|the|i|need|want|some|my|for|of|in|or|and|with|pair|good|nice|new|like|wear|dress)$")

_WORD_START = re.compile(r"[a-z]*$")
_PLURAL = re.compile(r"(?<!s)s$")


def _garment_spans(text: str) -> list[tuple[int, int]]:
    """Where each garment is named. "puffer vest" meets several rules but is one garment."""
    text = _SLEEVE.sub(lambda m: " " * len(m.group()), text)  # "short sleeve" is not a pair of shorts
    found = sorted(
        (m.start() - len(_WORD_START.findall(text[: m.start()])[0]), m.end(), cat)  # from "over" in "overshirt"
        for cat, rx in _RULES_RE
        for m in rx.finditer(text)
        if m.group().strip()
    )
    spans: list[tuple[int, int, str]] = []
    for start, end, cat in found:
        if spans:
            first, last, before = spans[-1]
            joined = not text[last:start].strip(" -") and (cat == before or _DESCRIBES.fullmatch(text[first:last]))
            if start < last or joined:
                spans[-1] = (first, max(last, end), cat)
                continue
        spans.append((start, end, cat))
    return [(start, end) for start, end, _ in spans]


def _named_garments(text: str) -> list[Slot]:
    """Named garments, each with the colour and other words written just before it:
    "a navy blazer, white linen shirt and brown loafers"."""
    slots, done = [], 0
    for start, end in _garment_spans(text):
        name = text[start:end].strip()
        category: Any = category_of(name)
        before = re.split(r"[,;.+&]|\band\b|\bwith\b", text[done:start])[-1].split()[-3:]
        done = end + len(text[end:]) - len(text[end:].lstrip("abcdefghijklmnopqrstuvwxyz"))
        words = [w for w in before if w not in COLOURS and not _FILLER.match(w)]
        slot = Slot(
            category=category,
            keywords=[*(_PLURAL.sub("", w) for w in name.split()), *words],
            colours=[w for w in before if w in COLOURS],
            garment=" ".join([*words, name]),
        )
        if category and slot not in slots:
            slots.append(slot)
    return slots[:7]


def plan_free(brief: str, aesthetic: str | None = None, occasion: str | None = None) -> Plan:
    """No-cost reading: named garments win, else a matching preset, theme or look.
    `aesthetic` is the look picked, or a theme."""
    named, text = themes.read(brief.lower())
    aesthetic, theme = _split_pick(aesthetic, named)
    aesthetic = aesthetic or aesthetic_in(text)
    colours = [c for c in COLOURS if re.search(rf"\b{c}\b", text)]
    fabric = "natural" if re.search(r"natural|no synthetic|no polyester", text) else "any"

    slots = _named_garments(text)
    if slots:
        return Plan(
            look="Your list",
            slots=slots,
            fabric=fabric,
            aesthetic=aesthetic,
            occasion=occasion,
            theme=theme,
            source="keywords",
        )

    preset = OCCASION_PRESET.get(occasion or "") or next((p for p in PRESETS if re.search(p[0], text)), None)
    if preset:
        name, pieces = preset[1], preset[2]
        occasion = occasion or PRESET_OCCASION.get(name)
    elif theme:
        name, pieces = themes.THEMES[theme].name, theme_slots(theme)
    elif aesthetic:
        name, pieces = AESTHETICS[aesthetic], AESTHETIC_PIECES[aesthetic]
    else:
        name, pieces = DEFAULT[1], DEFAULT[2]
    who = themes.THEMES[theme].name if theme else AESTHETICS.get(aesthetic or "", name)
    if who != name:
        name = f"{who} · {name}"
    return Plan(
        look=name,
        slots=[s.model_copy(update={"colours": colours or s.colours}) for s in pieces],
        fabric=fabric,
        aesthetic=aesthetic,
        occasion=occasion,
        theme=theme,
        understood=bool(preset or theme or aesthetic or colours or not brief.strip()),
        source="preset",
    )


def _anthropic_key() -> bool:
    return bool(os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"))


def _use_openrouter() -> bool:
    """An OpenRouter key wins, so a stray ANTHROPIC_API_KEY cannot shadow it."""
    return bool(os.environ.get("OPENROUTER_API_KEY"))


def ai_available() -> bool:
    return _anthropic_key() or _use_openrouter()


def openrouter_model() -> str:
    return os.environ.get("OPENROUTER_MODEL", f"anthropic/{MODEL}")


def ai_model() -> str:
    return openrouter_model() if _use_openrouter() else MODEL


SYSTEM = f"""You are a menswear stylist planning a small outfit from Australian shops.
Turn the shopper's brief into 3 to 7 pieces, most important first.
Each piece has a category (one of: {", ".join(CATEGORIES)}), 1 to 4 short
keywords likely to appear in product names (fabrics, cuts, styles), and any
colours that suit the brief. Set fabric to "natural" only if the shopper asks
for natural fibres, "stretch" if they allow a little stretch, else "any".
Set aesthetic (one of: {", ".join(AESTHETICS)}) and occasion (one of:
{", ".join(OCCASIONS)}) when the brief suggests them. If the brief names a kind of
person or scene ("Melbourne barista"), list the brands they are known to wear in
brands, best known first; otherwise leave brands empty."""


Content = str | list[dict[str, Any]]  # a brief, or a photo with a note


def _ask_anthropic(content: Content, system: str) -> Plan | None:
    import anthropic

    client = anthropic.Anthropic()
    response = client.beta.messages.parse(
        model=MODEL,
        max_tokens=4000,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        output_config={"effort": "low"},
        system=system,
        messages=[{"role": "user", "content": content}],  # type: ignore[typeddict-item]
        output_format=Plan,
    )
    return response.parsed_output if response.stop_reason != "refusal" else None


def _ask_openrouter(content: Content, system: str) -> Plan | None:
    """OpenRouter speaks the Messages API but not Anthropic's betas, so the
    plan comes back through a forced tool call instead of structured output."""
    import anthropic

    client = anthropic.Anthropic(base_url=OPENROUTER_URL, auth_token=os.environ["OPENROUTER_API_KEY"], api_key=None)
    schema = Plan.model_json_schema()
    schema["properties"].pop("source", None)
    response = client.messages.create(
        model=openrouter_model(),
        max_tokens=4000,
        system=system,
        messages=[{"role": "user", "content": content}],  # type: ignore[typeddict-item]
        tools=[{"name": "plan_outfit", "description": "Record the outfit plan.", "input_schema": schema}],
        tool_choice={"type": "tool", "name": "plan_outfit"},
    )
    block: Any = next((b for b in response.content if getattr(b, "type", "") == "tool_use"), None)
    return Plan.model_validate(block.input) if block else None


def ask(content: Content, system: str = SYSTEM) -> Plan | None:
    """One paid Claude call. None when it refuses."""
    return _ask_openrouter(content, system) if _use_openrouter() else _ask_anthropic(content, system)


def plan_ai(brief: str, db: DB | None = None) -> Plan:
    """One Claude call, cached per brief. Falls back to the free reading."""
    key = "plan2:" + hashlib.sha256(f"{ai_model()}|{brief.strip().lower()}".encode()).hexdigest()[:24]
    if db and (hit := db.get(key)):
        return Plan.model_validate(hit)

    plan = ask(brief)
    if plan is None or not plan.slots:
        return plan_free(brief)
    plan = plan.model_copy(update={"source": "ai", "slots": plan.slots[:7]})
    if db:
        db.put(key, plan.model_dump())
    return plan


def plan_for(
    brief: str,
    db: DB | None = None,
    use_ai: bool = False,
    aesthetic: str | None = None,
    occasion: str | None = None,
) -> Plan:
    """Read the brief. A look, theme or occasion picked directly beats what the brief implies."""
    if brief.strip() and use_ai and ai_available():
        try:
            plan = plan_ai(brief, db)
            look, theme = _split_pick(aesthetic, themes.read(brief)[0])
            return plan.model_copy(
                update={
                    "aesthetic": look or plan.aesthetic or aesthetic_in(brief),
                    "occasion": occasion or plan.occasion,
                    "theme": theme,
                }
            )
        except Exception:  # network, quota, bad key: the free reading still works
            log.warning("reading the brief with a model failed", exc_info=True)
    return plan_free(brief, aesthetic, occasion)


def _text(item: dict) -> str:
    return f"{item['title']} {item['colour'] or ''} {item['composition'] or ''}".lower()


def _has(item: dict, words: list[str]) -> bool:
    text = _text(item)
    return any(re.search(rf"\b{re.escape(w.lower())}", text) for w in words)


def style_bonus(d: dict, plan: Plan) -> float:
    """How well a piece suits the plan's look and occasion, in deal-score points."""
    pts = 0.0
    if plan.theme:
        pts += themes.points(plan.theme, d)
    elif plan.brands and key_of(d["brand"]) in {key_of(b) for b in plan.brands}:
        pts += themes.CORE
    if not (plan.aesthetic or plan.occasion):
        return pts
    st = d["style"]
    if plan.aesthetic:
        pts += 25 if plan.aesthetic in st["aesthetics"] else -10
    if plan.occasion:
        pts += 15 if plan.occasion in st["occasions"] else -25
    lo, hi = formality_range(plan.aesthetic, plan.occasion)
    pts -= 12 * max(lo - st["formality"], st["formality"] - hi, 0)
    return pts


def theme_note(d: dict, plan: Plan) -> str:
    """Why a piece suits the theme, or the brands a model named for one."""
    if plan.theme:
        return themes.why(plan.theme, d)
    return f"{d['brand']} suits this look" if key_of(d["brand"]) in {key_of(b) for b in plan.brands} else ""


def _rank_kind(slot: Slot, items: list[dict], plan: Plan | None) -> list[dict]:
    kind, _ = garments.wanted(slot.category, slot.garment)
    items = [d for d in items if garments.same_garment(slot.category, slot.garment, d)]
    for d in items:
        d["colour_points"] = garments.colour_points(slot.colours, d)
        words = 12 * sum(_has(d, [w]) for w in slot.keywords)
        # Asked for a wool jacket, a rain shell is a jacket but not the one meant.
        extra = 25 * bool(garments.kind_of(d["category"], d["title"]).makes - kind.makes)
        d["fit"] = round(
            d["score"] + min(words, 36) - extra + d["colour_points"] + (style_bonus(d, plan) if plan else 0), 1
        )
    return sorted(items, key=lambda d: -d["fit"])


def _note(d: dict, slot: Slot, plan: Plan) -> str:
    """The one reason on a card: first a warning about the colour, then why it suits."""
    points = d.get("colour_points", 0)
    if points == garments.OTHER:
        return f"Right style, but not {slot.colours[0]}"
    if points == garments.UNLISTED:
        return "Colour not listed, so check the photo"
    return theme_note(d, plan)


def rank_for(slot: Slot, items: list[dict], strict: bool, plan: Plan | None = None) -> list[dict]:
    """Best matches first.

    A named garment is a rule: only that kind is returned, even if that is
    nothing. Its colour is a preference, closest first. For any other list the
    shopper wrote ("navy blazer"), the named garment and colour are requirements whenever anything meets them. For a preset look they only
    lift matching pieces up the ranking. The plan's look and occasion lift
    pieces labelled for them.
    """
    if strict and slot.garment:
        return _rank_kind(slot, items, plan)
    if strict:
        for words in (slot.colours, slot.keywords):
            if words and any(_has(d, words) for d in items):
                items = [d for d in items if _has(d, words)]
    for d in items:
        d["fit"] = round(
            d["score"]
            + (30 if _has(d, slot.keywords) else 0)
            + (20 if _has(d, slot.colours) else 0)
            + (style_bonus(d, plan) if plan else 0),
            1,
        )
    return sorted(items, key=lambda d: -d["fit"])


def _held_back(db: DB, slot: Slot, f: Filters, sizes: dict[str, str] | None) -> dict:
    """Why a named garment came up empty: how many there are without the options
    picked, and which of them, turned off alone, would show some."""

    def count(**changes: Any) -> int:
        items = search(db, replace(f, **changes), sizes)["items"]
        return sum(garments.same_garment(slot.category, slot.garment, d) for d in items)

    options: dict[str, dict] = {
        name: off
        for name, on, off in [
            ("Fabric", f.fabric != "any", {"fabric": "any"}),
            ("In my sizes", f.my_sizes, {"my_sizes": False}),
            ("Top brands only", bool(f.min_tier), {"min_tier": ""}),
            ("Premium shops only", f.premium_only, {"premium_only": False}),
        ]
        if on
    }
    everything = count(**{k: v for off in options.values() for k, v in off.items()}) if options else 0
    alone = [name for name, off in options.items() if everything and count(**off)]
    return {"count": everything, "options": alone or list(options)}


def clash(d: dict, chosen: list[dict]) -> float:
    """Points against a piece for how badly it sits with the pieces already chosen."""
    if not chosen:
        return 0
    st = d["style"]
    pts = 0.0
    if st["patterned"] and any(c["style"]["patterned"] for c in chosen):
        pts += 20  # one patterned piece per outfit
    if st["loud"] and any(c["style"]["loud"] for c in chosen):
        pts += 12  # one bright colour per outfit
    mean = sum(c["style"]["formality"] for c in chosen) / len(chosen)
    if abs(st["formality"] - mean) > 1.5:
        pts += 15  # a suit jacket with track pants
    pts += 6 * sum(c["store"] == d["store"] for c in chosen)  # mix shops
    return pts


def family(d: dict) -> str:
    """Shops name a style once and sell it in many colours ("Phifer Navy Trouser",
    "Phifer Charcoal Trouser"), so a different look needs a different first word."""
    return f"{d['store']}:{(d['title'].split() or [''])[0].lower()}"


def _summary(picks: list[dict | None], budget: float) -> dict:
    chosen = [p for p in picks if p]
    total = round(sum(p["price"] for p in chosen), 2)
    return {
        "picks": picks,
        "total": total,
        "saved": round(sum(p["saving"] for p in chosen), 2),
        "remaining": round(budget - total, 2),
        "shops": len({p["store"] for p in chosen}),
    }


def build_outfit(  # noqa: C901, PLR0913, PLR0917
    db: DB,
    plan: Plan,
    budget: float,
    sizes: dict[str, str] | None = None,
    base: Filters | None = None,
    allowed: Callable[[dict], bool] | None = None,
    used: set[str] | None = None,
    strict_look: bool = False,
) -> dict:
    """Up to three different looks within budget; the first fills `slots`.
    `allowed`, when given, rules pieces out (For You's "not for me"); `used`
    holds product families shown elsewhere, which pick only when nothing new fits;
    `strict_look` strongly prefers pieces labelled with the plan's look."""
    base = base or Filters()
    pools = []
    held_back: list[dict | None] = []
    for slot in plan.slots:
        f = Filters(
            categories=garments.wanted(slot.category, slot.garment)[1] if slot.garment else [slot.category],
            stores=base.stores,
            fabric=plan.fabric if plan.fabric != "any" else base.fabric,
            premium_only=base.premium_only,
            min_tier=base.min_tier,
            include_storewide=base.include_storewide,
            min_discount=base.min_discount,
            my_sizes=base.my_sizes,
            limit=EVERYTHING if slot.garment else 400,
        )
        items = search(db, f, sizes)["items"]
        if allowed:
            items = [d for d in items if allowed(d)]
        ranked = rank_for(slot, items, strict=plan.source != "preset", plan=plan)
        # A strict look strongly prefers pieces labelled for it, but still fills the slot.
        if strict_look and plan.aesthetic:
            for d in ranked:
                d["fit"] += LOOK_FIRST if plan.aesthetic in d["style"]["aesthetics"] else 0
            ranked.sort(key=lambda d: -d["fit"])
        for d in ranked:
            d["theme_note"] = _note(d, slot, plan)
        pools.append(ranked[:60])
        held_back.append(_held_back(db, slot, f, sizes) if slot.garment and not ranked else None)

    looks: list[dict] = []
    earlier: set[str] = set(used or ())  # product families used by earlier looks
    for _ in range(LOOKS):
        taken: set[str] = set()
        chosen: list[dict] = []
        picks: list[dict | None] = []
        remaining = budget
        for i, pool in enumerate(pools):
            # Leave enough for the cheapest option of every slot still to fill.
            reserve = sum(min((d["price"] for d in p if d["id"] not in taken), default=0) for p in pools[i + 1 :])
            options = [d for d in pool if d["id"] not in taken]
            within = [d for d in options if d["price"] <= remaining - reserve] or [
                d for d in options if d["price"] <= remaining
            ]
            # Pieces from earlier looks may return, but only when nothing new fits nearly as well.
            pick = max(
                within,
                key=lambda d: (
                    d["fit"]
                    - clash(d, chosen)
                    - (REUSED if family(d) in earlier else 0)
                    - (SAME_BRAND * sum(key_of(c["brand"]) == key_of(d["brand"]) for c in chosen) if plan.theme else 0)
                ),
                default=None,
            )
            if pick:
                taken.add(pick["id"])
                chosen.append(pick)
                remaining -= pick["price"]
            picks.append(pick)
        ids = [p and p["id"] for p in picks]
        if not chosen or any(ids == [p and p["id"] for p in look["picks"]] for look in looks):
            break
        looks.append(_summary(picks, budget))
        earlier |= {family(d) for d in chosen}

    first: list[dict | None] = looks[0]["picks"] if looks else [None] * len(pools)
    slots = []
    for i, (slot, pool) in enumerate(zip(plan.slots, pools, strict=True)):
        pick = first[i]
        # Other looks' pieces first, so swapping between looks stays one tap away.
        others = [look["picks"][i] for look in looks[1:] if look["picks"][i]]
        alternates, seen = [], {pick["id"]} if pick else set()
        for d in [*others, *pool]:
            if d["id"] not in seen and len(alternates) < 8:
                seen.add(d["id"])
                alternates.append(d)
        slots.append(
            {
                "slot": slot.model_dump(),
                "pick": pick,
                "alternates": alternates,
                "none": not pool,
                "held_back": held_back[i],
            }
        )

    top = looks[0] if looks else _summary(first, budget)
    return {
        "plan": plan.model_dump(),
        "budget": budget,
        "total": top["total"],
        "saved": top["saved"],
        "remaining": top["remaining"],
        "slots": slots,
        "looks": looks,
    }
