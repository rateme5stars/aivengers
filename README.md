# AIvengers

Several agent CLIs work on one project, in one room, and you stay in charge.

AIvengers is a desktop app that runs the agent CLIs you already use (Claude Code, Codex, Antigravity, Grok) side by side on the same folder. You talk to all of them or to one, they can ask each other what they are doing, and the operating system keeps them away from the files you close.

![The Room: one agent asks another to confirm its part of the work, and gets its answer](docs/images/room.png)

## What it does

- **One room for every agent.** Write to all of them, or to one with `@name`. Each agent knows who else is in the session and can ask another what it is working on.
- **A whiteboard everyone reads.** Notes you or an agent write there are told to every agent again when they change.
- **A fence held by the operating system.** Tick the files and folders the agents must not read. The limit is a sandbox around each CLI, not a line in a prompt.
- **A team you can change while it works.** Add an agent, swap one for another, remove one, or send one on a break. When an agent leaves or fails, its work can be handed over to another.
- **Your permission, in one place.** What a CLI asks before it runs a command or changes a file comes to you in a dialog. The model, effort and permission mode of each agent can be changed from its chat.
- **A dashboard you can read.** What is left of each plan, and tokens, tool calls, failed turns, run time and context size for each agent and for each turn, as the CLIs themselves count them.
- **A terminal in the project folder**, next to the agents.

AIvengers brings no model and no account of its own. It starts the CLIs installed on your machine, with your own logins and settings.

## Requirements

- macOS, or Ubuntu 22.04 or 24.04. macOS is where the app is tested with the real CLIs. See [Known limits](#known-limits) for Linux and Windows.
- On Linux, `bwrap` (the `bubblewrap` package) for the fence.
- Node.js 24 or later.
- At least one of these CLIs, installed and signed in:

  | CLI         | Command  |
  | ----------- | -------- |
  | Claude Code | `claude` |
  | Codex       | `codex`  |
  | Antigravity | `agy`    |
  | Grok        | `grok`   |

A CLI that is not installed shows as unavailable in the app; the others work without it.

## Install and run

```bash
git clone https://github.com/rateme5stars/aivengers.git
cd aivengers
npm install
npm run dev
```

To build an app you can keep in Applications:

```bash
npm run build:mac
```

The build is not notarized. An app you build yourself opens on your own machine; there is no signed download yet.

## A first session

1. Choose the folder of your project.
2. Tick what the agents must not read.
3. Choose **Free**, then add the agents you want: several of the same CLI are fine. Give each a model, an effort and a permission mode. What every agent should know goes in the shared context; what only one should know goes in its own box. Each CLI shows what is left of your plan.

   ![Before the session starts: the shared context, the choice to start without the fence, what is left of each plan, and the agents of the session](docs/images/setup.png)

4. Start the session and write in the Room. `@all` is for every agent, `@name` for one.

When a CLI asks before it acts, you decide in a dialog. Rules for the whole team go on the whiteboard.

The Dashboard shows what the session has used so far: what is left of each plan, tokens and tool calls for each agent, and a table with every turn, also for agents that have left:

![The Dashboard: tokens and tool calls by agent, the share of each CLI, and a table of turns, run time, context and cost](docs/images/dashboard.png)

A session is kept when you close it. Opening it again goes on with the same conversation in each CLI.

## What the fence does, and what it does not

Each CLI runs inside a sandbox of the operating system: `sandbox-exec` on macOS, `bwrap` on Linux.

Inside the fence an agent can:

- read and write the project, except the paths you ticked;
- read the system and the tools on your `PATH`;
- read and write its own CLI's files and the temporary folders.

It cannot:

- read or write the paths you closed, or files that hold secrets by their name, such as `.env` and private keys;
- read your personal folders outside the project, beyond what its own CLI needs;
- write anywhere else on the machine.

What the fence does **not** do:

- **It does not limit the network.** A CLI must reach its model, so the sandbox leaves the network open. An agent that can read a file can send it somewhere.
- **It does not review what an agent writes inside the project.** Use the permission mode of each CLI, and git, for that.
- **It does not exist on Windows, nor on a Linux that forbids `bwrap`.** There the app says that nothing holds the agents to the list.

**You can start a session without the fence.** Tick "Start without the fence" in the form of a new session and confirm it: the agents then run as they do in a terminal, read and write whatever your account can, and are only told of the paths you closed and asked to leave them alone. The session shows "No fence" for as long as it lasts, and the choice cannot be changed once it has started.

On Linux, a write outside what the fence allows is not always refused: under a personal folder it goes to memory and is gone when the command ends. Your files are not touched, but the agent is not told.

## Known limits

- **Tested with the real CLIs on macOS only.** On Ubuntu 22.04 and 24.04 (arm64) the app runs from source, its tests pass against a fake CLI, and the fence holds a program to the list; the real CLIs, x64 and the packaged app have not been tried there. Windows is untested and has no fence.
- **Ubuntu 24.04 forbids `bwrap` until you allow it.** AppArmor keeps a program without rights from making a user namespace. Until it is allowed (`sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`, or an AppArmor profile for `bwrap`), the app runs the agents without a fence.
- **No signed download.** You run from source or build the app yourself.
- **Codex and Grok take a permission mode only when they start.** Between two turns the app restarts the CLI for you, on the same conversation; during a turn the change is refused. Claude Code and Antigravity take it at once.
- **The model and the effort of an agent change between turns**, not during one.
- **A CLI that stays silent is not ended for you.** Stop its turn yourself.
- **Cost shows only for Claude Code**, the one CLI that reports it. It is the price at API rates, not what a subscription charges.

## Roadmap

Only the **Free** mode runs today: you lead, the agents follow. Two more modes are planned and show as "Coming soon": **Greenfield**, where the agents take a new project from an idea to a plan, and **Brownfield**, for work on an existing codebase.

## Development

```bash
npm run typecheck   # TypeScript, main and renderer
npm run lint        # ESLint
npm test            # unit tests (Vitest)
npm run test:e2e    # the whole app against a fake CLI (Playwright)
```

Sessions and settings are kept in `~/.aivengers`.

## License

[MIT](LICENSE)
