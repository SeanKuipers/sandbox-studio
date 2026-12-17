import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Shield, UserPlus, Users, X } from 'lucide-react';
import { api } from '../api';
import type { AdminOverview, PublicUser } from '../types';

interface AdminModalProps {
  currentUserId: string;
  onClose: () => void;
}

export function AdminModal({ currentUserId, onClose }: AdminModalProps) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create guest form
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [tailscaleLogin, setTailscaleLogin] = useState('');
  const [creating, setCreating] = useState(false);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const data = await api.adminOverview();
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin overview');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function handleCreateGuest(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setCreating(true);
    try {
      await api.adminCreateUser({
        username: username.trim(),
        displayName: displayName.trim() || username.trim(),
        password,
        role: 'guest',
        tailscaleLogin: tailscaleLogin.trim() || undefined,
      });
      setUsername('');
      setDisplayName('');
      setPassword('');
      setTailscaleLogin('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create user');
    } finally {
      setCreating(false);
    }
  }

  async function toggleDisabled(user: PublicUser) {
    try {
      await api.adminUpdateUser(user.id, { disabled: !user.disabled });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update user');
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-3xl border border-studio-border bg-studio-surface p-6 shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-studio-border">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-studio-accent" />
            <div>
              <h2 className="text-base font-semibold text-white">Host Admin Panel</h2>
              <p className="text-xs text-slate-400">
                Manage guest accounts, Tailscale logins, and sandbox status
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-studio-elevated hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {loading || !overview ? (
          <div className="py-12 text-center text-sm text-slate-400">Loading server status…</div>
        ) : (
          <div className="mt-5 space-y-6">
            {/* Sandbox Backend Status */}
            <section className="rounded-2xl border border-studio-border bg-studio-bg p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      AI Backend
                    </span>
                    <span className="rounded-full bg-studio-elevated px-2.5 py-0.5 text-xs font-mono text-studio-accent">
                      {overview.providerStatus.backend}
                    </span>
                    {overview.providerStatus.isolated ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" /> Isolated
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                        <AlertTriangle className="h-3 w-3" /> Host Bridge
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                    {overview.providerStatus.message}
                  </p>
                </div>
                <div className="text-right shrink-0 text-xs text-slate-400">
                  <div>{overview.projectCount} projects</div>
                  <div>{overview.sharedCount} shared links</div>
                </div>
              </div>
            </section>

            {/* Invite / Create Guest */}
            <section className="rounded-2xl border border-studio-border bg-studio-bg p-4">
              <div className="flex items-center gap-2 mb-3">
                <UserPlus className="h-4 w-4 text-studio-warm" />
                <h3 className="text-sm font-semibold text-white">Create Guest Account</h3>
              </div>
              <form onSubmit={handleCreateGuest} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Username (e.g. maya)"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="rounded-xl border border-studio-border bg-studio-surface px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-studio-accent focus:outline-none"
                />
                <input
                  type="text"
                  required
                  placeholder="Display name (e.g. Maya)"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="rounded-xl border border-studio-border bg-studio-surface px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-studio-accent focus:outline-none"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  placeholder="Temporary password (min 8 chars)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="rounded-xl border border-studio-border bg-studio-surface px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-studio-accent focus:outline-none"
                />
                <input
                  type="text"
                  placeholder="Optional Tailscale email (for SSO)"
                  value={tailscaleLogin}
                  onChange={(e) => setTailscaleLogin(e.target.value)}
                  className="rounded-xl border border-studio-border bg-studio-surface px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-studio-accent focus:outline-none"
                />
                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={creating}
                    className="rounded-xl bg-studio-accent hover:bg-studio-accent-soft px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
                  >
                    {creating ? 'Creating…' : 'Create Guest'}
                  </button>
                </div>
              </form>
            </section>

            {/* Existing Users */}
            <section>
              <div className="flex items-center gap-2 mb-3">
                <Users className="h-4 w-4 text-slate-400" />
                <h3 className="text-sm font-semibold text-white">Accounts ({overview.users.length})</h3>
              </div>
              <div className="divide-y divide-studio-border rounded-2xl border border-studio-border bg-studio-bg">
                {overview.users.map((u) => (
                  <div key={u.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-white">{u.displayName}</span>
                        <span className="text-xs font-mono text-slate-400">@{u.username}</span>
                        <span className="rounded-full bg-studio-elevated px-2 py-0.5 text-[10px] uppercase tracking-wider text-slate-300">
                          {u.role}
                        </span>
                        {u.disabled && (
                          <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] text-rose-300">
                            Disabled
                          </span>
                        )}
                      </div>
                      {u.tailscaleLogin && (
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Tailscale: {u.tailscaleLogin}
                        </div>
                      )}
                    </div>
                    {u.id !== currentUserId && (
                      <button
                        type="button"
                        onClick={() => void toggleDisabled(u)}
                        className="rounded-lg border border-studio-border px-2.5 py-1.5 text-xs text-slate-300 hover:bg-studio-elevated"
                      >
                        {u.disabled ? 'Re-enable' : 'Disable'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
