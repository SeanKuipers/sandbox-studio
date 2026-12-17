import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import mime from 'mime-types';
import { z } from 'zod';
import type { AppConfig } from './config.js';
import { createAiDriver, type AiDriver } from './providers/index.js';
import {
  generateId,
  generateShareToken,
  hashPassword,
  normalizeUsername,
  PREVIEW_SANDBOX_CSP,
  RateLimiter,
  SESSION_COOKIE_NAME,
  signSessionToken,
  slugify,
  verifyPassword,
  verifySessionToken,
} from './security.js';
import { StudioStore, toPublicUser } from './store.js';
import { PROJECT_TEMPLATES } from './templates.js';
import type { ProjectRecord, UserRecord } from './types.js';
import { WorkspaceManager } from './workspace.js';

interface AuthedRequest extends Request {
  user?: UserRecord;
}

export interface StudioAppContext {
  app: express.Express;
  store: StudioStore;
  workspace: WorkspaceManager;
  driver: AiDriver;
  cleanupExpiredProjects: () => Promise<number>;
}

const LoginSchema = z.object({
  username: z.string().min(1).max(60),
  password: z.string().min(1).max(200),
});

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200),
});

const CreateProjectSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(300).optional().default(''),
  templateId: z.string().max(40).optional().default('blank'),
  ttlHours: z.number().int().min(0).max(8760).optional(),
});

const UpdateProjectSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  description: z.string().max(300).optional(),
  ttlHours: z.number().int().min(0).max(8760).nullable().optional(),
});

const WriteFileSchema = z.object({
  path: z.string().min(1).max(260),
  content: z.string(),
});

const ChatRequestSchema = z.object({
  message: z.string().min(1).max(16_000),
  provider: z.string().max(80).optional(),
  model: z.string().max(120).optional(),
});

const CreateUserSchema = z.object({
  username: z.string().min(2).max(40),
  displayName: z.string().min(1).max(60),
  password: z.string().min(8).max(200),
  role: z.enum(['admin', 'guest']).optional().default('guest'),
  tailscaleLogin: z.string().max(120).optional(),
});

const UpdateUserSchema = z.object({
  displayName: z.string().min(1).max(60).optional(),
  disabled: z.boolean().optional(),
  password: z.string().min(8).max(200).optional(),
  tailscaleLogin: z.string().max(120).nullable().optional(),
});

export async function createStudioApp(
  config: AppConfig,
  overrides?: { driver?: AiDriver },
): Promise<StudioAppContext> {
  const store = new StudioStore(config.dataDir);
  await store.ensureInitialAdmin(
    config.adminUsername,
    config.adminPassword,
    config.adminDisplayName,
  );
  const workspace = new WorkspaceManager(config);
  const driver = overrides?.driver ?? createAiDriver(config);
  const loginLimiter = new RateLimiter(15, 15 * 60 * 1000);
  const chatLimiter = new RateLimiter(40, 10 * 60 * 1000);

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(cookieParser());
  app.use(express.json({ limit: '4mb' }));

  // Apply helmet to API & Studio routes (preview/share routes set their own strict sandbox CSP)
  const studioHelmet = helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        frameSrc: ["'self'"],
        connectSrc: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  });

  app.use((req, res, next) => {
    if (req.path.startsWith('/preview/') || req.path.startsWith('/s/')) {
      return next();
    }
    return studioHelmet(req, res, next);
  });

  const resolveRequestUser = (req: Request): UserRecord | undefined => {
    const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof cookieToken === 'string') {
      const payload = verifySessionToken(cookieToken, config.sessionSecret);
      if (payload) {
        const found = store.findUserById(payload.uid);
        if (found && !found.disabled) return found;
      }
    }

    if (config.trustTailscaleHeaders) {
      const remoteAddr = req.socket.remoteAddress ?? '';
      const isLoopback =
        remoteAddr === '127.0.0.1' ||
        remoteAddr === '::1' ||
        remoteAddr === '::ffff:127.0.0.1';
      if (isLoopback) {
        const tsLogin = req.header('Tailscale-User-Login');
        if (tsLogin) {
          const found = store.findUserByTailscaleLogin(tsLogin);
          if (found && !found.disabled) return found;
        }
      }
    }
    return undefined;
  };

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const user = resolveRequestUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    req.user = user;
    next();
  };

  const requireAdmin = (req: AuthedRequest, res: Response, next: NextFunction) => {
    requireAuth(req, res, () => {
      if (req.user?.role !== 'admin') {
        res.status(403).json({ error: 'Admin privileges required' });
        return;
      }
      next();
    });
  };

  const getAuthorizedProject = (req: AuthedRequest, res: Response): ProjectRecord | null => {
    const project = store.findProjectById(String(req.params.id));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return null;
    }
    if (project.ownerId !== req.user?.id && req.user?.role !== 'admin') {
      res.status(403).json({ error: 'You do not have access to this project' });
      return null;
    }
    if (project.expiresAt && Date.parse(project.expiresAt) <= Date.now()) {
      res.status(410).json({ error: 'This temporary project has expired' });
      return null;
    }
    return project;
  };

  const setSessionCookie = (req: Request, res: Response, user: UserRecord) => {
    const token = signSessionToken({ uid: user.id, role: user.role }, config.sessionSecret);
    const isSecure =
      req.secure ||
      req.header('x-forwarded-proto') === 'https' ||
      config.publicOrigin.startsWith('https://');
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isSecure,
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/',
    });
  };

  const cleanupExpiredProjects = async (): Promise<number> => {
    const expired = store.findExpiredProjects();
    for (const proj of expired) {
      workspace.deleteProjectWorkspace(proj);
      await store.deleteProject(proj.id);
    }
    return expired.length;
  };

  const serveSandboxedWorkspaceFile = (
    project: ProjectRecord,
    rawSubPath: string,
    res: Response,
  ) => {
    if (project.expiresAt && Date.parse(project.expiresAt) <= Date.now()) {
      res.status(410).type('text/plain').send('This temporary website has expired.');
      return;
    }

    const filePath = workspace.resolvePreviewFile(project, rawSubPath);
    if (!filePath) {
      res.status(404).type('text/plain').send('File not found in sandbox workspace.');
      return;
    }

    // Strict browser sandbox isolation: NO allow-same-origin!
    res.setHeader('Content-Security-Policy', PREVIEW_SANDBOX_CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');

    const contentType = mime.lookup(filePath) || 'application/octet-stream';
    res.type(contentType);
    fs.createReadStream(filePath).pipe(res);
  };

  // ---------------------------------------------------------------------------
  // Health & Provider status
  // ---------------------------------------------------------------------------
  app.get('/api/health', async (_req, res) => {
    const providerStatus = await driver.getStatus();
    res.json({
      ok: true,
      backend: providerStatus.backend,
      isolated: providerStatus.isolated,
      isolationLevel: providerStatus.isolationLevel,
      healthy: providerStatus.healthy,
    });
  });

  // ---------------------------------------------------------------------------
  // Auth
  // ---------------------------------------------------------------------------
  app.get('/api/auth/me', (req, res) => {
    const user = resolveRequestUser(req);
    if (!user) {
      res.json({ authenticated: false, user: null });
      return;
    }
    res.json({ authenticated: true, user: toPublicUser(user) });
  });

  app.post('/api/auth/login', async (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Username and password are required' });
      return;
    }

    const username = normalizeUsername(parsed.data.username);
    const rateKey = `${req.ip}:${username}`;
    if (!loginLimiter.check(rateKey)) {
      res.status(429).json({ error: 'Too many login attempts. Please wait a few minutes.' });
      return;
    }

    const user = store.findUserByUsername(username);
    if (!user || user.disabled || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid username or password' });
      return;
    }

    await store.updateUser(user.id, { lastLoginAt: new Date().toISOString() });
    setSessionCookie(req, res, user);
    res.json({ user: toPublicUser(user) });
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  });

  app.post('/api/auth/password', requireAuth, async (req: AuthedRequest, res) => {
    const parsed = ChangePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'New password must be at least 8 characters long' });
      return;
    }
    const user = req.user!;
    if (!verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect' });
      return;
    }
    const updated = await store.updateUser(user.id, {
      passwordHash: hashPassword(parsed.data.newPassword),
      mustChangePassword: false,
    });
    res.json({ user: updated ? toPublicUser(updated) : toPublicUser(user) });
  });

  // ---------------------------------------------------------------------------
  // Providers & Templates
  // ---------------------------------------------------------------------------
  app.get('/api/providers', requireAuth, async (_req, res) => {
    const status = await driver.getStatus();
    res.json(status);
  });

  app.get('/api/templates', requireAuth, (_req, res) => {
    res.json({
      templates: PROJECT_TEMPLATES.map((t) => ({
        id: t.id,
        name: t.name,
        tagline: t.tagline,
        emoji: t.emoji,
        suggestedPrompts: t.suggestedPrompts,
      })),
      defaultTempTtlHours: config.defaultTempTtlHours,
    });
  });

  // ---------------------------------------------------------------------------
  // Projects CRUD
  // ---------------------------------------------------------------------------
  app.get('/api/projects', requireAuth, async (req: AuthedRequest, res) => {
    await cleanupExpiredProjects();
    const projects = store.listProjectsForUser(req.user!.id);
    res.json({ projects, publicOrigin: config.publicOrigin });
  });

  app.post('/api/projects', requireAuth, async (req: AuthedRequest, res) => {
    const parsed = CreateProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid project input' });
      return;
    }

    const existing = store.listProjectsForUser(req.user!.id);
    if (existing.length >= config.maxProjectsPerUser) {
      res
        .status(400)
        .json({ error: `Project limit reached (${config.maxProjectsPerUser} projects max)` });
      return;
    }

    const now = new Date();
    const ttlHours = parsed.data.ttlHours ?? config.defaultTempTtlHours;
    const expiresAt =
      ttlHours > 0 ? new Date(now.getTime() + ttlHours * 60 * 60 * 1000).toISOString() : undefined;

    const project: ProjectRecord = {
      id: generateId('prj'),
      ownerId: req.user!.id,
      name: parsed.data.name.trim(),
      slug: slugify(parsed.data.name),
      description: parsed.data.description.trim(),
      templateId: parsed.data.templateId,
      expiresAt,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    workspace.initProjectWorkspace(project);
    await store.createProject(project);
    res.status(201).json({
      project,
      files: workspace.listFiles(project),
    });
  });

  app.get('/api/projects/:id', requireAuth, (req: AuthedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    res.json({
      project,
      files: workspace.listFiles(project),
      messages: store.listMessages(project.id),
      publicOrigin: config.publicOrigin,
    });
  });

  app.patch('/api/projects/:id', requireAuth, async (req: AuthedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;

    const parsed = UpdateProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project update' });
      return;
    }

    const patch: Partial<ProjectRecord> = {};
    if (parsed.data.name !== undefined) patch.name = parsed.data.name.trim();
    if (parsed.data.description !== undefined) patch.description = parsed.data.description.trim();
    if (parsed.data.ttlHours !== undefined) {
      patch.expiresAt =
        parsed.data.ttlHours && parsed.data.ttlHours > 0
          ? new Date(Date.now() + parsed.data.ttlHours * 60 * 60 * 1000).toISOString()
          : undefined;
    }

    const updated = await store.updateProject(project.id, patch);
    res.json({ project: updated });
  });

  app.delete('/api/projects/:id', requireAuth, async (req: AuthedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    workspace.deleteProjectWorkspace(project);
    await store.deleteProject(project.id);
    res.json({ ok: true });
  });

  app.post('/api/projects/:id/share', requireAuth, async (req: AuthedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const enabled = req.body?.enabled !== false;
    const shareToken = enabled ? project.shareToken || generateShareToken() : undefined;
    const updated = await store.updateProject(project.id, { shareToken });
    res.json({
      project: updated,
      shareUrl: shareToken ? `${config.publicOrigin}/s/${shareToken}/` : null,
    });
  });

  app.get('/api/projects/:id/download', requireAuth, async (req: AuthedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${project.slug}.zip"`);
    await workspace.streamProjectZip(project, res);
  });

  // ---------------------------------------------------------------------------
  // Files API (strictly confined to project workspace)
  // ---------------------------------------------------------------------------
  app.get('/api/projects/:id/files', requireAuth, (req: AuthedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    res.json({ files: workspace.listFiles(project) });
  });

  app.get('/api/projects/:id/file', requireAuth, (req: AuthedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const relPath = String(req.query.path ?? '');
    try {
      const content = workspace.readFile(project, relPath);
      res.json({ path: relPath, content });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to read file' });
    }
  });

  app.put('/api/projects/:id/file', requireAuth, async (req: AuthedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = WriteFileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid file path and content are required' });
      return;
    }
    try {
      const entry = workspace.writeFile(project, parsed.data.path, parsed.data.content);
      await store.updateProject(project.id, { updatedAt: new Date().toISOString() });
      res.json({ file: entry, files: workspace.listFiles(project) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save file' });
    }
  });

  app.delete('/api/projects/:id/file', requireAuth, async (req: AuthedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const relPath = String(req.query.path ?? '');
    try {
      workspace.deleteFile(project, relPath);
      await store.updateProject(project.id, { updatedAt: new Date().toISOString() });
      res.json({ ok: true, files: workspace.listFiles(project) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to delete file' });
    }
  });

  // ---------------------------------------------------------------------------
  // AI Chat API
  // ---------------------------------------------------------------------------
  app.post('/api/projects/:id/chat', requireAuth, async (req: AuthedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;

    if (!chatLimiter.check(req.user!.id)) {
      res.status(429).json({ error: 'Rate limit reached — please wait a moment before sending more messages.' });
      return;
    }

    const parsed = ChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a message' });
      return;
    }

    const historyBefore = store.listMessages(project.id);
    const userMsg = await store.appendMessage({
      id: generateId('msg'),
      projectId: project.id,
      role: 'user',
      content: parsed.data.message.trim(),
      provider: parsed.data.provider,
      model: parsed.data.model,
      createdAt: new Date().toISOString(),
    });

    try {
      const projectDir = workspace.getProjectDir(project);
      const containerProjectDir = `/workspaces/${project.ownerId}/${project.id}`;
      const result = await driver.runTurn({
        project,
        projectDir,
        containerProjectDir,
        userMessage: userMsg.content,
        history: historyBefore,
        provider: parsed.data.provider,
        model: parsed.data.model,
        workspace,
      });

      if (result.externalThreadId && result.externalThreadId !== project.externalThreadId) {
        await store.updateProject(project.id, { externalThreadId: result.externalThreadId });
      }

      const assistantMsg = await store.appendMessage({
        id: generateId('msg'),
        projectId: project.id,
        role: 'assistant',
        content: result.reply,
        provider: result.provider,
        model: result.model,
        changedFiles: result.changedFiles,
        createdAt: new Date().toISOString(),
      });

      res.json({
        userMessage: userMsg,
        assistantMessage: assistantMsg,
        files: workspace.listFiles(project),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI provider failed';
      const errorMsg = await store.appendMessage({
        id: generateId('msg'),
        projectId: project.id,
        role: 'system',
        content: `Could not complete that turn: ${message}`,
        createdAt: new Date().toISOString(),
      });
      res.status(502).json({
        error: message,
        userMessage: userMsg,
        assistantMessage: errorMsg,
        files: workspace.listFiles(project),
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Admin API
  // ---------------------------------------------------------------------------
  app.get('/api/admin/overview', requireAdmin, async (_req, res) => {
    await cleanupExpiredProjects();
    const providerStatus = await driver.getStatus();
    const users = store.listUsers().map(toPublicUser);
    const projects = store.listAllProjects();
    res.json({
      providerStatus,
      users,
      projectCount: projects.length,
      sharedCount: projects.filter((p) => Boolean(p.shareToken)).length,
      quotas: {
        maxProjectsPerUser: config.maxProjectsPerUser,
        maxFileSizeBytes: config.maxFileSizeBytes,
        maxProjectSizeBytes: config.maxProjectSizeBytes,
        defaultTempTtlHours: config.defaultTempTtlHours,
      },
    });
  });

  app.post('/api/admin/users', requireAdmin, async (req, res) => {
    const parsed = CreateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid user details' });
      return;
    }

    const username = normalizeUsername(parsed.data.username);
    if (username.length < 2) {
      res.status(400).json({ error: 'Username must have at least 2 letters or numbers' });
      return;
    }

    try {
      const created = await store.createUser({
        username,
        displayName: parsed.data.displayName,
        password: parsed.data.password,
        role: parsed.data.role,
        tailscaleLogin: parsed.data.tailscaleLogin,
        mustChangePassword: true,
      });
      res.status(201).json({ user: toPublicUser(created) });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to create user' });
    }
  });

  app.patch('/api/admin/users/:id', requireAdmin, async (req: AuthedRequest, res) => {
    const targetId = String(req.params.id);
    const parsed = UpdateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user update' });
      return;
    }
    if (targetId === req.user!.id && parsed.data.disabled === true) {
      res.status(400).json({ error: 'You cannot disable your own admin account' });
      return;
    }

    const patch: Partial<UserRecord> = {};
    if (parsed.data.displayName !== undefined) patch.displayName = parsed.data.displayName.trim();
    if (parsed.data.disabled !== undefined) patch.disabled = parsed.data.disabled;
    if (parsed.data.password !== undefined) {
      patch.passwordHash = hashPassword(parsed.data.password);
      patch.mustChangePassword = true;
    }
    if (parsed.data.tailscaleLogin !== undefined) {
      patch.tailscaleLogin = parsed.data.tailscaleLogin?.trim() || undefined;
    }

    const updated = await store.updateUser(targetId, patch);
    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: toPublicUser(updated) });
  });

  // ---------------------------------------------------------------------------
  // Sandboxed Live Previews (/preview/:projectId/*) & Share Links (/s/:token/*)
  // ---------------------------------------------------------------------------
  // NOTE: Express 5 matches `/preview/:id` with an optional trailing slash, so the
  // file-serving regex routes MUST be registered before the bare redirect routes,
  // otherwise `/preview/:id/` would redirect to itself forever.
  app.get(/^\/preview\/([^/]+)\/(.*)$/, requireAuth, (req: AuthedRequest, res) => {
    req.params.id = req.params[0];
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    serveSandboxedWorkspaceFile(project, req.params[1] ?? '', res);
  });

  app.get('/preview/:id', requireAuth, (req: AuthedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    res.redirect(302, `/preview/${encodeURIComponent(project.id)}/`);
  });

  app.get(/^\/s\/([^/]+)\/(.*)$/, (req, res) => {
    const project = store.findProjectByShareToken(req.params[0]);
    if (!project) {
      res.status(404).type('text/plain').send('Shared site not found or sharing is disabled.');
      return;
    }
    serveSandboxedWorkspaceFile(project, req.params[1] ?? '', res);
  });

  app.get('/s/:token', (req, res) => {
    res.redirect(302, `/s/${encodeURIComponent(req.params.token)}/`);
  });

  // ---------------------------------------------------------------------------
  // Built Frontend Static Assets (production / single-port mode)
  // ---------------------------------------------------------------------------
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.get(/^(?!\/(?:api|preview|s)\/).*/, (_req, res) => {
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  }

  return { app, store, workspace, driver, cleanupExpiredProjects };
}
