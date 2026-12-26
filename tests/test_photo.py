import base64

import pytest
from fastapi.testclient import TestClient

from deal_finder import photo, stylist
from deal_finder.normalize import from_shopify
from deal_finder.stores import BY_KEY
from deal_finder.stylist import Plan, Slot
from deal_finder.web.app import create_app

from .conftest import raw
from .test_stylist import FakeClient, FakeOpenRouterClient

PLAN = Plan(
    look="Old money",
    slots=[
        Slot(category="Tailoring", keywords=["blazer"], colours=["navy"]),
        Slot(category="Shoes", keywords=["loafer"], colours=["brown"]),
    ],
)


def jpeg(text=b"one"):
    return base64.b64encode(b"\xff\xd8\xff" + text).decode()


@pytest.fixture
def claude(monkeypatch):
    """A fake Claude, never the real one."""
    import anthropic

    fake = FakeClient(PLAN)
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    monkeypatch.setattr(anthropic, "Anthropic", lambda: fake)
    return fake


def test_each_piece_becomes_a_slot_with_its_colour(db, claude):
    plan = photo.read(db, jpeg())
    assert [(s.category, s.colours) for s in plan.slots] == [("Tailoring", ["navy"]), ("Shoes", ["brown"])]
    assert plan.source == "ai"
    image = claude.calls[0]["messages"][0]["content"][0]
    assert image["source"] == {"type": "base64", "media_type": "image/jpeg", "data": jpeg()}
    assert claude.calls[0]["system"] == photo.SYSTEM


def test_openrouter_reads_photos_too(db, monkeypatch):
    import anthropic

    fake = FakeOpenRouterClient(PLAN.model_dump(exclude={"source"}))
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    monkeypatch.setattr(anthropic, "Anthropic", lambda **kw: fake)
    assert len(photo.read(db, jpeg()).slots) == 2
    assert fake.calls[0]["messages"][0]["content"][0]["type"] == "image"


def test_the_same_photo_is_paid_for_once_and_the_cap_holds(db, claude, monkeypatch):
    monkeypatch.setattr(photo, "DAILY_CAP", 2)
    for text in (b"one", b"one", b"two"):
        photo.read(db, jpeg(text))
    assert (len(claude.calls), photo.used_today(db)) == (2, 2)
    with pytest.raises(ValueError, match="limit of 2"):
        photo.read(db, jpeg(b"three"))
    assert photo.read(db, jpeg(b"one")).look == "Old money"  # already read, so still free
    assert len(claude.calls) == 2


def test_the_photo_is_never_stored(db, claude):
    photo.read(db, jpeg(b"a private photo"))
    assert not [r for r in db.query("SELECT value FROM kv") if jpeg(b"a private photo") in r["value"]]


def test_photo_api_fills_the_outfit_or_says_what_is_wrong(db, claude, monkeypatch):
    blazers = [raw(c, "Wool Blazer", 200, 500, ptype="Blazer", colour=c) for c in ("Navy", "Green")]
    db.record("mjbale", [p for r in blazers if (p := from_shopify(BY_KEY["mjbale"], r))])
    client = TestClient(create_app(db))

    def send(image):
        return client.post("/api/photo", json={"image": image, "budget": 600, "my_sizes": False})

    slots = send(jpeg()).json()["slots"]
    assert slots[0]["pick"]["colour"] == "Navy"
    assert client.get("/api/status").json()["photos"]["used_today"] == 1
    assert send(base64.b64encode(b"GIF89a").decode()).status_code == 400

    def broken(*_):
        raise RuntimeError("secret detail")

    monkeypatch.setattr(stylist, "ask", broken)
    failed = send(jpeg(b"new"))
    assert failed.status_code == 502
    assert "secret" not in failed.text
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    monkeypatch.delenv("ANTHROPIC_AUTH_TOKEN", raising=False)
    assert "to turn on photos" in send(jpeg(b"newer")).json()["detail"]


def test_a_fabric_guessed_from_a_photo_is_never_a_rule(db, claude):
    PLAN.fabric = "natural"
    try:
        assert photo.read(db, jpeg()).fabric == "any"
        assert photo.read(db, jpeg()).fabric == "any"  # and a reading kept from before
    finally:
        PLAN.fabric = "any"
