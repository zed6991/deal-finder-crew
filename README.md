# Deal Finder

Find genuine markdowns on mid-to-premium menswear from Australian shops.

Deal Finder reads the full public catalogues of 13 shops for free, keeps every
price it sees, and ranks what is actually a good buy. Tell it the look you like
(old money, minimalist, coastal…), what it's for (office, date night, a
wedding…) and your budget, and it builds outfits that go together from pieces
on sale across shops, in your sizes. There are no AI agents and no costs
unless you turn them on.

![Deals on desktop](docs/deals.jpg)

<p>
<img src="docs/phone-deals.jpg" width="260" alt="Deals on a phone">
<img src="docs/phone-product.jpg" width="260" alt="A product with its price history">
</p>

## Shops

| Free: full catalogue, every price change | Tier |
|---|---|
| M.J. Bale, P. Johnson, Harrolds, Aquila, Venroy, Bassike, Calibre | Premium |
| Peter Jackson, Academy Brand, Jac+Jack, Oxford, Gazman | Mid |

These shops run on Shopify, which publishes each catalogue with sale and full
prices. Deal Finder keeps only menswear, and skips gift cards, socks,
underwear, eyewear and shoe care.

THE ICONIC and David Jones have no such feed, so Deal Finder reads their men's
sale listings instead (`src/deal_finder/scrape.py`): every shoe on sale at
both, plus part of their clothing sales, best sellers first (about 2,600 items
from THE ICONIC and 3,500 from David Jones, about a minute and a half at most). Listings show
no colour or fabric, and David Jones shows only some sizes. **Stores → Read
Details** opens each item's own page to fill those in, best deals first. A shop redesign can break this; the Stores page then shows
that shop in red.

Country Road blocks catalogue reads. You can search it on request through Serper (optional, about A$0.002 a search, capped per
day, cached for a day). Only the current price is known for those, so they
appear beside the scored deals rather than among them.

To add a Shopify shop, add one line to `src/deal_finder/stores.py`.

## What counts as a good deal

Each item gets a score out of 100:

| Part | Points |
|---|---|
| Markdown: the shop's "was" discount, or a drop we saw ourselves in the last 14 days; full marks at 60% off | 45 |
| Dollars saved; full marks at $200 | 10 |
| Lowest price we have recorded (after 3 days of tracking) | 15 |
| Fabric: natural 15, natural with a little stretch 9, unknown 5, synthetic 0 | 15 |
| Brand: its rank in the tier list, S 15, A 12, B 9, C 5, D 2, unranked 7 | 15 |

Gazman and Oxford mark most of their range down all the time, so their "was"
discounts count at half and carry a **Store-wide sale** badge. You can hide
them in Filters. THE ICONIC and David Jones count in full: only their sale
pages are read, so how much of the shop is on sale isn't known. **Just dropped** means the price fell since an earlier check.

## Find your style

Every item is labelled with the **looks** it suits, the **occasions** it suits,
how formal it is (1 to 5) and whether it's patterned:

| Looks | Occasions |
|---|---|
| Old money, Smart casual, Tailored, Minimalist, Coastal, Rugged, Streetwear | Office, Date night, Wedding, Weekend, Holiday |

* **Free rules** label everything: the category and words in the name
  ("cashmere", "loafer", "hoodie"), colour, fabric and shop. A linen camp
  collar shirt is coastal, a logo hoodie is streetwear and never office wear.
* **Optional model labels.** With `OPENROUTER_API_KEY` set, each new product is
  also labelled once by Claude Haiku as shops update, about US$0.0001 a
  product (roughly US$0.10 per 3,000 items), capped at 3,000 a day
  (`DEAL_FINDER_LABEL_CAP`). Labels are stored with the product, so a refresh
  only pays for new items. Unlabelled items keep their rule labels.

**Themes** go further: say who you want to dress like, and the app knows the
brands as well as the pieces.

| Theme | Known for |
|---|---|
| Tech | Arc'teryx, Patagonia, lululemon, The North Face |
| Finance | Patagonia vests, Charles Tyrwhitt, BOSS, R.M. Williams |
| Old money | Polo Ralph Lauren, Barbour, Brooks Brothers |
| Uni student | adidas, New Balance, Nike, Converse, Carhartt WIP, Levi's |
| Creative | COS, Carhartt WIP |
| Outdoors | Arc'teryx, Salomon, The North Face, HOKA, Nike ACG |

A theme's core brands add 45 points when pieces are ranked and its related
brands 25; the deal score shown does not change. Pick one in Deals (**Dress
like**), Outfit or For You, or type it: "software engineer", "finance bro". The
brands come from style guides and our own judgement; `docs/PLAN_THEMES.md` says
which, and `themes.py` holds the lists. With a key, **Read my brief with AI**
can name the brands for any other theme ("Melbourne barista").

Use looks and occasions in two places:

* **Deals → Look and occasion**: show only one look or occasion, e.g. old money
  pieces fit for the office.
* **Outfit**: pick a look and an occasion (or type "old money date night"),
  set a budget, and get **up to three different outfits**. Each one stays
  within budget, mixes shops, and avoids clashes: no more than one patterned
  piece or one bright colour, nothing far more formal than the rest, and no
  piece outside the occasion's formality (no trainers at the office). Switch
  between looks, or tap any alternative to swap a single piece.

## Run it

You need Python 3.10–3.13 and [uv](https://docs.astral.sh/uv/).

```bash
uv sync
uv run deal_finder
```

Open <http://127.0.0.1:8000> and tap **Refresh Deals** to download every
catalogue, which takes about a minute and a half (David Jones is the slowest; most shops take seconds). Shops only update when you tap it
on any page; nothing refreshes on a schedule.

Keys are optional. Copy `.env.example` to `.env` to add them:

* `ANTHROPIC_API_KEY` lets the Outfit page read free-text briefs with Claude.
  `OPENROUTER_API_KEY` does the same through OpenRouter (set
  `OPENROUTER_MODEL` to pick a different model).
  Either one also turns on **Match a photo**.
  A brief is one small call, and repeating a brief is free. Without
  a key, looks like "office" or "summer wedding" use built-in presets, and
  lists like "navy blazer, white shirt, brown loafers" are read word by word.
* `OPENROUTER_API_KEY` also turns on model style labels (see
  [Find your style](#find-your-style)). `DEAL_FINDER_LABEL_MODEL` picks the
  model (default `anthropic/claude-haiku-5.5`).
* `SERPER_API_KEY` turns on searching Country Road and lululemon.

## Host it on Vercel

The repo deploys to Vercel as-is (`app.py` is the entrypoint; `vercel.json`
sets the Sydney region and a 5-minute limit). All of it fits
Vercel's free Hobby plan and Neon's free Postgres plan.

1. **Import the repo.** In Vercel choose **Add New → Project**, pick
   `deal-finder-crew` and deploy. Or use
   [this link](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fzed6991%2Fdeal-finder-crew&env=APP_PASSWORD&envDescription=APP_PASSWORD%20is%20your%20sign-in%20password.).
2. **Add a database.** In the project open **Storage → Create Database → Neon**
   (Postgres, free) and pick the Sydney region. Vercel adds `DATABASE_URL` for you.
3. **Set an environment variable** under **Settings → Environment Variables**:
   * `APP_PASSWORD`: the password for signing in. The hosted app is on the open
     internet, so it will not start without one.
   * Optional: `OPENROUTER_API_KEY` (brief reading and style labels),
     `ANTHROPIC_API_KEY`, `SERPER_API_KEY`, as for running locally. Labels are
     stored in Postgres, so each product is only paid for once.
4. **Redeploy** (Deployments → ⋯ → Redeploy) so the variables take effect.

Open the site, sign in and tap **Refresh Deals**. It downloads every catalogue,
eight shops at a time, in about a minute and a half; you can browse as each shop
arrives. Shops sometimes refuse Vercel, because its address is shared with thousands
of other sites. Your browser then reads that shop's public feed itself, at the same pace.
Prices only update when you tap it again: there is no scheduled refresh.

To try hosted mode locally: `VERCEL=1 APP_PASSWORD=… DATABASE_URL=postgresql://… uv run uvicorn app:app`.

## The app

* **Deals**: leads with the day's single best deal, then everything else,
  loading more as you scroll. Each item appears once, with its other colours
  on sale listed on the card and shown as swatches in its details.
  **Refresh Deals** checks every shop for new prices, several at a time.
  Search (press `/` to jump to it) and sort stay pinned while you scroll.
  Filters sit beside the grid, or behind **Filters** on a phone: category, your
  sizes, price, discount, colour, brand and tier, shop, fabric, look and
  occasion. They apply as you pick them, each option shows how many deals it
  would give, and everything picked shows above the grid to tap off again.
  With an item open, the arrow keys step to the next deal.
  Opening an item checks its price, sizes and stock with the shop, at most
  once an hour, and says if it has sold out.
  Tap an item to see its price history, sizes in stock (yours highlighted),
  its colours, the looks and occasions it suits, and why it scored as it did.
* **Brands**: a tier list. Every brand is ranked S (benchmark makers) to D (fast
  fashion or mostly logo) for make, materials and name. The ranks are opinions,
  set in `brands.py`: tap a brand to browse its deals or move it, and your rank
  wins everywhere, including deal scores. **Top brands** in Deals and Outfit
  keeps to S and A.
* **For You**: complete looks from today's deals, picked for you. The first
  visit asks four quick questions: which looks feel like you (up to three),
  what you dress for, colours you love and never wear, and your budget per
  outfit and sizes. Each look you picked is paired with each occasion to give
  up to six outfits, every one within budget, in your sizes and bringing new
  pieces rather than repeating earlier ones. Tap a piece to buy it, swap it
  for an alternative, or mark it **Not for me** so it (and its other colours)
  never comes back. Save looks you like; **Show Different Looks** deals
  another round. It's free: no model calls. **Edit Style** changes your
  answers at any time.
* **Outfit**: describe what you need, or just pick a look and an occasion, and
  set a budget. You get up to three outfits that go together, mixing shops,
  within budget and in your sizes, with alternatives to tap and swap.
  **Match a photo** (paid, about 2 US cents) has Claude read the pieces in an
  outfit photo you choose, paste or drop, then fills them from today's deals
  for free: always the same kind of garment, in the closest colour. A photo is only
  paid for once, ten a day at most (`DEAL_FINDER_PHOTO_CAP`), and is never stored.
* **Wardrobe**: a few pieces that all go together, chosen to make the most
  outfits for your budget. Add what you already own ("navy chinos"), or tap
  **I Own This** on a suggestion: owned pieces count in outfits and cost
  nothing. It's free: no model calls.
* **Insights**: the whole market at a glance. Total markdowns, how many
  items are on sale and how deep the cuts go, price drops per day over the
  last 30 days, which shops and categories have the most on sale, and the
  biggest recent drops. Tap a shop or category to browse its deals.
* **Saved**: tap the heart to watch a price. Saved items show how much they
  have moved since you saved them.
* **Stores**: your sizes, each shop's status, paid-search usage, and how many
  items have model style labels.

The design keeps out of the way: photos on a plain page, one green for savings
and actions, and almost no movement. It follows the system's light or dark setting.
See [docs/BRAND.md](docs/BRAND.md).

![Outfit builder](docs/outfit.jpg)

## Command line

```bash
uv run deal_finder sync                          # refresh every shop (free)
uv run deal_finder sync mjbale peterjackson      # just these
uv run deal_finder deals linen --category Shirts --min-discount 40
uv run deal_finder deals --premium --max-price 300
uv run deal_finder outfit "smart casual dinner, navy and stone" 600
uv run deal_finder outfit "something for a garden party" 500 --ai
uv run deal_finder outfit "dress like a tech person" 800
uv run deal_finder outfit "" 500 --style old_money --occasion date_night   # three looks
uv run deal_finder label                         # label new items with a model now (needs OPENROUTER_API_KEY)
```

## How it fits together

```
src/deal_finder/
├── stores.py      the shops, their tier, and how to tell menswear apart
├── sync.py        downloads catalogues politely (paged, retried, throttled)
├── normalize.py   raw product → category, fabric, colour, sizes, price, was price
├── db.py          SQLite or Postgres: products, price history, saved items, settings
├── auth.py        the hosted app's password
├── brands.py      the brand tier list, and your own changes to it
├── details.py     one product's own page: live price and stock, colour, fabric
├── deals.py       deal score, search and filters, shop mixing
├── analytics.py   market-wide numbers for the Insights page
├── themes.py      who you want to dress like: each theme's brands and pieces
├── style.py       style labels: looks, occasions, formality (free rules; optional model)
├── stylist.py     brief → shopping list (presets, keywords, or Claude) → up to three outfits
├── garments.py    what kind of garment a name means, and which colours are close
├── photo.py       optional paid reading of an outfit photo
├── wardrobe.py    fewest pieces, most outfits, counting what you own
├── foryou.py      your style profile → a feed of complete looks; "not for me" and saved looks
├── extra.py       optional paid search for shops that block catalogue reads
├── main.py        command line
└── web/           FastAPI app and the front end (plain HTML, CSS and JS)
```

Data lives in `data/deals.db` locally, or in Postgres when `DATABASE_URL` is
set (as on Vercel). Delete the file to start afresh.

## Working on it

You also need Node 22.22 or later (26 recommended), for the checks only; the app itself has no build step.

```bash
uv sync
npm install        # also installs the pre-commit hook and Playwright's browser
npm run dev        # the app on http://127.0.0.1:8000, reloading as you edit
npm run check      # every check: lint, format, types, unit tests, end-to-end tests
```

`docs/` holds the spec, tech stack, code standards, process, brand and status;
start with [docs/STATUS.md](docs/STATUS.md).

```bash
uv run pytest
TEST_DATABASE_URL=postgresql://localhost/test uv run pytest   # also run every database test on Postgres
```

The unit tests cover categories, fabric rules, menswear filtering, price
tracking, scoring, sizes, search, style labels and their daily cap, outfits and
how looks vary and avoid clashes, the Claude calls (with fake clients), paid
search limits, sign-in and the API. The end-to-end tests drive the real pages
against made-up shops. None of them use the network. GitHub runs everything
for every push, with the database tests on SQLite and Postgres
(`.github/workflows/tests.yml`).
