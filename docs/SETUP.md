# Setup guide

## 1. Check the requirements

| Requirement | Check | If it's missing |
| --- | --- | --- |
| Apple Silicon Mac (M1 or later) | `uname -m` prints `arm64` | Intel Macs are not supported by the packaging script |
| macOS 13 or later | `sw_vers -productVersion` | Update macOS |
| Xcode Command Line Tools | `xcode-select -p` prints a path | `xcode-select --install` |
| Node.js 22.15 or later (24 recommended) | `node -v` | See below |
| Claude Code and/or Codex, used at least once | `ls ~/.claude/projects ~/.codex/sessions` | One of the two is enough; the other shows `—` |

Node 20 will not work: it cannot read the compressed logs Codex creates.

**Install Node with nvm** (the repo includes an `.nvmrc`). Run this inside the project folder after step 2:

```sh
nvm install
```

**Or with Homebrew:**

```sh
brew install node@24
export PATH="$(brew --prefix node@24)/bin:$PATH"
```

The `export` applies to the current terminal only. Add it to `~/.zshrc` to make it permanent.

## 2. Get the code

The repository is private, so your GitHub account needs access to it.

```sh
git clone https://github.com/shubhamjuyal-gc/go-tokens-realtime.git
cd go-tokens-realtime
```

## 3. Install and test

```sh
npm ci
npm test
```

You should see 16 passing tests, then `Native input filter tests passed`.

`npm ci` may report high-severity advisories in `plist`. They come from the packaging tool, which runs only on your machine at build time; `npm audit --omit=dev` reports none. Don't run `npm audit fix --force`: it replaces the packager with an unusable version.

## 4. Run it

```sh
npm start
```

The first run downloads Electron and compiles a small native module, so it takes longer. Quit from the menu-bar orbit icon.

## 5. Install it as an app (optional)

```sh
npm run package
open "dist/Token Orbit-darwin-arm64"
```

1. Quit any copy of Token Orbit that is already running.
2. Drag **Token Orbit.app** into Applications.
3. Open it. To start it automatically, choose **Open at login** from the menu-bar icon. This option works only in the packaged app.

The app is not signed with an Apple Developer ID or notarized. An app you build yourself should open normally. If someone sends you a built copy, macOS will block it at first, so building from source is the better option.

## Permissions

Token Orbit needs no permissions to show usage. macOS asks only for these optional features:

| Feature | Permission | Where |
| --- | --- | --- |
| Input lock (padlock) | Accessibility | System Settings → Privacy & Security → Accessibility |
| Continue in Terminal | Automation → Terminal | System Settings → Privacy & Security → Automation |

## Custom log folders

If you moved your Claude Code or Codex data, set the matching variable when you start the app:

```sh
CLAUDE_CONFIG_DIR="$HOME/my-claude" CODEX_HOME="$HOME/my-codex" npm start
```

Apps opened from Finder don't see variables from your shell profile. For the packaged app, use:

```sh
open --env CLAUDE_CONFIG_DIR="$HOME/my-claude" --env CODEX_HOME="$HOME/my-codex" -a "Token Orbit"
```

`CLAUDE_CONFIG_DIR` is the folder that contains `projects`. `CODEX_HOME` is the folder that contains `sessions`.

## Update

```sh
git pull
npm ci
npm run package
```

Then quit Token Orbit and replace the copy in Applications. Your settings are kept. If you use the input lock, you may need to grant Accessibility again after a rebuild (see [troubleshooting](TROUBLESHOOTING.md#the-padlock-keeps-asking-for-accessibility)).

## Uninstall

1. Turn off **Open at login** if you enabled it, then quit from the menu-bar icon.
2. Move Token Orbit.app to the Trash.
3. To remove saved settings and the cached summary as well, move `~/Library/Application Support/Token Orbit` to the Trash.

Your Claude Code and Codex logs are not touched.
