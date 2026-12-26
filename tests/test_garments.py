import pytest

from deal_finder import garments
from deal_finder.deals import Filters
from deal_finder.normalize import from_shopify
from deal_finder.stores import BY_KEY
from deal_finder.stylist import Plan, Slot, build_outfit, plan_free

from .conftest import raw


def stock(db, *rows):
    """(name, shop type, colour) at $100, was $300."""
    made = [raw(f"p{n}", name, 100, 300, ptype=kind, colour=colour) for n, (name, kind, colour) in enumerate(rows)]
    db.record("mjbale", [p for r in made if (p := from_shopify(BY_KEY["mjbale"], r))])


def offered(db, plan, budget=500):
    slot = build_outfit(db, plan, budget, {}, Filters())["slots"][0]
    return [d["title"] for d in [slot["pick"], *slot["alternates"]] if d], slot


@pytest.mark.parametrize(
    ("asked", "name", "category", "same"),
    [
        ("puffer vest", "Epiq Down Vest", "Outerwear", True),
        ("puffer vest", "Heli Down Jacket", "Outerwear", False),
        ("puffer vest", "Detroit Denim Vest", "Outerwear", False),
        ("puffer vest", "Vesper Waistcoat", "Tailoring", False),
        ("puffer jacket", "Belmar Jacket", "Outerwear", False),
        ("denim jacket", "Pablo Twill Trucker Jacket", "Outerwear", True),
        ("corduroy trucker jacket", "Torella Denim Jacket", "Outerwear", False),
        ("corduroy trucker jacket", "Dawson Cord Trucker", "Outerwear", True),
        ("running shoes", "Logo Low Top Sneaker", "Shoes", False),
        ("wool jacket", "Culloden Coat", "Outerwear", False),
        ("chelsea boots", "Lorenzo Hiking Boot", "Shoes", False),
        ("boots", "Dakota Chelsea Boot", "Shoes", True),
        ("sweatshirt", "Academy Hoodie", "Sweats", False),
        ("knitted polo", "Fraser Polo Knit", "Knitwear", True),
        ("overshirt", "Warren Chore Coat", "Outerwear", True),
        ("jeans", "Jordy Wide Leg Jean", "Jeans", False),
        ("belt", "Silk Tie", "Accessories", False),
    ],
)
def test_the_kind_of_garment_is_a_rule(asked, name, category, same):
    kind, homes = garments.wanted(category, asked)
    assert kind.accepts(garments.kind_of(category, name)) is same
    assert not same or category in homes


def test_a_puffer_vest_filed_as_tailoring_is_still_a_puffer_vest():
    kind, homes = garments.wanted("Tailoring", "puffer vest")
    assert "Outerwear" in homes
    assert kind.accepts(garments.kind_of("Outerwear", "Epiq Down Vest"))
    assert not kind.accepts(garments.kind_of("Tailoring", "Vesper Waistcoat"))


def test_a_puffer_vest_never_fills_with_another_kind(db):
    stock(
        db,
        ("Belmar Denim Jacket", "Jackets & Coats", "Black"),
        ("Heli Down Puffer Jacket", "Outerwear", "Black"),
        ("Vesper Waistcoat", "Waistcoat", "Black"),
    )
    plan = Plan(look="x", source="ai", slots=[Slot(category="Outerwear", garment="puffer vest", colours=["black"])])
    titles, slot = offered(db, plan)
    assert (titles, slot["none"]) == ([], True)


def test_near_colours_do_and_the_card_says_when_one_does_not(db):
    names = [("Red", "Red"), ("Navy", "Navy"), ("Plain", ""), ("Charcoal", "Charcoal"), ("Black", "Black")]
    stock(db, *[(f"{name} Puffer Vest" if colour else "Epiq Puffer Vest", "Vests", colour) for name, colour in names])
    plan = plan_free("black puffer vest")
    titles, slot = offered(db, plan)
    assert titles[:2] == ["Black Puffer Vest", "Charcoal Puffer Vest"]
    notes = {d["title"]: d["theme_note"] for d in [slot["pick"], *slot["alternates"]]}
    assert notes["Charcoal Puffer Vest"] == ""
    assert notes["Red Puffer Vest"] == "Right style, but not black"


@pytest.mark.parametrize(
    ("name", "family"),
    [
        ("Black Grey", "black"),
        ("Light Grey", "grey"),
        ("Dark Grey", "charcoal"),
        ("Tan Dark", "brown"),
        ("Dark Khaki", "green"),
        ("Ink Black", "black"),
        ("BLK", "black"),
        ("Hike", None),
    ],
)
def test_the_first_colour_named_is_the_main_one(name, family):
    assert garments.shade(name) == family


def test_unlisted_colours_rank_after_near_ones():
    def points(colour):
        return garments.colour_points(["tan"], {"colour": colour, "title": "Boot"})

    assert points("Tan") > points("Stone") > points("Brown") > points(None) > points("Green")


@pytest.mark.parametrize(
    ("brief", "wanted"),
    [
        ("black puffer vest", [("Outerwear", "puffer vest", ["black"])]),
        ("tan chelsea boots", [("Shoes", "chelsea boot", ["tan"])]),
        ("a white t-shirt and navy overshirt", [("T-shirts", "t-shirt", ["white"]), ("Shirts", "overshirt", ["navy"])]),
        ("short sleeve linen shirt", [("Shirts", "short sleeve linen shirt", [])]),
        ("blazer chinos loafers", [("Tailoring", "blazer", []), ("Trousers", "chino", []), ("Shoes", "loafer", [])]),
        ("grey knit polo", [("Polos", "knit polo", ["grey"])]),
    ],
)
def test_each_named_garment_is_read_once_and_whole(brief, wanted):
    assert [(s.category, s.garment, s.colours) for s in plan_free(brief).slots] == wanted


def test_a_garment_no_rule_knows_is_never_filled_with_another(db):
    stock(db, ("Maverick Leather Belt", "Belts", "Brown"), ("Watchman Leather Wallet", "Wallets", "Brown"))
    plan = Plan(look="x", source="ai", slots=[Slot(category="Accessories", garment="leather strap watch")])
    titles, slot = offered(db, plan)
    assert (titles, slot["none"], slot["held_back"]["count"]) == ([], True, 0)
    assert garments.same_garment("Accessories", "watches", {"category": "Accessories", "title": "Field Watch"})


def test_an_empty_slot_says_which_option_hid_everything(db):
    stock(db, ("Baxter Leather Loafer", "Shoes", "Black"))
    plan = Plan(look="x", source="ai", slots=[Slot(category="Shoes", garment="leather loafers")])

    def held(**options):
        return build_outfit(db, plan, 900, {"shoes": "99"}, Filters(**options))["slots"][0]["held_back"]

    assert held() is None
    assert held(fabric="natural", premium_only=True) == {"count": 1, "options": ["Fabric"]}
    assert held(fabric="natural", my_sizes=True) == {"count": 1, "options": ["Fabric", "In my sizes"]}
