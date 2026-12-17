# Sandbox Studio

**A friendly, self-hosted AI website studio for sharing your server's T3 Code and AI subscriptions with the people you trust, without giving them your server.**

You already pay for Claude, ChatGPT or Gemini and run [T3 Code](https://github.com/pingdotgg/t3code) on a home server. Your partner, a friend or your kid wants to "make a little website with AI". Handing them SSH access or your T3 login would expose your whole machine. Sandbox Studio sits in between:

- They sign in to a simple web UI over your **private Tailscale network**.
- They chat with an AI that builds a small website in **their own sandboxed workspace**.
- They see it in a **live preview** and can share it with a **temporary link**.
- The AI agents run in a **hardened Docker container** that sees only the guest workspaces. Your home folder, SSH keys, Docker socket and other projects stay out of reach.

```
 Partner's phone / laptop                     Your home server
 ┌─────────────────────┐   Tailscale (WireGuard)   ┌──────────────────────────────────────────────┐
 │  https://<your-      │  ───────────────────────▶ │  tailscale serve :443                        │
 │  machine>.<your-     │      HTTPS, tailnet only  │        │                                     │
 │  tailnet>.ts.net     │                           │        ▼  127.0.0.1:4173                     │
 └─────────────────────┘                            │  Sandbox Studio (Node/Express + React)       │
                                                    │   • auth, quotas, rate limits                │
                                                    │   • path-confined file API                   │
                                                    │   • sandboxed previews (/preview, /s/<token>)│
                                                    │        │  docker exec / docker run           │
                                                    │        ▼                                     │
                                                    │  ┌──────────────────────────────────────┐    │
                                                    │  │ Docker sandbox (non-root, cap_drop   │    │
                                                    │  │ ALL, no-new-privileges, mem/CPU/PID  │    │
                                                    │  │ limits)                              │    │
                                                    │  │   t3 serve  /  claude  /  codex      │    │
                                                    │  │   mounts: ./workspaces + own state   │    │
                                                    │  └──────────────────────────────────────┘    │
                                                    └──────────────────────────────────────────────┘
```

```mermaid
flowchart LR
  G[Guest browser] -- "HTTPS via tailnet" --> TS["tailscale serve :443"]
  TS --> S["Sandbox Studio<br/>127.0.0.1:4173"]
  S -- "AI_BACKEND=t3-sandbox<br/>docker exec" --> T3["sandbox-studio-t3<br/>t3 serve (non-root)"]
  S -- "AI_BACKEND=cli-sandbox<br/>docker run --rm" --> CLI["Ephemeral container<br/>claude / codex"]
  S -- "AI_BACKEND=api<br/>HTTPS" --> API["OpenAI-compatible / Anthropic API"]
  T3 --> W[("./workspaces")]
  CLI --> W
  S --> W
  S --> D[("./data")]
```

## Features

- **Chat-to-website studio**: start from a template (Blank Canvas, Event / Party Invite, Personal Links Page, Mini Quiz / Game) and ask the AI for changes in plain language.
- **Live preview** of every project, served in an opaque-origin browser sandbox so generated JavaScript cannot touch your Studio session.
- **Temporary websites**: projects can expire automatically (`DEFAULT_TEMP_TTL_HOURS`, 168 h by default) and expired ones are cleaned up every 15 minutes.
- **Share links** (`/s/<token>/`): one click gives you a link you can copy, and you can revoke it at any time.
- **File browser and editor**, plus a ZIP download of a project.
- **Multi-user with an admin panel**: the admin creates guest accounts, can disable them, and can link a user to a Tailscale login.
- **Quotas**: projects per user, maximum file size and maximum project size.
- **Five AI backends**, from fully sandboxed T3 Code to a no-credentials demo mode.
- **Secure defaults**: binds to `127.0.0.1`, scrypt password hashing, HMAC-signed HttpOnly cookies, login and chat rate limiting, strict path and symlink confinement.

## AI backends

Set the backend with `AI_BACKEND` in `.env`.

| Backend | What it runs | Isolation | Best for |
| --- | --- | --- | --- |
| **`t3-sandbox`** (recommended) | A dedicated `t3 serve` inside the long-running, hardened `sandbox-studio-t3` container. Studio talks to it with `docker exec … t3 thread start/send`. | Docker sandbox | Sharing **all** your T3 providers (Claude, Codex, Gemini/Antigravity) safely |
| **`cli-sandbox`** | A fresh `docker run --rm` container for each chat turn, running `claude -p` or `codex exec` against only that project's folder. | Docker sandbox (ephemeral) | Claude Code / Codex without T3 |
| **`api`** | Direct HTTP calls to an OpenAI-compatible endpoint (OpenAI, OpenRouter, Ollama, vLLM…) or the Anthropic Messages API. The model gets only four tools (`list_files`, `read_file`, `write_file`, `delete_file`) and **no shell**. | Path-confined file API | Pay-as-you-go API keys or local models |
| **`t3-host`** | Calls your **host's** `t3` binary (`T3_BIN`) directly. | ⚠️ **None**: agents run as your host user | Testing, or a single highly trusted user |
| **`demo`** (default) | A built-in assistant that makes simple edits with no credentials. | n/a | Trying out the UI |

See [docs/T3_INTEGRATION.md](docs/T3_INTEGRATION.md) for setup and [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md) for the tradeoffs.

## Quickstart

Requirements: Node.js ≥ 20.11 (22 recommended), npm. Docker is needed for the sandboxed backends, and Tailscale for remote access.

### 1. Local development (demo mode)

```bash
git clone https://github.com/SeanKuipers/sandbox-studio.git
cd sandbox-studio
cp .env.example .env
npm install
npm run dev
```

- Web UI (Vite): http://127.0.0.1:5173. It proxies `/api`, `/preview` and `/s` to the API on port 4173.
- Sign in with `ADMIN_USERNAME` / `ADMIN_PASSWORD` from `.env`, then **change the password right away**.

To run a production build on the host:

```bash
npm run build
npm start          # serves API + built UI on http://127.0.0.1:4173
```

### 2. Docker Compose

```bash
cp .env.example .env
# Edit .env: set SESSION_SECRET (openssl rand -hex 32), ADMIN_PASSWORD, PUBLIC_ORIGIN
docker compose up -d --build
```

The `studio` service publishes **only** to `127.0.0.1:4173` and persists `./data` and `./workspaces`.

> **Note:** the `studio` container image has no Docker CLI and no Docker socket, by design. In this setup use `AI_BACKEND=api` or `demo`. For `t3-sandbox` / `cli-sandbox`, run the Studio process on the host (`npm run build && npm start`) and use Compose only for the sandbox container. See [docs/T3_INTEGRATION.md](docs/T3_INTEGRATION.md).

### 3. Private HTTPS with Tailscale Serve

```bash
./scripts/setup-tailscale.sh
# equivalent to: tailscale serve --bg --https=443 http://127.0.0.1:4173
```

Then set this in `.env` and restart:

```bash
PUBLIC_ORIGIN=https://<your-machine>.<your-tailnet>.ts.net
```

Invite your guest to your tailnet (or [share the machine](https://tailscale.com/kb/1084/sharing)), create an account for them in the admin panel, and send them the URL.

> Use **`tailscale serve`**, not `tailscale funnel`. Funnel publishes the Studio to the public internet. See [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md#tailscale-serve-vs-funnel).

### 4. Turn on real AI (recommended: `t3-sandbox`)

```bash
docker build -f Dockerfile.sandbox -t sandbox-studio-runner:latest .
echo 'HOST_T3_BIN=/path/to/t3' >> .env
docker compose --profile t3 up -d sandbox-t3
# authenticate providers inside the sandbox, then:
# AI_BACKEND=t3-sandbox  AI_ALLOWED_PROVIDERS=claude,codex
```

Full walkthrough: [docs/T3_INTEGRATION.md](docs/T3_INTEGRATION.md).

## UX overview

> Screenshots are coming soon. Contributions welcome.

1. **Sign in**: a simple username/password screen. Accounts are created by the admin; there is no public sign-up.
2. **Dashboard**: your projects as cards, a "New project" flow with template picker and expiry choice, and the admin panel (users, project overview, AI backend health).
3. **Workspace**: chat with the AI on the left. On the right are three tabs:
   - **Preview**: a live, sandboxed iframe of the site, plus an "open in new tab" button.
   - **Files**: browse, edit, create and delete files, or download everything as a ZIP.
   - **Settings**: rename, change expiry, turn the share link on or off and copy it.
4. The provider/model picker shows only what the admin allowed through `AI_ALLOWED_PROVIDERS`.

## Configuration reference

Everything is configured in `.env` (see [`.env.example`](.env.example)). The most important settings:

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `4173` | Bind address. Keep it on localhost and expose it with Tailscale Serve. |
| `PUBLIC_ORIGIN` | `http://<HOST>:<PORT>` | Base URL used for share links. Also makes cookies `Secure` when it is `https://`. |
| `SESSION_SECRET` | random per boot | HMAC key for session cookies. If unset, everyone is logged out on restart. |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` / `ADMIN_DISPLAY_NAME` | `admin` / — / `Admin` | Initial admin account created on first boot. |
| `TRUST_TAILSCALE_HEADERS` | `false` | Password-less login using the `Tailscale-User-Login` header. Read the security doc first. |
| `DATA_DIR` / `WORKSPACES_DIR` | `./data` / `./workspaces` | App database and guest project files. |
| `MAX_PROJECTS_PER_USER` | `20` | Quota. |
| `MAX_FILE_SIZE_BYTES` / `MAX_PROJECT_SIZE_BYTES` | 2 MiB / 50 MiB | Quota. |
| `DEFAULT_TEMP_TTL_HOURS` | `168` | Default project lifetime (`0` = permanent). |
| `AI_BACKEND` | `demo` | `t3-sandbox`, `cli-sandbox`, `api`, `t3-host` or `demo`. |
| `AI_DEFAULT_PROVIDER` / `AI_DEFAULT_MODEL` | — | Defaults shown in the picker. |
| `AI_ALLOWED_PROVIDERS` | all | Comma-separated allowlist, e.g. `claude,codex,antigravity`. |
| `SANDBOX_*` | see `.env.example` | Image, container name, resource limits, network and turn timeout for the sandboxed backends. |
| `T3_BIN` / `T3_BASE_DIR` | `t3` / — | `t3-host` only. |
| `OPENAI_*` / `ANTHROPIC_*` | — | `api` only. |

## Documentation

- [docs/T3_INTEGRATION.md](docs/T3_INTEGRATION.md): running T3 Code inside the sandbox, and how it compares with `cli-sandbox` and `t3-host`
- [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md): every isolation layer, and the threats it does and does not cover
- [SECURITY.md](SECURITY.md): reporting vulnerabilities, plus a self-hosting checklist
- [CONTRIBUTING.md](CONTRIBUTING.md): development, tests and PR hygiene

## Project layout

```
server/              Express API, auth, workspace manager, AI drivers (server/src/providers)
web/                 React + Vite + Tailwind UI
scripts/             setup-tailscale.sh, check-secrets.mjs
Dockerfile           Studio image
Dockerfile.sandbox   Hardened runner image for t3-sandbox / cli-sandbox
docker-compose.yml   studio service + optional "t3" profile sandbox
```

## License

[MIT](LICENSE)
