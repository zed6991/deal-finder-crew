"""The brand tier list: how well regarded each menswear brand is, S to D.

The ranks are an editorial starting point, judged on make and materials, what
the brand is known for among people who care about menswear, and how well it
suits its price. They are opinions, so the person's own rank always wins.
A brand missing here is unranked, not bad.
"""

from __future__ import annotations

import re
from collections import Counter

from deal_finder.db import DB

TIERS = {
    "S": "Benchmark makers, known for the best make and materials",
    "A": "Excellent quality and a strong name",
    "B": "Good quality, well worth it on sale",
    "C": "Mainstream: fine for basics, so buy on price",
    "D": "Fast fashion or mostly logo: only when it is very cheap",
}
POINTS = {"S": 15, "A": 12, "B": 9, "C": 5, "D": 2}
UNRANKED_POINTS = 7
KEY = "brand_tiers"

_RANKS: dict[str, list[str]] = {
    "S": [
        "Church's", "Common Projects", "Corneliani", "Eleventy", "Ferragamo", "Manolo Blahnik", "P. Johnson",
        "R.M. Williams", "Santoni", "Valentino",
    ],
    "A": [
        "Alexander McQueen", "Altea", "Ami", "Bally", "Balenciaga", "Barbour", "Birkenstock", "Clarks Originals",
        "Dolce & Gabbana", "Doucal's", "Drake's", "G.H. Bass", "JW Anderson", "Kleman", "M.J. Bale", "Magnanni",
        "MM6 Maison Margiela", "Norse Projects", "Nudie Jeans", "Pal Zileri", "Patagonia", "Paul Smith",
        "Rag & Bone", "Salomon", "Sebago", "Stuart Weitzman", "Versace", "Wales Bonner",
    ],
    "B": [
        "7 For All Mankind", "AG Adriano Goldschmied", "AllSaints", "Anthony Squires", "Aquila", "Arket",
        "Assembly Label", "Autry", "Axel Arigato", "Balmain", "Bassike", "Blundstone", "Boggi Milano", "BOSS",
        "Brooks", "Brooks Brothers", "Calibre", "Camper", "Carhartt WIP", "CDLP", "Charles Tyrwhitt",
        "Citizens of Humanity", "Clarks", "Country Road", "COS", "Dr Martens", "ECCO", "Emporio Armani",
        "Fear of God", "Florsheim", "Frame Denim", "Fred Perry", "Frescobol Carioca", "Gant", "Gramicci", "HOKA",
        "Helly Hansen", "Jac+Jack", "Joe Black", "Karhu", "Lacoste", "Les Deux", "Levi's", "Neuw Denim",
        "New Balance", "OAS Company", "On", "Paige", "Peter Jackson", "Polo Ralph Lauren", "PS by Paul Smith",
        "Reiss", "Rodd & Gunn", "Saba", "Sandro", "Sandro Paris", "Sperry", "Sperry Topsider", "The North Face",
        "Timberland", "Trenery", "UGG", "Veja", "Venroy", "Won Hundred",
    ],
    "C": [
        "Abrand", "Academy Brand", "adidas Originals", "adidas Performance", "adidas Sportswear", "AERE",
        "AQ by Aquila", "Armani Exchange", "Brando", "Calvin Klein", "Calvin Klein Jeans", "Champion", "City Club",
        "Converse", "David Jones Collection", "Deus Ex Machina", "Dickies", "Diesel", "Duke & Dexter", "Dune London",
        "EMU", "Flinders", "G-Star", "GAP", "Gazman", "Gibson", "Hardy Amies", "Havaianas", "HUGO",
        "Hush Puppies", "Hunter", "Industrie", "James Harper", "Julius Marlow", "Kathmandu", "Merrell", "Nautica",
        "Nike", "Oakley", "Off White", "Oxford", "Palm Angels", "Politix", "Puma", "Quiksilver", "Reebok",
        "Represent", "Rhythm", "Rockport", "Rollas", "Saucony", "Scotch & Soda", "Seed Heritage", "Simon Carter",
        "Speedo", "Sportscraft", "Superdry", "Ted Baker", "Thrills", "Tom & Teddy", "Tommy Hilfiger", "Tommy Jeans",
        "TOMS", "Under Armour", "Van Heusen", "Vans", "Wild Rhino",
    ],
    "D": [
        "ALDO", "Benetton", "Call It Spring", "Cotton On", "Crocs", "EA7", "Emporio Armani EA7", "Jack & Jones",
        "Johnny Bigg", "MNG", "Skechers", "Tarocash", "yd",
    ],
}  # fmt: skip
# Shops' own spellings that `key_of` cannot bring together.
_ALIASES = {
    "churchsfootwear": "churchs",
    "academy": "academybrand",
    "sandroparis": "sandro",
    "sperrytopsider": "sperry",
}


def key_of(brand: str | None) -> str:
    """One key for every way shops write a brand: "Rodd & Gunn", "Rodd and Gunn"."""
    key = re.sub(r"\band\b|[^a-z0-9]", "", (brand or "").lower())
    return _ALIASES.get(key, key)


NAMES = {key_of(name): name for names in _RANKS.values() for name in reversed(names)}
DEFAULTS = {key_of(name): tier for tier, names in _RANKS.items() for name in names}


def tiers(db: DB) -> dict[str, str]:
    """Every ranked brand's tier, with the person's own ranks on top."""
    return {**DEFAULTS, **db.get(KEY, {})}


def move(db: DB, key: str, tier: str) -> None:
    """Give a brand the person's own rank, or go back to ours with an empty `tier`."""
    mine = {k: t for k, t in db.get(KEY, {}).items() if k != key}
    if tier and tier != DEFAULTS.get(key):
        mine[key] = tier
    db.put(KEY, mine)


def chosen(ranks: dict[str, str], keys: list[str], min_tier: str) -> set[str] | None:
    """The brands a search is limited to: these, or this tier and better. None means any."""
    if keys:
        return set(keys)
    if not min_tier:
        return None
    order = list(TIERS)
    good = order[: order.index(min_tier) + 1]
    return {k for k, t in ranks.items() if t in good}


def listing(db: DB) -> dict:
    """Every brand in stock, by tier, with how many of its items are on sale."""
    ranks, mine = tiers(db), db.get(KEY, {})
    spellings: dict[str, Counter[str]] = {}
    on_sale: Counter[str] = Counter()
    for r in db.catalogue():
        key = key_of(r["brand"])
        if not key or not r["in_stock"]:
            continue
        spellings.setdefault(key, Counter())[r["brand"]] += 1
        on_sale[key] += bool(r["was_price"])
    brands = [
        {
            "key": key,
            "name": NAMES.get(key) or names.most_common(1)[0][0],
            "tier": ranks.get(key, ""),
            "default": DEFAULTS.get(key, ""),
            "moved": key in mine,
            "items": sum(names.values()),
            "on_sale": on_sale[key],
        }
        for key, names in spellings.items()
    ]
    brands.sort(key=lambda b: b["name"].lower())
    return {"tiers": TIERS, "brands": brands}
