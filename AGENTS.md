# AGENTS.md

Vanilla HTML/CSS/JS browser game ("Neon Dash"). No build, no test runner, no linter, no formatter, no CI, no transpiler, no bundler.

## Commands

- `pnpm dev` (or `npm run dev`) — starts `npx --yes http-server -p 5173 -c-1 -o .` from the repo root. Port `5173`, no caching (`-c-1`), auto-opens the browser on `index.html`.
- `http-server` is **not** installed in `node_modules`. The script fetches it on demand via `npx --yes`. Running `pnpm install` does not pre-install it; there are no real dependencies (`pnpm-lock.yaml` importer is empty).
- Opening `index.html` directly via `file://` also works for quick checks, but prefer the dev server (canvas + autoplay are more reliable over `http://localhost`).

## Architecture

Three files, one IIFE. There is no module system.

- `index.html` — markup + element IDs. Loads `style.css` and `game.js` as plain `<script>` (no `type="module"`).
- `style.css` — CSS variables for the neon palette live in `:root` (`--cyan`, `--pink`, `--yellow`, etc.). Reuse these instead of hardcoding colors.
- `game.js` — entire game in a single IIFE under `"use strict"`. Sections are delimited by `// --------` banners (Setup, Audio, State, Player, Input, Obstacles, Render, Loop).

## Contracts that are easy to break

- **HTML IDs are the JS contract.** `game.js` looks up elements by ID at startup (`#game`, `#score`, `#best`, `#final-score`, `#final-best`, `#new-best`, `#screen-start`, `#screen-over`, `#play`, `#restart`, `#sound`, `#sound-on`, `#sound-off`). Renaming in one file without the other silently breaks the game.
- **Canvas size is set on the `<canvas>` element in `index.html` (`width="800" height="450"`).** `game.js` reads `canvas.width` / `canvas.height` at startup and derives `GROUND_Y = H - 70`. If you change the canvas size, only the HTML attribute needs to change — the JS follows.
- **Tuning constants** (`GRAVITY`, `JUMP_VELOCITY`, `HOLD_BOOST`, `MAX_HOLD_FRAMES`, `speed`, `spawnInterval`) are near the top of `game.js`. Edit there, not inline.
- **High-score persistence** uses `localStorage` key `neon-dash:best` (defined as `BEST_KEY` in `game.js`). Don't rename without a migration.

## Gotchas

- **Audio is gated by a user gesture.** `ensureAudio()` lazily creates the `AudioContext` and resumes it on input. Any new SFX must call `ensureAudio()` first or autoplay policies will silence it.
- **Input model is one-button.** Keyboard `Space`, mouse click, and touch all funnel into `press()` / `release()` in `game.js`. A held input boosts the jump (see `HOLD_BOOST` + `MAX_HOLD_FRAMES`).
- **State machine** is `IDLE` / `PLAY` / `OVER` (`STATE` object in `game.js`). Start/restart/pause work should transition through these explicitly.

## What is intentionally absent

- No package deps, no `node_modules` to manage, no lockfile-install step.
- No tests, no snapshots, no fixtures — verification is manual in the browser.
- No pre-commit hooks, no formatter config — match the existing style (2-space indent, double quotes, semicolons) by eye.
