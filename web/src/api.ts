import type {
  AdminOverview,
  ChatMessage,
  FileEntry,
  ProjectRecord,
  ProviderStatus,
  PublicUser,
  TemplateSummary,
} from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  me: () => request<{ authenticated: boolean; user: PublicUser | null }>('/api/auth/me'),

  login: (username: string, password: string) =>
    request<{ user: PublicUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ user: PublicUser }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  getProviders: () => request<ProviderStatus>('/api/providers'),

  getTemplates: () =>
    request<{ templates: TemplateSummary[]; defaultTempTtlHours: number }>('/api/templates'),

  listProjects: () =>
    request<{ projects: ProjectRecord[]; publicOrigin: string }>('/api/projects'),

  createProject: (input: {
    name: string;
    description?: string;
    templateId: string;
    ttlHours?: number;
  }) =>
    request<{ project: ProjectRecord; files: FileEntry[] }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  getProject: (id: string) =>
    request<{
      project: ProjectRecord;
      files: FileEntry[];
      messages: ChatMessage[];
      publicOrigin: string;
    }>(`/api/projects/${encodeURIComponent(id)}`),

  updateProject: (
    id: string,
    patch: { name?: string; description?: string; ttlHours?: number | null },
  ) =>
    request<{ project: ProjectRecord }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteProject: (id: string) =>
    request<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  toggleShare: (id: string, enabled: boolean) =>
    request<{ project: ProjectRecord; shareUrl: string | null }>(
      `/api/projects/${encodeURIComponent(id)}/share`,
      {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      },
    ),

  readFile: (projectId: string, filePath: string) =>
    request<{ path: string; content: string }>(
      `/api/projects/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(filePath)}`,
    ),

  writeFile: (projectId: string, filePath: string, content: string) =>
    request<{ file: FileEntry; files: FileEntry[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/file`,
      {
        method: 'PUT',
        body: JSON.stringify({ path: filePath, content }),
      },
    ),

  deleteFile: (projectId: string, filePath: string) =>
    request<{ ok: boolean; files: FileEntry[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(filePath)}`,
      {
        method: 'DELETE',
      },
    ),

  sendChat: (projectId: string, input: { message: string; provider?: string; model?: string }) =>
    request<{
      userMessage: ChatMessage;
      assistantMessage: ChatMessage;
      files: FileEntry[];
    }>(`/api/projects/${encodeURIComponent(projectId)}/chat`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  adminOverview: () => request<AdminOverview>('/api/admin/overview'),

  adminCreateUser: (input: {
    username: string;
    displayName: string;
    password: string;
    role?: 'admin' | 'guest';
    tailscaleLogin?: string;
  }) =>
    request<{ user: PublicUser }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  adminUpdateUser: (
    id: string,
    patch: { displayName?: string; disabled?: boolean; password?: string; tailscaleLogin?: string | null },
  ) =>
    request<{ user: PublicUser }>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
};
