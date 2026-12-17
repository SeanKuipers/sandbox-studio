export type UserRole = 'admin' | 'guest';

export interface UserRecord {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  passwordHash: string;
  disabled: boolean;
  mustChangePassword: boolean;
  tailscaleLogin?: string;
  createdAt: string;
  lastLoginAt?: string;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  disabled: boolean;
  mustChangePassword: boolean;
  tailscaleLogin?: string;
  createdAt: string;
  lastLoginAt?: string;
}

export interface ProjectRecord {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  description: string;
  templateId: string;
  /** Optional T3 thread id persisted per project for multi-turn continuity */
  externalThreadId?: string;
  /** Optional share token for read-only temporary site link (/s/:token/) */
  shareToken?: string;
  /** ISO timestamp when this temporary project expires; undefined = permanent */
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageRecord {
  id: string;
  projectId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  provider?: string;
  model?: string;
  changedFiles?: string[];
  createdAt: string;
}

export interface FileEntry {
  path: string;
  size: number;
  updatedAt: string;
}

export interface ProviderModelOption {
  id: string;
  label: string;
}

export interface ProviderOption {
  id: string;
  label: string;
  description: string;
  models: ProviderModelOption[];
}

export interface ProviderStatus {
  backend: string;
  isolated: boolean;
  isolationLevel: 'docker-sandbox' | 'api-file-sandbox' | 'host-bridge' | 'demo';
  healthy: boolean;
  message: string;
  providers: ProviderOption[];
  defaultProvider: string;
  defaultModel: string;
}

export interface StoreSchema {
  version: number;
  users: UserRecord[];
  projects: ProjectRecord[];
  messages: ChatMessageRecord[];
}
