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

## Where the questions of the agents work

In a session the agents ask you what only you can say, and the app runs that round by round. The agents hand their questions in, and read your answers, with tools the app serves to them. The app serves these tools only to an agent that runs inside its sandbox:

| System  | Sandbox                                   | Questions of the agents                                    |
| ------- | ----------------------------------------- | ---------------------------------------------------------- |
| macOS   | Built in.                                 | Work.                                                      |
| Linux   | Needs `bwrap` (the `bubblewrap` package). | Work with `bwrap` installed; without it, they do not.      |
| Windows | None.                                     | Do not work: the agents have no tool to hand them in with. |

Where there is no sandbox, a session still starts and you can still write to each agent, but nothing fences the agents in, and the rounds of questions do not run.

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
