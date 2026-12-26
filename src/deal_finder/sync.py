"""Download shop catalogues into the database. Free: no API keys involved."""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import requests

from deal_finder.db import DB, ON_VERCEL
from deal_finder.normalize import Product, from_listing, from_shopify
from deal_finder.scrape import fetch_listing
from deal_finder.stores import FEEDS, Store

log = logging.getLogger(__name__)

HEADERS = {
    "User-Agent": "DealFinder/1.0 (personal price tracker; +https://github.com/zed6991/deal-finder-crew)",
    "Accept": "application/json",
}
PAGE_SIZE = 250
MAX_PAGES = 40
STALE_AFTER = timedelta(hours=12)
LABEL_BUDGET = 30 if ON_VERCEL else 60  # seconds of model labelling at a time, when a key is set
PATIENCE = 10  # seconds: asked to wait longer than this before the first page, give up at once


class ShopBusy(Exception):
    """The shop is turning requests away for now."""


def fetch_shopify(store: Store, session: requests.Session | None = None, pause: float = 0.5) -> list[dict]:
    """Every product in a Shopify shop, one page of 250 at a time.

    At most one request every `pause` seconds.
    """
    http = session or requests.Session()
    products: list[dict] = []
    for page in range(1, MAX_PAGES + 1):
        started = time.monotonic()
        for attempt in range(4):
            try:
                resp = http.get(
                    f"{store.base_url}/products.json",
                    params={"limit": PAGE_SIZE, "page": page},
                    headers=HEADERS,
                    timeout=30,
                )
            except (requests.ConnectionError, requests.Timeout):
                if attempt == 3:
                    raise
                time.sleep(2 ** (attempt + 1))  # dropped connection: back off and retry
                continue
            if resp.status_code not in (429, 500, 502, 503, 504) or attempt == 3:
                break
            # Shops throttle quick page runs; wait as asked, or back off.
            asked = resp.headers.get("Retry-After", "")
            wait = float(asked) if asked.replace(".", "").isdigit() else 2 ** (attempt + 1)
            if page == 1 and wait > PATIENCE:
                raise ShopBusy("the shop is limiting requests right now, so its last prices are kept")
            time.sleep(wait)
        resp.raise_for_status()  # pyright: ignore[reportPossiblyUnboundVariable] - the loop always runs
        batch = resp.json().get("products", [])  # pyright: ignore[reportPossiblyUnboundVariable]
        products.extend(batch)
        if len(batch) < PAGE_SIZE:
            break
        time.sleep(max(0.0, pause - (time.monotonic() - started)))  # be polite
    return products


def fetch_catalogue(store: Store) -> list[dict]:
    """A shop's raw products, read the way that shop allows."""
    return fetch_listing(store) if store.kind == "listing" else fetch_shopify(store)


def normalise(store: Store, raw: Iterable[dict]) -> list[Product]:
    convert = from_listing if store.kind == "listing" else from_shopify
    return [p for p in (convert(store, r) for r in raw) if p]


class Syncer:
    """Keeps the catalogue fresh. One sync runs at a time."""

    def __init__(self, db: DB, fetch: Callable[[Store], list[dict]] = fetch_catalogue) -> None:
        self.db = db
        self.fetch = fetch
        self._lock = threading.Lock()
        self.running: set[str] = set()

    def stale(self, stores: list[Store] = FEEDS) -> list[Store]:
        done = self.db.syncs()
        cutoff = datetime.now(timezone.utc) - STALE_AFTER
        return [
            s
            for s in stores
            if s.key not in done or not done[s.key]["ok"] or datetime.fromisoformat(done[s.key]["at"]) < cutoff
        ]

    def save(self, store: Store, products: list[Product]) -> dict:
        if not products:
            raise RuntimeError("no menswear found in the catalogue")
        result = self.db.record(store.key, products)
        log.info("%s: %s", store.name, result)
        return result

    def sync_store(self, store: Store) -> dict:
        self.running.add(store.key)
        try:
            products = normalise(store, self.fetch(store))
            return self.save(store, products)
        except ShopBusy as exc:
            log.warning("%s: %s", store.name, exc)
            self.db.sync_failed(store.key, str(exc))
            # Hosted, the address it refused is shared: the page can read the shop from the person's own.
            return {"error": str(exc), **({"feed": f"{store.base_url}/products.json"} if ON_VERCEL else {})}
        except Exception as exc:  # one broken shop must not stop the rest
            log.warning("%s failed: %s", store.name, exc)
            self.db.sync_failed(store.key, f"{type(exc).__name__}: {exc}")
            return {"error": str(exc)}
        finally:
            self.running.discard(store.key)

    def sync(self, stores: list[Store] | None = None, workers: int = 4) -> dict[str, dict]:
        stores = FEEDS if stores is None else stores
        if not self._lock.acquire(blocking=False):
            return {}
        try:
            with ThreadPoolExecutor(max_workers=workers) as pool:
                return dict(zip((s.key for s in stores), pool.map(self.sync_store, stores), strict=True))
        finally:
            self._lock.release()
