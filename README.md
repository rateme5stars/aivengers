# aivengers

An Electron application with React and TypeScript

## Recommended IDE Setup

- [VSCode](https://code.visualstudio.com/) + [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) + [Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)

## Project Setup

### Install

```bash
$ npm install
```

### Development

```bash
$ npm run dev
```

### Build

```bash
# For windows
$ npm run build:win

# For macOS
$ npm run build:mac

# For Linux
$ npm run build:linux
```

## Grok Build: plan usage and effort

What the app can show of Grok depends on the channel Grok runs on, not on how it was installed:

| Channel                                   | Plan usage                                                                              | Effort                                                               |
| ----------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| stable (`grok update --stable`)           | Not shown: `grok usage` refuses on this channel, and the Grok card shows Grok's reason. | Offered, as Grok lists it.                                           |
| unified (`grok update --channel unified`) | Shown, read from `grok usage --json`.                                                   | Not offered: Grok's background service ignores `--reasoning-effort`. |

Models, permission modes and sessions work on both channels. After switching to unified, sign in again with `grok login`: the background service keeps its own sign-in.

If the stable channel later answers `grok usage --json`, the app shows its usage with no change.

Checked with Grok 1.0.116 (stable) and 2.0.25 (unified).

# aivengers
