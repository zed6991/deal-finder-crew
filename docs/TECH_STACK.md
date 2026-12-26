# Tech stack

- `src/deal_finder/`: Python 3.10 to 3.13 with uv, FastAPI and Pydantic. `README.md` lists what each module does.
- **Database**: SQLite on your own machine, Postgres (Neon) when `DATABASE_URL` is set. No ORM.
- **Front end** (`src/deal_finder/web/static/`): plain HTML, CSS and JS modules, with no framework and no build step.
- **Third-party front-end files** (`src/deal_finder/web/vendor/`): the Archivo font, kept in the repo and served at `/vendor`. Its README says where it came from.
- **Models**: Claude through the official `anthropic` SDK, pointed at OpenRouter when `OPENROUTER_API_KEY` is set.
- **Hosting**: Vercel, from `app.py` and `vercel.json`.
- **Checks**: ruff, pyright and pytest; ESLint, Prettier and tsc; Playwright. Node is only for these. `.vercelignore` hides `package.json` from Vercel, so it still sees a plain Python app: add any new Node or tool file there.

## Constraints

- SQL must work on both SQLite and Postgres: `?` placeholders, `ON CONFLICT` upserts, no `PRAGMA` outside `db.py`, no SQLite-only functions.
- On Vercel there are no background threads, and each request must finish in under 300 s. Keep page caps low enough for one shop to sync well under that.

## Where things live

- Refreshing is `sync.py` and `web/static/refresh.js`. Shopify often answers Vercel's shared address with 429, so the hosted app gives the page the shop's feed address; the page reads it, `/api/sync/{shop}/page` tidies each page and `/api/sync/{shop}/save` stores the whole shop at once. A page of a feed must stay under Vercel's 4.5 MB request limit, so `slim` sends only what `from_shopify` reads: keep the two in step.
- Category, gender and skip rules are in `normalize.py`. Rule order matters; add a test in `tests/test_normalize.py` for any new case.
- THE ICONIC and David Jones are read from their men's sale listing pages (`scrape.py`, store kind `listing`). The parsers depend on each site's markup; when one breaks, the shop syncs 0 items and shows red in Stores: refresh the markup copies in `tests/test_scrape.py` and fix the parser. Match on structure and screen-reader text, not class names.
- One product's own page is read in `details.py`: Shopify's `.js`, or the structured data (`ld+json`) at THE ICONIC and David Jones.
- Scoring is in `deals.py`. Keep the README's scoring table in step with it.
- Style labels are in `style.py`: free rules for every product, optional model labels stored in the `styles` table. Keep the vocabulary (`AESTHETICS`, `OCCASIONS`) in step with the README, and bump `LABEL_VERSION` when it changes.
- Claude calls are in `stylist.py` (`photo.py` uses its `ask`) and `style.py`.
