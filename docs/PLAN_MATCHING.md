# Plan: match the garment, then the colour

From a test of four outfit photos: a denim jacket stood in for a puffer, and a long black coat for a short grey jacket. The type of garment is now a rule. Colour can be close.

A photo can come from anywhere: a file, a paste or a drag.

## Phase 1: the right garment

`garments.py` reads what kind of garment a phrase means: its shape (vest, coat, Chelsea boot) and what it is made as (puffer, denim, fleece).

- [x] A puffer vest matches only puffer vests, never a puffer jacket, a waistcoat or a denim jacket (unit tests)
- [x] When no shop has one, the slot is empty and says so; it never fills with another kind (unit test)
- [x] The same colour ranks first, then the same family, then a near one, then unlisted, then the rest; the last two say so on the card (unit tests)
- [x] Every deal in the category is considered, not the best 400
- [x] A typed "black puffer vest" is one piece, and "tan chelsea boots" keeps "chelsea" (unit tests)
- [x] Presets and themes pick as before (existing tests pass)
- [x] The four test photos, with the same readings, give no wrong garment on the real catalogue

## Phase 2: the picture

- [x] A picture can be chosen, pasted or dropped on the Outfit page (end-to-end tests)
- [x] It shows above the outfit it was matched to, and is still never stored (end-to-end and unit tests)
- [x] Light, dark and phone checked by eye
- [x] `npm run check` passes

## Not in this plan

- Checking colours from product photos. Near colours are fine, and a model's other clothes would confuse it.
- Searching Pinterest or any other site from the app.
