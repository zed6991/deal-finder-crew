# Brand

Deal Finder is for finding a good buy quickly. Function comes first, then polish. The tokens are at the top of `src/deal_finder/web/static/app.css`; use them, never raw values.

## Principles

- **Products first.** Deals opens on the grid. Nothing decorative goes above it.
- **The photos are the colour.** The page around them is white, or near-black in dark mode, with thin lines and no gradients, textures or shadows, except under an open sheet.
- **One accent.** Bottle green marks money saved, the main action and what is picked. If everything is green, nothing is.
- **Show the effect.** Filters apply at once and carry counts. Forms sit beside their results on wide screens.

## Colours

- **Page**: `--bg`, with `--bg-soft` for quiet areas and `--line` between things
- **Accent**: `--accent`, with `--on-accent` text, and `--accent-soft` behind quiet highlights
- **Text**: `--label`, then `--label-2` for quieter text and `--label-3` for hints
- **Sold out, errors and price rises**: `--red`, and nothing else
- **Photos**: `--well`. It stays light in dark mode, and photos multiply into it so every shop's white backdrop looks the same.

Both schemes follow the system setting. Check every change in both.

## Type

Archivo at its normal width, served from `web/vendor/`. Body text is 15px. Hierarchy comes from weight and grey before size; page titles stop at 30px.

## Movement

Only to confirm something the person did: a sheet or toast fades in within 0.15 seconds, and a spinner shows while they wait. Nothing slides, bounces, scales or plays by itself.

## Cards

In order: photo, brand and its tier, name, price with the old price and percentage off, sizes left, then one reason to look. Add to a card only by taking something away.

## Components

Reuse what is in `app.css`: buttons, chips, segmented controls, switches, checks, grouped lists, cards and sheets. Don't add a new style where one of these fits.

## Tone

Plain Australian English, short and friendly. Buttons in title case, such as **Refresh Deals**. Money is in Australian dollars, written $1,250.
