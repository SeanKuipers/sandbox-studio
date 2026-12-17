import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SESSION_COOKIE_NAME = 'sandbox_studio_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export interface SessionPayload {
  uid: string;
  role: 'admin' | 'guest';
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>, secret: string): string {
  const full: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string, secret: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function generateShareToken(): string {
  return crypto.randomBytes(18).toString('base64url');
}

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  return base || 'project';
}

export function normalizeUsername(input: string): string {
  return input.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
}

/**
 * Resolves a user-supplied relative file path safely inside `rootDir`.
 * Rejects absolute paths, `..` traversal, null bytes, hidden `.git`/`.env` files,
 * and symlinks pointing outside `rootDir`.
 */
export function resolveSafeWorkspacePath(rootDir: string, relativePath: string): string {
  if (!relativePath || typeof relativePath !== 'string') {
    throw new Error('File path is required');
  }
  if (relativePath.includes('\0')) {
    throw new Error('Invalid file path');
  }

  const normalizedRel = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalizedRel) {
    throw new Error('File path cannot be empty');
  }

  const segments = normalizedRel.split('/').filter(Boolean);
  if (segments.length === 0) {
    throw new Error('Invalid file path');
  }

  for (const seg of segments) {
    if (seg === '.' || seg === '..') {
      throw new Error('Path traversal is not allowed');
    }
    if (seg === '.git' || seg === '.env' || seg.startsWith('.env.')) {
      throw new Error(`Access to restricted path "${seg}" is not allowed`);
    }
  }

  const resolvedRoot = path.resolve(rootDir);
  const candidate = path.resolve(resolvedRoot, ...segments);

  if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) {
    throw new Error('Path escapes project workspace');
  }

  // Verify existing parent / target does not follow a symlink outside rootDir
  if (fs.existsSync(resolvedRoot)) {
    const realRoot = fs.realpathSync(resolvedRoot);
    let probe = candidate;
    while (!fs.existsSync(probe) && probe !== resolvedRoot) {
      probe = path.dirname(probe);
    }
    if (fs.existsSync(probe)) {
      const realProbe = fs.realpathSync(probe);
      if (realProbe !== realRoot && !realProbe.startsWith(realRoot + path.sep)) {
        throw new Error('Symlink escape is not allowed');
      }
    }
  }

  return candidate;
}

/**
 * Strict sandbox Content-Security-Policy for user/AI-generated websites.
 * Deliberately omits `allow-same-origin` so previewed scripts run in an opaque origin
 * and can NEVER read Sandbox Studio cookies, localStorage, or call `/api/*`.
 */
export const PREVIEW_SANDBOX_CSP =
  "sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads; default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: https:;";

/**
 * Simple in-memory fixed-window rate limiter (per key).
 */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
  ) {}

  check(key: string): boolean {
    const now = Date.now();
    const existing = this.hits.get(key);
    if (!existing || now >= existing.resetAt) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (existing.count >= this.maxRequests) {
      return false;
    }
    existing.count += 1;
    return true;
  }
}
