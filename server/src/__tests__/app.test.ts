import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStudioApp, type StudioAppContext } from '../app.js';
import { loadConfig, type AppConfig } from '../config.js';
import { parseT3JsonOutput } from '../providers/t3-common.js';
import { generateId, resolveSafeWorkspacePath, SESSION_COOKIE_NAME } from '../security.js';
import type { ProjectRecord } from '../types.js';

const ADMIN_USER = 'admin';
const ADMIN_PASS = 'super-secret-admin-pw';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-studio-test-'));
  tempDirs.push(dir);
  return dir;
}

function cleanupTempDirs() {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function makeConfig(root: string, extra: Record<string, string> = {}): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-session-secret-0123456789abcdef',
    ADMIN_USERNAME: ADMIN_USER,
    ADMIN_PASSWORD: ADMIN_PASS,
    ADMIN_DISPLAY_NAME: 'Test Admin',
    DATA_DIR: path.join(root, 'data'),
    WORKSPACES_DIR: path.join(root, 'workspaces'),
    PUBLIC_ORIGIN: 'http://studio.test',
    AI_BACKEND: 'demo',
    DEFAULT_TEMP_TTL_HOURS: '0',
    ...extra,
  });
}

type Agent = ReturnType<typeof request.agent>;

async function loginAgent(ctx: StudioAppContext, username: string, password: string): Promise<Agent> {
  const agent = request.agent(ctx.app);
  const res = await agent.post('/api/auth/login').send({ username, password });
  expect(res.status).toBe(200);
  return agent;
}

async function createGuest(admin: Agent, username: string, password = 'guest-password-1') {
  const res = await admin
    .post('/api/admin/users')
    .send({ username, displayName: username, password, role: 'guest' });
  expect(res.status).toBe(201);
  return res.body.user as { id: string; username: string; role: string };
}

async function createProject(agent: Agent, body: Record<string, unknown> = {}) {
  const res = await agent.post('/api/projects').send({ name: 'My Site', templateId: 'blank', ...body });
  expect(res.status).toBe(201);
  return res.body.project as ProjectRecord;
}

let root: string;
let config: AppConfig;
let ctx: StudioAppContext;

beforeEach(async () => {
  root = makeTempDir();
  config = makeConfig(root);
  ctx = await createStudioApp(config);
});

afterEach(() => {
  cleanupTempDirs();
});

afterAll(() => {
  cleanupTempDirs();
});

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
describe('auth', () => {
  it('bootstraps the initial admin exactly once', async () => {
    const admins = ctx.store.listUsers().filter((u) => u.role === 'admin');
    expect(admins).toHaveLength(1);
    expect(admins[0].username).toBe(ADMIN_USER);
    expect(admins[0].passwordHash).not.toContain(ADMIN_PASS);
    expect(admins[0].mustChangePassword).toBe(false);

    // Re-creating the app over the same data dir does not create a second admin
    const ctx2 = await createStudioApp(config);
    expect(ctx2.store.listUsers().filter((u) => u.role === 'admin')).toHaveLength(1);
  });

  it('flags default admin password as must-change', async () => {
    const r = makeTempDir();
    const c = await createStudioApp(makeConfig(r, { ADMIN_PASSWORD: 'admin-change-me' }));
    expect(c.store.findUserByUsername(ADMIN_USER)?.mustChangePassword).toBe(true);
  });

  it('logs in successfully and sets an httpOnly session cookie', async () => {
    const res = await request(ctx.app)
      .post('/api/auth/login')
      .send({ username: ADMIN_USER, password: ADMIN_PASS });
    expect(res.status).toBe(200);
    expect(res.body.user.username).toBe(ADMIN_USER);
    expect(res.body.user.passwordHash).toBeUndefined();
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const session = cookies.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
    expect(session).toBeDefined();
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/SameSite=Lax/i);
  });

  it('rejects wrong password and unknown users', async () => {
    const bad = await request(ctx.app)
      .post('/api/auth/login')
      .send({ username: ADMIN_USER, password: 'nope-nope-nope' });
    expect(bad.status).toBe(401);
    expect(bad.headers['set-cookie']).toBeUndefined();

    const unknown = await request(ctx.app)
      .post('/api/auth/login')
      .send({ username: 'ghost', password: 'whatever123' });
    expect(unknown.status).toBe(401);

    const missing = await request(ctx.app).post('/api/auth/login').send({});
    expect(missing.status).toBe(400);
  });

  it('verifies the session cookie via /api/auth/me and rejects tampered cookies', async () => {
    const anon = await request(ctx.app).get('/api/auth/me');
    expect(anon.body.authenticated).toBe(false);

    const agent = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const me = await agent.get('/api/auth/me');
    expect(me.body.authenticated).toBe(true);
    expect(me.body.user.role).toBe('admin');

    const tampered = await request(ctx.app)
      .get('/api/auth/me')
      .set('Cookie', `${SESSION_COOKIE_NAME}=eyJ1aWQiOiJ4In0.forged`);
    expect(tampered.body.authenticated).toBe(false);

    const protectedRes = await request(ctx.app).get('/api/projects');
    expect(protectedRes.status).toBe(401);
  });

  it('logs out by clearing the cookie', async () => {
    const agent = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const out = await agent.post('/api/auth/logout');
    expect(out.status).toBe(200);
    const cookies = ([] as string[]).concat(out.headers['set-cookie'] ?? []);
    expect(cookies.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=;`))).toBe(true);
    const me = await agent.get('/api/auth/me');
    expect(me.body.authenticated).toBe(false);
  });

  it('changes password (requires current password) and the new one works', async () => {
    const agent = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);

    const wrong = await agent
      .post('/api/auth/password')
      .send({ currentPassword: 'incorrect-pw', newPassword: 'brand-new-password' });
    expect(wrong.status).toBe(400);

    const tooShort = await agent
      .post('/api/auth/password')
      .send({ currentPassword: ADMIN_PASS, newPassword: 'short' });
    expect(tooShort.status).toBe(400);

    const ok = await agent
      .post('/api/auth/password')
      .send({ currentPassword: ADMIN_PASS, newPassword: 'brand-new-password' });
    expect(ok.status).toBe(200);
    expect(ok.body.user.mustChangePassword).toBe(false);

    const oldLogin = await request(ctx.app)
      .post('/api/auth/login')
      .send({ username: ADMIN_USER, password: ADMIN_PASS });
    expect(oldLogin.status).toBe(401);
    await loginAgent(ctx, ADMIN_USER, 'brand-new-password');
  });

  it('lets an admin create a guest, and blocks guests from /api/admin/* (403)', async () => {
    const admin = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const guest = await createGuest(admin, 'alice');
    expect(guest.role).toBe('guest');

    const dup = await admin
      .post('/api/admin/users')
      .send({ username: 'alice', displayName: 'Alice 2', password: 'guest-password-1' });
    expect(dup.status).toBe(409);

    const alice = await loginAgent(ctx, 'alice', 'guest-password-1');
    const me = await alice.get('/api/auth/me');
    expect(me.body.user.mustChangePassword).toBe(true);

    expect((await alice.get('/api/admin/overview')).status).toBe(403);
    expect(
      (
        await alice
          .post('/api/admin/users')
          .send({ username: 'mallory', displayName: 'M', password: 'guest-password-1' })
      ).status,
    ).toBe(403);
    expect((await alice.patch(`/api/admin/users/${guest.id}`).send({ disabled: false })).status).toBe(403);

    expect((await request(ctx.app).get('/api/admin/overview')).status).toBe(401);

    const overview = await admin.get('/api/admin/overview');
    expect(overview.status).toBe(200);
    expect(overview.body.users).toHaveLength(2);
  });

  it('blocks disabled users from logging in and invalidates their existing session', async () => {
    const admin = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const guest = await createGuest(admin, 'bob');
    const bob = await loginAgent(ctx, 'bob', 'guest-password-1');

    const disable = await admin.patch(`/api/admin/users/${guest.id}`).send({ disabled: true });
    expect(disable.status).toBe(200);
    expect(disable.body.user.disabled).toBe(true);

    const login = await request(ctx.app)
      .post('/api/auth/login')
      .send({ username: 'bob', password: 'guest-password-1' });
    expect(login.status).toBe(401);

    expect((await bob.get('/api/projects')).status).toBe(401);
  });

  it('prevents an admin from disabling themselves', async () => {
    const admin = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const me = await admin.get('/api/auth/me');
    const res = await admin.patch(`/api/admin/users/${me.body.user.id}`).send({ disabled: true });
    expect(res.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// Ownership & path isolation
// ---------------------------------------------------------------------------
describe('ownership & path isolation', () => {
  it("prevents Guest A from reading/editing/previewing Guest B's project", async () => {
    const admin = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    await createGuest(admin, 'guesta');
    await createGuest(admin, 'guestb');
    const a = await loginAgent(ctx, 'guesta', 'guest-password-1');
    const b = await loginAgent(ctx, 'guestb', 'guest-password-1');

    const project = await createProject(b, { name: 'B Secret Site' });

    expect((await a.get(`/api/projects/${project.id}`)).status).toBe(403);
    expect((await a.get(`/api/projects/${project.id}/files`)).status).toBe(403);
    expect((await a.get(`/api/projects/${project.id}/file`).query({ path: 'index.html' })).status).toBe(403);
    expect(
      (await a.put(`/api/projects/${project.id}/file`).send({ path: 'index.html', content: 'pwned' })).status,
    ).toBe(403);
    expect((await a.delete(`/api/projects/${project.id}/file`).query({ path: 'index.html' })).status).toBe(403);
    expect((await a.patch(`/api/projects/${project.id}`).send({ name: 'hijack' })).status).toBe(403);
    expect((await a.post(`/api/projects/${project.id}/share`).send({ enabled: true })).status).toBe(403);
    expect((await a.post(`/api/projects/${project.id}/chat`).send({ message: 'make it dark' })).status).toBe(403);
    expect((await a.get(`/api/projects/${project.id}/download`)).status).toBe(403);
    expect((await a.delete(`/api/projects/${project.id}`)).status).toBe(403);
    expect((await a.get(`/preview/${project.id}`)).status).toBe(403);
    expect((await a.get(`/preview/${project.id}/`)).status).toBe(403);

    // A's own list does not include B's project
    const list = await a.get('/api/projects');
    expect(list.body.projects).toHaveLength(0);

    // B's file is untouched
    const own = await b.get(`/api/projects/${project.id}/file`).query({ path: 'index.html' });
    expect(own.status).toBe(200);
    expect(own.body.content).not.toBe('pwned');

    // Unauthenticated preview is blocked
    expect((await request(ctx.app).get(`/preview/${project.id}/`)).status).toBe(401);
  });

  it('returns 404 for unknown projects', async () => {
    const admin = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    expect((await admin.get('/api/projects/prj_doesnotexist')).status).toBe(404);
  });

  describe('resolveSafeWorkspacePath', () => {
    let wsRoot: string;
    let outside: string;

    beforeEach(() => {
      const base = makeTempDir();
      wsRoot = path.join(base, 'project');
      outside = path.join(base, 'outside');
      fs.mkdirSync(wsRoot, { recursive: true });
      fs.mkdirSync(outside, { recursive: true });
      fs.writeFileSync(path.join(outside, 'secret.txt'), 'top secret');
    });

    it('resolves normal relative paths inside the root', () => {
      expect(resolveSafeWorkspacePath(wsRoot, 'index.html')).toBe(path.join(wsRoot, 'index.html'));
      expect(resolveSafeWorkspacePath(wsRoot, 'src/app.js')).toBe(path.join(wsRoot, 'src', 'app.js'));
      // leading slashes are treated as relative to the root
      expect(resolveSafeWorkspacePath(wsRoot, '/index.html')).toBe(path.join(wsRoot, 'index.html'));
    });

    it.each([
      '../outside/secret.txt',
      '..',
      'a/../../outside/secret.txt',
      'a/./b',
      '..\\outside\\secret.txt',
    ])('rejects traversal %s', (p) => {
      expect(() => resolveSafeWorkspacePath(wsRoot, p)).toThrow();
    });

    it.each(['.env', '.env.local', 'sub/.env', '.git/config', 'nested/.git/HEAD'])(
      'rejects restricted path %s',
      (p) => {
        expect(() => resolveSafeWorkspacePath(wsRoot, p)).toThrow(/restricted/);
      },
    );

    it('rejects null bytes and empty paths', () => {
      expect(() => resolveSafeWorkspacePath(wsRoot, 'index.html\0.png')).toThrow();
      expect(() => resolveSafeWorkspacePath(wsRoot, '')).toThrow();
      expect(() => resolveSafeWorkspacePath(wsRoot, '///')).toThrow();
    });

    it('rejects symlinks (file and directory) pointing outside the project', () => {
      fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(wsRoot, 'leak.txt'));
      fs.symlinkSync(outside, path.join(wsRoot, 'linkdir'));
      expect(() => resolveSafeWorkspacePath(wsRoot, 'leak.txt')).toThrow(/Symlink/);
      expect(() => resolveSafeWorkspacePath(wsRoot, 'linkdir/secret.txt')).toThrow(/Symlink/);
      expect(() => resolveSafeWorkspacePath(wsRoot, 'linkdir/new-file.txt')).toThrow(/Symlink/);
    });

    it('allows symlinks that stay inside the project', () => {
      fs.writeFileSync(path.join(wsRoot, 'real.txt'), 'ok');
      fs.symlinkSync(path.join(wsRoot, 'real.txt'), path.join(wsRoot, 'alias.txt'));
      expect(resolveSafeWorkspacePath(wsRoot, 'alias.txt')).toBe(path.join(wsRoot, 'alias.txt'));
    });
  });

  it('rejects path traversal via /api/projects/:id/file', async () => {
    const admin = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const project = await createProject(admin);
    // Plant a secret next to the workspaces root to make sure it can't be read
    fs.writeFileSync(path.join(config.workspacesDir, 'secret.txt'), 'top secret');

    for (const p of ['../../secret.txt', '../other/index.html', '.env', '.git/config', 'a\0b']) {
      const read = await admin.get(`/api/projects/${project.id}/file`).query({ path: p });
      expect(read.status).toBe(400);
      expect(JSON.stringify(read.body)).not.toContain('top secret');
    }

    const write = await admin
      .put(`/api/projects/${project.id}/file`)
      .send({ path: '../../evil.txt', content: 'x' });
    expect(write.status).toBe(400);
    expect(fs.existsSync(path.join(config.workspacesDir, 'evil.txt'))).toBe(false);

    const writeEnv = await admin.put(`/api/projects/${project.id}/file`).send({ path: '.env', content: 'X=1' });
    expect(writeEnv.status).toBe(400);

    const del = await admin.delete(`/api/projects/${project.id}/file`).query({ path: '../../secret.txt' });
    expect(del.status).toBe(400);
    expect(fs.existsSync(path.join(config.workspacesDir, 'secret.txt'))).toBe(true);
  });

  it('reads and writes legitimate files', async () => {
    const admin = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const project = await createProject(admin);
    const put = await admin
      .put(`/api/projects/${project.id}/file`)
      .send({ path: 'pages/about.html', content: '<h1>About</h1>' });
    expect(put.status).toBe(200);
    expect(put.body.files.map((f: { path: string }) => f.path)).toContain('pages/about.html');

    const get = await admin.get(`/api/projects/${project.id}/file`).query({ path: 'pages/about.html' });
    expect(get.status).toBe(200);
    expect(get.body.content).toBe('<h1>About</h1>');
  });
});

// ---------------------------------------------------------------------------
// Sandboxed preview & share links
// ---------------------------------------------------------------------------
function expectStrictSandboxHeaders(res: request.Response) {
  const csp = String(res.headers['content-security-policy'] ?? '');
  expect(csp).toContain('sandbox');
  expect(csp).not.toContain('allow-same-origin');
  expect(res.headers['x-content-type-options']).toBe('nosniff');
}

describe('sandboxed preview & share links', () => {
  it('redirects /preview/:id to /preview/:id/ and serves index.html with strict CSP', async () => {
    const admin = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const project = await createProject(admin);

    const redirect = await admin.get(`/preview/${project.id}`).redirects(0);
    expect(redirect.status).toBe(302);
    expect(redirect.headers.location).toBe(`/preview/${project.id}/`);

    const page = await admin.get(`/preview/${project.id}/`);
    expect(page.status).toBe(200);
    expect(page.headers['content-type']).toMatch(/text\/html/);
    expect(page.text.toLowerCase()).toContain('<!doctype html>');
    expectStrictSandboxHeaders(page);

    const missing = await admin.get(`/preview/${project.id}/nope.html`);
    expect(missing.status).toBe(404);

    const traversal = await admin.get(`/preview/${project.id}/..%2F..%2F..%2Fdata%2Fstore.json`);
    expect(traversal.status).toBe(404);
    expect(traversal.text).not.toContain('passwordHash');
  });

  it('serves nested files with correct mime types', async () => {
    const admin = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const project = await createProject(admin);
    await admin.put(`/api/projects/${project.id}/file`).send({ path: 'css/site.css', content: 'body{}' });
    const css = await admin.get(`/preview/${project.id}/css/site.css`);
    expect(css.status).toBe(200);
    expect(css.headers['content-type']).toMatch(/text\/css/);
    expectStrictSandboxHeaders(css);
  });

  it('enables a public share link with strict CSP and disables it again', async () => {
    const admin = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const project = await createProject(admin);

    const share = await admin.post(`/api/projects/${project.id}/share`).send({ enabled: true });
    expect(share.status).toBe(200);
    const shareUrl: string = share.body.shareUrl;
    expect(shareUrl).toMatch(/^http:\/\/studio\.test\/s\/[A-Za-z0-9_-]+\/$/);
    const token = share.body.project.shareToken as string;
    expect(shareUrl).toContain(`/s/${token}/`);

    // Enabling again keeps the same token
    const again = await admin.post(`/api/projects/${project.id}/share`).send({ enabled: true });
    expect(again.body.project.shareToken).toBe(token);

    const sharePath = new URL(shareUrl).pathname;
    const anon = await request(ctx.app).get(sharePath);
    expect(anon.status).toBe(200);
    expect(anon.headers['content-type']).toMatch(/text\/html/);
    expectStrictSandboxHeaders(anon);
    // Share pages must not set studio session cookies
    expect(anon.headers['set-cookie']).toBeUndefined();

    const bare = await request(ctx.app).get(`/s/${token}`).redirects(0);
    expect(bare.status).toBe(302);
    expect(bare.headers.location).toBe(`/s/${token}/`);

    const disable = await admin.post(`/api/projects/${project.id}/share`).send({ enabled: false });
    expect(disable.status).toBe(200);
    expect(disable.body.shareUrl).toBeNull();
    expect(disable.body.project.shareToken).toBeUndefined();

    expect((await request(ctx.app).get(sharePath)).status).toBe(404);
  });

  it('returns 404 for unknown share tokens', async () => {
    expect((await request(ctx.app).get('/s/not-a-real-token/')).status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Temporary site TTL expiration
// ---------------------------------------------------------------------------
describe('temporary site TTL expiration', () => {
  async function insertExpiredProject(ownerId: string, shareToken?: string): Promise<ProjectRecord> {
    const now = Date.now();
    const project: ProjectRecord = {
      id: generateId('prj'),
      ownerId,
      name: 'Expired',
      slug: 'expired',
      description: '',
      templateId: 'blank',
      shareToken,
      expiresAt: new Date(now - 60_000).toISOString(),
      createdAt: new Date(now - 3_600_000).toISOString(),
      updatedAt: new Date(now - 3_600_000).toISOString(),
    };
    ctx.workspace.initProjectWorkspace(project);
    await ctx.store.createProject(project);
    return project;
  }

  it('cleanupExpiredProjects deletes the store record and the workspace on disk', async () => {
    const admin = ctx.store.findUserByUsername(ADMIN_USER)!;
    const expired = await insertExpiredProject(admin.id);
    const agent = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const live = await createProject(agent, { ttlHours: 24 });
    const permanent = await createProject(agent, { name: 'Forever', ttlHours: 0 });
    expect(permanent.expiresAt).toBeUndefined();
    expect(live.expiresAt).toBeDefined();

    const expiredDir = ctx.workspace.getProjectDir(expired);
    expect(fs.existsSync(expiredDir)).toBe(true);

    const removed = await ctx.cleanupExpiredProjects();
    expect(removed).toBe(1);
    expect(ctx.store.findProjectById(expired.id)).toBeUndefined();
    expect(fs.existsSync(expiredDir)).toBe(false);

    // Non-expired projects survive
    expect(ctx.store.findProjectById(live.id)).toBeDefined();
    expect(ctx.store.findProjectById(permanent.id)).toBeDefined();
    expect(fs.existsSync(ctx.workspace.getProjectDir(live))).toBe(true);

    // Persisted to disk too
    const onDisk = JSON.parse(fs.readFileSync(path.join(config.dataDir, 'store.json'), 'utf8'));
    expect(onDisk.projects.find((p: ProjectRecord) => p.id === expired.id)).toBeUndefined();
  });

  it('returns 410 for expired projects, previews and share links before cleanup runs', async () => {
    const admin = ctx.store.findUserByUsername(ADMIN_USER)!;
    const expired = await insertExpiredProject(admin.id, 'expired-share-token-abc');
    const agent = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);

    expect((await agent.get(`/api/projects/${expired.id}`)).status).toBe(410);
    expect((await agent.get(`/api/projects/${expired.id}/file`).query({ path: 'index.html' })).status).toBe(410);
    expect((await agent.get(`/preview/${expired.id}/`)).status).toBe(410);
    expect((await request(ctx.app).get('/s/expired-share-token-abc/')).status).toBe(410);
  });

  it('applies the configured default TTL to new projects', async () => {
    const r = makeTempDir();
    const c = await createStudioApp(makeConfig(r, { DEFAULT_TEMP_TTL_HOURS: '2' }));
    const agent = await loginAgent(c, ADMIN_USER, ADMIN_PASS);
    const project = await createProject(agent);
    const ms = Date.parse(project.expiresAt!) - Date.now();
    expect(ms).toBeGreaterThan(1.9 * 3_600_000);
    expect(ms).toBeLessThanOrEqual(2 * 3_600_000);
  });
});

// ---------------------------------------------------------------------------
// AI chat & T3 JSON parser
// ---------------------------------------------------------------------------
describe('parseT3JsonOutput', () => {
  it('parses clean JSON', () => {
    expect(parseT3JsonOutput(JSON.stringify({ threadId: 'thr_1', reply: '  Hello there  ' }))).toEqual({
      threadId: 'thr_1',
      reply: 'Hello there',
    });
  });

  it('parses JSON preceded by log lines', () => {
    const out = [
      '[t3] connecting to server...',
      '[t3] thread started',
      JSON.stringify({ id: 'thr_2', text: 'Built your site!' }),
    ].join('\n');
    expect(parseT3JsonOutput(out)).toEqual({ threadId: 'thr_2', reply: 'Built your site!' });
  });

  it('extracts the last assistant message from a messages array', () => {
    const out = JSON.stringify({
      threadId: 'thr_3',
      messages: [
        { role: 'user', content: 'make it pink' },
        { role: 'assistant', content: 'first' },
        { role: 'user', content: 'again' },
        { role: 'assistant', content: 'Made it pink 🌸' },
      ],
    });
    expect(parseT3JsonOutput(out)).toEqual({ threadId: 'thr_3', reply: 'Made it pink 🌸' });
  });

  it('handles nested message objects, plain text and empty output', () => {
    expect(parseT3JsonOutput(JSON.stringify({ message: { text: 'nested' } })).reply).toBe('nested');
    expect(parseT3JsonOutput('just some plain text')).toEqual({ reply: 'just some plain text' });
    expect(parseT3JsonOutput('   ').reply).toMatch(/Done/);
    expect(parseT3JsonOutput(JSON.stringify({ threadId: 't' })).threadId).toBe('t');
  });
});

describe('AI chat (demo backend)', () => {
  it('modifies workspace files and returns changedFiles', async () => {
    const admin = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const project = await createProject(admin, { name: 'Party Page' });
    const dir = ctx.workspace.getProjectDir(project);

    const res = await admin
      .post(`/api/projects/${project.id}/chat`)
      .send({ message: 'make a dark theme page with confetti' });
    expect(res.status).toBe(200);
    expect(res.body.userMessage.role).toBe('user');
    expect(res.body.assistantMessage.role).toBe('assistant');
    expect(res.body.assistantMessage.provider).toBe('demo');
    expect(res.body.assistantMessage.changedFiles).toEqual(
      expect.arrayContaining(['index.html', 'styles.css', 'app.js']),
    );
    expect(res.body.files.map((f: { path: string }) => f.path)).toEqual(
      expect.arrayContaining(['index.html', 'styles.css', 'app.js']),
    );

    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    expect(html).toContain('Midnight Mode');
    expect(fs.readFileSync(path.join(dir, 'app.js'), 'utf8')).toContain('Confetti');

    const detail = await admin.get(`/api/projects/${project.id}`);
    expect(detail.body.messages).toHaveLength(2);
  });

  it('escapes HTML in the prompt and rejects empty messages', async () => {
    const admin = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const project = await createProject(admin);
    await admin
      .post(`/api/projects/${project.id}/chat`)
      .send({ message: 'build a page <script>alert(1)</script>' });
    const html = fs.readFileSync(path.join(ctx.workspace.getProjectDir(project), 'index.html'), 'utf8');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');

    expect((await admin.post(`/api/projects/${project.id}/chat`).send({ message: '' })).status).toBe(400);
  });

  it('records a system message and returns 502 when the driver fails', async () => {
    const r = makeTempDir();
    const failing = await createStudioApp(makeConfig(r), {
      driver: {
        getStatus: () => ctx.driver.getStatus(),
        runTurn: async () => {
          throw new Error('provider exploded');
        },
      },
    });
    const agent = await loginAgent(failing, ADMIN_USER, ADMIN_PASS);
    const project = await createProject(agent);
    const res = await agent.post(`/api/projects/${project.id}/chat`).send({ message: 'hello' });
    expect(res.status).toBe(502);
    expect(res.body.error).toBe('provider exploded');
    expect(res.body.assistantMessage.role).toBe('system');
  });
});

// ---------------------------------------------------------------------------
// ZIP export
// ---------------------------------------------------------------------------
describe('ZIP export', () => {
  it('downloads the project as a non-empty zip', async () => {
    const admin = await loginAgent(ctx, ADMIN_USER, ADMIN_PASS);
    const project = await createProject(admin, { name: 'Zip Me' });
    const res = await admin
      .get(`/api/projects/${project.id}/download`)
      .buffer(true)
      .parse((response, cb) => {
        const chunks: Buffer[] = [];
        response.on('data', (c: Buffer) => chunks.push(c));
        response.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/zip/);
    expect(res.headers['content-disposition']).toContain('zip-me.zip');
    const body = res.body as Buffer;
    expect(body.length).toBeGreaterThan(22);
    // ZIP local file header signature "PK\x03\x04"
    expect(body.subarray(0, 4).toString('binary')).toBe('PK\u0003\u0004');
    expect(body.includes(Buffer.from('index.html'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------
describe('misc', () => {
  it('reports health without auth and applies studio security headers', async () => {
    const res = await request(ctx.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, backend: 'demo' });
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(String(res.headers['content-security-policy'])).toContain("default-src 'self'");
  });

  it('keeps all test data inside the temp directory', () => {
    expect(config.dataDir.startsWith(root)).toBe(true);
    expect(config.workspacesDir.startsWith(root)).toBe(true);
    expect(fs.existsSync(path.join(config.dataDir, 'store.json'))).toBe(true);
  });
});
