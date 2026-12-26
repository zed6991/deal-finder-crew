"""The app for the end-to-end tests: made-up shops, an in-memory database, no network.

Refreshing a shop calls `fake_fetch`. The first refresh, before the server
starts, is the starting catalogue; later ones cut the price of the wool suit.
"""

import os

for name in (
    "VERCEL",
    "APP_PASSWORD",
    "DATABASE_URL",
    "POSTGRES_URL",
    "OPENROUTER_API_KEY",
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "SERPER_API_KEY",
):
    os.environ.pop(name, None)

import uvicorn

from deal_finder.db import DB
from deal_finder.stores import BY_KEY, Store
from deal_finder.sync import Syncer
from deal_finder.web.app import create_app

SUIT = "Kingston Navy Wool Suit"
CATALOGUE = {
    "mjbale": [
        (SUIT, "Suits", 600, 1000, "100% wool"),
        ("Bowral White Linen Shirt", "Shirts", 60, 150, "100% linen"),
        ("Hume Leather Loafer", "Shoes", 150, 300, "100% leather"),
    ],
    "industrie": [
        ("Cuba Stone Chino Pant", "Pants", 45, 90, "98% cotton 2% elastane"),
        ("Marley Merino Knit Jumper", "Knitwear", 80, None, "100% merino wool"),
    ],
}
refreshed: set[str] = set()


def raw(title: str, kind: str, price: float, was: float | None, fabric: str) -> dict:
    """A /products.json entry, as Shopify sends it."""
    return {
        "handle": title.lower().replace(" ", "-"),
        "title": title,
        "product_type": kind,
        "vendor": "",
        "tags": [f"composition:{fabric}"],
        "body_html": "",
        "options": [{"name": "Size"}],
        "variants": [
            {"option1": size, "price": str(price), "compare_at_price": was and str(was), "available": True}
            for size in ("S", "M", "L")
        ],
        "images": [],
    }


def fake_fetch(store: Store) -> list[dict]:
    items = CATALOGUE.get(store.key)
    if items is None:
        raise RuntimeError("not part of the end-to-end tests")
    again = store.key in refreshed
    refreshed.add(store.key)
    return [raw(t, k, 500 if again and t == SUIT else price, was, f) for t, k, price, was, f in items]


if __name__ == "__main__":
    db = DB(":memory:")
    syncer = Syncer(db, fetch=fake_fetch)
    syncer.sync([BY_KEY[key] for key in CATALOGUE])
    uvicorn.run(create_app(db, syncer), host="127.0.0.1", port=8100, log_level="warning")
