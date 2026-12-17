import { useState, type FormEvent } from 'react';
import {
  Clock,
  FolderOpen,
  KeyRound,
  Link2,
  LogOut,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type { ProjectRecord, ProviderStatus, PublicUser, TemplateSummary } from '../types';

interface DashboardViewProps {
  user: PublicUser;
  projects: ProjectRecord[];
  templates: TemplateSummary[];
  defaultTempTtlHours: number;
  providerStatus: ProviderStatus | null;
  onOpenProject: (projectId: string) => void;
  onProjectsChanged: () => Promise<void>;
  onOpenAdmin: () => void;
  onOpenPassword: () => void;
  onLogout: () => void;
}

function formatExpiry(expiresAt?: string): string {
  if (!expiresAt) return 'Permanent';
  const diffMs = Date.parse(expiresAt) - Date.now();
  if (diffMs <= 0) return 'Expiring soon';
  const hours = Math.round(diffMs / (1000 * 60 * 60));
  if (hours < 24) return `${hours}h left`;
  const days = Math.round(hours / 24);
  return `${days}d left`;
}

export function DashboardView({
  user,
  projects,
  templates,
  defaultTempTtlHours,
  providerStatus,
  onOpenProject,
  onProjectsChanged,
  onOpenAdmin,
  onOpenPassword,
  onLogout,
}: DashboardViewProps) {
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState('blank');
  const [ttlHours, setTtlHours] = useState<number>(defaultTempTtlHours);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim() || templates.find((t) => t.id === templateId)?.name || 'New Site';
    setCreating(true);
    setError(null);
    try {
      const { project } = await api.createProject({
        name: trimmed,
        templateId,
        ttlHours,
      });
      setName('');
      await onProjectsChanged();
      onOpenProject(project.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create project');
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(project: ProjectRecord) {
    if (!window.confirm(`Delete "${project.name}" and its files?`)) return;
    try {
      await api.deleteProject(project.id);
      await onProjectsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete project');
    }
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_rgba(139,124,246,0.12),_transparent_55%)]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-20 border-b border-studio-border bg-studio-bg/85 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-5 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-studio-accent to-studio-warm flex items-center justify-center">
              <Sparkles className="h-4 w-4 text-white" />
            </div>
            <div>
              <span className="font-bold text-white tracking-tight">Sandbox Studio</span>
              {providerStatus && (
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  {providerStatus.isolated ? (
                    <ShieldCheck className="h-3.5 w-3.5 text-studio-mint" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                  )}
                  <span>
                    {providerStatus.backend} · {providerStatus.healthy ? 'ready' : 'setup needed'}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {user.role === 'admin' && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="inline-flex items-center gap-1.5 rounded-xl border border-studio-border bg-studio-surface px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-studio-elevated"
              >
                <Shield className="h-3.5 w-3.5 text-studio-accent" />
                Admin
              </button>
            )}
            <button
              type="button"
              onClick={onOpenPassword}
              title="Change password"
              className="rounded-xl border border-studio-border bg-studio-surface p-2 text-slate-300 hover:bg-studio-elevated hover:text-white"
            >
              <KeyRound className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-studio-border bg-studio-surface px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-studio-elevated hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8 space-y-10">
        {/* Greeting + Quick Create */}
        <section className="rounded-3xl border border-studio-border bg-studio-surface/90 p-6 sm:p-8 shadow-xl">
          <div className="max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Welcome back, {user.displayName} ✨
            </h1>
            <p className="mt-1.5 text-sm text-slate-400">
              Chat with AI, brainstorm ideas, or spin up a live temporary website in your own safe
              sandbox.
            </p>
          </div>

          <form onSubmit={handleCreate} className="mt-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {templates.map((tpl) => {
                const selected = templateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setTemplateId(tpl.id)}
                    className={`text-left rounded-2xl border p-4 transition ${
                      selected
                        ? 'border-studio-accent bg-studio-accent/10 shadow-md shadow-studio-accent/10'
                        : 'border-studio-border bg-studio-bg/70 hover:border-slate-600'
                    }`}
                  >
                    <div className="text-2xl mb-2">{tpl.emoji}</div>
                    <div className="text-sm font-semibold text-white">{tpl.name}</div>
                    <div className="text-xs text-slate-400 mt-1 leading-relaxed">{tpl.tagline}</div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name your space (e.g. Saturday Dinner Invite, Tokyo Trip Ideas)…"
                className="flex-1 rounded-xl border border-studio-border bg-studio-bg px-4 py-3 text-sm text-white placeholder-slate-500 focus:border-studio-accent focus:outline-none focus:ring-2 focus:ring-studio-accent/20"
              />
              <select
                value={ttlHours}
                onChange={(e) => setTtlHours(Number(e.target.value))}
                aria-label="Temporary site lifetime"
                className="rounded-xl border border-studio-border bg-studio-bg px-3.5 py-3 text-sm text-slate-200 focus:border-studio-accent focus:outline-none"
              >
                <option value={24}>Temporary · 24 hours</option>
                <option value={168}>Temporary · 7 days</option>
                <option value={720}>Temporary · 30 days</option>
                <option value={0}>Keep permanently</option>
              </select>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-studio-accent hover:bg-studio-accent-soft px-5 py-3 text-sm font-semibold text-white transition disabled:opacity-60"
              >
                <Plus className="h-4 w-4" />
                {creating ? 'Creating…' : 'Create & Open'}
              </button>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
                {error}
              </div>
            )}
          </form>
        </section>

        {/* User's Projects */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-white">Your Sandbox Spaces ({projects.length})</h2>
          </div>

          {projects.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-studio-border bg-studio-surface/40 p-10 text-center">
              <p className="text-sm text-slate-400">
                No spaces yet — pick a starter above and create your first one!
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {projects.map((proj) => (
                <div
                  key={proj.id}
                  className="group rounded-2xl border border-studio-border bg-studio-surface p-5 flex flex-col justify-between gap-4 hover:border-studio-accent/60 transition"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenProject(proj.id)}
                        className="text-left text-base font-semibold text-white group-hover:text-studio-accent transition"
                      >
                        {proj.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(proj)}
                        title="Delete space"
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300 transition"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="mt-1 text-xs text-slate-400 line-clamp-2">
                      {proj.description || `Template: ${proj.templateId}`}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-studio-border">
                    <div className="flex items-center gap-2 text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1 rounded-full bg-studio-elevated px-2.5 py-0.5">
                        <Clock className="h-3 w-3" />
                        {formatExpiry(proj.expiresAt)}
                      </span>
                      {proj.shareToken && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-studio-mint/15 text-studio-mint px-2 py-0.5">
                          <Link2 className="h-3 w-3" />
                          Shared
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenProject(proj.id)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-studio-accent hover:text-white"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Open
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
