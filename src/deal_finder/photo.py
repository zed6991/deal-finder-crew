"""Read an outfit photo into a shopping list, for the outfit builder to fill.

Optional and paid: one Claude call a photo, about two US cents. The reading is
kept, so the same photo is only paid for once, and photos are capped per day.
The photo goes to the model and is never stored.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import os
from datetime import date

from deal_finder import stylist
from deal_finder.db import DB
from deal_finder.normalize import CATEGORIES
from deal_finder.stylist import Plan

DAILY_CAP = int(os.environ.get("DEAL_FINDER_PHOTO_CAP", "10"))
MAX_BYTES = 3_000_000  # the page shrinks photos first; a hosted request holds 4.5 MB

SYSTEM = f"""You read outfit photos for a menswear shopper, so similar pieces can be found
in Australian shops. List each visible piece of clothing, up to 7, most
important first: its garment, naming the exact kind and how it is made (puffer
vest, denim jacket, chelsea boots, crew neck jumper), its category (one of: {", ".join(CATEGORIES)}), its colour as
one plain word such as navy, white, stone or brown, and 1 to 4 short keywords
likely to appear in product names (garment, fabric, cut). If the photo shows
several outfits, read the most prominent one. Name the look in two or three
words. Describe only the clothes, never the person. If there are no clothes,
return no pieces."""


def used_today(db: DB) -> int:
    return db.get(f"photo-count:{date.today()}", 0)


def _decode(image: str) -> bytes:
    try:
        data = base64.b64decode(image, validate=True)
    except (binascii.Error, ValueError):
        data = b""
    if not data.startswith(b"\xff\xd8\xff"):
        raise ValueError("That is not a JPEG photo.")
    if len(data) > MAX_BYTES:
        raise ValueError("That photo is too large.")
    return data


def read(db: DB, image: str) -> Plan:
    """The pieces in a base64 JPEG. ValueError says what is wrong, in words for the person.

    Fabric is never a rule here: a photo cannot ask for natural fibres, and few
    shops list a shoe's fabric, so a model's guess would hide nearly all of them.
    """
    return _read(db, image).model_copy(update={"fabric": "any"})


def _read(db: DB, image: str) -> Plan:
    data = _decode(image)
    key = "photo2:" + hashlib.sha256(stylist.ai_model().encode() + data).hexdigest()[:24]
    if hit := db.get(key):
        return Plan.model_validate(hit)
    if not stylist.ai_available():
        raise ValueError("Add ANTHROPIC_API_KEY or OPENROUTER_API_KEY to .env to turn on photos.")
    if used_today(db) >= DAILY_CAP:
        raise ValueError(f"Reached today's limit of {DAILY_CAP} photos.")
    db.put(f"photo-count:{date.today()}", used_today(db) + 1)  # counted first: a failed call can still cost
    plan = stylist.ask(
        [
            {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": image}},
            {"type": "text", "text": "Read this outfit."},
        ],
        SYSTEM,
    )
    if plan is None or not plan.slots:
        raise ValueError("No clothes could be read in that photo. Try a clearer one.")
    plan = plan.model_copy(update={"source": "ai", "slots": plan.slots[:7]})
    db.put(key, plan.model_dump())
    return plan
