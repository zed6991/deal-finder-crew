# Plan: better picks

Make Deal Finder able to answer "what should I buy for this look?" from its own data. Price-drop alerts are out of scope: refreshing on a schedule stays ruled out by the spec.

## Phase 1: brand tier list

A Brands page ranks every brand S, A, B, C or D. The ranks are an editorial starting point, set in `brands.py`; moving a brand saves the person's own rank, which always wins. The rank replaces the shop's tier in the deal score, since a department store sells brands of every standard.

- [x] Every way a shop spells a brand ("Rodd & Gunn", "Rodd and Gunn") shares one rank (unit test)
- [x] `GET /api/brands` lists brands on sale by tier with counts; `PUT /api/brands/{key}` moves one, and an empty tier resets it (API test)
- [x] `GET /api/deals?min_tier=A` returns only S and A brands, and `brand=` only that brand (API test)
- [x] The score gives a brand's rank up to 15 points, and moving a brand changes its scores (unit test)
- [x] Outfits can be limited to top brands (unit test)
- [x] The Brands page works in the browser: browse a brand, move it, reset it (end-to-end test), and looks right in light, dark and on a phone (screenshots)

## Phase 2: fabric, colour and live prices from the product page

One reader, `details.py`, takes a product's page (or Shopify's `.js`) and returns colour, fabric, sizes, price and whether it is still sold. Opening an item checks it. A button in Stores fills in the best-ranked items that lack a colour or fabric, politely and within one request's time limit.

- [x] Each shop kind is parsed from a trimmed copy of a real page (unit tests)
- [x] Opening an item updates its price, history, stock, colour and fabric, at most once an hour, and a shop that fails to answer leaves it unchanged (API test)
- [x] A later sync keeps the colour and fabric already read (unit test)
- [x] Searching a colour finds a David Jones item after its details are read (unit test)

## Phase 3: honest suits and sizes

- [x] A suit listing whose pieces are sold separately shows the price of the whole suit (unit test with M.J. Bale's Caprera data)
- [x] An item with no sizes says "Sizes not stated", and one that is sold out says so (end-to-end test)

## Phase 4: wardrobe

Fewest pieces, most outfits: choose tops, trousers, layers and shoes that all go together within a budget, counting what the person already owns.

- [ ] The total never passes the budget, and every outfit shown is made of chosen or owned pieces (unit tests)
- [ ] Marking a piece as owned removes it from the shopping list and keeps it in outfits (unit test)
- [ ] The page works end to end without a paid call (end-to-end test)

## Phase 5: match a photo

Upload an outfit photo; one paid Claude call reads the pieces, and the free outfit builder finds them. Off without a key, capped per day, cached per photo, and shown as paid. The photo is sent to the model and never stored.

- [ ] A fake client's reading becomes one slot per piece, with its colour (unit test)
- [ ] The same photo twice makes one call; the daily cap stops further calls (unit tests)
- [ ] Without a key the page says how to turn it on (end-to-end test)
