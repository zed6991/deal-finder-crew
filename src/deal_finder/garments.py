"""What kind of garment a phrase or a product name means, and how close two colours are.

A shopper who asks for a puffer vest must never be shown a denim jacket, so the
kind of garment is a rule. Colour is a preference: near is good enough.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from deal_finder.deals import COLOUR_WORDS
from deal_finder.normalize import _WARM, category_of


def _rx(pattern: str) -> re.Pattern:
    return re.compile(pattern, re.I)


# Each category's shapes. The first match names it; a name no rule matches is the plain shape.
_OVERSHIRT = r"over ?shirt|shacket|shirt jacket|\bchore\b|worker jacket"
_BLAZER = r"blazer|sports? ?coat|sports? jacket|suit jacket"
_SHAPES: dict[str, tuple[list[tuple[str, str]], str]] = {
    "Outerwear": (
        [
            ("vest", r"\bvests?\b|gilet"),
            ("blazer", _BLAZER),
            ("overshirt", _OVERSHIRT),
            ("coat", r"\bcoats?\b|overcoat|topcoat|raincoat|trench|pea ?coat|parka|\bmac\b"),
        ],
        "jacket",
    ),
    "Tailoring": (
        [
            ("vest", rf"(?:{_WARM}).*\bvest\b"),
            ("waistcoat", r"waistcoat|\bvest\b"),
            ("dinner jacket", r"tuxedo|dinner"),
            ("overshirt", _OVERSHIRT),
        ],
        "blazer",
    ),
    "Suits": ([("dinner suit", r"tuxedo|dinner")], "suit"),
    "Shirts": (
        [
            ("overshirt", _OVERSHIRT),
            ("tee", r"\bt[- ]?shirt|\btee\b"),
            ("short sleeve shirt", r"short[- ]sleeve|\bs/s\b|\bcamp\b|cuban|resort|bowling|hawaiian"),
        ],
        "shirt",
    ),
    "Polos": ([], "polo"),
    "T-shirts": (
        [("tank", r"\btank\b|singlet|muscle"), ("long sleeve tee", r"long[- ]sleeve|\bl/s\b")],
        "tee",
    ),
    "Knitwear": (
        [
            ("cardigan", r"cardigan"),
            ("knit vest", r"\bvest\b"),
            ("polo", r"\bpolo\b"),
            ("roll neck", r"roll ?neck|turtle|mock|funnel"),
            ("hoodie", r"\bhood"),
            ("zip knit", r"\bzip\b"),
        ],
        "jumper",
    ),
    "Sweats": (
        [
            ("joggers", r"jogger|sweat ?pants?|track ?pants?|\bpants?\b"),
            ("vest", r"\bvest\b"),
            ("track top", r"track"),
            ("jacket", r"jacket"),
            ("hoodie", r"\bhood"),
            ("zip sweat", r"\bzip\b"),
        ],
        "sweatshirt",
    ),
    "Trousers": (
        [
            ("joggers", r"jogger|\btrack|sweat ?pant|lounge"),
            ("cargo pants", r"cargo"),
            ("rain pants", r"\brain|\bshell\b|\bski\b|\bsnow|waterproof|gore-tex"),
            ("jeans", r"\bjeans?\b|denim"),
        ],
        "trousers",
    ),
    "Jeans": ([("wide jeans", r"baggy|\bwide\b|\bloose\b|flare|balloon")], "jeans"),
    "Shorts": ([], "shorts"),
    "Swim": ([], "swim shorts"),
    # A shoe or accessory whose name says nothing has no plain shape to assume.
    "Shoes": (
        [
            ("sneakers", r"sneaker|trainer|runner|running"),
            ("chelsea boots", r"chelsea"),
            ("chukka boots", r"chukka|desert boot"),
            ("boots", r"\bboots?\b"),
            ("boat shoes", r"boat|\bdeck\b"),
            ("loafers", r"loafer|moccasin|penny|driving|\bdriver\b"),
            ("monk straps", r"\bmonk"),
            ("lace-up shoes", r"oxford|derby|brogue|wholecut|dress shoe"),
            ("espadrilles", r"espadrille"),
            ("sandals", r"sandal|\bslides?\b|thong|flip"),
            ("slippers", r"slipper"),
        ],
        "",
    ),
    "Accessories": (
        [
            ("belt", r"\bbelt"),
            ("bow tie", r"bow ?tie"),
            ("tie bar", r"tie (?:bar|clip)"),
            ("tie", r"\bties?\b"),
            ("pocket square", r"pocket square"),
            ("beanie", r"beanie"),
            ("cap", r"\bcaps?\b"),
            ("hat", r"\bhats?\b|fedora"),
            ("scarf", r"\bscar(?:f|ves)\b"),
            ("gloves", r"\bgloves?\b"),
            ("bag", r"\bbag\b|\btote\b"),
            ("wallet", r"wallet|card ?holder"),
            ("cufflinks", r"cufflink"),
        ],
        "",
    ),
}
SHAPES = {cat: ([(name, _rx(rx)) for name, rx in rules], plain) for cat, (rules, plain) in _SHAPES.items()}
ALSO = {"boots": {"chelsea boots", "chukka boots"}}  # asked for boots, any of these will do

# How a layer or trousers are made. A piece asked for as one of these must be one.
_LAYERS = {"Outerwear", "Sweats", "Tailoring", "Shirts"}
MAKES: list[tuple[str, re.Pattern, set[str]]] = [
    (name, _rx(rx), cats)
    for name, rx, cats in [
        ("puffer", r"\bpuff|\bdown\b(?! collar)|padded|nuptse|insulated|thermoball", {"Outerwear", "Sweats"}),
        ("quilted", r"quilt", _LAYERS),
        ("corduroy", r"\bcord\b|corduroy", _LAYERS),
        ("denim", r"denim|chambray|^(?!.*\bcord).*trucker", _LAYERS),  # a trucker is denim unless it says cord
        ("leather", r"leather|shearling", _LAYERS),
        ("suede", r"suede", _LAYERS),
        ("fleece", r"fleece|sherpa|\bpile\b|synchilla", {"Outerwear", "Sweats"}),
        ("rain", r"\brain|\bshell\b|waterproof|gore-tex|windbreaker|\bspray\b|anorak", {"Outerwear", "Sweats"}),
        ("short zip", r"bomber|harrington|blouson", {"Outerwear"}),
        ("chino", r"\bchinos?\b", {"Trousers"}),
        ("running", r"runner|running", {"Shoes"}),
    ]
]


@dataclass(frozen=True)
class Kind:
    shape: str
    makes: frozenset[str]

    def accepts(self, other: Kind) -> bool:
        """Whether `other` is what someone asking for this would call the same garment."""
        if self.shape and other.shape != self.shape and other.shape not in ALSO.get(self.shape, ()):
            return False
        return not self.makes or bool(self.makes & other.makes)


def kind_of(category: str, text: str) -> Kind:
    rules, plain = SHAPES[category]
    shape = next((name for name, rx in rules if rx.search(text)), plain)
    return Kind(shape, frozenset(name for name, rx, cats in MAKES if category in cats and rx.search(text)))


def wanted(category: str, garment: str) -> tuple[Kind, list[str]]:
    """The kind a phrase asks for, and the categories shops file it under."""
    kind = kind_of(category, garment)
    other = category_of(garment)
    if other and other != category and kind.shape == SHAPES[category][1]:
        named = kind_of(other, garment)
        kind = named if named.shape != SHAPES[other][1] or not kind.shape else kind
    # Shops disagree about where an overshirt or a knitted polo goes, so look wherever that shape is known.
    homes = [c for c, (rules, plain) in SHAPES.items() if kind.shape == plain or kind.shape in dict(rules)]
    return kind, homes if kind.shape else [category]


_ANY = {"shoe", "accessory", "accessories"}  # words that name the whole category


def same_garment(category: str, garment: str, item: dict) -> bool:
    """Whether a product is the kind of garment the phrase asks for."""
    kind, _ = wanted(category, garment)
    if not kind.accepts(kind_of(item["category"], item["title"])):
        return False
    if kind.shape or not (words := re.findall(r"[a-z]+", garment.lower())):
        return True
    # No rule knows this one ("leather strap watch"), so the name must say the same thing.
    noun = re.sub(r"e?s$", "", words[-1])
    return noun in _ANY or bool(re.search(rf"\b{noun}(?:e?s)?\b", item["title"], re.I))


# ── Colour ────────────────────────────────────────────────────

_FAMILIES = {name: _rx(rf"\b(?:{words})\b") for name, words in COLOUR_WORDS.items()}
_CHARCOAL = _rx(r"charcoal|gunmetal|graphite")
_NOT_COLOURS = _rx(r"\bink(?= black)|stone[- ]?wash(?:ed)?")
_DARK = _rx(r"\b(?:dark|deep)\b")
_DARK_KHAKI = _rx(r"\b(?:dark|deep) khaki|khaki dark")  # an olive, nothing like stone
_DARKER = {"grey": "charcoal", "blue": "navy", "beige": "brown"}
NEAR = {
    "black": {"charcoal"},
    "charcoal": {"black", "grey"},
    "grey": {"charcoal"},
    "white": {"beige"},
    "beige": {"white", "brown"},
    "brown": {"beige"},
    "navy": {"blue"},
    "blue": {"navy"},
    "pink": {"purple"},
    "purple": {"pink"},
}
SAME_WORD, SAME_FAMILY, CLOSE, UNLISTED, OTHER = 45, 35, 25, -40, -200


def shade(text: str) -> str | None:
    """The main colour family in a name: the first one written, so "Black Grey" is black."""
    text = _NOT_COLOURS.sub(" ", text)
    if _DARK_KHAKI.search(text):
        return "green"
    first = min(((m.start(), name) for name, rx in _FAMILIES.items() if (m := rx.search(text))), default=None)
    if first is None:
        return None
    if first[1] == "grey" and _CHARCOAL.search(text):
        return "charcoal"
    return _DARKER.get(first[1], first[1]) if _DARK.search(text) else first[1]


def colour_points(colours: list[str], item: dict) -> int:
    """How close a piece's colour is to the closest of the colours asked for, in deal-score points."""
    has = shade(item["colour"] or "") or shade(item["title"])
    text = f"{item['colour'] or ''} {item['title']}".lower()

    def points(colour: str) -> int:
        want = shade(colour)
        if has is None or want is None:
            return UNLISTED
        if has == want:
            return SAME_WORD if re.search(rf"\b{re.escape(colour.lower())}\b", text) else SAME_FAMILY
        return CLOSE if has in NEAR.get(want, ()) else OTHER

    return max(map(points, colours), default=0)
