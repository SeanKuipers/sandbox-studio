import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { AdminModal } from './components/AdminModal';
import { DashboardView } from './components/DashboardView';
import { LoginView } from './components/LoginView';
import { PasswordModal } from './components/PasswordModal';
import { WorkspaceView } from './components/WorkspaceView';
import type { ProjectRecord, ProviderStatus, PublicUser, TemplateSummary } from './types';

export function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [defaultTempTtlHours, setDefaultTempTtlHours] = useState(168);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [showAdmin, setShowAdmin] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const loadAuthedData = useCallback(async () => {
    const [projRes, tplRes, provRes] = await Promise.all([
      api.listProjects(),
      api.getTemplates(),
      api.getProviders(),
    ]);
    setProjects(projRes.projects);
    setTemplates(tplRes.templates);
    setDefaultTempTtlHours(tplRes.defaultTempTtlHours);
    setProviderStatus(provRes);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const me = await api.me();
        if (me.authenticated && me.user) {
          setUser(me.user);
          await loadAuthedData();
        }
      } finally {
        setBooting(false);
      }
    })();
  }, [loadAuthedData]);

  async function handleLoginSuccess(loggedInUser: PublicUser) {
    setUser(loggedInUser);
    await loadAuthedData();
  }

  async function handleLogout() {
    await api.logout();
    setUser(null);
    setProjects([]);
    setActiveProjectId(null);
  }

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-400">
        Starting Sandbox Studio…
      </div>
    );
  }

  if (!user) {
    return <LoginView onSuccess={(u) => void handleLoginSuccess(u)} />;
  }

  return (
    <>
      {activeProjectId ? (
        <WorkspaceView
          projectId={activeProjectId}
          templates={templates}
          providerStatus={providerStatus}
          onBack={() => {
            setActiveProjectId(null);
            void loadAuthedData();
          }}
          onDeleted={() => {
            setActiveProjectId(null);
            void loadAuthedData();
          }}
        />
      ) : (
        <DashboardView
          user={user}
          projects={projects}
          templates={templates}
          defaultTempTtlHours={defaultTempTtlHours}
          providerStatus={providerStatus}
          onOpenProject={(id) => setActiveProjectId(id)}
          onProjectsChanged={loadAuthedData}
          onOpenAdmin={() => setShowAdmin(true)}
          onOpenPassword={() => setShowPassword(true)}
          onLogout={() => void handleLogout()}
        />
      )}

      {showAdmin && user.role === 'admin' && (
        <AdminModal currentUserId={user.id} onClose={() => setShowAdmin(false)} />
      )}

      {(showPassword || user.mustChangePassword) && (
        <PasswordModal
          forced={user.mustChangePassword}
          onClose={() => setShowPassword(false)}
          onUpdated={(updated) => setUser(updated)}
        />
      )}
    </>
  );
}

export default App;
