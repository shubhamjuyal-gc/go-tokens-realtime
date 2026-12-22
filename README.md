# Token Orbit

An always-on-top macOS widget that shows how many tokens you are using in **Claude Code** and **Codex (GPT)**, refreshed every minute from the logs those tools already keep on your Mac. No API key or account connection is needed.

<p align="center"><img src="docs/images/widget.png" width="336" alt="Compact widget showing today, 7-day and monthly tokens for Claude and GPT"></p>

<p align="center"><img src="docs/images/console.png" width="840" alt="Detailed console with usage over time, per-provider breakdown and model table"></p>

<p align="center"><sub>Screenshots use made-up data.</sub></p>

## Quick start

You need an Apple Silicon Mac on macOS 13 or later, **Node.js 22.15+ (24 recommended)**, and the Xcode Command Line Tools (`xcode-select --install`).

```sh
git clone https://github.com/shubhamjuyal-gc/go-tokens-realtime.git
cd go-tokens-realtime
npm ci
npm test
npm start
```

The widget appears at the bottom right of your main display, and an orbit icon appears in the menu bar. There is no Dock icon.

To build a normal app you can keep in Applications:

```sh
npm run package
open "dist/Token Orbit-darwin-arm64"
```

Drag **Token Orbit.app** into Applications and open it. For prerequisites, updating and uninstalling, see the [setup guide](docs/SETUP.md). If something doesn't work, see [troubleshooting](docs/TROUBLESHOOTING.md).

## Using the widget

The compact widget lets clicks and scrolling pass through to whatever is underneath. **Hover over it and press Space** to turn on its controls; move the pointer away to make it click-through again.

| To do this | Do this |
| --- | --- |
| Turn on the controls | Hover, then press Space |
| Open the detailed console | Double-click the display, or press Enter while it is focused |
| Close the console | Escape, the close button, or double-click the overview |
| Move the widget | Drag its face |
| Resize it | Drag any edge or corner |
| Refresh now | Click the refresh icon, or use the menu-bar menu |
| Change opacity or display, open at login, hide or quit | Menu-bar orbit icon, or the widget's menu button |

Position, size and opacity are remembered. The compact and detailed views each keep their own size.

### Detailed console

- Switch between **Today**, **7 days** and the current **month**, and use the arrows or date picker to look at earlier periods.
- See uncached input, output, cache reads and cache writes for each provider.
- Browse usage by session, model or workspace, plus recent events.
- Click a session to read its conversation. **Continue in Terminal** resumes it with the `claude` or `codex` command, if that is installed.

### Input lock (optional)

The padlock blocks keyboard, mouse and scroll input across the whole Mac session, for example while you clean the keyboard.

> **Before you use it, remember how to unlock: press Command–Option–Space.** You can also press Control–Command–Q to lock the Mac, then sign back in.

It needs Accessibility permission, which macOS asks for the first time. Everything else works without it. It is not a security lock: anyone can release it with the shortcut.

## What the numbers mean

- Totals are **token volumes, including cache reads and writes**. They are not costs or subscription-limit percentages, and cache reads usually make up most of the total.
- "7 days" means today plus the previous six calendar days. All periods use your Mac's timezone.
- Only Claude Code and Codex activity recorded on this Mac is counted. Web, mobile and other computers are not.
- Repeated Claude messages and copied or archived Codex events are counted once.

## Privacy

Token Orbit has no upload or analytics code, and its window is blocked from making network connections. It reads:

| Tool | Folder | Override |
| --- | --- | --- |
| Claude Code | `~/.claude/projects` | `CLAUDE_CONFIG_DIR` |
| Codex | `~/.codex/sessions`, `~/.codex/archived_sessions` | `CODEX_HOME` |

It saves its settings and the latest summary in `~/Library/Application Support/Token Orbit`. That summary, `usage-summary.json`, includes **session titles (often the first 100 characters of your prompt), project names and transcript paths** as well as totals. Treat it, and screenshots of the console, as private.

## Documentation

- [Setup guide](docs/SETUP.md): install, update, custom log folders, uninstall
- [Troubleshooting](docs/TROUBLESHOOTING.md): common problems and fixes
- [Architecture and development](docs/ARCHITECTURE.md): how it works, tests, packaging
