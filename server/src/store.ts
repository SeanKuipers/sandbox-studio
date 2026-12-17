import fs from 'node:fs';
import path from 'node:path';
import type {
  ChatMessageRecord,
  ProjectRecord,
  PublicUser,
  StoreSchema,
  UserRecord,
  UserRole,
} from './types.js';
import { generateId, hashPassword } from './security.js';

const EMPTY_STORE: StoreSchema = {
  version: 1,
  users: [],
  projects: [],
  messages: [],
};

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    disabled: user.disabled,
    mustChangePassword: user.mustChangePassword,
    tailscaleLogin: user.tailscaleLogin,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

export class StudioStore {
  private readonly filePath: string;
  private state: StoreSchema;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.filePath = path.join(dataDir, 'store.json');
    this.state = this.loadFromDisk();
  }

  private loadFromDisk(): StoreSchema {
    if (!fs.existsSync(this.filePath)) {
      return structuredClone(EMPTY_STORE);
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreSchema>;
      return {
        version: parsed.version ?? 1,
        users: Array.isArray(parsed.users) ? parsed.users : [],
        projects: Array.isArray(parsed.projects) ? parsed.projects : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      };
    } catch {
      const backupPath = `${this.filePath}.corrupt-${Date.now()}`;
      fs.renameSync(this.filePath, backupPath);
      return structuredClone(EMPTY_STORE);
    }
  }

  private async persist(): Promise<void> {
    const snapshot = JSON.stringify(this.state, null, 2);
    const tmpPath = `${this.filePath}.tmp`;
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.promises.writeFile(tmpPath, snapshot, { mode: 0o600 });
      await fs.promises.rename(tmpPath, this.filePath);
    });
    return this.writeQueue;
  }

  async ensureInitialAdmin(
    username: string,
    password: string,
    displayName: string,
  ): Promise<UserRecord> {
    const existingAdmin = this.state.users.find((u) => u.role === 'admin');
    if (existingAdmin) return existingAdmin;

    const admin: UserRecord = {
      id: generateId('usr'),
      username: username.toLowerCase(),
      displayName,
      role: 'admin',
      passwordHash: hashPassword(password),
      disabled: false,
      mustChangePassword: password === 'change-me-immediately' || password === 'admin-change-me',
      createdAt: new Date().toISOString(),
    };
    this.state.users.push(admin);
    await this.persist();
    return admin;
  }

  listUsers(): UserRecord[] {
    return [...this.state.users];
  }

  findUserById(id: string): UserRecord | undefined {
    return this.state.users.find((u) => u.id === id);
  }

  findUserByUsername(username: string): UserRecord | undefined {
    const lower = username.toLowerCase();
    return this.state.users.find((u) => u.username === lower);
  }

  findUserByTailscaleLogin(login: string): UserRecord | undefined {
    const lower = login.trim().toLowerCase();
    if (!lower) return undefined;
    return this.state.users.find((u) => u.tailscaleLogin?.toLowerCase() === lower);
  }

  async createUser(input: {
    username: string;
    displayName: string;
    password: string;
    role: UserRole;
    tailscaleLogin?: string;
    mustChangePassword?: boolean;
  }): Promise<UserRecord> {
    const username = input.username.toLowerCase();
    if (this.findUserByUsername(username)) {
      throw new Error(`Username "${username}" already exists`);
    }
    const user: UserRecord = {
      id: generateId('usr'),
      username,
      displayName: input.displayName.trim() || username,
      role: input.role,
      passwordHash: hashPassword(input.password),
      disabled: false,
      mustChangePassword: input.mustChangePassword ?? false,
      tailscaleLogin: input.tailscaleLogin?.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    this.state.users.push(user);
    await this.persist();
    return user;
  }

  async updateUser(
    id: string,
    patch: Partial<
      Pick<
        UserRecord,
        'displayName' | 'disabled' | 'passwordHash' | 'mustChangePassword' | 'tailscaleLogin' | 'lastLoginAt'
      >
    >,
  ): Promise<UserRecord | undefined> {
    const user = this.findUserById(id);
    if (!user) return undefined;
    Object.assign(user, patch);
    await this.persist();
    return user;
  }

  async deleteUser(id: string): Promise<boolean> {
    const before = this.state.users.length;
    this.state.users = this.state.users.filter((u) => u.id !== id);
    if (this.state.users.length === before) return false;
    await this.persist();
    return true;
  }

  listProjectsForUser(ownerId: string): ProjectRecord[] {
    return this.state.projects
      .filter((p) => p.ownerId === ownerId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  listAllProjects(): ProjectRecord[] {
    return [...this.state.projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  findProjectById(id: string): ProjectRecord | undefined {
    return this.state.projects.find((p) => p.id === id);
  }

  findProjectByShareToken(token: string): ProjectRecord | undefined {
    if (!token) return undefined;
    return this.state.projects.find((p) => p.shareToken === token);
  }

  async createProject(project: ProjectRecord): Promise<ProjectRecord> {
    this.state.projects.push(project);
    await this.persist();
    return project;
  }

  async updateProject(
    id: string,
    patch: Partial<
      Pick<
        ProjectRecord,
        'name' | 'description' | 'externalThreadId' | 'shareToken' | 'expiresAt' | 'updatedAt'
      >
    >,
  ): Promise<ProjectRecord | undefined> {
    const project = this.findProjectById(id);
    if (!project) return undefined;
    Object.assign(project, patch);
    if (!patch.updatedAt) {
      project.updatedAt = new Date().toISOString();
    }
    await this.persist();
    return project;
  }

  async deleteProject(id: string): Promise<boolean> {
    const before = this.state.projects.length;
    this.state.projects = this.state.projects.filter((p) => p.id !== id);
    this.state.messages = this.state.messages.filter((m) => m.projectId !== id);
    if (this.state.projects.length === before) return false;
    await this.persist();
    return true;
  }

  listMessages(projectId: string): ChatMessageRecord[] {
    return this.state.messages
      .filter((m) => m.projectId === projectId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async appendMessage(message: ChatMessageRecord): Promise<ChatMessageRecord> {
    this.state.messages.push(message);
    const project = this.findProjectById(message.projectId);
    if (project) {
      project.updatedAt = message.createdAt;
    }
    await this.persist();
    return message;
  }

  findExpiredProjects(now = new Date()): ProjectRecord[] {
    const nowMs = now.getTime();
    return this.state.projects.filter(
      (p) => p.expiresAt && Number.isFinite(Date.parse(p.expiresAt)) && Date.parse(p.expiresAt) <= nowMs,
    );
  }
}
