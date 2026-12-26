"""Turn a shop's raw product into one clean, comparable record."""

from __future__ import annotations

import html
import json
import re
from dataclasses import dataclass, field
from typing import Any

from deal_finder.stores import Store

CATEGORIES = [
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

# Words that make a vest something to wear over a shirt outdoors, not under a suit jacket.
_WARM = (
    r"puffer|\bdown|therma|better sweater|quilt|fleece|sherpa|pile|insulated|padded|nuptse|thermoball|aconcagua|liner|"
    r"\bpuff\b|primaloft|filled|denali|retro|\bgust\b|\btech\b|technical|utility|\bzip\b|reversible|suede"
)

# First match wins, so the order settles clashes: "t-shirt" before "shirt",
# "suit pant" before "suit", "swim short" before "short", "oxford shirt"
# stays a shirt because shoes need a shoe word.
_RULES: list[tuple[str, str]] = [
    ("Swim", r"swim|boardshort|board short"),
    ("T-shirts", r"\bt[- ]?shirt|\btee\b|\btees\b|\btank\b|singlet"),
    ("Polos", r"\bpolo"),
    ("Trousers", r"suit pant|suit trouser|dress pant|trouser|chino(?!s? shorts?\b)|\bpants?\b|slack"),
    ("Jeans", r"\bjeans?\b|denim pant"),
    ("Shorts", r"\bshorts?\b"),
    ("Suits", r"\bsuits?\b(?! jacket)|tuxedo|dinner suit"),
    ("Swim", r"rash vest"),
    ("Knitwear", r"\bknit\w*\b.*\bvest\b|\bvest knit|\bv[- ]?neck\b.*\bvest\b"),
    ("Outerwear", rf"(?:{_WARM}).*\bvest\b|\bvest\b.*(?:{_WARM})"),  # a suit's vest stays tailoring
    ("Tailoring", r"blazer|sport ?coat|sports? jacket|suit jacket|waistcoat|\bvest\b"),
    ("Shoes", r"shoe|boot|loafer|sneaker|trainer|derby|brogue|chukka|\bmonk\b|slipper|sandal|espadrille"),
    ("Shirts", r"(?<!sweat)shirt"),
    ("Accessories", r"\bscarf\b|\bscarves\b|beanie|\bgloves?\b"),  # before knitwear: "Knit Scarf"
    ("Knitwear", r"knit|sweater|jumper|cardigan|crew ?neck(?!.*sweatshirt)|quarter zip|1/4 zip|merino|cashmere"),
    ("Sweats", r"hood|sweat|fleece|track ?top"),
    ("Outerwear", r"jacket|coat|parka|bomber|gilet|puffer|trench|overcoat|anorak"),
    (
        "Accessories",
        r"\btie\b|\bties\b|belt|pocket square|scarf|\bhat\b|\bcap\b|beanie|wallet|cufflink|\bbag\b|glove|tie bar",
    ),
]
_RULES_RE = [(c, re.compile(p, re.I)) for c, p in _RULES]

# Things that are not clothes worth hunting, or not for men.
_SKIP = re.compile(
    r"gift ?card|underwear|(?<!swim )\bbriefs?\b|(?<!swim )\btrunks?\b|\bsocks?\b|sleepwear|pyjama|"
    r"fragrance|candle|\bhome\b|kids|junior|optical|sunglass|\bsun\b|eyewear|"
    r"dress(?:es)?\b(?! (?:shirt|shoe|boot|pant|trouser))|\bskirt|\bbra\b|bikini|"
    r"alteration|voucher|sample|\bdonation|shipping protection|insurance|"
    r"flask|bottle|backpack|daypack|hiking bag|packs? ?& ?bags|vest packs?|running vest|sleeping|duffel|cooler|"
    r"towel|dry ?bag|raincover|high visibility|ballet|jibbit|"
    r"wetsuit|(?:snowboard|alpine|ski) boot|\bbibs?\b(?! overall)|"
    r"\bbrush\b|shoe care|\bpolish\b|shoe tree|\blaces\b|insole|protector|\bcleaner\b|shoe horn",
    re.I,
)
# Shop words that mean something narrower than the general rules assume.
TYPE_OVERRIDES = {
    ("mjbale", "jackets"): "Tailoring",  # suit separates and sport coats
    ("salomon", "insulated hooded jacket"): "Outerwear",
}
# Shop words that cover several kinds of garment, so the name decides.
VAGUE_TYPES = {
    ("kathmandu", "travel knits"),
    ("kathmandu", "merino lightweight"),
    ("kathmandu", "merino midweight"),
    ("kathmandu", "merino thermals"),
    ("universalstore", "shirts & polos"),
}

_MENS = re.compile(r"\b(men|mens|men's|male|him|gentlemen)\b", re.I)
_UNISEX = re.compile(r"\bunisex\b", re.I)
_WOMENS = re.compile(r"\b(women|womens|women's|ladies|female|her|womenswear)\b", re.I)

NATURAL = (
    "cotton",
    "linen",
    "flax",
    "wool",
    "merino",
    "cashmere",
    "silk",
    "hemp",
    "alpaca",
    "mohair",
    "camel",
    "yak",
    "leather",
    "suede",
    "nubuck",
    "shearling",
    "ramie",
    "jute",
    "calfskin",
)
STRETCH = ("elastane", "spandex", "lycra")
SYNTHETIC = (
    "polyester",
    "nylon",
    "polyamide",
    "acrylic",
    "polypropylene",
    "polyurethane",
    "viscose",
    "rayon",
    "modal",
    "lyocell",
    "tencel",
    "acetate",
    "microfibre",
    "microfiber",
    "faux leather",
    "vegan leather",
    "recycled poly",
    "cupro",
)
_PERCENT = re.compile(r"(\d{1,3}(?:\.\d+)?)\s*%\s*([a-z][a-z \-]*)", re.I)
_COMPOSITION = re.compile(r"(?:\d{1,3}\s*%\s*[A-Za-z][A-Za-z ]{2,30}?(?:,|\s|$|\.|/|&|and)\s*){1,5}", re.I)
_SIZE_OPTION = re.compile(r"^(size|chest|waist|shoe size|fit size)$", re.I)
_COLOUR_OPTION = re.compile(r"^colou?r$", re.I)


@dataclass
class Product:
    id: str
    store: str
    brand: str
    title: str
    url: str
    image: str | None
    category: str
    colour: str | None
    composition: str | None
    fabric: str
    sizes: list[str]
    price: float
    was_price: float | None
    in_stock: bool
    tags: list[str] = field(default_factory=list)

    @property
    def discount_pct(self) -> int:
        if not self.was_price or self.was_price <= self.price:
            return 0
        return round((self.was_price - self.price) / self.was_price * 100)


def fabric_verdict(composition: str | None) -> str:  # noqa: PLR0911
    """natural, stretch (natural + up to 5% elastane), synthetic or unknown."""
    if not composition:
        return "unknown"
    text = f" {composition.lower()} "
    parts = _PERCENT.findall(text)
    if parts:
        stretch = 0.0
        for pct, name in parts:
            fibre = f" {name.strip()} "
            if any(s in fibre for s in SYNTHETIC):
                return "synthetic"
            if any(s in fibre for s in STRETCH):
                stretch += float(pct)
        if stretch > 5:
            return "synthetic"
        return "stretch" if stretch else "natural"
    if any(s in text for s in SYNTHETIC):
        return "synthetic"
    if any(s in text for s in STRETCH):
        return "stretch"
    if any(n in text for n in NATURAL):
        return "natural"
    return "unknown"


# "Polo Wool Twill Blazer": Ralph Lauren's label, not a polo. "Knitted Polo" and "Polo Shirt" are.
_POLO_LABEL = re.compile(r"\bpolo\b(?! shirt|\s*$)", re.I)
_SLEEVE = re.compile(r"\b(short|long)[- ]?(sleeved?|slv)\b|\b[sl]/s\b", re.I)
ONE_SIZE = re.compile(r"^(all|one size|os|o/s|default title|osfa|n/?a)$", re.I)


def category_of(*texts: str) -> str | None:
    """First category whose rule matches, trying each text in turn."""
    for raw in texts:
        text = _SLEEVE.sub(" ", raw or "")
        for cat, rx in _RULES_RE:
            if rx.search(text):
                return cat
    return None


def is_mens(store: Store, blob: str) -> bool:
    blob = re.sub(r"[_:>\-/|]", " ", blob)
    if store.gender == "mens":
        return not (_WOMENS.search(blob) and not _MENS.search(blob))
    return bool(_MENS.search(blob)) and bool(_UNISEX.search(blob) or not _WOMENS.search(blob))


def _shopify_category(store: Store, ptype: str, title: str, tags: str) -> str | None:
    kind = (store.key, ptype.lower())
    named = [title, ptype] if kind in VAGUE_TYPES else [ptype, title]
    category = TYPE_OVERRIDES.get(kind) or category_of(*named, tags)
    # A type of just "Vest" cannot tell a puffer from a waistcoat, but the name can.
    return category_of(title) if category == "Tailoring" and re.search(r"\bvest\b", title, re.I) else category


def _strip_html(text: str | None) -> str:
    return html.unescape(re.sub(r"<[^>]+>", " ", text or ""))


def composition_of(tags: list[str], body: str) -> str | None:
    for t in tags:
        key, _, val = t.partition(":")
        named = val and key.lower().strip() in ("comp", "x-ap21r_comp", "composition", "fabric", "material")
        if named and re.search(r"\d\s*%|" + "|".join(NATURAL + SYNTHETIC), val, re.I):
            return re.sub(r"\s+", " ", val).strip()
    m = _COMPOSITION.search(_strip_html(body))
    return re.sub(r"\s+", " ", m.group(0)).strip(" ,.&/") if m else None


def _money(value) -> float | None:
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    return v if v > 0 else None


def whole_suit(options: list[dict], variants: list[dict]) -> list[dict]:
    """A suit whose jacket and trousers are sold as separate variants, as one variant priced
    for both; otherwise the variants as they are. The cheapest piece alone is not a suit."""
    kinds = [str(v).lower() for o in options if o.get("name") == "Type" for v in o.get("values") or []]
    if not {"jackets", "trousers"} <= set(kinds):
        return variants
    at = next(i for i, o in enumerate(options) if o.get("name") == "Type") + 1
    pieces = []
    for kind in ("jackets", "trousers"):
        found = [v for v in variants if str(v.get(f"option{at}")).lower() == kind]
        if not found:
            return variants
        pieces.append(min(found, key=lambda v: (not v.get("available", True), float(v["price"]))))
    return [
        {
            **pieces[0],
            "price": sum(float(p["price"]) for p in pieces),
            "compare_at_price": sum(_money(p.get("compare_at_price")) or float(p["price"]) for p in pieces),
            "available": all(p.get("available", True) for p in pieces),
        }
    ]


def product_from_row(row: dict) -> Product:
    """A stored product, as a Product again."""
    values: dict[str, Any] = {k: row[k] for k in Product.__dataclass_fields__}
    values |= {k: json.loads(row[k] or "[]") for k in ("sizes", "tags")}
    return Product(**values)


def from_shopify(store: Store, raw: dict) -> Product | None:  # noqa: C901
    """Normalise one /products.json entry, or None if it is not menswear."""
    tags = raw.get("tags") or []
    if isinstance(tags, str):
        tags = [t.strip() for t in tags.split(",")]
    title = html.unescape(raw.get("title") or "").strip()
    ptype = raw.get("product_type") or ""
    vendor = raw.get("vendor") or store.name
    blob = " ".join([vendor, ptype, title, *tags])

    if not title or _SKIP.search(f"{ptype} {title}"):
        return None
    if not is_mens(store, blob) or title.startswith("W' "):  # Carhartt WIP's mark for women's
        return None
    category = _shopify_category(store, ptype, title, " ".join(tags))
    if not category:
        return None

    options = raw.get("options") or []
    size_idx = next((i for i, o in enumerate(options) if _SIZE_OPTION.match(o.get("name", ""))), None)
    colour_idx = next((i for i, o in enumerate(options) if _COLOUR_OPTION.match(o.get("name", ""))), None)

    variants = [v for v in raw.get("variants") or [] if _money(v.get("price"))]
    if not variants:
        return None
    variants = whole_suit(options, variants) if category == "Suits" else variants
    live = [v for v in variants if v.get("available", True)]
    pool = live or variants
    cheapest = min(pool, key=lambda v: float(v["price"]))
    price = float(cheapest["price"])
    was = _money(cheapest.get("compare_at_price"))
    if was and was <= price:
        was = None

    sizes: list[str] = []
    if size_idx is not None:
        for v in live:
            s = v.get(f"option{size_idx + 1}")
            if s and not ONE_SIZE.match(str(s).strip()) and s not in sizes:
                sizes.append(str(s))
    colour = None
    if colour_idx is not None:
        colour = cheapest.get(f"option{colour_idx + 1}")
    if not colour:
        colour = next(
            (
                t.split(":", 1)[1]
                for t in tags
                if t.lower().startswith(("colour:", "x-colour:", "swatch:", "ap21colour:"))
            ),
            None,
        )

    images = raw.get("images") or []
    image = images[0].get("src") if images else None
    composition = composition_of(tags, raw.get("body_html") or "")

    brand = vendor.strip()
    squash = lambda t: re.sub(r"[^a-z0-9]", "", t.lower())  # noqa: E731
    if (
        store.own_label
        or squash(brand).startswith(squash(store.name))
        or re.search(r"^(mens|womens|unisex)$|pty ltd|shop|venroy -|academy (women|kids)", brand, re.I)
    ):
        brand = store.name

    return Product(
        id=f"{store.key}:{raw.get('handle') or raw.get('id')}",
        store=store.key,
        brand=brand,
        title=title,
        url=f"{store.base_url}/products/{raw.get('handle')}",
        image=image,
        category=category,
        colour=colour,
        composition=composition,
        fabric=fabric_verdict(composition),
        sizes=sizes,
        price=price,
        was_price=was,
        in_stock=bool(live),
        tags=[t for t in tags if len(t) < 60][:40],
    )


def from_listing(store: Store, raw: dict) -> Product | None:
    """Normalise one scraped sale-listing card (see `scrape.py`), or None if it is not wanted.

    Listings come from men's pages, so gender is already settled; they carry
    no fabric, so the fabric verdict stays unknown.
    """
    title = html.unescape(raw.get("title") or "").strip()
    hint = raw.get("hint") or ""
    price = _money(raw.get("price"))
    if not title or not price or _SKIP.search(f"{hint} {title}"):
        return None
    if _WOMENS.search(title) and not _MENS.search(title):
        return None
    in_polos = not hint or "polo" in hint.lower()
    category = category_of(title if in_polos else _POLO_LABEL.sub(" ", title), hint)
    if category == "Outerwear" and hint == "suit" and "jacket" in title.lower():
        category = "Tailoring"
    if not category:
        return None
    was = _money(raw.get("was"))
    return Product(
        id=f"{store.key}:{raw['id']}",
        store=store.key,
        brand=(raw.get("brand") or "").strip() or store.name,
        title=title,
        url=raw["url"],
        image=raw.get("image"),
        category=category,
        colour=None,
        composition=None,
        fabric="unknown",
        sizes=[s for s in raw.get("sizes") or [] if not ONE_SIZE.match(s)],
        price=price,
        was_price=was if was and was > price else None,
        in_stock=True,
    )
