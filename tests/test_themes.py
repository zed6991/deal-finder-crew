import pytest
from fastapi.testclient import TestClient

from deal_finder import foryou, stylist, themes
from deal_finder.brands import DEFAULTS
from deal_finder.deals import Filters, search
from deal_finder.normalize import from_shopify
from deal_finder.stores import BY_KEY
from deal_finder.stylist import Plan, Slot, build_outfit, plan_for, plan_free
from deal_finder.sync import Syncer
from deal_finder.web.app import create_app

from .conftest import raw


@pytest.mark.parametrize(
    ("brief", "theme"),
    [
        ("dress like a tech person", "tech"),
        ("software engineer", "tech"),
        ("Tech worker, casual", "tech"),
        ("finance bro", "finance"),
        ("finance professional", "finance"),
        ("Wall Street banker", "finance"),
        ("uni student", "uni"),
        ("starting at university", "uni"),
        ("architect", "creative"),
        ("gorpcore", "outdoors"),
        ("old money", "old_money"),
        ("tech fleece", None),
        ("university stripe shirt", None),
        ("property developer", None),
        ("outdoor wedding", None),
        ("designer shoes", None),
        ("business shirt", None),
    ],
)
def test_briefs_name_their_theme(brief, theme):
    assert plan_free(brief).theme == theme


def test_a_theme_is_not_misread_as_something_else():
    plan = plan_free("tech worker")  # "work" is not the office
    assert (plan.look, plan.occasion) == ("Tech", None)
    assert plan_free("wall street").aesthetic is None  # nor "street" streetwear
    plan = plan_free("tech person, date night")
    assert (plan.look, plan.occasion) == ("Tech · Date night", "date_night")


def test_an_unknown_brief_says_so():
    assert not plan_free("Melbourne barista").understood
    assert all(plan_free(b).understood for b in ("office", "navy and stone", "white shirt", "minimalist", "tech", ""))


def test_every_theme_brand_is_ranked():
    for t in themes.THEMES.values():
        assert not set(t.core) & set(t.related)
        assert [b for b in (*t.core, *t.related) if b not in DEFAULTS] == []


SHOPS = {
    "arcteryx": [
        raw("beta", "Beta Shell Jacket Men's", 300, 600, ptype="Shell Jackets-Men"),
        raw("gamma", "Gamma Pant Men's", 120, 240, ptype="Pants-Men"),
    ],
    "patagonia": [
        raw("vest", "Men's Better Sweater Fleece Vest", 100, 200, ptype="Vests"),
        raw("tee", "Men's Capilene Tee", 40, 80, ptype="Tops - S/S,T-Shirts"),
        raw("flannel", "Men's Fjord Shirt", 60, 120, ptype="Shirts"),
    ],
    "allbirds": [raw("tree", "Men's Tree Runner", 80, 160, ptype="Shoe")],
    "mjbale": [
        raw("rain", "Harbour Shell Jacket", 300, 600, ptype="Outerwear"),
        raw("business", "Kobo Business Shirt", 60, 120, ptype="Shirts", colour="White"),
        raw("wool", "Caprera Wool Trouser", 120, 240, ptype="Trousers"),
        raw("blazer", "Beldon Navy Blazer", 200, 400, ptype="Blazers"),
        raw("cable", "Cable Merino Knit", 90, 180, ptype="Knitwear"),
        raw("loafer", "Penny Loafer", 120, 240, ptype="Shoes", colour="Brown"),
    ],
    "universalstore": [
        raw("hoodie", "Mens Boxy Hoodie", 40, 80, ptype="Hoodies", vendor="Common Need"),
        raw("logo", "Mens Boxy Graphic Tee", 25, 50, ptype="T-Shirts", vendor="Neovision"),
        raw("jean", "Mens Baggy Jean", 60, 120, ptype="Jeans", vendor="Rolla's"),
        raw("samba", "Mens Samba Sneaker", 80, 160, ptype="Shoes", vendor="adidas"),
    ],
    "carhartt": [
        raw("chore", "Michigan Chore Coat", 150, 300, ptype="Jackets", tags=["Mens"], colour="Black"),
        raw("wide", "Mens Wide Panel Pant", 90, 180, ptype="Pants", colour="Black"),
        raw("womens", "W' Ramsey Shirt", 50, 100, ptype="Shirts", tags=["Mens"]),
    ],
}


@pytest.fixture
def shops(db):
    for store, rows in SHOPS.items():
        db.record(store, [p for p in (from_shopify(BY_KEY[store], r) for r in rows) if p])
    return db


@pytest.fixture
def client(shops):
    return TestClient(create_app(shops, Syncer(shops, fetch=lambda store: [])))


def titles(picks):
    return [p["title"] for p in picks if p]


def test_each_theme_builds_a_different_outfit_within_budget(shops):
    seen = set()
    for key in themes.THEMES:
        look = build_outfit(shops, plan_free("", key), 900, {}, Filters())["looks"][0]
        assert 0 < look["total"] <= 900
        seen.add(tuple(titles(look["picks"])))
    assert len(seen) == len(themes.THEMES)


def test_a_core_brand_beats_an_equal_deal(shops):
    slot = [Slot(category="Outerwear", keywords=["shell"])]
    plain = {d["title"]: d for d in search(shops, Filters(categories=["Outerwear"]))["items"]}
    # Even up everything but the theme.
    even = [
        {**plain[t], "score": 60, "brand": b}
        for t, b in (("Harbour Shell Jacket", "Gazman"), ("Beta Shell Jacket Men's", "Arc'teryx"))
    ]
    ranked = stylist.rank_for(slot[0], even, strict=False, plan=Plan(look="Tech", slots=slot, theme="tech"))
    assert [d["brand"] for d in ranked] == ["Arc'teryx", "Gazman"]
    assert ranked[0]["fit"] - ranked[1]["fit"] == themes.CORE


def test_a_named_garment_still_wins(shops):
    plan = plan_free("tech person, navy jacket")
    assert (plan.theme, plan.source) == ("tech", "keywords")
    pick = build_outfit(shops, plan, 900, {}, Filters())["slots"][0]["pick"]
    assert pick["title"] == "Beta Shell Jacket Men's"
    assert pick["theme_note"] == "Arc'teryx is a tech staple"


def test_a_brand_counts_only_for_what_the_theme_wears_it_for():
    assert themes.level("finance", "Patagonia", "Outerwear", "Better Sweater Vest") == "core"
    assert themes.level("finance", "Patagonia", "Shirts", "Fjord Loft Shirt") != "core"
    assert themes.level("finance", "Patagonia", "Outerwear", "Jackson Glacier Parka") == ""
    assert themes.level("tech", "Arc'teryx", "Shoes", "Thermoball Mule") == ""


def test_deals_can_be_kept_to_a_theme(client):
    r = client.get("/api/deals", params={"theme": "tech"}).json()
    found = titles(r["items"])
    assert "Beta Shell Jacket Men's" in found
    assert not {"Penny Loafer", "Kobo Business Shirt", "Mens Boxy Graphic Tee"} & set(found)
    assert r["items"][0]["theme_note"].endswith("is a tech staple")
    assert r["counts"]["theme"]["tech"] == r["total"]
    assert r["counts"]["theme"]["uni"] > 0  # the other themes keep their own counts
    assert client.get("/api/deals").json()["counts"]["theme"]["tech"] == r["total"]
    assert client.get("/api/deals", params={"theme": "goth"}).status_code == 422


def test_womens_marked_only_in_the_name_are_left_out(client):
    assert client.get("/api/deals", params={"q": "ramsey"}).json()["total"] == 0


def test_an_outfit_from_a_theme_alone(client):
    r = client.post("/api/outfit", json={"theme": "tech", "budget": 900}).json()
    assert (r["plan"]["look"], r["plan"]["theme"]) == ("Tech", "tech")
    assert any(p and p["theme_note"] for p in r["looks"][0]["picks"])
    assert client.get("/api/status").json()["themes"]["tech"]["core"][0] == "Arc'teryx"


def test_for_you_takes_themes_and_keeps_old_profiles(client, shops):
    shops.put(foryou.PROFILE_KEY, {"aesthetics": ["old_money"], "occasions": [], "budget": 900})  # saved before themes
    assert client.get("/api/foryou").json()["looks"][0]["title"] == "Old money"
    client.put("/api/foryou/profile", json={"aesthetics": ["tech", "goth"], "budget": 900})
    r = client.get("/api/foryou").json()
    assert r["profile"]["aesthetics"] == ["tech"]
    assert r["looks"][0]["title"] == "Tech"


def test_brands_a_model_names_lift_an_unknown_theme(shops, monkeypatch):
    calls = []
    slots = [Slot(category="Outerwear", keywords=["jacket"])]

    def ask(brief, *_):
        calls.append(brief)
        return Plan(look="Barista", slots=slots, brands=["MJ Bale"])

    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    monkeypatch.setattr(stylist, "ask", ask)
    plan = plan_for("Melbourne barista", shops, use_ai=True)
    assert plan.understood
    pick = build_outfit(shops, plan, 900, {}, Filters())["slots"][0]["pick"]
    assert pick["brand"] == "M.J. Bale"
    assert pick["theme_note"] == "M.J. Bale suits this look"
    plan_for("Melbourne barista", shops, use_ai=True)
    assert len(calls) == 1


def test_the_model_is_not_asked_for_what_we_set():
    assert {"theme", "understood"}.isdisjoint(Plan.model_json_schema()["properties"])
    assert "brands" in Plan.model_json_schema()["properties"]
