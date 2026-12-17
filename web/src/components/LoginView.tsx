import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { api } from '../api';
import type { PublicUser } from '../types';

interface LoginViewProps {
  onSuccess: (user: PublicUser) => void;
}

export function LoginView({ onSuccess }: LoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { user } = await api.login(username.trim(), password);
      onSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[radial-gradient(ellipse_at_top,_rgba(139,124,246,0.16),_transparent_60%)]">
      <div className="w-full max-w-md rounded-3xl border border-studio-border bg-studio-surface/95 p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-2xl bg-gradient-to-br from-studio-accent to-studio-warm flex items-center justify-center shadow-lg shadow-studio-accent/20">
            <Sparkles className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">Sandbox Studio</h1>
            <p className="text-xs text-slate-400">Private AI playground &amp; mini-site builder</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="username" className="block text-xs font-medium text-slate-300 mb-1.5">
              Username
            </label>
            <input
              id="username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. alex"
              className="w-full rounded-xl border border-studio-border bg-studio-bg px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-studio-accent focus:outline-none focus:ring-2 focus:ring-studio-accent/20"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-medium text-slate-300 mb-1.5">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-studio-border bg-studio-bg px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-studio-accent focus:outline-none focus:ring-2 focus:ring-studio-accent/20"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-studio-accent hover:bg-studio-accent-soft disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white transition"
          >
            <Lock className="h-4 w-4" />
            {loading ? 'Signing in…' : 'Sign in to Studio'}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-studio-border flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 text-studio-mint shrink-0" />
          <span>Every project runs inside an isolated workspace with sandboxed live previews.</span>
        </div>
      </div>
    </div>
  );
}
