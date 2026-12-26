# Status

Everything in `docs/SPEC.md` is built.

- **Catalogue**: 23 Shopify shops, THE ICONIC and David Jones, refreshed on request. Country Road and lululemon are searched through Serper when a key is set.
- **Pages**: Deals, Brands, For You, Outfit (with photo matching), Wardrobe, Insights, Saved and Stores.
- **Themes**: Tech, Finance, Old money, Uni student, Creative and Outdoors, each with its own brands and pieces (`themes.py`).
- **Refreshing**: about a minute and a half for every shop. Style labels, when a key is set, follow in the background (`refresh.js`, `sync.py`).
- **Matching**: a garment named in a brief or seen in a photo is matched by kind first, then by the closest colour (`garments.py`).
- **Look**: the quiet, photo-led design in `docs/BRAND.md`. Deals has live filters with counts beside every option.
- **Command line**: sync, deals, outfit and label.
- **Hosting**: Vercel with Neon Postgres, behind a password.
- **Checks**: `npm run check`, a pre-commit hook, and GitHub Actions.

## Known gaps

- David Jones is read in part: all its shoes and the best sellers of each clothing section, to stay inside Vercel's time limit.
- Photo matching has read one real photo on the live site (26 December 2026), and gave sensible names to the jeans, shoes and watch. Its tests use a fake client. The matching was also tried on seven real photos, read by hand. The paid reading of a theme we have not written is untried.
- Garments and colours are matched by the shop's words, not its photos, so a name that leaves out "denim" or gets its colour wrong can still mislead.
- lululemon refuses catalogue reads, so themes that name it only find it through the paid search.
- Themes read an item's brand and name, not its photo, so an odd piece can slip in.
- `main.py`, the command line, has no tests.
- `create_app`, `build_outfit` and `app.js` are over the complexity limits (see `docs/PROCESS.md`).
- Shops can keep listing an item after taking its page down. It ranks as a deal until someone opens it and the live check finds it gone.
- THE ICONIC and David Jones listings leave out colour, so the Colour filter reads it from the item's name until its page has been read.

## Commands

- `npm run dev`: the app on http://127.0.0.1:8000, reloading as you edit
- `uv run deal_finder`: the app, as a user runs it
- `uv run deal_finder sync`: refresh every shop
- `npm run format`: format everything
- `npm run check`: run every check
- `npm run e2e`: only the end-to-end tests
