import { useState, type FormEvent } from 'react';
import { KeyRound, X } from 'lucide-react';
import { api } from '../api';
import type { PublicUser } from '../types';

interface PasswordModalProps {
  forced?: boolean;
  onClose: () => void;
  onUpdated: (user: PublicUser) => void;
}

export function PasswordModal({ forced = false, onClose, onUpdated }: PasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirm) {
      setError('New passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      const { user } = await api.changePassword(currentPassword, newPassword);
      onUpdated(user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-studio-border bg-studio-surface p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-5 w-5 text-studio-accent" />
            <h2 className="text-base font-semibold text-white">
              {forced ? 'Set your personal password' : 'Change password'}
            </h2>
          </div>
          {!forced && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-studio-elevated hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {forced && (
          <p className="text-xs text-amber-200/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2 mb-4">
            You signed in with a temporary password. Please pick a private password before continuing.
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs text-slate-300 mb-1">Current password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-xl border border-studio-border bg-studio-bg px-3 py-2 text-sm text-white focus:border-studio-accent focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">New password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border border-studio-border bg-studio-bg px-3 py-2 text-sm text-white focus:border-studio-accent focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Confirm new password</label>
            <input
              type="password"
              required
              minLength={8}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="w-full rounded-xl border border-studio-border bg-studio-bg px-3 py-2 text-sm text-white focus:border-studio-accent focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            {!forced && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-studio-border px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-studio-elevated"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-studio-accent hover:bg-studio-accent-soft px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Update password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
