"""Read one product's own page: its colour, fabric, price and sizes right now.

Sale listings carry no colour or fabric, and any price can move between
refreshes. Opening an item checks it (at most once an hour), and Stores can
fill in the best deals a batch at a time. Free, and only when the person asks.
"""

from __future__ import annotations

import html
import json
import logging
import re
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import datetime, timedelta, timezone

import requests

from deal_finder import scrape
from deal_finder.db import DB, parse_time
from deal_finder.deals import Filters, search
from deal_finder.normalize import NATURAL, STRETCH, SYNTHETIC, Product, fabric_verdict, from_shopify, product_from_row
from deal_finder.stores import BY_KEY, FEEDS

log = logging.getLogger(__name__)

CHECK_AGAIN = timedelta(hours=1)
FILL_SECONDS = 45  # one batch: well inside a hosted request's limit
PAUSE = 1.0  # at most one page a second from each shop
LISTINGS = [s.key for s in FEEDS if s.kind == "listing"]

_LD = re.compile(r"<script[^>]*ld\+json[^>]*>(.*?)</script>", re.S)
_DJ_COLOUR = re.compile(r">Colour</span><span[^>]*>([^<]+)</span>")
_ICONIC_FABRIC = re.compile(r'"composition_material":("(?:[^"\\]|\\.)*")')
# "96% virgin wool": a share, up to three words, then a fibre we know.
_SHARE = re.compile(
    rf"\d{{1,3}}(?:\.\d+)?\s?(?:%|percent)\s?(?:[a-z-]+ ){{0,3}}?(?:{'|'.join(NATURAL + STRETCH + SYNTHETIC)})", re.I
)
_UPPER = re.compile(r"\b(?:full[- ]grain |genuine )?(leather|suede|nubuck|canvas) upper", re.I)

Get = Callable[[str], requests.Response]


def _get(url: str) -> requests.Response:
    return requests.get(url, headers=scrape.HEADERS, timeout=20)


def _shopify(old: Product, get: Get) -> Product | None:
    """Shopify serves each product as JSON beside its page, with prices in cents."""
    resp = get(f"{old.url}.js")
    if resp.status_code == 404:
        return None
    resp.raise_for_status()
    p = resp.json()
    cents = lambda v: v / 100 if v else None  # noqa: E731
    variants = [
        {**v, "price": cents(v["price"]), "compare_at_price": cents(v.get("compare_at_price"))} for v in p["variants"]
    ]
    raw = {
        **p,
        "product_type": p.get("type"),
        "body_html": p.get("description"),
        "variants": variants,
        "images": [{"src": old.image}] if old.image else [],
    }
    return from_shopify(BY_KEY[old.store], raw) or old


def _fabric(page: str, description: str) -> str | None:
    listed = _ICONIC_FABRIC.search(page)
    if listed and (text := json.loads(listed.group(1)).strip()):
        return text
    upper = _UPPER.search(page)
    shares = [s.replace(" percent", "%") for s in dict.fromkeys(_SHARE.findall(description))]
    return ", ".join(shares) or (upper and upper.group(0).capitalize())


def _listing(old: Product, get: Get) -> Product | None:
    """THE ICONIC and David Jones describe each product, size by size, in the page's structured data."""
    resp = get(old.url)
    if resp.status_code == 404:
        return None
    resp.raise_for_status()
    page = resp.text
    data = next(d for d in map(json.loads, _LD.findall(page)) if d.get("@type") == "ProductGroup")
    variants = data["hasVariant"]
    shown = _DJ_COLOUR.search(page)
    colour = data.get("color") or (html.unescape(shown.group(1)) if shown else variants[0].get("color"))
    variants = [v for v in variants if v.get("color", colour) == colour] or variants
    live = [v for v in variants if not v["offers"]["availability"].endswith("OutOfStock")]
    offer = min((v["offers"] for v in live or variants), key=lambda o: float(o["price"]))
    price, was = float(offer["price"]), float((offer.get("priceSpecification") or {}).get("price") or 0)
    composition = _fabric(page, html.unescape(data.get("description") or "")) or old.composition
    # "… - light blue - XL" or "… - size EU 44"
    sizes = [re.sub(r"^(size )?(AU|US|UK|EU) ", "", v["name"].rsplit(" - ", 1)[-1]) for v in live if v.get("size")]
    return replace(
        old,
        colour=colour or old.colour,
        composition=composition,
        fabric=fabric_verdict(composition),
        price=price,
        was_price=was if was > price else None,
        sizes=list(dict.fromkeys(sizes)),
        in_stock=bool(live),
    )


def read(old: Product, get: Get = _get) -> Product | None:
    """The product as its shop shows it now, or None if it is no longer sold."""
    return (_listing if BY_KEY[old.store].kind == "listing" else _shopify)(old, get)


def check(db: DB, row: dict, get: Get = _get) -> bool:
    """Bring one item up to date. False when it was checked recently or the shop did not answer."""
    last = parse_time(db.checked([row["id"]]).get(row["id"]))
    if last and datetime.now(timezone.utc) - last < CHECK_AGAIN:
        return False
    try:
        new = read(product_from_row(row), get)
    except Exception as exc:  # the saved price still stands
        log.info("checking %s failed: %s", row["id"], exc)
        return False
    db.refresh({row["id"]: new})
    return True


def missing(db: DB) -> list[dict]:
    """Deals from sale listings whose own page has not been read, best first."""
    deals = search(db, Filters(stores=LISTINGS, min_discount=1, limit=100_000))["items"]
    read_before = db.checked()
    return [d for d in deals if d["id"] not in read_before]


def fill(db: DB, get: Get = _get, seconds: float = FILL_SECONDS, pause: float = PAUSE) -> dict:
    """Read the pages of the best deals not read yet, each shop at its own polite pace."""
    todo = missing(db)
    ends = time.monotonic() + seconds

    def one_shop(store: str) -> dict[str, Product | None]:
        done: dict[str, Product | None] = {}
        failures = 0
        for d in (d for d in todo if d["store"] == store):
            started = time.monotonic()
            if started >= ends or failures >= 3:
                break
            try:
                done[d["id"]] = read(product_from_row(db.product(d["id"]) or {}), get)
                failures = 0
            except Exception as exc:  # skip this one; stop if the shop keeps failing
                log.info("reading %s failed: %s", d["id"], exc)
                failures += 1
            time.sleep(max(0.0, pause - (time.monotonic() - started)))
        return done

    found: dict[str, Product | None] = {}
    with ThreadPoolExecutor(len(LISTINGS)) as pool:
        for done in pool.map(one_shop, LISTINGS):
            found |= done
    db.refresh(found)
    return {"read": len(found), "left": len(todo) - len(found)}
