# Brand

The front end follows Apple's Human Interface Guidelines in the Liquid Glass style (iOS 26). The tokens are at the top of `src/deal_finder/web/static/app.css`; use them, never raw values.

## Surfaces

- Navigation and controls float on the glass material: the `--glass*` tokens, through one shared rule.
- Content stays solid: `--bg-raised` cards on `--bg`.
- A sidebar on wide screens, a tab bar on phones.
- Light and dark both follow the system setting. Check every change in both.

## Colors

- **Actions and selection**: `--blue`
- **Sale prices and discounts**: `--red`
- **Savings**: `--green-text`
- **Today's best deal**: `--orange`
- **Text**: `--label`, then `--label-2` and `--label-3` for quieter text

## Type

The system font (`--font`). Large bold page titles.

## Components

Reuse what is in `app.css`: grouped lists, segmented controls, switches, chips, cards and sheets. Don't add a new style where one of these fits.

## Tone

Plain Australian English, short and friendly. Buttons in title case, such as **Refresh Deals**. Money is in Australian dollars, written $1,250.
