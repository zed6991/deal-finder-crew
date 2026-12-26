import pytest
from fastapi.testclient import TestClient

from deal_finder import wardrobe
from deal_finder.normalize import from_shopify
from deal_finder.stores import BY_KEY
from deal_finder.web.app import create_app

from .conftest import raw


@pytest.fixture
def shop(db):
    rows = [
        raw("white-shirt", "Bowral Oxford Shirt", 60, 150, ptype="Shirts", colour="White"),
        raw("blue-shirt", "Hume Linen Shirt", 70, 150, ptype="Shirts", colour="Blue"),
        raw("knit", "Marley Merino Jumper", 80, 160, ptype="Knitwear", colour="Navy"),
        raw("chino", "Cuba Chino Pant", 60, 120, ptype="Pants", colour="Stone"),
        raw("trouser", "Kingston Wool Trouser", 90, 200, ptype="Pants", colour="Charcoal"),
        raw("loafer", "Perth Suede Loafer", 120, 300, ptype="Shoes", colour="Brown"),
        raw("blazer", "Fitzroy Wool Blazer", 200, 500, ptype="Blazer", colour="Navy"),
    ]
    db.record("mjbale", [p for r in rows if (p := from_shopify(BY_KEY["mjbale"], r))])
    return db


@pytest.mark.parametrize("budget", [100, 240, 400, 700, 5000])
def test_stays_in_budget_and_uses_only_its_own_pieces(shop, budget):
    r = wardrobe.build(shop, budget, 8)
    assert r["total"] == sum(d["price"] for d in r["buy"]) <= budget
    known = {d["id"] for d in [*r["buy"], *r["owned"]]}
    assert all(set(outfit) <= known for outfit in r["examples"])
    assert bool(r["outfits"]) == (budget >= 240)  # the cheapest shirt, chinos and loafers


def test_more_money_makes_more_outfits_from_no_more_pieces_than_asked(shop):
    small, large = wardrobe.build(shop, 5000, 4), wardrobe.build(shop, 5000, 7)
    assert (len(small["buy"]), small["outfits"]) == (4, 2)
    assert len(large["buy"]) == 7
    assert large["outfits"] == 12  # three tops, two trousers, one pair of shoes, with or without the blazer


def test_an_owned_piece_is_not_bought_and_stays_in_outfits(shop):
    before = wardrobe.build(shop, 5000, 7)
    assert "mjbale:loafer" in [d["id"] for d in before["buy"]]
    wardrobe.own_product(shop, shop.product("mjbale:loafer"))
    after = wardrobe.build(shop, 5000, 7)
    assert "mjbale:loafer" not in [d["id"] for d in after["buy"]]
    assert all("mjbale:loafer" in outfit for outfit in after["examples"])
    assert after["total"] == before["total"] - 120
    wardrobe.disown(shop, "mjbale:loafer")
    assert wardrobe.build(shop, 5000, 7)["total"] == before["total"]


def test_described_pieces_make_outfits_on_their_own(shop):
    for text in ("white oxford shirt", "navy chinos", "brown loafers"):
        wardrobe.own(shop, wardrobe.describe(text))
    r = wardrobe.build(shop, 1, 4)
    assert (r["buy"], r["outfits"], r["outfits_before"]) == ([], 1, 1)
    with pytest.raises(ValueError, match="navy chinos"):
        wardrobe.describe("a nice hat stand")


def test_pieces_that_clash_make_no_outfit():
    def piece(category, formality=3, patterned=False, loud=False):
        style = {"formality": formality, "patterned": patterned, "loud": loud}
        return {"id": f"{category}{formality}", "category": category, "style": style}

    shoes = piece("Shoes")
    assert len(list(wardrobe.outfits([piece("Shirts"), piece("Trousers"), shoes]))) == 1
    assert not list(wardrobe.outfits([piece("Shirts", patterned=True), piece("Trousers", patterned=True), shoes]))
    assert not list(wardrobe.outfits([piece("Shirts", loud=True), piece("Trousers", loud=True), shoes]))
    assert not list(wardrobe.outfits([piece("T-shirts", 1), piece("Trousers", 4), shoes]))


def test_wardrobe_api(shop):
    client = TestClient(create_app(shop))
    r = client.post("/api/wardrobe", json={"budget": 700, "pieces": 5, "my_sizes": False}).json()
    assert r["outfits"] > 0
    assert r["buy"][0]["saved"] is False
    assert [d["title"] for d in client.post("/api/wardrobe/owned", json={"text": "navy chinos"}).json()] == [
        "Navy chinos"
    ]
    assert len(client.put("/api/wardrobe/owned/mjbale:loafer").json()) == 2
    assert client.put("/api/wardrobe/owned/mjbale:nothing").status_code == 404
    assert client.post("/api/wardrobe/owned", json={"text": "umbrella"}).status_code == 400
    assert len(client.delete("/api/wardrobe/owned/mjbale:loafer").json()) == 1
