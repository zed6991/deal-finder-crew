import pytest
from fastapi.testclient import TestClient

from deal_finder.stores import BY_KEY
from deal_finder.sync import ShopBusy, Syncer, fetch_shopify
from deal_finder.web.app import create_app

from .conftest import raw


class FakeResponse:
    def __init__(self, status, products=None, wait="0"):
        self.status_code = status
        self._products = products or []
        self.headers = {"Retry-After": wait}

    def json(self):
        return {"products": self._products}

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")


class FakeSession:
    def __init__(self, pages):
        self.pages = pages
        self.calls = []

    def get(self, url, params, headers, timeout):
        self.calls.append(params["page"])
        page = self.pages.pop(0)
        if isinstance(page, Exception):
            raise page
        return page


def test_fetch_pages_until_short_page_and_retries_throttling(monkeypatch):
    monkeypatch.setattr("deal_finder.sync.time.sleep", lambda s: None)
    full = [raw(f"p{i}", "Shirt", 10) for i in range(250)]
    import requests

    session = FakeSession(
        [
            FakeResponse(200, full),
            FakeResponse(503),
            requests.ConnectionError("Connection reset by peer"),
            FakeResponse(200, full[:3]),
        ]
    )
    got = fetch_shopify(BY_KEY["mjbale"], session)
    assert len(got) == 253
    assert session.calls == [1, 2, 2, 2]


def test_a_shop_that_turns_us_away_is_not_waited_for(monkeypatch):
    waits = []
    monkeypatch.setattr("deal_finder.sync.time.sleep", waits.append)
    session = FakeSession([FakeResponse(429, wait="60")])
    with pytest.raises(ShopBusy):
        fetch_shopify(BY_KEY["mjbale"], session)
    assert (waits, session.calls) == ([], [1])


def test_a_shop_part_way_through_waits_as_asked(monkeypatch):
    waits = []
    monkeypatch.setattr("deal_finder.sync.time.sleep", waits.append)
    full = [raw(f"p{i}", "Shirt", 10) for i in range(250)]
    session = FakeSession([FakeResponse(200, full), FakeResponse(429, wait="60"), FakeResponse(200, full[:3])])
    assert len(fetch_shopify(BY_KEY["mjbale"], session, pause=0)) == 253
    assert 60 in waits


@pytest.mark.parametrize("hosted", [True, False])
def test_a_busy_shop_keeps_its_last_prices_and_hosted_offers_its_feed(db, monkeypatch, hosted):
    monkeypatch.setattr("deal_finder.sync.ON_VERCEL", hosted)
    answers = [[raw("shirt", "Oxford Shirt", 99, 150, ptype="Shirts")], ShopBusy("limiting requests")]

    def fetch(store):
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    syncer = Syncer(db, fetch)
    syncer.sync_store(BY_KEY["mjbale"])
    feed = syncer.sync_store(BY_KEY["mjbale"]).get("feed")
    assert feed == ("https://www.mjbale.com/products.json" if hosted else None)
    assert [r["title"] for r in db.catalogue()] == ["Oxford Shirt"]
    assert "limiting requests" in db.syncs()["mjbale"]["error"]


def test_one_broken_shop_does_not_stop_the_rest(db):
    def fetch(store):
        if store.key == "gazman":
            raise RuntimeError("503")
        return [raw("shirt", "Oxford Shirt", 99, 150, ptype="Shirts")]

    results = Syncer(db, fetch).sync([BY_KEY["mjbale"], BY_KEY["gazman"]])
    assert results["mjbale"]["count"] == 1
    assert "error" in results["gazman"]
    syncs = db.syncs()
    assert syncs["mjbale"]["ok"] == 1
    assert syncs["gazman"]["ok"] == 0
    assert [s.key for s in Syncer(db, fetch).stale([BY_KEY["mjbale"], BY_KEY["gazman"]])] == ["gazman"]


def test_a_shop_read_in_the_browser_is_tidied_then_saved_whole(db):
    client = TestClient(create_app(db))
    page = [raw("shirt", "Oxford Shirt", 99, 150, ptype="Shirts"), raw("card", "Gift Card", 50)]
    kept = client.post("/api/sync/mjbale/page", json={"products": page}).json()
    assert [p["title"] for p in kept] == ["Oxford Shirt"]
    assert db.catalogue() == []  # nothing is stored until the whole shop is read
    assert client.post("/api/sync/mjbale/save", json={"products": kept}).json()["added"] == 1
    assert client.post("/api/sync/gazman/save", json={"products": kept}).status_code == 400
    assert client.post("/api/sync/mjbale/save", json={"products": []}).status_code == 400
    assert client.post("/api/sync/nowhere/page", json={"products": page}).status_code == 404
    assert [r["title"] for r in db.catalogue()] == ["Oxford Shirt"]


def test_items_from_a_dropped_shop_are_no_longer_offered(db):
    shirt = [raw("shirt", "Oxford Shirt", 99, 150, ptype="Shirts")]
    Syncer(db, lambda store: shirt).sync([BY_KEY["mjbale"], BY_KEY["gazman"]])
    db._write([("UPDATE products SET store = 'industrie' WHERE store = 'gazman'", ())])
    create_app(db)
    assert [r["store"] for r in db.catalogue()] == ["mjbale"]
