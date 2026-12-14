# Desk

<img src="./apps/web/public/desk.svg" width="76" height="76" alt="" align="right" />

Desk is a desktop app for delegating work from your folders. See which decisions need you, inspect the files behind an answer, and leave a handover someone can read without opening the app.

**Private, unofficial fork based on the [T3 Code source](https://github.com/pingdotgg/t3code).** Desk is independent of T3 Tools, Inc., which does not maintain or endorse it. See the [license](./LICENSE) and [trademark policy](./TRADEMARK.md).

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
