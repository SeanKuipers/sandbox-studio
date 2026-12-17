# T3 Code integration guide

This guide sets up **`AI_BACKEND=t3-sandbox`**, the recommended way to let guests use the AI subscriptions you already have in [T3 Code](https://github.com/pingdotgg/t3code) (Claude, Codex, Gemini/Antigravity) **without** giving their agents access to your host.

It also covers the alternatives, `cli-sandbox` and `t3-host`, and when to choose them.

---

## How `t3-sandbox` works

```mermaid
sequenceDiagram
  participant B as Guest browser
  participant S as Sandbox Studio (host, 127.0.0.1:4173)
  participant C as sandbox-studio-t3 container
  B->>S: POST /api/projects/:id/chat
  S->>C: docker exec -i sandbox-studio-t3 t3 project add --base-dir /sandbox-t3 --title <name> /workspaces/<ownerId>/<projectId>
  S->>C: docker exec -i … t3 thread start --base-dir /sandbox-t3 --title <name> --wait --json [--provider P --model M] <dir> -   (prompt on stdin)
  C-->>S: JSON (threadId + reply)
  S->>S: diff workspace file mtimes → "changed files"
  S-->>B: assistant reply + changed files
  Note over S,C: Later turns: t3 thread send --base-dir /sandbox-t3 --wait --json <threadId> -
```

- The container `sandbox-studio-t3` (set by `SANDBOX_T3_CONTAINER`) runs `t3 serve --base-dir /sandbox-t3 --host 127.0.0.1 --no-browser` as the non-root `sandbox` user (UID/GID `1001`).
- It mounts **only**:
  - `./workspaces` → `/workspaces` (guest project files, read-write)
  - the named volume `sandbox_t3_state` → `/sandbox-t3` (T3's own state; `T3CODE_HOME=/sandbox-t3`)
  - your host `t3` binary → `/usr/local/bin/t3`, **read-only**
- Studio reaches it only through `docker exec`. Each project lives at `/workspaces/<ownerId>/<projectId>` inside the container, the same layout as `WORKSPACES_DIR` on the host.
- The first message of a project starts a new T3 thread and stores its id, so later messages continue the same thread.
- Hardening comes from `docker-compose.yml`: `cap_drop: [ALL]`, `no-new-privileges:true`, `pids_limit: 256`, `mem_limit: 2g`, `cpus: 2.0`. See [SECURITY_MODEL.md](SECURITY_MODEL.md).

---

## Prerequisites

- Docker Engine with the Compose plugin.
- A working `t3` binary on the host. Find its path with `command -v t3` and resolve symlinks with `readlink -f "$(command -v t3)"`.
- Node.js ≥ 20.11 on the host to run Studio itself (see the next section).
- Your AI subscriptions, which you will sign in to **again inside the sandbox**.

### Why Studio must run on the host for `t3-sandbox`

The `t3-sandbox` and `cli-sandbox` drivers call the `docker` CLI. The `studio` service in `docker-compose.yml` intentionally has **no Docker CLI and no `/var/run/docker.sock` mount**, because anything with access to the Docker socket is effectively root on the host. So:

- **Studio** runs on the host: `npm install && npm run build && npm start`, as a normal user in the `docker` group, bound to `127.0.0.1`.
- **The sandbox** runs through Compose: `docker compose --profile t3 up -d sandbox-t3`.

> If you decide to give a containerized Studio access to the Docker socket anyway, understand that a compromise of the Studio process then means root on the host. That is not a supported configuration.

---

## Step-by-step setup

### 1. Build the hardened runner image

```bash
docker build -f Dockerfile.sandbox -t sandbox-studio-runner:latest .
```

The image is based on `node:22-bookworm-slim` with `git`, `python3` and `curl`. By default it also installs the Claude Code and Codex CLIs. To leave them out:

```bash
docker build -f Dockerfile.sandbox \
  --build-arg INSTALL_CLAUDE_CLI=false \
  --build-arg INSTALL_CODEX_CLI=false \
  -t sandbox-studio-runner:latest .
```

(`docker compose --profile t3 up --build` also builds it, tagged `sandbox-studio-runner:latest`.)

### 2. Point Compose at your host `t3` binary

Add the **resolved** path to `.env`:

```bash
HOST_T3_BIN=/path/to/t3
```

If `HOST_T3_BIN` is not set, Compose falls back to `/usr/local/bin/t3`.

> The binary is bind-mounted read-only into a Debian bookworm image, so it must run there on its own: a self-contained executable, or a script whose interpreter (for example `node`) exists in the image. If `t3` is a symlink into a package directory with other files next to it, mount the real file, or install T3 inside a derived image instead.

### 3. Prepare workspace permissions

The sandbox runs as UID `1001`, and Studio (on the host) creates project folders as your user. Both need to write to `./workspaces`. Pick one:

- Run Studio as a user with UID 1001, **or**
- give a shared group write access, e.g. `sudo chgrp -R 1001 workspaces && sudo chmod -R g+rwX workspaces && sudo find workspaces -type d -exec chmod g+s {} +`.

If the AI "succeeds" but no files change, check permissions first.

### 4. Start the sandbox container

```bash
docker compose --profile t3 up -d sandbox-t3
docker compose --profile t3 logs -f sandbox-t3   # watch t3 serve start up
docker exec -it sandbox-studio-t3 t3 --version   # sanity check
```

### 5. Authenticate providers **inside** the sandbox

The sandbox does **not** share credentials with your host. That is deliberate: guests' agents never see your host tokens. Sign in once inside the container:

```bash
docker exec -it sandbox-studio-t3 bash
# now you are the non-root `sandbox` user, HOME=/home/sandbox, T3CODE_HOME=/sandbox-t3
claude        # complete the Claude login flow (Claude Pro/Max)
codex login   # complete the ChatGPT login flow (Plus/Pro)
# …and any other provider your T3 setup uses
exit
```

Use T3's own provider/auth commands as well if your T3 version has them (`t3 --help`).

**Make sure credentials survive a container rebuild.** Only `/sandbox-t3` is a named volume by default. Provider CLIs often keep their logins under `$HOME` (`/home/sandbox/.claude`, `/home/sandbox/.codex`, …), which is lost when the container is **recreated** (a plain restart keeps it). To persist it, add a `docker-compose.override.yml` (gitignore it if you like):

```yaml
services:
  sandbox-t3:
    volumes:
      - sandbox_t3_home:/home/sandbox:rw
volumes:
  sandbox_t3_home:
```

Check with `docker compose --profile t3 up -d --force-recreate sandbox-t3` and confirm you are still signed in.

> Treat these volumes as secrets: they hold your subscription tokens. Never commit them, and never mount them into anything else.

### 6. Configure Studio

In `.env`:

```bash
AI_BACKEND=t3-sandbox
SANDBOX_T3_CONTAINER=sandbox-studio-t3   # must match container_name in docker-compose.yml
SANDBOX_T3_BASE_DIR=/sandbox-t3          # passed as --base-dir to every t3 command
SANDBOX_TURN_TIMEOUT_MS=180000           # per chat turn (5 000–600 000 ms)

# Only expose the providers you want guests to spend:
AI_ALLOWED_PROVIDERS=claude,codex
# Optional defaults for the picker:
AI_DEFAULT_PROVIDER=claude
AI_DEFAULT_MODEL=claude-sonnet-4-5
```

Restart Studio (`npm start`). The admin panel shows the backend status:

- ✅ `Connected to isolated T3 sandbox container (<t3 version>)`
- ❌ `Docker sandbox container "sandbox-studio-t3" is not running. Start it with: docker compose --profile t3 up -d`

### 7. Configure `AI_ALLOWED_PROVIDERS`

The picker's T3 catalog includes these provider ids:

| id | Shown as | Models offered in the picker |
| --- | --- | --- |
| `default` | T3 Default | `default`: whatever default your sandboxed T3 server uses |
| `claude` | Claude (via T3) | `claude-sonnet-4-5`, `claude-opus-4-1` |
| `codex` | Codex (via T3) | `gpt-5-codex`, `gpt-5` |
| `antigravity` | Gemini / Antigravity (via T3) | `gemini-2.5-pro`, `gemini-2.5-flash` |

Rules:

- Empty `AI_ALLOWED_PROVIDERS` exposes **all** of them.
- Matching ignores case. `default` is **always** kept, because it lets T3 use its own default.
- If nothing in your list matches, only `default` is shown.
- `--provider`/`--model` are passed to `t3 thread start` only when both are set and not `default`. A model on its own is passed as `--model`. Provider and model are fixed when the thread starts; later messages reuse the thread.

> The allowlist controls what the **UI** offers. Credentials you never log into inside the sandbox can't be used at all, which is the strongest guarantee. Log in only to the subscriptions you are happy to share.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| "container is not running" | `docker compose --profile t3 up -d sandbox-t3`; check `docker ps`. |
| "Docker CLI unavailable" | Studio cannot run `docker`. Run Studio on the host, as a user in the `docker` group. |
| "t3 CLI returned an error" | `HOST_T3_BIN` is wrong or not runnable in the image (see step 2). Try `docker exec -it sandbox-studio-t3 t3 --version`. |
| Turn times out | Raise `SANDBOX_TURN_TIMEOUT_MS` (max 600000), or check provider login inside the container. |
| Reply is fine but no files changed | Workspace permissions for UID 1001 (step 3). |
| Logged out of providers after an update | Persist `/home/sandbox` (step 5). |

---

## Choosing a backend

| | `t3-sandbox` | `cli-sandbox` | `t3-host` |
| --- | --- | --- | --- |
| Agent runs as | non-root `sandbox` (1001) in a container | non-root `sandbox` in a fresh container | **your host user** |
| Container lifetime | long-running (`sandbox-studio-t3`) | `docker run --rm` for each turn | n/a |
| Filesystem visible to agent | all of `./workspaces` + `/sandbox-t3` | **only the current project** (`/workspace`) + `sandbox-studio-cli-auth` volume | **everything your host user can read** |
| Capabilities / privileges | `cap_drop: ALL`, `no-new-privileges` | `--cap-drop=ALL`, `--security-opt=no-new-privileges:true` | host defaults |
| Resource limits | compose: 2 GB RAM, 2 CPUs, 256 PIDs | `SANDBOX_MEMORY_LIMIT` (1g), `SANDBOX_CPU_LIMIT` (1.5), `SANDBOX_PIDS_LIMIT` (256) | none |
| Network | `sandbox-studio-net` bridge (outbound internet) | `SANDBOX_DOCKER_NETWORK` (default `sandbox-studio-net`) | host network |
| Providers | everything T3 supports | `claude`, `codex` | everything T3 supports |
| Conversation memory | real T3 thread (persisted thread id) | last 6 messages re-sent as context | real T3 thread |
| Credentials | logged in once inside the sandbox | `sandbox-studio-cli-auth` volume (see below) | **your host T3 credentials** |
| Recommended? | ✅ yes | ✅ yes, if you don't use T3 | ⚠️ testing / one trusted user only |

### `cli-sandbox` details

Each turn runs:

```text
docker run --rm -i --cap-drop=ALL --security-opt=no-new-privileges:true \
  --memory=$SANDBOX_MEMORY_LIMIT --cpus=$SANDBOX_CPU_LIMIT --pids-limit=$SANDBOX_PIDS_LIMIT \
  --workdir=/workspace \
  -v <host project dir>:/workspace:rw \
  -v sandbox-studio-cli-auth:/home/sandbox/.auth:rw \
  [--network $SANDBOX_DOCKER_NETWORK] \
  $SANDBOX_DOCKER_IMAGE \
  claude -p --model <model> --permission-mode acceptEdits --output-format text
  # or: codex exec --model <model> --full-auto -
```

- Models: `claude` → `sonnet` (default) / `opus`; `codex` → `gpt-5-codex` (default) / `o4-mini`.
- The status check needs the image to exist: `docker build -f Dockerfile.sandbox -t sandbox-studio-runner:latest .`
- Only `/home/sandbox/.auth` persists between turns (named volume `sandbox-studio-cli-auth`). The CLIs keep logins in `~/.claude` / `~/.codex` by default, which disappear with each `--rm` container. To persist logins, build a derived image that sends the CLI config into the auth volume, for example:

  ```dockerfile
  FROM sandbox-studio-runner:latest
  ENV CLAUDE_CONFIG_DIR=/home/sandbox/.auth/claude \
      CODEX_HOME=/home/sandbox/.auth/codex
  ```

  Then sign in once with an interactive run that uses the same volume:
  `docker run --rm -it -v sandbox-studio-cli-auth:/home/sandbox/.auth <your-image> claude`
  Check the environment variable names against your CLI version's docs.

### `t3-host` details

Studio runs `T3_BIN` (default `t3`) **directly on the host**, passing `--base-dir $T3_BASE_DIR` when it is set, against the project's **host** path. The agent then has your user's full permissions: your home directory, SSH keys, other repos, and the Docker socket if you're in the `docker` group. The status message says so explicitly. Use it only for local testing or for a user you would trust with a shell on the machine. Setting `T3_BASE_DIR` to a separate directory at least keeps these threads apart from your personal T3 projects, but it is **not** isolation.
