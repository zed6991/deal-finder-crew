import pytest
from fastapi.testclient import TestClient

from deal_finder import foryou
from deal_finder.normalize import from_shopify
from deal_finder.stores import BY_KEY
from deal_finder.sync import Syncer
from deal_finder.web.app import create_app

from .conftest import raw

CATALOGUE = [
    raw("oxford-white", "Oxford Shirt", 60, 150, ptype="Shirts", colour="White"),
    raw("oxford-pink", "Oxford Shirt Pink", 55, 150, ptype="Shirts", colour="Pink"),
    raw("linen-shirt", "Linen Shirt", 70, 160, ptype="Shirts", colour="Sky"),
    raw("chino", "Stone Chino", 80, 160, ptype="Trousers", colour="Stone"),
    raw("pleat", "Pleated Wool Trouser", 120, 260, ptype="Trousers", colour="Navy", tags=["comp:100% Wool"]),
    raw("merino", "Merino Crew Knit", 90, 200, ptype="Knitwear", colour="Navy", tags=["comp:100% Merino"]),
    raw("cashmere", "Cashmere Cable Knit", 180, 400, ptype="Knitwear", colour="Camel"),
    raw("loafer", "Suede Loafer", 150, 350, ptype="Shoes", colour="Brown"),
    raw("derby", "Leather Derby", 170, 380, ptype="Shoes", colour="Black"),
    raw("blazer", "Linen Blazer", 250, 600, ptype="Tailoring", colour="Navy"),
    raw("belt", "Leather Belt", 40, 90, ptype="Accessories", colour="Brown"),
]


@pytest.fixture
def client(db, monkeypatch):
    monkeypatch.delenv("APP_PASSWORD", raising=False)
    db.record("mjbale", [p for p in (from_shopify(BY_KEY["mjbale"], r) for r in CATALOGUE) if p])
    return TestClient(create_app(db, Syncer(db, fetch=lambda store: [])))


def titles(look):
    return [s["pick"]["title"] for s in look["slots"] if s["pick"]]


def test_no_profile_yet(client):
    assert client.get("/api/foryou/profile").json() == {"profile": None, "disliked": 0}
    assert client.get("/api/foryou").json() == {"profile": None, "looks": []}


def test_profile_is_cleaned_and_needs_a_look_or_occasion(client):
    r = client.put(
        "/api/foryou/profile",
        json={
            "aesthetics": ["old_money", "goth", "old_money"],
            "occasions": ["office", "rave"],
            "colours": ["navy", "plaid"],
            "avoid": ["pink"],
            "budget": 700,
            "skip_shops": ["nope", "gazman"],
        },
    )
    p = r.json()["profile"]
    assert p == {
        "aesthetics": ["old_money"],
        "occasions": ["office"],
        "colours": ["navy"],
        "avoid": ["pink"],
        "budget": 700,
        "skip_shops": ["gazman"],
    }
    assert client.put("/api/foryou/profile", json={"budget": 500}).status_code == 422
    assert client.put("/api/foryou/profile", json={"aesthetics": ["old_money"], "budget": 50}).status_code == 422


def test_looks_follow_the_profile(client):
    client.put(
        "/api/foryou/profile",
        json={"aesthetics": ["old_money"], "occasions": ["office", "date_night"], "avoid": ["pink"], "budget": 600},
    )
    r = client.get("/api/foryou").json()
    assert [look["key"] for look in r["looks"]] == ["old_money:office", "old_money:date_night"]
    for look in r["looks"]:
        assert look["total"] <= 600
        assert titles(look)
        assert "Oxford Shirt Pink" not in titles(look)  # a colour you never wear
        assert look["title"].startswith("Old money · ")
        assert "under your $600" in look["why"]
        alt_families = [
            a["title"].split()[0] for s in look["slots"] for a in s["alternates"] if s["category"] == "Shirts"
        ]
        assert len(alt_families) == len(set(alt_families))  # no piece twice in other colours
        assert look["saved_look"] is False


def test_not_for_me_hides_a_piece_and_its_colours(client):
    client.put("/api/foryou/profile", json={"occasions": ["office"], "budget": 600})
    shirt = next(s for s in client.get("/api/foryou").json()["looks"][0]["slots"] if s["category"] == "Shirts")
    assert shirt["pick"]["title"].startswith("Oxford Shirt")
    assert client.post(f"/api/foryou/dislike/{shirt['pick']['id']}").status_code == 204
    after = client.get("/api/foryou").json()["looks"][0]
    assert not any(t.startswith("Oxford Shirt") for t in titles(after))
    assert client.get("/api/foryou/profile").json()["disliked"] == 1
    client.delete("/api/foryou/dislikes")
    assert client.get("/api/foryou/profile").json()["disliked"] == 0


def test_save_a_look(client):
    client.put("/api/foryou/profile", json={"aesthetics": ["old_money"], "budget": 600})
    look = client.get("/api/foryou").json()["looks"][0]
    ids = [s["pick"]["id"] for s in look["slots"] if s["pick"]]
    saved = client.post("/api/foryou/saved", json={"title": look["title"], "why": look["why"], "ids": ids}).json()
    assert len(saved) == 1
    listed = client.get("/api/foryou/saved").json()[0]
    assert listed["total"] == look["total"]
    assert listed["gone"] == 0
    assert len(listed["pieces"]) == len(ids)
    assert client.get("/api/foryou").json()["looks"][0]["saved_look"] is True
    # Saving the same pieces again does not duplicate it.
    client.post("/api/foryou/saved", json={"title": "Again", "ids": list(reversed(ids))})
    assert len(client.get("/api/foryou/saved").json()) == 1
    client.delete(f"/api/foryou/saved/{listed['id']}")
    assert client.get("/api/foryou/saved").json() == []
    assert client.post("/api/foryou/saved", json={"ids": ["mjbale:nope"]}).status_code == 404


def test_style_samples(client):
    r = client.get("/api/foryou/samples").json()
    assert set(r) == set(foryou.AESTHETICS)
    assert all(len(v) <= 3 for v in r.values())


def test_pairs_cover_different_looks_and_occasions_first():
    p = foryou.Profile(aesthetics=["old_money", "minimalist"], occasions=["office", "weekend", "date_night"])
    got = foryou.pairs(p)
    assert len(got) == 6
    assert len(set(got)) == 6
    assert {got[0][0], got[1][0]} == {"old_money", "minimalist"}
    assert got[0][1] != got[1][1]
    assert foryou.pairs(foryou.Profile(occasions=["weekend"])) == [(None, "weekend")]
