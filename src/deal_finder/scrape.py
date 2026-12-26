"""Read the men's sale listings of shops that are not on Shopify.

THE ICONIC and David Jones have no /products.json, but their sale listing
pages carry each product's name, brand, price, was-price and a link. We read a
capped number of pages, politely, and turn each card into a plain dict that
`normalize.from_listing` understands:

    {"id", "brand", "title", "url", "image", "hint", "price", "was", "sizes"}

`hint` is the shop's own category, used when the title does not settle it.
An empty `sizes` means the shop did not say, which size filters treat as a match.
"""

from __future__ import annotations

import html
import json
import logging
import re
import time
from collections.abc import Callable

import requests

from deal_finder.stores import Store

log = logging.getLogger(__name__)

HEADERS = {
    "User-Agent": "DealFinder/1.0 (personal price tracker; +https://github.com/zed6991/deal-finder-crew)",
    "Accept": "text/html",
    "Accept-Language": "en-AU",
}

# (listing path, most pages to read, hint for items that carry none). Pages are
# ~60 items at THE ICONIC and up to 24 at David Jones. Shoe sales are read in
# full; clothing is capped so one shop's sync stays well under Vercel's 300 s
# limit. David Jones lists its best sellers first, so each of its sections is
# read from the top, rather than one section filling the whole allowance.
LISTINGS: dict[str, list[tuple[str, int, str]]] = {
    "theiconic": [("/mens-shoes-sale/", 35, ""), ("/mens-clothing-sale/", 15, "")],
    "davidjones": [
        ("/sale/men/shoes", 40, "shoe"),
        ("/sale/men/suits", 14, "suit"),  # before coats, so suit jackets are known as such
        ("/sale/men/clothing/coats-jackets", 18, "jacket"),
        ("/sale/men/clothing/knitwear", 20, "knit"),
        ("/sale/men/clothing/shirts", 22, "shirt"),
        ("/sale/men/clothing/pants", 16, "pants"),
        ("/sale/men/clothing/polo-shirts", 10, "polo"),
        ("/sale/men/clothing/t-shirts", 10, "t-shirt"),
        ("/sale/men/clothing/jeans", 8, "jeans"),
        ("/sale/men/clothing/hoodies-sweatshirts", 8, "sweat"),
        ("/sale/men/clothing/shorts", 8, "shorts"),
        ("/sale/men/clothing/swimwear", 5, "swim"),
    ],
}
READ_BUDGET = 220  # seconds: stop here and keep what we have, inside the 300 s limit
ATTEMPTS = 3


def _money(text: str | None) -> float | None:
    try:
        v = float(str(text).replace(",", "").lstrip("$"))
    except (TypeError, ValueError):
        return None
    return v if v > 0 else None


# --- THE ICONIC -------------------------------------------------------------

_ICONIC_DATA = re.compile(
    r'dl\.push\((\{\s*"event"\s*:\s*"ti\.data\.products"\s*,\s*"eventData"\s*:\s*\{\s*"list"\s*:\s*"catalog"\s*\}.*?\})\);\s*\n',
    re.S,
)
_ICONIC_CARD = re.compile(r'data-ti-track-product="([A-Z0-9]+)"')
_SIZE_PREFIX = re.compile(r"^(AU|US|UK|EU|International|Denim)\s+", re.I)


def parse_iconic(page: str, base: str = "https://www.theiconic.com.au") -> list[dict]:
    """Products on one THE ICONIC listing page."""
    m = _ICONIC_DATA.search(page)
    if not m:
        return []
    data = json.loads(m.group(1)).get("products") or {}
    # Each card starts at its tracking attribute; its first link and image are the product's.
    starts = [(c.group(1), c.start()) for c in _ICONIC_CARD.finditer(page)]
    links: dict[str, tuple[str | None, str | None]] = {}
    for i, (sku, start) in enumerate(starts):
        block = page[start : starts[i + 1][1] if i + 1 < len(starts) else start + 8000]
        href = re.search(r'href="(/[^"#]+\.html)"', block)
        img = re.search(r'<img[^>]+src="(https://[^"]+)"', block)
        links.setdefault(sku, (href and href.group(1), img and img.group(1)))

    out = []
    for sku, p in data.items():
        if p.get("gender") not in (None, "", "male", "unisex"):
            continue
        href, image = links.get(sku, (None, None))
        price = p.get("price") or {}
        out.append(
            {
                "id": sku,
                "brand": html.unescape(p.get("brand") or ""),
                "title": html.unescape(p.get("name") or ""),
                "url": f"{base}{href}" if href else f"{base}/catalog/?q={sku}",
                "image": image,
                "hint": (p.get("category") or "").replace("/", " / "),
                "price": _money(price.get("final")),
                "was": _money(price.get("original")),
                "sizes": list(dict.fromkeys(_SIZE_PREFIX.sub("", s).strip() for s in (p.get("sizes") or {}).values())),
            }
        )
    return out


# --- David Jones ------------------------------------------------------------

# Class names change with each release of the site, so lean on the page's
# structure and its screen-reader text instead.
_DJ_CARD = re.compile(r"<article\b.*?</article>", re.S)
_DJ_PRICE = re.compile(r"Price is now \$([\d,.]+), it was \$([\d,.]+)|Price (?:ranges from |starts at )?\$([\d,.]+)")
_DJ_SIZE = re.compile(r"<span([^>]*)>([^<]+)</span>")


def parse_davidjones(page: str, base: str = "https://www.davidjones.com") -> list[dict]:
    """Products on one David Jones listing page."""
    out = []
    for card in _DJ_CARD.findall(page):
        href = re.search(r'href="(/product/[^"]+)"', card)
        name = re.search(r"<h2[^>]*>([^<]+)</h2>", card)
        price = _DJ_PRICE.search(card)
        if not (href and name and price):
            continue
        brand = re.search(r"<p[^>]*_brand\b[^>]*>([^<]+)</p>", card)
        img = re.search(r'<img[^>]+src="(https://[^"]+)"', card)
        now, was, only = price.groups()
        sizes_block = re.search(r'aria-label="Sizes"[^>]*>(.*?)</ul>', card, re.S)
        sizes: list[str] = []
        # A "More" button means the card lists only some sizes: say nothing rather than mislead.
        if sizes_block and ">More<" not in sizes_block.group(1):
            sizes = [
                html.unescape(size).strip()
                for attrs, size in _DJ_SIZE.findall(sizes_block.group(1))
                if "outOfStock" not in attrs
            ]
        out.append(
            {
                "id": href.group(1).rsplit("-", 1)[-1],
                "brand": html.unescape(brand.group(1)).strip() if brand else "",
                "title": html.unescape(name.group(1)).strip(),
                "url": f"{base}{href.group(1)}",
                "image": img and img.group(1),
                "hint": "",
                "price": _money(now or only),
                "was": _money(was),
                "sizes": sizes,
            }
        )
    return out


PARSERS: dict[str, Callable[[str], list[dict]]] = {
    "theiconic": parse_iconic,
    "davidjones": parse_davidjones,
}


def _get(http: requests.Session, url: str, page: int) -> requests.Response:
    """One listing page, trying again after a dropped connection or a busy server."""
    for attempt in range(1, ATTEMPTS):
        try:
            resp = http.get(url, params={"page": page} if page > 1 else None, headers=HEADERS, timeout=30)
            if resp.status_code not in (429, 500, 502, 503, 504):
                return resp
        except (requests.ConnectionError, requests.Timeout) as exc:
            log.info("%s page %s: %s", url, page, exc)
        time.sleep(2**attempt)
    return http.get(url, params={"page": page} if page > 1 else None, headers=HEADERS, timeout=30)


def fetch_listing(store: Store, session: requests.Session | None = None, pause: float = 1.0) -> list[dict]:
    """Read a shop's sale listings, each until a page adds nothing or its cap is hit.

    At most one request every `pause` seconds.
    """
    http = session or requests.Session()
    parse = PARSERS[store.key]
    products: dict[str, dict] = {}
    began = time.monotonic()
    for path, max_pages, hint in LISTINGS[store.key]:
        section: set[str] = set()
        for page in range(1, max_pages + 1):
            started = time.monotonic()
            if started - began > READ_BUDGET:
                log.warning("%s: out of time at %s page %s", store.name, path, page)
                return list(products.values())
            resp = _get(http, f"{store.base_url}{path}", page)
            if resp.status_code == 404 and page > 1:
                break  # ran past the last page
            resp.raise_for_status()
            batch = parse(resp.text)
            # Sections overlap, so a page of items seen in another one is not the end.
            new = {p["id"] for p in batch} - section
            for p in batch:
                products.setdefault(p["id"], {**p, "hint": p["hint"] or hint})
            if not new:
                break
            section |= new
            time.sleep(max(0.0, pause - (time.monotonic() - started)))
    return list(products.values())
