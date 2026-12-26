from dataclasses import replace
from datetime import datetime, timedelta, timezone

import pytest

from deal_finder.deals import Filters, colours_of, family, mix_stores, sale_shares, score_row, search, size_matches
from deal_finder.normalize import from_shopify
from deal_finder.stores import BY_KEY

from .conftest import raw


def at(days_ago):
    return (datetime.now(timezone.utc) - timedelta(days=days_ago)).isoformat(timespec="seconds")


def load(db, store, raws, when=None):
    s = BY_KEY[store]
    return db.record(store, [from_shopify(s, r) for r in raws], at=when)


def test_record_tracks_price_changes(db):
    load(db, "mjbale", [raw("coat", "Wool Coat", 500, ptype="Outerwear")], at(10))
    result = load(db, "mjbale", [raw("coat", "Wool Coat", 350, 500, ptype="Outerwear")], at(2))
    assert result["changed"] == 1
    row = db.product("mjbale:coat")
    assert (row["price"], row["prev_price"], row["low_price"], row["high_price"]) == (350, 500, 350, 500)
    assert [h["price"] for h in db.history("mjbale:coat")] == [500, 350]

    d = score_row(row, {})
    assert d["drop_pct"] == 30
    assert d["discount_pct"] == 30
    assert "Just dropped" in d["badges"]
    assert "Lowest price seen" in d["badges"]


def test_products_that_vanish_are_marked_inactive(db):
    load(db, "mjbale", [raw("a", "Oxford Shirt", 99), raw("b", "Linen Shirt", 99)])
    assert load(db, "mjbale", [raw("a", "Oxford Shirt", 99)])["removed"] == 1
    assert db.product("mjbale:b")["active"] == 0
    assert search(db, Filters())["total"] == 1


def test_storewide_sales_count_for_half(db):
    row = {
        "id": "x",
        "store": "gazman",
        "brand": "Gazman",
        "title": "Shirt",
        "url": "u",
        "image": None,
        "category": "Shirts",
        "colour": None,
        "composition": "100% cotton",
        "fabric": "natural",
        "sizes": "[]",
        "price": 50.0,
        "was_price": 100.0,
        "in_stock": 1,
    }
    honest = score_row(row, {"gazman": 0.3})
    inflated = score_row(row, {"gazman": 0.9})
    assert inflated["score"] < honest["score"]
    assert "Store-wide sale" in inflated["badges"]


def test_score_prefers_real_savings(db):
    load(
        db,
        "mjbale",
        [
            raw("sq", "Pocket Square", 20, 50, ptype="Accessories", tags=["comp:100% Silk"]),
            raw("coat", "Wool Coat", 300, 750, ptype="Outerwear", tags=["comp:100% Wool"]),
        ],
    )
    items = search(db, Filters())["items"]
    assert items[0]["title"] == "Wool Coat"


def test_search_filters(db):
    load(
        db,
        "mjbale",
        [
            raw("navy-knit", "Navy Merino Crew", 99, 199, ptype="Knitwear", tags=["comp:100% Merino"]),
            raw("grey-knit", "Grey Crew", 99, 110, ptype="Knitwear", tags=["comp:80% Wool 20% Nylon"]),
            raw("chino", "Stone Chino", 89, 149, ptype="Trousers", sizes=("30", "34")),
            raw("gone", "Sold Out Crew", 50, 100, ptype="Knitwear", available=False),
        ],
    )
    titles = lambda f, sizes=None: [d["title"] for d in search(db, f, sizes)["items"]]  # noqa: E731
    assert set(titles(Filters(categories=["Knitwear"]))) == {"Navy Merino Crew", "Grey Crew"}
    assert titles(Filters(min_discount=30, categories=["Knitwear"])) == ["Navy Merino Crew"]
    assert titles(Filters(fabric="natural", categories=["Knitwear"])) == ["Navy Merino Crew"]
    assert titles(Filters(q="navy merino")) == ["Navy Merino Crew"]
    assert titles(Filters(categories=["Trousers"], my_sizes=True), {"bottoms": "32"}) == []
    assert titles(Filters(categories=["Trousers"], my_sizes=True), {"bottoms": "32, 34"}) == ["Stone Chino"]
    assert "Sold Out Crew" not in titles(Filters())
    assert set(titles(Filters(min_price=90))) == {"Navy Merino Crew", "Grey Crew"}
    assert titles(Filters(min_price=90, max_price=95)) == []
    assert titles(Filters(max_price=90)) == ["Stone Chino"]


def test_counts_show_what_each_option_would_give(db):
    load(
        db,
        "mjbale",
        [raw("navy", "Navy Crew", 99, ptype="Knitwear"), raw("grey", "Grey Crew", 60, ptype="Knitwear", colour="Grey")],
    )
    load(db, "industrie", [raw("chino", "Navy Chino", 89, ptype="Trousers")])
    counts = lambda **f: search(db, Filters(group_colours=True, **f))["counts"]  # noqa: E731

    assert counts()["category"] == {"Knitwear": 2, "Trousers": 1}
    assert counts()["store"] == {"mjbale": 2, "industrie": 1}
    # Picking an option keeps its neighbours' counts, and narrows the other groups.
    picked = counts(colours=["navy"])
    assert picked["colour"] == {"navy": 2, "grey": 1}
    assert picked["store"] == {"mjbale": 1, "industrie": 1}
    # Counts follow every other filter, and are what picking the option gives.
    assert counts(max_price=70)["category"] == {"Knitwear": 1}
    both = Filters(group_colours=True, colours=["navy"], stores=["mjbale"])
    assert search(db, both)["total"] == picked["store"]["mjbale"]


@pytest.mark.parametrize(
    ("colour", "title", "families"),
    [
        ("Navy Blue", "Crew", {"navy"}),
        ("Charcoal", "Black Tie Suit", {"grey"}),
        (None, "Olive Field Jacket", {"green"}),
        (None, "Striped Shirt", set()),
        ("White/Navy", "Tee", {"white", "navy"}),
        ("Tangerine", "Tee", set()),
    ],
)
def test_colours_of(colour, title, families):
    assert colours_of({"colour": colour, "title": title}) == families


@pytest.mark.parametrize(
    ("wanted", "available", "ok"),
    [
        ("M", ["S", "M", "L"], True),
        ("m", ["S", "M"], True),
        ("XL", ["S", "M"], False),
        ("32", ["30", "32R"], True),
        ("40, 100", ["96", "100"], True),
        ("9", ["UK 9", "UK 10"], True),
        ("9", ["39", "40"], False),
        ("M", [], True),
    ],
)
def test_size_matches(wanted, available, ok):
    assert size_matches(wanted, available) is ok


def test_mix_stores_interleaves_but_keeps_order_within_a_store():
    items = [{"store": "a", "score": 90 - i} for i in range(5)] + [{"store": "b", "score": 80}]
    mixed = mix_stores(items)
    assert [d["store"] for d in mixed[:4]].count("b") == 1
    assert [d["score"] for d in mixed if d["store"] == "a"] == [90, 89, 88, 87, 86]


def test_colours_of_one_item_share_a_card(db):
    load(
        db,
        "mjbale",
        [
            raw("overshirt-blk", "Afield Overshirt", 45, 120, ptype="Shirts", colour="Washed Black"),
            raw("overshirt-wht", "Afield Overshirt", 45, 120, ptype="Shirts", colour="Winter White"),
            raw("derby-blk", "Derby Shoe Black", 99, 200, ptype="Shoes", colour="Black"),
            raw("derby-tan", "Derby Shoe Tan", 120, 200, ptype="Shoes", colour="Tan"),
            raw("tee", "Pocket Tee", 20, 40, ptype="T-shirts"),
        ],
    )
    grouped = search(db, Filters(group_colours=True))
    assert grouped["total"] == 3
    by_title = {d["title"]: d for d in grouped["items"]}
    shirt = by_title["Afield Overshirt"]
    assert {c["colour"] for c in shirt["colours"]} == {"Washed Black", "Winter White"}
    assert shirt["colours"][0]["id"] == shirt["id"]  # the card's own colour comes first
    # The better deal leads; the other colour rides along.
    assert by_title["Derby Shoe Black"]["colours"][1]["colour"] == "Tan"
    assert len(by_title["Pocket Tee"]["colours"]) == 1
    # Outfits and the command line still see every colour.
    assert search(db, Filters())["total"] == 5


def test_family_ignores_a_trailing_colour():
    assert family({"store": "calibre", "title": "Event Derby Shoes Black", "colour": "Black"}) == family(
        {"store": "calibre", "title": "Event Derby Shoes  Tan", "colour": "tan"}
    )
    assert family({"store": "a", "title": "Navy Blazer", "colour": "Navy"}) != family(
        {"store": "b", "title": "Navy Blazer", "colour": "Navy"}
    )


def test_shops_read_from_sale_pages_are_not_called_storewide(db):
    def item(key):
        return replace(from_shopify(BY_KEY["mjbale"], raw("a", "Wool Suit", 100, 500)), id=f"{key}:a", store=key)

    for key in ("davidjones", "gazman"):
        db.record(key, [item(key)])
    shares = sale_shares(db)
    listing, shopify = (score_row(db.product(f"{key}:a"), shares) for key in ("davidjones", "gazman"))
    assert "Store-wide sale" not in listing["badges"]
    assert "Store-wide sale" in shopify["badges"]
    assert listing["score"] > shopify["score"]
