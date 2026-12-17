export type UserRole = 'admin' | 'guest';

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
  externalThreadId?: string;
  shareToken?: string;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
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

export interface TemplateSummary {
  id: string;
  name: string;
  tagline: string;
  emoji: string;
  suggestedPrompts: string[];
}

export interface ProviderOption {
  id: string;
  label: string;
  description: string;
  models: Array<{ id: string; label: string }>;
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

export interface AdminOverview {
  providerStatus: ProviderStatus;
  users: PublicUser[];
  projectCount: number;
  sharedCount: number;
  quotas: {
    maxProjectsPerUser: number;
    maxFileSizeBytes: number;
    maxProjectSizeBytes: number;
    defaultTempTtlHours: number;
  };
}
