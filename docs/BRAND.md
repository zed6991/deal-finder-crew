# Brand

Deal Finder looks like a tailor's room: garments on a rail, a tape measure, and cloth on the walls. The tokens are at the top of `src/deal_finder/web/static/app.css`; use them, never raw values.

## The two ideas

- **The rail**: Deals opens on its best items hung on a 3D rail (`rail.js`, `cloth.js`), moving as cloth does. A garment photographed alone is cut out and hangs as itself (`cutout.js`); any other photo hangs as a print. Sign-in uses the same rail with plain cloth.
- **The tape**: money is drawn to scale on a tape measure (`tape.js`). The yellow runs to what you pay, the dashed outline past it is what you save, and the marks are real dollars. Never draw a tape that isn't measuring something.

## Surfaces

- `--cloth` is the page: blue shirting in light, a navy chalk stripe in dark. Both follow the system setting. Check every change in both.
- Deals sit straight on the cloth, without cards. `--bg-raised` is for controls, lists and forms.
- A bar along the top on wide screens, a tab bar on phones.

## Colours

- **Tape yellow**: `--tape`, with `--on-tape` text, for money, the main action on a page, and what is on or picked
- **Selection**: `--action`, with `--on-action` text
- **Savings and good news**: `--green-text`
- **Sold out, errors and price rises**: `--red`, and nothing else
- **Text**: `--label`, then `--label-2` for quieter text and `--label-3` for hints

## Type

Archivo throughout, served from `web/vendor/`. Titles and prices are heavy and wide (`font-stretch` over 100%) with tight spacing; everything else is regular width. Prices are the biggest thing near them.

## Movement

Things move the way the object would: cloth swings, tape pulls out, a tapped photo grows into its page. Everything holds still for people who ask for less motion. The rail drops to a flat version where 3D is missing or slow, so nothing may depend on 3D alone.

## Components

Reuse what is in `app.css`: grouped lists, segmented controls, switches, chips, cards and sheets. Don't add a new style where one of these fits.

## Tone

Plain Australian English, short and friendly. Buttons in title case, such as **Refresh Deals**. Money is in Australian dollars, written $1,250.
