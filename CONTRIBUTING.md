# Contributing to Sandbox Studio

Thanks for helping. Sandbox Studio exists so people can share AI tools with friends and family **safely**, so every change is reviewed with security in mind.

## Ways to contribute

- 🐛 **Bug reports**: open an issue with steps to reproduce, the expected and actual behavior, your OS, Node version and `AI_BACKEND`.
- 💡 **Feature ideas**: open an issue first for anything bigger than a small fix, so we can agree on the approach.
- 📝 **Docs**: corrections, clearer setup steps, screenshots for the README.
- 🎨 **Templates**: new starter sites in `server/src/templates.ts`.
- 🔐 **Security issues**: **don't** open an issue. Follow [SECURITY.md](SECURITY.md).

## Development setup

Requirements: Node.js ≥ 20.11 (CI uses 22) and npm. Docker is needed only to test the sandboxed backends.

```bash
git clone https://github.com/SeanKuipers/sandbox-studio.git
cd sandbox-studio
cp .env.example .env        # AI_BACKEND=demo works with no credentials
npm install
npm run dev                 # API on :4173 (tsx watch) + Vite UI on http://127.0.0.1:5173
```

Repository layout:

| Path | What |
| --- | --- |
| `server/src/app.ts` | Express routes, auth middleware, preview/share serving |
| `server/src/security.ts` | password hashing, session tokens, path confinement, preview CSP, rate limiter |
| `server/src/workspace.ts` | project files, quotas, preview file resolution, ZIP export |
| `server/src/providers/` | AI drivers: `t3-sandbox`, `cli-sandbox`, `t3-host`, `api`, `demo` |
| `server/src/config.ts` | `.env` schema (zod). **Every new env var goes here and in `.env.example`** |
| `web/src/` | React + Tailwind UI |
| `scripts/` | `check-secrets.mjs`, `setup-tailscale.sh` |

## Checks to run before opening a PR

These are the same steps CI runs (`.github/workflows/ci.yml`):

```bash
npm run lint:secrets   # scan for API keys, private keys, Tailscale auth keys, local home paths
npm run typecheck      # tsc --noEmit for server and web
npm test               # vitest (server)
npm run build          # production build of web + server
```

All four must pass.

### Writing tests

- Server tests use **Vitest** and **supertest**. Put them next to the server code.
- Use `AI_BACKEND=demo` or a fake `AiDriver` (`createStudioApp` accepts a driver override). Tests must **never** call real AI providers, Docker or Tailscale.
- Use temporary directories for `DATA_DIR` / `WORKSPACES_DIR`.
- Security-sensitive changes **need** tests that show the attack is blocked: path traversal, symlink escape, auth bypass, cross-user access, preview isolation headers.

## Keeping PRs safe

### Open-source hygiene (required)

- **Never commit secrets**: `.env`, API keys, session secrets, Tailscale auth keys, cookies, provider credential files.
- **No personal data**: no real usernames, emails, tailnet names, `100.x.y.z` Tailscale IPs, hostnames, or local paths like `/home/<you>/…`. Use placeholders:
  - `<your-machine>.<your-tailnet>.ts.net`
  - `/path/to/t3`
  - `sk-...` → `OPENAI_API_KEY=` (leave it empty)
- Don't commit `data/`, `workspaces/` or screenshots that show real projects or accounts.
- `npm run lint:secrets` catches common patterns but not everything. Review your diff yourself.

### Security invariants (do not regress)

A PR that changes any of these needs a clear justification, tests, and an update to [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md):

- Default bind is `127.0.0.1`. Compose publishes only on `127.0.0.1`.
- Sandbox containers: non-root, `cap_drop: ALL` / `--cap-drop=ALL`, `no-new-privileges`, memory/CPU/PID limits, and **no** host home directory, credential or Docker socket mounts.
- Subprocesses go through `execFileSafe` with `shell: false`. User text goes on **stdin**, never into a shell string or the command name.
- Every user- or AI-supplied path goes through `resolveSafeWorkspacePath`.
- Preview and share responses keep `PREVIEW_SANDBOX_CSP` **without `allow-same-origin`**.
- Session cookies stay `HttpOnly`. Passwords stay scrypt-hashed. Rate limiters stay on login and chat.
- `TRUST_TAILSCALE_HEADERS` and `AI_BACKEND` keep their safe defaults (`false`, `demo`).
- No secrets in API responses or logs.

### PR checklist

- [ ] Focused change with a clear description of *what* and *why*
- [ ] `lint:secrets`, `typecheck`, `test` and `build` all pass
- [ ] Tests added or updated
- [ ] New env vars added to `server/src/config.ts`, `.env.example` and the README
- [ ] Docs updated (README / `docs/`) if behavior or setup changed
- [ ] No secrets, personal data or machine-specific paths in the diff

## Code style

- TypeScript in strict mode. Validate input with `zod` at API boundaries.
- Prefer small, readable functions and explicit error messages a non-technical guest can understand.
- Keep the guest UI friendly and plain-language. Keep admin and security details in the admin panel and docs.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
