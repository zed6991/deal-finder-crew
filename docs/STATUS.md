# Status

Everything in `docs/SPEC.md` is built.

- **Catalogue**: 13 Shopify shops, THE ICONIC and David Jones, refreshed on request. Country Road is searched through Serper when a key is set.
- **Pages**: Deals, Brands, For You, Outfit, Insights, Saved and Stores.
- **Command line**: sync, deals, outfit and label.
- **Hosting**: Vercel with Neon Postgres, behind a password.
- **Checks**: `npm run check`, a pre-commit hook, and GitHub Actions.

## Known gaps

- David Jones is read in part: all its shoes and the best sellers of each clothing section, to stay inside Vercel's time limit.
- `main.py`, the command line, has no tests.
- `create_app`, `search`, `build_outfit` and `app.js` are over the complexity limits (see `docs/PROCESS.md`).

## Commands

- `npm run dev`: the app on http://127.0.0.1:8000, reloading as you edit
- `uv run deal_finder`: the app, as a user runs it
- `uv run deal_finder sync`: refresh every shop
- `npm run format`: format everything
- `npm run check`: run every check
- `npm run e2e`: only the end-to-end tests
