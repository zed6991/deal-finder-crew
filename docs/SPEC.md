# What Deal Finder does

Deal Finder reads the public catalogues of Australian menswear shops, keeps every price it sees, and ranks what is actually a good buy. `README.md` describes each page and the scoring in full.

## What it must do

- **Deals**: rank everything on sale by real value, with search, filters, and each item's price history.
- **Brands**: a tier list, S to D, of how well regarded each brand is. The person can move any brand, and their rank always wins.
- **Themes**: say who you want to dress like, such as a tech person or a finance professional, and Deals, Outfit and For You favour the brands and pieces those people wear, and say why.
- **For You**: complete looks from today's deals, chosen for the person's theme or style, sizes and budget.
- **Outfit**: up to three outfits from a description, a look or an occasion, each within budget.
- **Match a photo**: the pieces in an outfit photo, found in today's deals: the same kind of garment, in the closest colour. Paid; the photo is never stored.
- **Wardrobe**: the fewest pieces that make the most outfits within budget, counting what the person owns.
- **Insights**: the whole market at a glance.
- **Saved**: watch an item's price from the day it was saved.
- **Stores**: sizes, each shop's status, and what has been spent on paid features.

## Rules

- It costs nothing by default. Anything paid (Claude, OpenRouter, Serper) is optional, capped or cached, and shown to the person as paid.
- A shop's "was" price is a claim, not a fact. Shops that mark down most of their range count at half and carry a badge.
- Menswear only. Gift cards, socks, underwear, eyewear and shoe care are left out.
- Shops refresh only when the person asks, never on a schedule. Opening an item checks that one item. Reads are polite: one page at a time per shop, at most two a second, with waits and retries. A shop that refuses the hosted app is not asked again from there; the person's browser reads it once instead.
- One broken shop never stops the others. It shows in red in Stores.
- The hosted app is on the open internet, so every page is behind `APP_PASSWORD`.

- The kind of garment asked for is a rule. If no shop has a puffer vest, that piece is left empty; it is never filled with a denim jacket. Colour can be close. An empty piece says why: the options that hid it, or that no shop has one.
- A theme's brands are our reading of published guides, so the page always shows them. A theme we don't know says so and never falls back in silence.

## Not for now

- Accounts for more than one person
- Buying anything: items link to the shop
- Shops outside Australia, and womenswear
