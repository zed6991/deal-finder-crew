# Status

Everything in `docs/SPEC.md` is built.

- **Catalogue**: 13 Shopify shops, THE ICONIC and David Jones, refreshed on request. Country Road is searched through Serper when a key is set.
- **Pages**: Deals, Brands, For You, Outfit (with photo matching), Wardrobe, Insights, Saved and Stores.
- **Look**: the 3D rail, the tape measure and the cloth pages in `docs/BRAND.md`, with a flat rail where 3D is missing or slow.
- **Command line**: sync, deals, outfit and label.
- **Hosting**: Vercel with Neon Postgres, behind a password.
- **Checks**: `npm run check`, a pre-commit hook, and GitHub Actions.

## Known gaps

- David Jones is read in part: all its shoes and the best sellers of each clothing section, to stay inside Vercel's time limit.
- Photo matching is tested with a fake client only; it has not yet read a real photo.
- `main.py`, the command line, has no tests.
- `create_app`, `search`, `build_outfit` and `app.js` are over the complexity limits (see `docs/PROCESS.md`).

- Shops can keep listing an item after taking its page down. It ranks as a deal until someone opens it and the live check finds it gone.
- THE ICONIC and David Jones photos have not been tried on the 3D rail. If their servers refuse, those items hang as plain cloth with the brand's name.

## Commands

- `npm run dev`: the app on http://127.0.0.1:8000, reloading as you edit
- `uv run deal_finder`: the app, as a user runs it
- `uv run deal_finder sync`: refresh every shop
- `npm run format`: format everything
- `npm run check`: run every check
- `npm run e2e`: only the end-to-end tests
