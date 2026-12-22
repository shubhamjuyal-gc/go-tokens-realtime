# Architecture and development

Token Orbit is an Electron app in plain JavaScript, with no bundler and no runtime npm dependencies. A small C++ module provides the input lock.

## How data flows

```
~/.claude, ~/.codex logs
        │  read by
usage-worker.mjs (worker thread) ── usage.mjs ── analytics.mjs
        │  summary, every 60 seconds or on request
main.mjs (window, menu bar, shortcuts, settings)
        │  IPC through preload.cjs
renderer.js + console.js (what you see)
```

Parsed logs are cached in memory by modified time and size, so later refreshes read only the files that changed.

## Files

| File | Purpose |
| --- | --- |
| `main.mjs` | App startup, window, menu, IPC, saved settings, and the smoke test |
| `preload.cjs` | The only functions the page can call in the main process |
| `index.html`, `style.css`, `renderer.js` | Widget, usage chart, drag and resize |
| `console.js` | Hour dial, session/model/workspace tables, conversation view |
| `usage-worker.mjs`, `usage.mjs` | Find and parse logs, remove duplicates, total by period |
| `analytics.mjs` | Rankings, medians and recent events |
| `transcript-stream.mjs` | Opens `.jsonl` and compressed `.jsonl.zst` logs |
| `chats.mjs`, `session-actions.mjs` | Read a conversation and resume it in Terminal |
| `window-state.mjs`, `hover-gate.mjs` | Window size and position rules; click-through behaviour |
| `native/` | Input lock (`input-lock.cc`), its key rules (`input-filter.h`) and build script |
| `make-icons.swift` | Draws the source icons |

## Counting rules

- **Claude Code:** each message ID counts once, using its last recorded usage.
- **Codex:** logs hold running totals, so each event counts the difference from the previous one. Identical events in copied or archived logs count once.
- Codex reports cached input as part of input, so it is subtracted to avoid counting it twice. Reasoning tokens are already part of output.

## Commands

| Command | What it does |
| --- | --- |
| `npm start` | Builds the native module and runs the app |
| `npm test` | Unit tests and native key-rule tests; needs no display or real logs |
| `npm run package` | Builds and locally signs `dist/Token Orbit-darwin-arm64/Token Orbit.app` |

The local (ad hoc) signature lets macOS recognise the app as Token Orbit when you grant permissions. It is not an Apple Developer ID signature.

The packaging script targets `arm64`. The native module is built for the Mac you run it on.

## Smoke test

This opens the real app and checks scanning, click-through, resizing, history and the input-lock flow (simulated, so your input is never blocked):

```sh
sh native/build.sh
env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron . --smoke-test
```

- It takes focus for under a minute. Leave the mouse and keyboard alone until it finishes.
- It needs both Claude Code and Codex logs, with some usage this month.
- If "macOS routes a click through the widget" fails, another window was on top, such as the Dock or Mission Control. Run it again.
- It uses temporary settings and writes to `smoke-output/`. Those files show **your real usage**, so git ignores them. Don't share them.

## Icons

`assets/icon.icns` is the app icon and `assets/tray.png` is the menu-bar icon. After editing `make-icons.swift`, redraw them:

```sh
xcrun swift make-icons.swift assets
mkdir -p assets/icon.iconset
for s in 16 32 128 256 512; do
  sips -z $s $s assets/icon.png --out assets/icon.iconset/icon_${s}x${s}.png
  sips -z $((s*2)) $((s*2)) assets/icon.png --out assets/icon.iconset/icon_${s}x${s}@2x.png
done
iconutil -c icns assets/icon.iconset -o assets/icon.icns
```

## Before you commit

1. Run `npm test`. For window or UI changes, run the smoke test too.
2. Update `version` in `package.json` and `package-lock.json` for a release: `npm version <version> --no-git-tag-version`.
3. Never commit `smoke-output/`, real transcripts, or screenshots of real usage.
