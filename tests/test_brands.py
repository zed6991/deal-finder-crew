from deal_finder import brands
from deal_finder.deals import Filters, search
from deal_finder.normalize import from_listing
from deal_finder.stores import BY_KEY
from deal_finder.stylist import build_outfit, plan_free

from .test_app import client  # noqa: F401 - a fixture


def load(db, *items):
    store = BY_KEY["davidjones"]
    raws = [
        {"id": str(i), "brand": b, "title": t, "url": "https://x/1", "price": p, "was": p * 2}
        for i, (b, t, p) in enumerate(items)
    ]
    db.record(store.key, [from_listing(store, r) for r in raws])


def titles(db, **filters):
    return {d["title"] for d in search(db, Filters(**filters))["items"]}


def test_every_spelling_of_a_brand_shares_one_rank():
    for spellings in (
        ("Rodd & Gunn", "Rodd and Gunn"),
        ("M.J. Bale", "MJ Bale", "M.J.Bale"),
        ("Levi's", "Levi s"),
        ("Duke & Dexter", "Duke  Dexter"),
        ("Church's", "Church's Footwear"),
        ("G-Star", "GStar"),
    ):
        assert len({brands.key_of(s) for s in spellings}) == 1
        assert brands.key_of(spellings[0]) in brands.DEFAULTS


def test_no_brand_is_ranked_twice():
    ranked = [(brands.key_of(n), t) for t, names in brands._RANKS.items() for n in names]
    assert len({k for k, _ in ranked}) == len(set(ranked))


def test_filters_by_brand_and_tier(db):
    load(
        db,
        ("Corneliani", "Wool Suit", 900),
        ("MJ Bale", "Linen Shirt", 90),
        ("Gazman", "Cotton Shirt", 40),
        ("Nobody", "Plain Shirt", 40),
    )
    assert titles(db, min_tier="S") == {"Wool Suit"}
    assert titles(db, min_tier="A") == {"Wool Suit", "Linen Shirt"}
    assert titles(db, brands=["mjbale"]) == {"Linen Shirt"}


def test_moving_a_brand_changes_its_score_and_can_be_undone(db):
    load(db, ("Gazman", "Cotton Shirt", 40))
    score = lambda: search(db, Filters())["items"][0]["score"]  # noqa: E731
    before = score()
    brands.move(db, "gazman", "S")
    assert score() == before + brands.POINTS["S"] - brands.POINTS["C"]
    brands.move(db, "gazman", "")
    assert score() == before
    assert db.get(brands.KEY) == {}


def test_outfits_can_keep_to_top_brands(db):
    load(db, ("Gazman", "White Shirt", 40), ("MJ Bale", "White Linen Shirt", 90))
    look = build_outfit(db, plan_free("white shirt"), 500, base=Filters(min_tier="A"))["looks"][0]
    assert [p["brand"] for p in look["picks"]] == ["MJ Bale"]


def test_brand_api(client):  # noqa: F811
    r = client.get("/api/brands").json()
    assert list(r["tiers"]) == ["S", "A", "B", "C", "D"]
    mj = r["brands"][0]
    assert (mj["name"], mj["tier"], mj["on_sale"], mj["moved"]) == ("M.J. Bale", "A", 3, False)
    moved = client.put("/api/brands/mjbale", json={"tier": "S"}).json()["brands"][0]
    assert (moved["tier"], moved["default"], moved["moved"]) == ("S", "A", True)
    assert client.get("/api/deals", params={"min_tier": "S"}).json()["total"] == 3
    assert client.get("/api/products/mjbale:coat").json()["brand_tier"] == "S"
    assert client.put("/api/brands/mjbale", json={"tier": "Z"}).status_code == 422
    assert client.put("/api/brands/nobody", json={"tier": "S"}).status_code == 404
