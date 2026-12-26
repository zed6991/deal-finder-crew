"""Themes: who you want to dress like, and what those people really wear.

A theme names its pieces and its brands. Core brands are the ones people know
the theme by; related brands are close to it. `docs/PLAN_THEMES.md` says where
each came from, and which are our own judgement. Themes are read from an
item's brand and name when you search, so nothing is stored or paid for.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from functools import lru_cache

from deal_finder.brands import NAMES, key_of
from deal_finder.style import formality

CORE, RELATED = 45, 25  # deal-score points for a theme's brands
WRONG = 60  # points against a piece the theme rules out


def _keys(names: str) -> tuple[str, ...]:
    return tuple(key_of(n) for n in names.split(", "))


@dataclass(frozen=True)
class Theme:
    name: str
    noun: str  # reads after "a", as in "a tech staple"
    about: str
    words: str  # what people call it
    pieces: tuple[tuple[str, ...], ...]  # category, then words to look for in names
    core: tuple[str, ...]
    related: tuple[str, ...]
    formality: tuple[int, int]
    never: str
    colours: tuple[str, ...] = ()
    limits: dict[str, tuple[str, ...]] = field(default_factory=dict)  # a brand worn only for these categories
    named: tuple[str, ...] = ()  # categories where the brand is not enough: a banker's Patagonia is a vest, not a parka


# "Tech" before a garment is a fabric, not a person.
_GARMENT = (
    r"fleece|pants?|trousers?|chinos?|shorts?|tees?|t-?shirts?|shirts?|jackets?|shell|joggers?|hood\w*|knit|suit|"
    r"blazer|polo|fabric|wear|stretch|nylon|vest"
)

THEMES = {
    "tech": Theme(
        name="Tech",
        noun="tech",
        about="Technical jackets, fleece, plain tees and runners",
        words=rf"\btech\b(?!nical)(?:[ -](?:person|people|worker|bro|guy|founder|ceo)s?\b)?(?! (?:{_GARMENT})\b)|\btechies?\b|"
        r"(?:software|data|cloud|ai|ml|devops) (?:engineer|developer|dev)s?\b|"
        r"\bprogrammers?\b|(?<!property )\bdevelopers?\b|\bcoders?\b|silicon valley|\bstart-?ups?\b(?: founder)?",
        pieces=(
            ("Outerwear", "shell", "beta", "atom", "gamma", "nano", "puff", "fleece", "vest", "insulated"),
            ("T-shirts", "tee", "t-shirt", "merino", "capilene"),
            ("Trousers", "gamma", "stretch", "tech", "commuter", "hybrid", "travel", "pant"),
            ("Sweats", "fleece", "zip", "synchilla", "better sweater", "hood"),
            ("Shoes", "runner", "cloud", "tree", "wool", "clifton", "sneaker"),
        ),
        core=_keys("Arc'teryx, Patagonia, lululemon, The North Face"),
        related=_keys("Allbirds, On, Salomon, HOKA, New Balance, Icebreaker, Kathmandu, Fjallraven, Norrøna"),
        formality=(1, 3),
        never=r"graphic|logo|rugby|football|loafer|boat|sandal|slide|thong|boot|cargo|ripped|\bbib|snow|\bski\b|"
        r"camo|floral|hawaiian|tights?\b|bottoms?\b|\bmules?\b|slipper",
    ),
    "finance": Theme(
        name="Finance",
        noun="finance",
        about="Business shirts, wool trousers, a vest and loafers or Chelsea boots",
        words=r"\bfinance\b(?: (?:professional|person|people|bro|guy)s?\b)?|\bfinanciers?\b|"
        r"\b(?:investment )?bank(?:er|ing)s?\b|wall street|\btraders?\b|private equity|hedge fund|\baccountants?\b|"
        r"\bstock ?brokers?\b|\b(?:management )?consultants?\b",
        pieces=(
            ("Shirts", "business", "dress", "poplin", "twill", "oxford", "shirt"),
            ("Trousers", "wool", "trouser", "chino"),
            ("Outerwear", "vest", "gilet", "fleece", "quilted", "better sweater", "overcoat", "trench"),
            ("Tailoring", "blazer", "jacket"),
            ("Shoes", "loafer", "chelsea", "derby", "oxford"),
        ),
        core=_keys("Patagonia, Charles Tyrwhitt, BOSS, R.M. Williams"),
        related=_keys(
            "M.J. Bale, Brooks Brothers, Polo Ralph Lauren, P. Johnson, Anthony Squires, Peter Jackson, Joe Black, "
            "Rodd & Gunn, Gant, Church's, Magnanni, Aquila"
        ),
        formality=(2, 5),
        never=r"hood|graphic|logo|cargo|jogger|track|sneaker|trainer|runner|short sleeve|resort|camp|denim|flannel|"
        r"\bboard|rain|\bshell\b|overshirt|print|floral|tuxedo|dinner|evening|velvet|sandal|slide|patchwork",
        colours=("navy", "blue", "white", "grey", "charcoal", "sky"),
        limits={"patagonia": ("Outerwear",)},
        named=("Outerwear",),
    ),
    "old_money": Theme(
        name="Old money",
        noun="old money",
        about="Cable knits, Oxford shirts, chinos, a navy blazer and loafers",
        words=r"old money|quiet luxury|stealth wealth|preppy|\bivy\b|country club",
        pieces=(
            ("Knitwear", "cable", "cashmere", "merino", "quarter zip"),
            ("Shirts", "oxford", "linen", "poplin"),
            ("Trousers", "chino", "pleat", "linen", "wool"),
            ("Tailoring", "blazer", "linen", "tweed"),
            ("Shoes", "loafer", "penny", "boat", "suede"),
        ),
        core=_keys("Polo Ralph Lauren, Barbour, Brooks Brothers"),
        related=_keys(
            "Gant, G.H. Bass, Sebago, Sperry, R.M. Williams, M.J. Bale, Rodd & Gunn, Drake's, Lacoste, Church's, "
            "P. Johnson, Charles Tyrwhitt, Eleventy, Corneliani"
        ),
        formality=(2, 5),
        never=r"hood|graphic|logo|cargo|jogger|track|distressed|ripped|puffer|sneaker|trainer|runner|sweat|camo|swim|"
        r"\bbear\b|rugby|sandal|slide|patchwork",
        colours=("navy", "cream", "white", "camel", "stone", "brown"),
    ),
    "uni": Theme(
        name="Uni student",
        noun="uni",
        about="Hoodies, boxy tees, baggy jeans and retro sneakers",
        words=r"\b(?:uni|university|college) (?:students?|guys?|kids?|life|campus)\b|\bat (?:uni|university|college)\b|"
        r"\bstudents?\b|\bon campus\b|\bundergrad\w*|^\s*(?:uni|university|college)\s*$",
        pieces=(
            ("Sweats", "hood", "crew", "sweat"),
            ("T-shirts", "boxy", "tee", "t-shirt"),
            ("Jeans", "baggy", "relaxed", "loose", "straight"),
            ("Outerwear", "jacket", "bomber", "work", "puffer"),
            ("Shoes", "samba", "gazelle", "chuck", "old skool", "sneaker", "force", "1461"),
        ),
        core=_keys("adidas Originals, adidas, New Balance, Nike, Converse, Vans, Dr Martens, Carhartt WIP, Levi's"),
        related=_keys(
            "ASICS, Dickies, Thrills, Rollas, Abrand, Champion, Wrangler, Common Need, Neovision, Neuw Denim, "
            "Nudie Jeans, Rusty, Rip Curl, Billabong, Puma, Gramicci, Assembly Label, Universal Store"
        ),
        formality=(1, 3),
        never=r"business|tuxedo|suit|loafer|brogue|cashmere|dress shoe|monk|slide|sandal|golf|football boot|running|trail",
    ),
    "creative": Theme(
        name="Creative",
        noun="creative",
        about="Black, grey and white: boxy shirts, a work jacket and wide trousers",
        words=r"\barchitects?\b|\bcreatives?\b(?: (?:director|professional|person|type|industry))?|\bart directors?\b|"
        r"\b(?:graphic|product|ux|ui|interior|industrial|web|fashion) designers?\b|\ba designer\b(?! \w)|"
        r"\bgallerists?\b|\bphotographers?\b|\ban artist\b",
        pieces=(
            ("Shirts", "boxy", "oversized", "relaxed", "shirt"),
            ("Trousers", "wide", "pleat", "relaxed", "work", "trouser", "pant"),
            ("Outerwear", "chore", "work", "coat", "jacket"),
            ("Knitwear", "merino", "crew", "roll neck", "knit"),
            ("Shoes", "derby", "leather", "clog", "boston", "loafer"),
        ),
        core=_keys("COS, Carhartt WIP"),
        related=_keys(
            "Arket, Bassike, Assembly Label, Jac+Jack, Norse Projects, Common Projects, Birkenstock, Camper, Kleman, "
            "Dr Martens, Calibre, Comme des Garcons Homme, Nanamica, MM6 Maison Margiela, Engineered Garments, Clarks Originals"
        ),
        formality=(1, 4),
        never=r"graphic|logo|print|floral|hawaiian|camo|check|plaid|running|trail|golf|swim|sandal|thong|\bpolo\b|"
        r"stripe|puffer|\bski\b|patent|event",
        colours=("black", "white", "grey", "charcoal", "navy", "ecru"),
    ),
    "outdoors": Theme(
        name="Outdoors",
        noun="outdoors",
        about="Technical shells, puffers, utility trousers and trail shoes",
        words=r"\bgorp\w*|\boutdoorsy\b|\boutdoor (?:person|people|guy|type|style|look)\b|\bhikers?\b|\bmountaineers?\b|"
        r"\b(?:rock )?climbers?\b|^\s*outdoors?\s*$",
        pieces=(
            ("Outerwear", "shell", "beta", "gore-tex", "puffer", "nuptse", "down", "rain", "jacket"),
            ("Trousers", "cargo", "utility", "gamma", "hiking", "trail", "pant"),
            ("Sweats", "fleece", "synchilla", "hood"),
            ("T-shirts", "merino", "capilene", "tee"),
            ("Shoes", "xt-6", "speedcross", "trail", "gore-tex", "gtx", "ultra", "hik"),
        ),
        core=_keys("Arc'teryx, Salomon, The North Face, HOKA, Nike ACG"),
        related=_keys(
            "Patagonia, Kathmandu, Norrøna, Fjallraven, Black Diamond, And Wander, Gramicci, La Sportiva, Mammut, "
            "Icebreaker, Merrell, Oboz, Helly Hansen, Nanamica, Columbia, SCARPA, Altra, Norda, NNormal, Keen, Teva"
        ),
        formality=(1, 3),
        never=r"suit|blazer|loafer|business|\bpolo\b|swim|boat|brogue|derby|cashmere|tights?\b|bottoms?\b|graphic|\bmules?\b|slipper",
    ),
}
_WORDS = {key: re.compile(t.words, re.I) for key, t in THEMES.items()}
_NEVER = {key: re.compile(t.never, re.I) for key, t in THEMES.items()}
_PIECES = {
    key: {cat: re.compile("|".join(rf"\b{re.escape(w)}" for w in words), re.I) for cat, *words in t.pieces}
    for key, t in THEMES.items()
}


def read(text: str) -> tuple[str | None, str]:
    """The theme a brief names, and the brief without it, so "wall street" is not read as streetwear."""
    for key, rx in _WORDS.items():
        if rx.search(text):
            return key, rx.sub(" ", text)
    return None, text


def level(theme: str, brand: str, category: str, title: str) -> str:
    """How a piece belongs to a theme: "core" or "related" by its brand, "piece" by its name, or "" for not at all."""
    t = THEMES[theme]
    lo, hi = t.formality
    if category not in _PIECES[theme] or _NEVER[theme].search(title) or not lo <= formality(category, title) <= hi:
        return ""
    named = bool(_PIECES[theme][category].search(title))
    if category in t.named and not named:
        return ""
    key = key_of(brand)
    if category in t.limits.get(key, (category,)):
        if key in t.core:
            return "core"
        if key in t.related:
            return "related"
    return "piece" if named else ""


@lru_cache(maxsize=60_000)
def suited(brand: str, category: str, title: str) -> frozenset[str]:
    """Every theme a product suits."""
    return frozenset(key for key in THEMES if level(key, brand, category, title))


def of(row: dict) -> set[str]:
    return set(suited(row["brand"] or "", row["category"] or "", row["title"] or ""))


def points(theme: str, d: dict) -> int:
    """What the theme adds to a piece's deal score."""
    found = level(theme, d["brand"] or "", d["category"], d["title"])
    return {"core": CORE, "related": RELATED, "piece": 0}.get(found, -WRONG)


def why(theme: str, d: dict) -> str:
    """One line on why a piece is here, or nothing when it only fills a gap."""
    t = THEMES[theme]
    found = level(theme, d["brand"] or "", d["category"], d["title"])
    article = "an" if t.noun[0] in "aeio" else "a"
    if found == "core":
        return f"{d['brand']} is {article} {t.noun} staple"
    if found == "related":
        return f"{d['brand']} suits the {t.noun} look"
    return f"The right kind of piece for {t.noun}" if found else ""


def listing() -> dict[str, dict]:
    """The themes, for the page."""
    return {
        key: {
            "name": t.name,
            "about": t.about,
            "core": [NAMES.get(b, b) for b in t.core],
            "related": [NAMES.get(b, b) for b in t.related],
        }
        for key, t in THEMES.items()
    }
