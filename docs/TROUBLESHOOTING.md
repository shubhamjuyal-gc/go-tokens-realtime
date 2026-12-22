# Troubleshooting

## Installing and building

### `node:zlib` does not provide an export named `createZstdDecompress`

Your Node version is too old. Run `node -v`; you need 22.15 or later. See [Setup](SETUP.md#1-check-the-requirements).

### `xcrun: error` or `clang++` not found

Install the Command Line Tools with `xcode-select --install`, then try again.

### `node_api.h` file not found

The build looks for Node's headers next to the Node program, at `../include/node`. Some minimal Node installs leave them out. Use nvm, Homebrew or the nodejs.org installer.

### Electron fails to download

`npm start` and `npm run package` download Electron from GitHub. If your network uses a proxy, set `HTTPS_PROXY` and `ELECTRON_GET_USE_PROXY=1`, then retry.

## Starting the app

### `npm start` exits straight away and no new widget appears

Token Orbit runs one copy at a time. If the installed app is open, `npm start` brings that copy forward and exits. Quit the installed app first.

### `npm start` fails in a terminal built into another app

Some editors and tools set `ELECTRON_RUN_AS_NODE`, which stops Electron from opening windows:

```sh
env -u ELECTRON_RUN_AS_NODE npm start
```

### macOS says the app can't be opened or verified

This happens to copies downloaded or sent from another Mac, because the app is not notarized. Build it from source instead. If you trust whoever built the copy, use **Open Anyway** in System Settings → Privacy & Security.

### I can't find the app

It has no Dock icon. Look for the orbit icon in the menu bar and choose **Show widget**. If the menu bar is full, the icon may be hidden behind the notch.

## Using the widget

### Clicking the widget does nothing

That is the default: clicks go to the window underneath. Hover over it and press **Space** first.

### Space doesn't turn on the controls

Another app may have claimed the key. Choose **Show details** from the menu-bar icon instead.

### Space doesn't type while the pointer is over the widget

While you hover, Token Orbit uses Space to turn on its controls. Move the pointer off the widget, or move the widget somewhere else.

### The padlock keeps asking for Accessibility

macOS ties the permission to one exact build. After rebuilding, remove Token Orbit from System Settings → Privacy & Security → Accessibility, add the new copy, then click the padlock again. With `npm start`, the entry may be listed as Electron or as your terminal app.

### My keyboard and mouse are locked

Press **Command–Option–Space**. If that doesn't work, press **Control–Command–Q** and sign back in.

## Usage numbers

### A provider shows `—`

No log folder was found for that tool, or it couldn't be read. Use the tool once, check the folders listed under [Privacy](../README.md#privacy), and check [custom log folders](SETUP.md#custom-log-folders) if you moved them.

### The totals look very high

They include cache reads, which are often over 90% of the total. Open the console to see each type separately.

### The totals don't match my bill or my plan's limit

They are token counts from this Mac only. They don't include prices, plan limits, or web, mobile or other-computer usage.

### An older period is missing usage

Token Orbit can only count logs that still exist. Claude Code deletes old transcripts after a set time (its `cleanupPeriodDays` setting).

### "Terminal could not resume the session"

Allow Token Orbit to control Terminal in System Settings → Privacy & Security → Automation. **Continue in Terminal** appears only when `claude` or `codex` is found in `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin` or the app's `PATH`.

## Reset the app

Quit Token Orbit, move `~/Library/Application Support/Token Orbit` to the Trash, and open it again. This clears settings and the cached summary only.
