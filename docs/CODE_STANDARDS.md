# Code standards

1. Keep it simple, do not overcomplicate.
2. Comments only when necessary: say why, not what.
3. Be concise, and no emojis.
4. IMPORTANT: avoid overly defensive code. Handle exceptions only when necessary.
5. Use uv: ALWAYS `uv run`, NEVER `python3`.
6. Python: type hints on every function, lines up to 120 characters, formatted by ruff.
7. Front end: plain JS modules. Build elements with `el()` from `ui.js`, never with HTML strings.
8. TypeScript (the end-to-end tests): strict mode, never `any`.
