# Security model

Sandbox Studio lets semi-trusted people (a partner, friends, family) run AI coding agents on your server. This document explains what protects your host, what each layer stops, and where the limits are.

## Threat model

**Assets we protect**

1. The host OS and your files: home directory, SSH keys, other projects, the Docker socket.
2. Your AI subscription credentials and API keys.
3. Each guest's projects, from other guests.
4. The Studio session itself (cookies, admin API), from code generated inside previews.

**Adversaries we assume**

- A guest who is curious or careless, or whose prompt is hijacked by content the AI reads (prompt injection).
- An AI agent that runs arbitrary commands inside its sandbox.
- JavaScript in a generated website, including a shared site opened by a third party.
- Other devices on your tailnet.

**Out of scope**

- A malicious **admin** (the admin owns the box).
- Kernel or Docker escape zero-days. Containers are a strong barrier but not a VM. If you need that level, run the sandbox inside a VM or under gVisor/Kata.
- Guests spending your subscription quota. Use rate limits, `AI_ALLOWED_PROVIDERS` and the people you choose to invite.

---

## Layer 1: Network exposure

- Studio binds to **`HOST=127.0.0.1`** by default. In Docker Compose the port is published as `127.0.0.1:${PORT}:4173`, so it is never reachable on your LAN or WAN directly.
- Remote access goes through **Tailscale Serve**, which terminates HTTPS on your tailnet hostname and proxies to localhost (`scripts/setup-tailscale.sh`):

  ```bash
  tailscale serve --bg --https=443 http://127.0.0.1:4173
  ```

### Tailscale Serve vs Funnel

| | `tailscale serve` | `tailscale funnel` |
| --- | --- | --- |
| Reachable by | devices on your tailnet (plus people you share the machine with) | **anyone on the internet** |
| Recommended | ✅ yes | ❌ no |

Funnel turns your login page into a public, internet-facing target, and any share link into a public website. If you *must* publish a finished site, download its ZIP and host it on a static host instead.

Tighten it further with [Tailscale ACLs / grants](https://tailscale.com/kb/1018/acls) so guest devices can reach only `<your-machine>:443`.

### `TRUST_TAILSCALE_HEADERS`

When this is `true`, Studio trusts the `Tailscale-User-Login` request header and signs in the user whose **Tailscale login** (set by the admin) matches it, with no password. Tailscale Serve sets that header itself, but **any client that can reach the Studio port directly can forge it**.

Enable it only when **all** of the following are true:

- Studio runs directly on the host with `HOST=127.0.0.1`, so only local processes and `tailscale serve` can reach it.
- No untrusted process on the host can open connections to `127.0.0.1:4173`.
- You are **not** using the Docker Compose `studio` service. There, Studio listens on `0.0.0.0` *inside* the container and is reachable from every container on `sandbox-studio-net`, **including the AI sandboxes**. An agent could then `curl` Studio with a forged header and act as any linked user.

When in doubt, leave it `false`. That is the default.

---

## Layer 2: Docker sandbox (AI agents)

Used by `t3-sandbox` and `cli-sandbox`.

| Control | `t3-sandbox` (`docker-compose.yml`, profile `t3`) | `cli-sandbox` (`docker run` per turn) |
| --- | --- | --- |
| Non-root user | `user: "1001:1001"` (`sandbox`, created in `Dockerfile.sandbox`) | image default `USER sandbox` |
| Linux capabilities | `cap_drop: [ALL]` | `--cap-drop=ALL` |
| Privilege escalation | `security_opt: no-new-privileges:true` (setuid binaries can't gain privileges) | `--security-opt=no-new-privileges:true` |
| Memory | `mem_limit: 2g` | `--memory=$SANDBOX_MEMORY_LIMIT` (default `1g`) |
| CPU | `cpus: 2.0` | `--cpus=$SANDBOX_CPU_LIMIT` (default `1.5`) |
| Processes (fork bombs) | `pids_limit: 256` | `--pids-limit=$SANDBOX_PIDS_LIMIT` (default `256`) |
| Wall-clock | `SANDBOX_TURN_TIMEOUT_MS` (process killed with SIGKILL) | same |
| Mounts | `./workspaces` → `/workspaces`, `sandbox_t3_state` → `/sandbox-t3`, host `t3` binary **read-only** | **only that project's folder** → `/workspace`, plus `sandbox-studio-cli-auth` → `/home/sandbox/.auth` |
| Never mounted | host `$HOME`, `~/.ssh`, host T3/Claude/Codex credentials, `/var/run/docker.sock` | same |
| Network | `sandbox-studio-net` bridge | `SANDBOX_DOCKER_NETWORK` (default `sandbox-studio-net`) |

How Studio runs commands:

- Every subprocess goes through `execFileSafe` (`spawn` with **`shell: false`**). User prompts are passed on **stdin**, never as shell-interpreted arguments, and output is capped at 2 MiB.
- Project paths are built from server-generated ids (`/workspaces/<ownerId>/<projectId>`), not from user input.

Known limits:

- **Outbound internet is allowed.** Agents need it to reach their AI provider. A hijacked agent could send out whatever is inside its sandbox: workspace files, and the provider tokens you logged in with inside the sandbox. Share only subscriptions you're OK with that risk for. Consider egress filtering if you need more.
- **`t3-sandbox` shares one container across all guests.** An agent working on guest A's project can technically read or modify guest B's files under `/workspaces`. If guests must not be able to see each other's work, prefer `cli-sandbox` (one project per container), or run one sandbox per guest.
- **The sandbox network also reaches Studio.** When Studio runs in Compose on `sandbox-studio-net`, agents can make HTTP requests to it. They still need a valid session (see `TRUST_TAILSCALE_HEADERS` above).
- **Studio needs Docker access** to drive the sandboxes. Run it on the host as a dedicated user in the `docker` group. Docker group membership is root-equivalent, so protect that account.

The Studio container itself (`studio` service) also runs with `cap_drop: [ALL]` and `no-new-privileges:true`, as the unprivileged `node` user.

---

## Layer 3: `api` backend (no shell at all)

With `AI_BACKEND=api`, the model never runs commands. It can call four tools that Studio carries out itself: `list_files`, `read_file`, `write_file`, `delete_file`. Every one goes through the same path confinement and quotas as the file editor (Layer 5). The loop stops after 8 tool steps per turn. API keys stay on the server and are never sent to the browser.

---

## Layer 4: Browser preview isolation

Generated websites are untrusted HTML/JS served **from the same origin** as Studio (`/preview/<projectId>/…` and share links `/s/<token>/…`). Without care, a page's script could read Studio cookies or call `/api/*` as the logged-in user.

Every preview and share response sends:

```http
Content-Security-Policy: sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads; default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: https:;
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Cache-Control: no-store
```

The key point is that the CSP `sandbox` directive **deliberately omits `allow-same-origin`**. The browser gives the document an **opaque origin**, even when you open it in its own tab, so its scripts:

- cannot read `document.cookie`, `localStorage` or IndexedDB of the Studio origin;
- cannot make credentialed same-origin `fetch('/api/…')` calls that the server would accept as the user;
- cannot reach into the parent Studio window's DOM.

Scripts, forms, `alert()`, popups and downloads still work, so guests can build games and quizzes. The session cookie is also `HttpOnly`, which adds a second barrier.

Other details:

- Preview routes (`/preview/…`) **require login** and project ownership (or admin). Share routes (`/s/<token>/…`) are public **to anyone who can reach the server**. Tokens are 18 random bytes (base64url), can be revoked by turning sharing off, and stop working when the project expires (HTTP 410).
- The Studio UI itself gets a strict Helmet CSP (`default-src 'self'`, `connect-src 'self'`, `frame-src 'self'`, and so on).

---

## Layer 5: Path and symlink confinement

Every user- or AI-supplied path (file API, `api`-backend tools, preview serving) goes through `resolveSafeWorkspacePath(root, path)`, which:

1. rejects empty paths and paths containing **null bytes**;
2. normalizes `\` to `/` and strips leading `/`, so absolute paths become relative to the project;
3. rejects any `.` or `..` segment (**no traversal**);
4. rejects the restricted names `.git`, `.env` and `.env.*` in any segment;
5. resolves the result and checks that it is still inside the project root;
6. resolves the **real path** of the target, or of its closest existing parent, and rejects it if a **symlink** points outside the real project root.

In addition:

- File listings skip symlinks, `node_modules`, `.git`, `.cache`, `.npm` and `.env*`.
- Project directories are derived from server ids and checked to stay inside `WORKSPACES_DIR`.
- Quotas: `MAX_FILE_SIZE_BYTES` (2 MiB), `MAX_PROJECT_SIZE_BYTES` (50 MiB), `MAX_PROJECTS_PER_USER` (20). JSON bodies are capped at 4 MB.
- Authorization: a project is reachable only by its owner or an admin, and expired projects return 410 and are deleted every 15 minutes.

---

## Layer 6: Authentication and sessions

- **Passwords**: `scrypt` with a random 16-byte salt and a 64-byte key, stored as `scrypt$<salt>$<hash>`. Checks use `crypto.timingSafeEqual`.
- **Sessions**: a stateless token `base64url(JSON{uid, role, exp}).HMAC-SHA256(SESSION_SECRET)`, with signature comparison in constant time, valid for **7 days**. Disabled users are rejected on every request.
- **Cookie** `sandbox_studio_session`: `HttpOnly`, `SameSite=Lax`, `Path=/`, and **`Secure`** when the request is HTTPS (`X-Forwarded-Proto: https` from Tailscale Serve) or `PUBLIC_ORIGIN` starts with `https://`.
- **`SESSION_SECRET`**: if it is unset or still the placeholder, a random secret is generated **for each boot** (sessions end on restart) and a warning is logged. Set it with `openssl rand -hex 32`. Rotating it logs everyone out.
- **Rate limiting** (in memory, fixed window):
  - login: **15 attempts per 15 minutes** for each `IP + username`;
  - chat: **40 messages per 10 minutes** for each user.
- **Accounts**: there is no public sign-up. The admin creates guests and can disable them. A warning is logged while the admin password is still a default.
- **Roles**: `admin` vs `guest`. Admin-only routes live under `/api/admin/*`.

---

## Tradeoffs of `t3-host`

`AI_BACKEND=t3-host` runs your **host** `t3` binary (`T3_BIN`) as the Studio process's user, against the project's host path. There is **no sandbox**:

- The agent can read and write anything that user can: `~/.ssh`, browser profiles, other repos, `.env` files, and your **personal T3/Claude/Codex credentials**.
- If that user is in the `docker` group, the agent effectively has **root**.
- Path confinement (Layer 5) protects only Studio's own file API. It does **not** limit what the agent's shell commands do.
- The status endpoint reports `isolated: false` / `isolationLevel: host-bridge` and shows a warning.

When it is acceptable: local testing, or a single user you would already give a shell on this machine. If you do use it, run Studio as a **dedicated low-privilege OS user** with its own T3 login and `T3_BASE_DIR`, not your personal account.

---

## Summary

| Backend | Agent can run shell commands? | Can reach host files outside workspaces? | Isolation level |
| --- | --- | --- | --- |
| `t3-sandbox` | yes, in a container | no | `docker-sandbox` |
| `cli-sandbox` | yes, in a container | no (only its own project) | `docker-sandbox` |
| `api` | **no** | no | `api-file-sandbox` |
| `demo` | no | no | `demo` |
| `t3-host` | yes, **on the host** | **yes** | `host-bridge` ⚠️ |

To report a vulnerability, see [SECURITY.md](../SECURITY.md).
