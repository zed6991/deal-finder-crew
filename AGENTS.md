# Deal Finder

Deal Finder finds genuine markdowns on mid-to-premium menswear in Australian shops. It is a plain Python app: FastAPI, SQLite or Postgres, and vanilla JS. It no longer uses CrewAI.

## Start here

IMPORTANT: before you plan, build or change anything, read each of these files in full:

1. `docs/SPEC.md`: what the app must do, and its rules
2. `docs/TECH_STACK.md`: the tech choices, and where things live
3. `docs/CODE_STANDARDS.md`: how to write the code
4. `docs/PROCESS.md`: how to plan, build and check the work
5. `docs/BRAND.md`: the look
6. `docs/STATUS.md`: what's built and how to run it

A plan for a piece of work goes in `docs/PLAN_<NAME>.md`, from a brief in `docs/<NAME>.md` if there is one.

## Folders

- `src/deal_finder/`: the app; `web/static/` is the front end
- `tests/`: unit tests
- `e2e/`: Playwright tests, and the made-up shops they run against
- `docs/`: the documents above, and the README's screenshots
- `app.py`, `vercel.json`: the hosted version's entrypoint and settings
- `data/`: the local database; not in git
