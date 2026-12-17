# Security policy

Sandbox Studio runs AI agents for other people on your server, so we take security reports seriously.

## Supported versions

| Version | Supported |
| --- | --- |
| `main` (latest) | ✅ |
| `0.1.x` | ✅ |
| older | ❌ |

## Reporting a vulnerability

**Please do not open a public issue for security problems.**

- Use GitHub's **[private vulnerability reporting](https://github.com/SeanKuipers/sandbox-studio/security/advisories/new)** (Security tab → "Report a vulnerability").
- Include the affected version or commit, the `AI_BACKEND` in use, how you deployed it (host / Compose / Tailscale Serve), reproduction steps, and the impact you expect.
- **Never** include real API keys, session cookies, tailnet names, IP addresses or personal data in a report. Redact them, e.g. `<your-machine>.<your-tailnet>.ts.net`.

What to expect:

- an acknowledgement within **7 days**;
- an assessment and planned fix timeline within **14 days**;
- credit in the advisory and release notes, unless you prefer to stay anonymous.

We follow coordinated disclosure. Please give us a reasonable time to ship a fix (normally up to 90 days) before you publish details.

### In scope

- Escaping the Docker sandbox through Studio's configuration (mounts, flags, how commands are built)
- Path traversal or symlink escape out of a project workspace
- Preview/share content reaching Studio cookies, storage or `/api/*`
- Authentication or session bypass, privilege escalation from guest to admin, cross-guest project access
- Forging `Tailscale-User-Login` in a configuration the docs call safe
- Secrets leaking to the browser, logs or the repository

### Out of scope

- Anything that needs `AI_BACKEND=t3-host` to give host access. That is documented, intended behavior (see [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md#tradeoffs-of-t3-host)).
- Deployments that ignore the checklist below, e.g. `HOST=0.0.0.0` exposed to the internet, Tailscale Funnel, or a Docker socket mounted into Studio.
- Vulnerabilities in Docker, the Linux kernel, Tailscale, T3 Code or AI provider CLIs. Report those upstream.
- AI providers' own behavior, and guests using up your subscription quota.

---

## Self-hosting checklist

Before you invite anyone:

**Secrets and accounts**

- [ ] `cp .env.example .env`, and **never commit `.env`** (it is in `.gitignore`).
- [ ] `SESSION_SECRET` set to a strong random value: `openssl rand -hex 32`.
- [ ] `ADMIN_PASSWORD` changed from the placeholder, and changed again in the UI after the first login.
- [ ] Each guest has their own account. Disable accounts that are no longer used.

**Network**

- [ ] `HOST=127.0.0.1` (or the Compose default `127.0.0.1:4173:4173` port mapping).
- [ ] Exposed with **`tailscale serve`**, **not** `tailscale funnel`, port-forwarding or a public reverse proxy.
- [ ] `PUBLIC_ORIGIN=https://<your-machine>.<your-tailnet>.ts.net`, so cookies are `Secure` and share links are correct.
- [ ] Tailscale ACLs/grants limit guest devices to this machine's HTTPS port.
- [ ] `TRUST_TAILSCALE_HEADERS=false`, unless you have read [when it is safe](docs/SECURITY_MODEL.md#trust_tailscale_headers).

**AI backend**

- [ ] `AI_BACKEND=t3-sandbox`, `cli-sandbox` or `api`. **Not `t3-host`** for anyone you wouldn't give a shell.
- [ ] Runner image built from `Dockerfile.sandbox`. Sandbox containers are not given `--privileged`, extra capabilities, the Docker socket or host home directories.
- [ ] Provider logins done **inside the sandbox**. Only the subscriptions you're willing to share are signed in.
- [ ] `AI_ALLOWED_PROVIDERS` limited to the providers you intend to share.
- [ ] Resource limits (`SANDBOX_MEMORY_LIMIT`, `SANDBOX_CPU_LIMIT`, `SANDBOX_PIDS_LIMIT`, `SANDBOX_TURN_TIMEOUT_MS`) suit your hardware.
- [ ] Studio runs as a dedicated, non-personal OS user. Remember that `docker` group membership is root-equivalent.

**Data and maintenance**

- [ ] `./data` and `./workspaces` are backed up (if you want them) and readable only by the service user.
- [ ] Sandbox credential volumes (`sandbox_t3_state`, `sandbox-studio-cli-auth`, and any home-directory volume you added) are treated as secrets.
- [ ] Quotas (`MAX_PROJECTS_PER_USER`, `MAX_FILE_SIZE_BYTES`, `MAX_PROJECT_SIZE_BYTES`) and `DEFAULT_TEMP_TTL_HOURS` are set.
- [ ] Node.js, Docker, Tailscale, the runner image and `t3` are kept up to date. Rebuild the sandbox image regularly.
- [ ] Unused share links are revoked.
