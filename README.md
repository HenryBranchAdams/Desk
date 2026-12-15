# Desk

<img src="./apps/web/public/desk.svg" width="76" height="76" alt="" align="right" />

**Open a folder. Put a team of AI agents to work.**

Desk is a desktop workspace for running projects with AI. Ask Codex to compare venues for your next offsite while Claude Code turns a folder of interviews into a book outline. Give instructions in plain language and keep the results in files you own.

> **The Monday morning test**
>
> With 30 projects and 12 agents in motion, can you spot the three decisions that need you in 15 seconds?

[Run Desk from source](#run-the-desktop-app) · [User guide](./docs/user/desk.md) · [Roadmap](#roadmap) · [Source code](https://github.com/HenryBranchAdams/Desk/tree/feat/desk)

**Desk is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code).** Thanks to the T3 Code team and contributors for the desktop foundation and agent integrations. Desk is independent of T3 Tools, Inc., which does not endorse or maintain it. [MIT license](./LICENSE) · [Trademark policy](./TRADEMARK.md)

![Desk shows the agent’s venue recommendation next to a shortlist with capacity and price for each space.](./docs/screenshots/desk-venues.png)

_A team offsite with simulated agents. Only one venue fits all 60 guests. You decide whether to draft the invitation._

## What you can do today

- **Delegate from the page.** Highlight a passage in a PDF or select a spreadsheet cell. Ask an agent a question and read the answer beside the original.
- **Keep projects moving in parallel.** Open **Catch me up** to see what changed across your folders. Use the **Decision queue** to answer the questions holding up work.
- **Give the next project a head start.** Save instructions once for a whole folder of projects. A teammate can open your drafts and instructions without installing Desk.

| Project overview                                                                                                                                                               | Saved invitation                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [![Desk highlights the venue decision while a workshop task runs and the guest list is complete.](./docs/screenshots/desk-overview.png)](./docs/screenshots/desk-overview.png) | [![Desk opens Invitation.md beside the conversation. The invitation is saved and ready to review.](./docs/screenshots/desk-invitation.png)](./docs/screenshots/desk-invitation.png) |

## Roadmap

### From download to first assignment in minutes

We’re aiming for one setup screen and no terminal. Sign in with ChatGPT, Claude, or Gemini where supported, choose a folder, and give your first assignment.

### One inbox for people and agents

> Can we still launch on Friday?

Imagine opening **Desk Inbox** and finding that message, the latest schedule, and a draft reply together. Ask an agent to check what’s still outstanding or hand the question to a teammate with the relevant files. You decide what gets sent.

We’ll start with messages you select, then Gmail. Your corrections will teach Desk which requests to surface first. We’re also exploring Slack, GitHub, and Linear.

### Teach Desk as you work

“Lead with a customer quote.” Apply that edit once, save it for this folder, or make it part of every launch. Keep the playbook in ordinary files that teammates and other agents can read.

### See what a change will touch

Move a launch date and see which drafts and assignments still use the old one. Test new instructions on past examples before rolling them out. Compare playbook versions, see who changed what and why, and restore an earlier version.

**The next project should start with everything you chose to keep from the last one.**

## Run the desktop app

Use the `feat/desk` branch. Install Git and [Vite+](https://viteplus.dev/guide/) first. On macOS, install the Xcode Command Line Tools. Vite+ selects the pinned Node version.

```sh
git clone --branch feat/desk https://github.com/HenryBranchAdams/Desk.git
cd Desk
vp i --frozen-lockfile
vp run build:desktop
```

From the repository root, launch with a separate profile. Repeat this block to reopen it.

```sh
(
  umask 077
  profile="$HOME/.desk"
  mkdir -p "$profile/desktop" "$profile/data" || exit 1
  export T3CODE_HOME="$profile/data" T3CODE_DEV_APP_DATA_DIR="$profile/desktop"
  export T3CODE_DEV_SEED=0 T3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD=0
  export T3CODE_DISABLE_AUTO_UPDATE=1 T3CODE_TELEMETRY_ENABLED=false DO_NOT_TRACK=1
  if [ "$(uname)" = Linux ]; then
    export XDG_DATA_HOME="$profile/share" XDG_CONFIG_HOME="$profile/config"
  fi
  vp run start:desktop
)
```

1. Finish setup or choose **Start without an agent** to explore your files.
2. The app opens in Code on first launch. Turn on **Settings → Labs → Desk**, then choose **Open folder**. An ordinary folder works.
3. Use **Catch me up** for recent changes and **Decision queue** for requests. Open a task to check its sources. Switch between **Desk** and **Code** from the sidebar or command palette.

New Desk assignments start in **Supervised** mode. Existing conversations keep their permissions. A separate profile keeps app settings apart, but it does not restrict what an agent can access. Review the destination and [permissions](./docs/user/permission-modes.md) before sending.

[Read the Desk guide](./docs/user/desk.md) · [Development setup](./docs/operations/00_development.md)

## Keep upstream updates separate

The original upstream baseline is `ea553a33d04d29cab11107a899dd9c453e737da2`. The private repository's initial README commit is retained in the branch history. In a fresh clone, configure the public source for fetching only.

```sh
git remote add upstream https://github.com/pingdotgg/t3code.git
git remote set-url --push upstream disabled://upstream
git config --local remote.pushDefault origin
git fetch upstream
```

Test upstream changes on a separate local branch. Keep product changes on the private feature branch. The existing `work` settings and shortcut identifiers remain stable for compatibility with earlier profiles.
