import json

import pytest
import requests

from deal_finder import details
from deal_finder.deals import Filters, search
from deal_finder.normalize import from_listing, from_shopify
from deal_finder.stores import BY_KEY
from deal_finder.sync import normalise

from .conftest import raw


class Page:
    def __init__(self, text="", status=200):
        self.text, self.status_code = text, status

    def json(self):
        return json.loads(self.text)

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError(str(self.status_code))


def offer(price, was, stock="InStock"):
    return {"price": price, "priceSpecification": {"price": was}, "availability": f"https://schema.org/{stock}"}


def ld(data):
    crumbs = json.dumps({"@type": "BreadcrumbList"})
    return f'<script type="application/ld+json">{crumbs}</script><script type="application/ld+json">{json.dumps(data)}</script>'


# Trimmed from real product pages.
DAVID_JONES = ld(
    {
        "@type": "ProductGroup",
        "description": "A clean, classic look.Crafted from 100 percent cotton Oxford fabricCurved hem",
        "hasVariant": [
            {"name": "Oxford Shirt - white - S", "size": "s", "color": "white", "offers": offer("71.40", "119.00")},
            {
                "name": "Oxford Shirt - light blue - XS",
                "size": "xs",
                "color": "light blue",
                "offers": offer("99.00", "199.00", "OutOfStock"),
            },
            {
                "name": "Oxford Shirt - light blue - S",
                "size": "s",
                "color": "light blue",
                "offers": offer("119.40", "199.00"),
            },
        ],
    }
) + ('<span class="x_colorLabel medium">Colour</span><span class="x_color">light blue</span>')
ICONIC = ld(
    {
        "@type": "ProductGroup",
        "color": "Dark Brown",
        "description": "Buy it online",
        "hasVariant": [
            {"name": "Derby Shoes - Men's - size US 8", "size": "US 8", "offers": offer("203", "339", "OutOfStock")},
            {
                "name": "Derby Shoes - Men's - size US 9",
                "size": "US 9",
                "offers": offer("203", "339", "LimitedAvailability"),
            },
        ],
    }
)


@pytest.fixture
def shirt(db):
    load(db)
    return db.product("davidjones:1")


def load(db, price=130):
    item = {"id": "1", "brand": "Gant", "title": "Oxford Shirt", "url": "https://dj/1", "price": price, "was": 199}
    db.record("davidjones", [from_listing(BY_KEY["davidjones"], item)])


def test_david_jones_page_gives_the_colour_on_show(db, shirt):
    assert details.check(db, shirt, lambda url: Page(DAVID_JONES))
    row = db.product(shirt["id"])
    assert (row["colour"], row["composition"], row["fabric"]) == ("light blue", "100% cotton", "natural")
    assert (row["price"], row["prev_price"], row["low_price"], json.loads(row["sizes"])) == (119.4, 130, 119.4, ["S"])
    assert [h["price"] for h in db.history(shirt["id"])] == [130, 119.4]


def test_the_iconic_page_gives_fabric_and_only_sizes_in_stock(db):
    item = {"id": "A", "brand": "COS", "title": "Derby Shoes", "url": "https://ti/a", "price": 203, "was": 339}
    old = from_listing(BY_KEY["theiconic"], item)
    page = ICONIC + '<p>- Leather upper<br></p>{"composition_material":""}'
    new = details.read(old, lambda url: Page(page))
    assert (new.colour, new.composition, new.fabric, new.sizes) == ("Dark Brown", "Leather upper", "natural", ["9"])
    wool = ICONIC + '{"composition_material":"Main: 99% Wool + 1% Elastane"}'
    assert details.read(old, lambda url: Page(wool)).fabric == "stretch"


def test_every_share_of_a_fabric_counts():
    text = "Slim fit96% Virgin Wool, 4% polyamideDry clean"
    assert details._fabric("", text) == "96% Virgin Wool, 4% polyamide"
    assert details._fabric("", "Save 20% today") is None


def test_shopify_item_is_checked_in_cents(db, mjbale):
    db.record("mjbale", [from_shopify(mjbale, raw("coat", "Wool Coat", 300, 700, ptype="Outerwear"))])
    shop = raw("coat", "Wool Coat", 25000, 70000)
    shop |= {"type": "Outerwear", "description": "<p>100% Wool</p>", "images": ["//cdn/coat.jpg"]}
    shop["variants"] = [{**v, "price": 25000, "compare_at_price": 70000} for v in shop["variants"]]
    urls = []

    def get(url):
        urls.append(url)
        return Page(json.dumps(shop))

    assert details.check(db, db.product("mjbale:coat"), get)
    assert urls == ["https://www.mjbale.com/products/coat.js"]
    row = db.product("mjbale:coat")
    assert (row["price"], row["was_price"], row["composition"]) == (250, 700, "100% Wool")
    assert row["image"] == "https://cdn.shopify.com/coat.jpg"
    assert not details.check(db, row, get)  # within the hour
    assert len(urls) == 1


def test_an_item_no_longer_sold_leaves_the_deals(db, shirt):
    assert details.check(db, shirt, lambda url: Page(status=404))
    assert search(db, Filters())["total"] == 0


def test_a_shop_that_does_not_answer_changes_nothing(db, shirt):
    assert not details.check(db, shirt, lambda url: Page(status=503))
    assert not details.check(db, shirt, lambda url: Page("<html>a new design</html>"))
    assert db.product(shirt["id"]) == shirt


def test_filling_makes_colours_searchable_and_survives_a_refresh(db, shirt):
    assert search(db, Filters(q="light blue"))["total"] == 0
    assert details.fill(db, lambda url: Page(DAVID_JONES), pause=0) == {"read": 1, "left": 0}
    assert search(db, Filters(q="light blue", fabric="natural"))["total"] == 1
    load(db, price=99)  # a refresh, whose listing carries neither
    assert search(db, Filters(q="light blue", fabric="natural"))["items"][0]["price"] == 99
    assert details.missing(db) == []


def test_filling_gives_up_on_a_shop_that_keeps_failing(db):
    items = [
        {"id": str(i), "brand": "Gant", "title": "Oxford Shirt", "url": "https://dj/1", "price": 50, "was": 99}
        for i in range(9)
    ]
    db.record("davidjones", normalise(BY_KEY["davidjones"], items))
    calls = []
    assert details.fill(db, lambda url: calls.append(url) or Page(status=503), pause=0) == {"read": 0, "left": 9}
    assert len(calls) == 3


def suit_kit(trousers_in_stock=True):
    """M.J. Bale sells its Caprera Suit as a jacket and trousers."""
    kit = raw("caprera", "Caprera Suit", 1, ptype="Kit", tags=["comp:100% Wool"])
    kit["options"] = [{"name": "Color", "values": ["Black"]}, {"name": "Type", "values": ["Jackets", "Trousers"]}]
    kit["variants"] = [
        {"option1": "Black", "option2": "Jackets", "price": "349", "compare_at_price": "699", "available": True},
        {
            "option1": "Black",
            "option2": "Trousers",
            "price": "149",
            "compare_at_price": "349",
            "available": trousers_in_stock,
        },
    ]
    return kit


def test_a_suit_sold_in_pieces_costs_both(mjbale):
    suit = from_shopify(mjbale, suit_kit())
    assert (suit.category, suit.price, suit.was_price, suit.in_stock) == ("Suits", 498, 1048, True)
    assert not from_shopify(mjbale, suit_kit(trousers_in_stock=False)).in_stock


def test_check_and_fill_api(db, shirt):
    from fastapi.testclient import TestClient

    from deal_finder.web.app import create_app

    client = TestClient(create_app(db, page_get=lambda url: Page(DAVID_JONES)))
    assert client.get("/api/details").json() == {"read": 0, "total": 1}
    d = client.post("/api/check/davidjones:1").json()
    assert (d["price"], d["colour"], d["active"]) == (119.4, "light blue", True)
    assert d["checked_at"]
    assert client.get("/api/details").json() == {"read": 1, "total": 1}
    assert client.post("/api/details").json() == {"read": 0, "left": 0}
    assert client.post("/api/check/davidjones:9").status_code == 404
