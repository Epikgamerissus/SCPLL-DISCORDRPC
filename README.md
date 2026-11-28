# SCP: Legacy Laboratory – Discord Status

Shows what you are doing in [SCP: Legacy Laboratory](https://scplegacylab.net) on your Discord profile, the way the desktop game *SCP: Secret Laboratory* does:

| In the game | On your Discord profile |
| --- | --- |
| Main menu | **Main Menu**, with the game logo |
| Lobby of a server | server name, **Waiting for match...** with an hourglass, players (*3 of 30*) |
| Playing a round | server name, **In a round**, players |
| Round end screen | server name, **Round over**, players |

It also shows how long you have been in the current stage and a **Play in your browser** button for friends.

A web page cannot talk to the Discord app, so there are two parts:

| Part | What it does |
| --- | --- |
| Browser extension (`extension/`) | Reads the game page and decides what to show |
| Helper program (`helper/`) | A small program the extension starts; it passes the status to the Discord desktop app on the same computer |

Works in Chrome, Edge, Brave, Chromium and Firefox on Windows, with the **Discord desktop app** running. Discord in a browser tab cannot show game status.

## For players

1. Download the [latest release](https://github.com/Epikgamerissus/SCPLL-DISCORDRPC/releases/latest), unzip it and run **`install.cmd`**. It installs the helper for your Windows user only, without administrator rights.
2. Add the extension to your browser from its store page. To try a release without the store: `chrome://extensions` or `edge://extensions`, turn on **Developer mode**, **Load unpacked**, and choose the `extension` folder.
3. Open the game. Click the extension's icon to see whether it is working, or to turn parts of it off.

To remove it, run **`uninstall.cmd`** and remove the extension from your browser.

Windows may warn that the helper comes from an unknown publisher, because it is not code-signed. The source is in this repository, and you can build it yourself (see below).

### What it can see and share

- It runs only on `scplegacylab.net`. It reads whether you are in the menu, a lobby, a round or the round end screen, and which **listed** server you joined. It does not read your sign-in, tokens, chat or anything you type.
- Servers that are not on the public server list (direct connections) are shown without a name or player count. An address is never shown.
- Your class and whether you are alive are never shown, so other players cannot use your status against you in a round. This is the one place where it differs on purpose from the desktop game, which shows your class and "Spectating".
- The helper only talks to the Discord app on your own computer. It makes no network connections and stores nothing. The extension stores only your settings, in your browser.

## How it matches the desktop game

*SCP: Secret Laboratory* 10.0.0 sets its Rich Presence like this:

| Moment | State | Large image | Small image | Party | Timer |
| --- | --- | --- | --- | --- | --- |
| Main menu | `Main Menu` | `logo_full` | – | – | restarts |
| Joined a server | `Waiting for match...` | `logo_full` | `hourglass` | players / max | restarts |
| Given a class | the class name, e.g. `Class-D`, `SCP-173`, `Spectating` | that class's picture | – | players / max | restarts |

The details line is left empty, there are no image captions, and friends can ask to join through Discord.

This extension uses the same state texts, image names, party and timer rules, with these differences:

- **No class or alive state.** A round shows `In a round` with the logo, and the timer restarts when the round starts rather than on every spawn or death.
- **Server name in the details line**, for listed servers, which the desktop game leaves empty. It can be turned off in the popup.
- **A "Play in your browser" button** instead of Discord's ask-to-join, which needs an installed game to receive the join.
- **`Round over`** while the round end screen is up.

## For developers

### Layout

```
extension/      the browser extension (Manifest V3, no build step)
helper/         the helper program (C++17, one file) and its build script
windows/        installer, uninstaller and the helper's browser registrations
tools/          manifest writer, packager
test/           tests (Node's built-in test runner)
third_party/    nlohmann/json, used by the helper
```

### How it works

1. `extension/content.js` runs on the game page. Every few seconds it checks the page: no `#hud` means the menu, `#hud.waiting` the lobby, `#round-banner.round-summary` the round end screen, anything else a round. While on a server it reads the public `/api/servers` list to find the server's name and player count. The address the game last joined comes from `localStorage['site02.last-server']`.
2. `extension/background.js` receives those reports, turns them into a Discord activity (`extension/presence.js`) and starts the helper through native messaging.
3. `helper/host.cpp` checks every field again, connects to Discord's local IPC pipe (`\\.\pipe\discord-ipc-N`), and sends `SET_ACTIVITY`. Closing the game tab closes the helper, which clears the status.

Changes are spaced at least 4 seconds apart, within Discord's limit of 5 updates per 20 seconds.

### Configuration

Everything is in `extension/config.js`: the Discord application ID, the helper's registered name, the website, the image names and the button text. A fork that runs its own Discord application can leave `clientId` empty and paste an ID into the popup while testing.

### Building the helper

Install [Zig](https://ziglang.org) 0.14 or newer, then:

```
powershell -File helper/build.ps1              # Windows
powershell -File helper/build.ps1 -Platform linux
```

`-Zig <path>` or the `ZIG` environment variable picks a Zig that is not on `PATH`. The Linux build only checks that the portable code compiles; there is no Linux or macOS installer yet.

### Extension IDs

Chrome derives an unpacked extension's ID from the public key in `manifest.json` (`key`), so this repository's unpacked extension is always `ckioegjgceepppndcpginpdggakaoiok`. The helper only answers the IDs listed in `windows/net.scplegacylab.discord_status.json` and the Firefox add-on ID in `windows/net.scplegacylab.discord_status.firefox.json`.

- After a store accepts the extension, add its store ID to `STORE_IDS` in `tools/write-manifests.mjs`, run `node tools/write-manifests.mjs`, then build a new release.
- A fork that wants its own ID runs `node tools/write-manifests.mjs --new-key`. The private key is written to `private/`, which is ignored by git. Never commit it.

### Packaging

```
python tools/package.py --out dist
```

writes the player download (extension, helper, installer, readme, licences) and the three store uploads (Chrome Web Store, Microsoft Edge Add-ons, Firefox Add-ons). The store copies leave out the `key` field; Firefox gets an add-on ID and background scripts.

### Tests

```
node --test test/
```

runs the status rules, the page script against a stand-in page, and the real helper against a stand-in Discord on a private pipe (`SCPLL_DISCORD_IPC`). It never connects to a real Discord app. The helper tests need Windows and a built helper; elsewhere they are skipped.

## Problems and ideas

Please use the [issue tracker](https://github.com/Epikgamerissus/SCPLL-DISCORDRPC/issues). See `CONTRIBUTING.md` for changes.

## Licence

The code is under the MIT licence (`LICENSE`). Third-party code is listed in `THIRD_PARTY_NOTICES.md`.

This project is not affiliated with Northwood Studios or Discord. *SCP: Secret Laboratory* is a game by Northwood Studios. No game art is included here; images used on Discord are uploaded to the Discord application separately.
