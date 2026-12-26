# Process

`uv sync` and `npm install` at the repo root install everything, including a git pre-commit hook. `npm run dev` starts the app.

`npm run check` runs every check:

- Python: ruff (lint and format), pyright, and pytest with 80% coverage
- Web: ESLint on the front end, and ESLint, Prettier and tsc on the end-to-end tests
- Playwright end-to-end tests

The pre-commit hook runs the format, lint, type and unit test checks for the part that changed. GitHub runs everything on every push, and the database tests on Postgres too.

## Planning

When asked to plan, as in "Please plan the wishlist", write the plan to `docs/PLAN_<NAME>.md` and write no code.

- Split the work into phases, each building on the last. A small change may need only one.
- Give each phase detailed success criteria that you can verify yourself: tests that pass, commands and their output, API calls and their responses, and pages you check in the browser. Write each one as a checkbox.
- Then stop and wait until you are asked to implement the plan.

## Implementing

When asked to implement the plan, build every phase in order without stopping. For each phase:

1. Build it, with tests.
2. Check every success criterion and fix whatever fails.
3. Tick off its criteria in the plan and update `docs/STATUS.md`.
4. Commit. The pre-commit hook runs the checks; if it fails, fix the problem and commit again.

When the last phase is done, run `npm run check` and report the results.

## Rules

- Add tests with each change. Tests never touch the network or call a model: use the fakes in `tests/` (`fetch`, Serper `post`, the Anthropic and OpenRouter clients) and the made-up shops in `e2e/server.py`.
- Run `npm run check` before you hand work over.
- Never use `git commit --no-verify`.
- Never lower a threshold, turn off a rule or exclude a file to get a green run. If a rule looks wrong, stop and ask.
- Older code over the complexity limits carries a `# noqa`, and the front end has its own limits in `eslint.config.js`. Don't add to them; remove them as that code is split up.
- Keep `docs/STATUS.md` up to date.
- Never push unless asked. Pushing can deploy to Vercel.
- Everything must work on Windows: write `package.json` scripts as `uv run` commands or `.mjs` files.
