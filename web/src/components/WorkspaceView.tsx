import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FilePlus2,
  Link2,
  Loader2,
  Monitor,
  RefreshCw,
  Save,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type {
  ChatMessage,
  FileEntry,
  ProjectRecord,
  ProviderStatus,
  TemplateSummary,
} from '../types';

interface WorkspaceViewProps {
  projectId: string;
  templates: TemplateSummary[];
  providerStatus: ProviderStatus | null;
  onBack: () => void;
  onDeleted: () => void;
}

type RightTab = 'preview' | 'files' | 'settings';

export function WorkspaceView({
  projectId,
  templates,
  providerStatus,
  onBack,
  onDeleted,
}: WorkspaceViewProps) {
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [publicOrigin, setPublicOrigin] = useState('');
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Chat state
  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState('');
  const [selectedModel, setSelectedModel] = useState('');
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  // Right pane state
  const [tab, setTab] = useState<RightTab>('preview');
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [previewNonce, setPreviewNonce] = useState(0);

  // Files editor state
  const [activeFilePath, setActiveFilePath] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [fileDirty, setFileDirty] = useState(false);
  const [savingFile, setSavingFile] = useState(false);
  const [newFileName, setNewFileName] = useState('');

  // Share & settings state
  const [copiedShare, setCopiedShare] = useState(false);
  const [settingsName, setSettingsName] = useState('');
  const [settingsDesc, setSettingsDesc] = useState('');
  const [settingsTtl, setSettingsTtl] = useState<number>(168);
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    if (!providerStatus) return;
    if (!selectedProvider) {
      setSelectedProvider(providerStatus.defaultProvider || providerStatus.providers[0]?.id || '');
    }
    if (!selectedModel) {
      setSelectedModel(
        providerStatus.defaultModel || providerStatus.providers[0]?.models[0]?.id || '',
      );
    }
  }, [providerStatus, selectedProvider, selectedModel]);

  const currentProviderOption = useMemo(
    () => providerStatus?.providers.find((p) => p.id === selectedProvider) ?? providerStatus?.providers[0],
    [providerStatus, selectedProvider],
  );

  const templateSuggestions = useMemo(() => {
    const tpl = templates.find((t) => t.id === project?.templateId);
    return (
      tpl?.suggestedPrompts ?? [
        'Give this site a warm pastel color palette and smoother cards',
        'Switch the design to sleek dark mode with subtle gradients',
        'Make it mobile-friendly and add an interactive button',
      ]
    );
  }, [templates, project?.templateId]);

  async function loadProject() {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getProject(projectId);
      setProject(data.project);
      setFiles(data.files);
      setMessages(data.messages);
      setPublicOrigin(data.publicOrigin);
      setSettingsName(data.project.name);
      setSettingsDesc(data.project.description);
      if (data.files.length > 0 && !activeFilePath) {
        const defaultFile = data.files.find((f) => f.path === 'index.html') ?? data.files[0];
        void openFile(defaultFile.path);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load project');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadProject();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  async function openFile(filePath: string) {
    try {
      const res = await api.readFile(projectId, filePath);
      setActiveFilePath(res.path);
      setFileContent(res.content);
      setFileDirty(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open file');
    }
  }

  async function handleSaveFile() {
    if (!activeFilePath) return;
    setSavingFile(true);
    setError(null);
    try {
      const res = await api.writeFile(projectId, activeFilePath, fileContent);
      setFiles(res.files);
      setFileDirty(false);
      setPreviewNonce((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save file');
    } finally {
      setSavingFile(false);
    }
  }

  async function handleCreateFile(event: FormEvent) {
    event.preventDefault();
    const cleaned = newFileName.trim().replace(/^\/+/, '');
    if (!cleaned) return;
    try {
      const res = await api.writeFile(projectId, cleaned, '');
      setFiles(res.files);
      setNewFileName('');
      setActiveFilePath(cleaned);
      setFileContent('');
      setFileDirty(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create file');
    }
  }

  async function handleDeleteFile(filePath: string) {
    if (!window.confirm(`Delete ${filePath}?`)) return;
    try {
      const res = await api.deleteFile(projectId, filePath);
      setFiles(res.files);
      if (activeFilePath === filePath) {
        setActiveFilePath(null);
        setFileContent('');
        setFileDirty(false);
      }
      setPreviewNonce((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete file');
    }
  }

  async function handleSendPrompt(textOverride?: string) {
    const text = (textOverride ?? prompt).trim();
    if (!text || sending) return;
    setPrompt('');
    setSending(true);
    setError(null);

    const optimisticId = `temp_${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: optimisticId,
        projectId,
        role: 'user',
        content: text,
        createdAt: new Date().toISOString(),
      },
    ]);

    try {
      const res = await api.sendChat(projectId, {
        message: text,
        provider: selectedProvider || undefined,
        model: selectedModel || undefined,
      });
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticId),
        res.userMessage,
        res.assistantMessage,
      ]);
      setFiles(res.files);
      setPreviewNonce((n) => n + 1);
      if (activeFilePath && res.assistantMessage.changedFiles?.includes(activeFilePath)) {
        void openFile(activeFilePath);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send message';
      setError(msg);
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          projectId,
          role: 'system',
          content: msg,
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  async function handleToggleShare() {
    if (!project) return;
    try {
      const enable = !project.shareToken;
      const res = await api.toggleShare(project.id, enable);
      setProject(res.project);
      if (res.shareUrl) {
        await navigator.clipboard?.writeText(res.shareUrl).catch(() => undefined);
        setCopiedShare(true);
        setTimeout(() => setCopiedShare(false), 2500);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update share link');
    }
  }

  async function handleCopyShare() {
    if (!project?.shareToken) return;
    const url = `${publicOrigin || window.location.origin}/s/${project.shareToken}/`;
    await navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 2000);
  }

  async function handleSaveSettings(event: FormEvent) {
    event.preventDefault();
    if (!project) return;
    setSavingSettings(true);
    try {
      const res = await api.updateProject(project.id, {
        name: settingsName,
        description: settingsDesc,
        ttlHours: settingsTtl,
      });
      setProject(res.project);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save project settings');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleDeleteProject() {
    if (!project) return;
    if (!window.confirm(`Permanently delete "${project.name}" and all its files?`)) return;
    await api.deleteProject(project.id);
    onDeleted();
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-400">
        Loading sandbox workspace…
      </div>
    );
  }

  if (!project) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6">
        <p className="text-sm text-rose-300">{error || 'Project not found'}</p>
        <button
          type="button"
          onClick={onBack}
          className="rounded-xl bg-studio-elevated px-4 py-2 text-xs text-white"
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  const previewUrl = `/preview/${encodeURIComponent(project.id)}/?v=${previewNonce}`;
  const shareUrl = project.shareToken
    ? `${publicOrigin || window.location.origin}/s/${project.shareToken}/`
    : null;

  return (
    <div className="h-screen flex flex-col bg-studio-bg overflow-hidden">
      {/* Top Studio Bar */}
      <header className="h-14 shrink-0 border-b border-studio-border bg-studio-surface px-3 sm:px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="rounded-xl border border-studio-border p-1.5 text-slate-300 hover:bg-studio-elevated hover:text-white"
            title="Back to spaces"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-white truncate">{project.name}</h1>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              {providerStatus?.isolated ? (
                <ShieldCheck className="h-3 w-3 text-studio-mint shrink-0" />
              ) : (
                <ShieldAlert className="h-3 w-3 text-amber-400 shrink-0" />
              )}
              <span className="truncate">
                Sandboxed preview · {files.length} file{files.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {shareUrl ? (
            <button
              type="button"
              onClick={() => void handleCopyShare()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-studio-mint/15 border border-studio-mint/30 px-3 py-1.5 text-xs font-medium text-studio-mint hover:bg-studio-mint/25"
            >
              {copiedShare ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{copiedShare ? 'Link copied!' : 'Copy share link'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleToggleShare()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-studio-border bg-studio-elevated px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-studio-accent"
            >
              <Link2 className="h-3.5 w-3.5 text-studio-accent" />
              <span className="hidden sm:inline">Share site</span>
            </button>
          )}

          <a
            href={`/api/projects/${encodeURIComponent(project.id)}/download`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-studio-border bg-studio-elevated px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white"
            title="Download project as ZIP"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden md:inline">ZIP</span>
          </a>
        </div>
      </header>

      {/* Main Split View */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left Pane: Friendly AI Chat */}
        <section className="w-full lg:w-[420px] xl:w-[460px] shrink-0 border-b lg:border-b-0 lg:border-r border-studio-border flex flex-col bg-studio-surface/50 min-h-[42%] lg:min-h-0">
          {/* Provider / Model Selector */}
          {providerStatus && providerStatus.providers.length > 0 && (
            <div className="px-3.5 py-2.5 border-b border-studio-border flex items-center gap-2 bg-studio-surface/80">
              <Sparkles className="h-3.5 w-3.5 text-studio-accent shrink-0" />
              <select
                value={selectedProvider}
                onChange={(e) => {
                  const nextProv = e.target.value;
                  setSelectedProvider(nextProv);
                  const found = providerStatus.providers.find((p) => p.id === nextProv);
                  setSelectedModel(found?.models[0]?.id ?? '');
                }}
                aria-label="AI Provider"
                className="flex-1 min-w-0 rounded-lg border border-studio-border bg-studio-bg px-2.5 py-1.5 text-xs text-slate-200 focus:border-studio-accent focus:outline-none"
              >
                {providerStatus.providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              {currentProviderOption && currentProviderOption.models.length > 0 && (
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  aria-label="AI Model"
                  className="max-w-[160px] rounded-lg border border-studio-border bg-studio-bg px-2.5 py-1.5 text-xs text-slate-200 focus:border-studio-accent focus:outline-none"
                >
                  {currentProviderOption.models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Chat Feed */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
            {messages.length === 0 ? (
              <div className="space-y-4 pt-2">
                <div className="rounded-2xl border border-studio-border bg-studio-surface p-4">
                  <p className="text-sm font-medium text-white">What shall we create today?</p>
                  <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                    Describe what you want in plain English — change colors, write copy, build a
                    mini-game, or brainstorm ideas. Any website edits show up live on the right!
                  </p>
                </div>
                <div className="space-y-2">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 px-1">
                    Try an idea
                  </div>
                  {templateSuggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void handleSendPrompt(s)}
                      className="w-full text-left rounded-xl border border-studio-border bg-studio-bg/80 hover:border-studio-accent/70 px-3.5 py-2.5 text-xs text-slate-200 transition"
                    >
                      “{s}”
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-studio-accent text-white rounded-br-md'
                        : m.role === 'system'
                          ? 'bg-rose-500/15 border border-rose-500/30 text-rose-200'
                          : 'bg-studio-elevated border border-studio-border text-slate-100 rounded-bl-md'
                    }`}
                  >
                    {m.content}
                    {m.changedFiles && m.changedFiles.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-white/10 flex flex-wrap gap-1.5">
                        {m.changedFiles.map((f) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => {
                              setTab('files');
                              void openFile(f);
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-black/25 px-2 py-0.5 text-[11px] font-mono text-studio-mint hover:bg-black/40"
                          >
                            <FileCode2 className="h-3 w-3" />
                            {f}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}

            {sending && (
              <div className="flex items-center gap-2 text-xs text-slate-400 px-1">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-studio-accent" />
                <span>Thinking &amp; updating your sandbox…</span>
              </div>
            )}
            <div ref={chatBottomRef} />
          </div>

          {error && (
            <div className="mx-3 mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Prompt Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendPrompt();
            }}
            className="p-3 border-t border-studio-border bg-studio-surface"
          >
            <div className="flex items-end gap-2 rounded-2xl border border-studio-border bg-studio-bg p-2 focus-within:border-studio-accent">
              <textarea
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendPrompt();
                  }
                }}
                placeholder="Ask AI to edit your page or brainstorm an idea…"
                className="flex-1 resize-none bg-transparent px-2 py-1 text-sm text-white placeholder-slate-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || !prompt.trim()}
                className="shrink-0 rounded-xl bg-studio-accent hover:bg-studio-accent-soft disabled:opacity-40 p-2.5 text-white transition"
                title="Send"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </form>
        </section>

        {/* Right Pane: Live Preview / Files / Settings */}
        <section className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Right Toolbar */}
          <div className="h-11 shrink-0 border-b border-studio-border bg-studio-surface/70 px-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTab('preview')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  tab === 'preview'
                    ? 'bg-studio-elevated text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                Live Preview
              </button>
              <button
                type="button"
                onClick={() => setTab('files')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  tab === 'files'
                    ? 'bg-studio-elevated text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                Files ({files.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('settings')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  tab === 'settings'
                    ? 'bg-studio-elevated text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Settings2 className="h-3.5 w-3.5" />
                Settings
              </button>
            </div>

            {tab === 'preview' && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setViewport('desktop')}
                  className={`rounded-lg p-1.5 ${
                    viewport === 'desktop'
                      ? 'bg-studio-elevated text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  title="Desktop preview"
                >
                  <Monitor className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewport('mobile')}
                  className={`rounded-lg p-1.5 ${
                    viewport === 'mobile'
                      ? 'bg-studio-elevated text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  title="Mobile preview"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewNonce((n) => n + 1)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-studio-elevated hover:text-white"
                  title="Reload preview"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <a
                  href={`/preview/${encodeURIComponent(project.id)}/`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-studio-elevated hover:text-white"
                  title="Open sandboxed preview in new tab"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}
          </div>

          {/* Tab Body */}
          {tab === 'preview' && (
            <div className="flex-1 bg-[#0a0b10] p-3 sm:p-4 flex items-center justify-center overflow-auto">
              <div
                className={`h-full bg-white rounded-2xl overflow-hidden shadow-2xl border border-studio-border transition-all ${
                  viewport === 'mobile' ? 'w-[390px] max-w-full' : 'w-full'
                }`}
              >
                <iframe
                  key={previewNonce}
                  title="Live Sandboxed Preview"
                  src={previewUrl}
                  sandbox="allow-scripts allow-forms allow-modals allow-popups"
                  className="w-full h-full border-0"
                />
              </div>
            </div>
          )}

          {tab === 'files' && (
            <div className="flex-1 flex min-h-0">
              {/* File List */}
              <aside className="w-56 shrink-0 border-r border-studio-border bg-studio-surface/40 flex flex-col">
                <form onSubmit={handleCreateFile} className="p-2 border-b border-studio-border flex gap-1.5">
                  <input
                    type="text"
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    placeholder="new-file.js"
                    className="flex-1 min-w-0 rounded-lg border border-studio-border bg-studio-bg px-2 py-1 text-xs text-white placeholder-slate-500 focus:border-studio-accent focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-studio-elevated hover:bg-studio-accent p-1.5 text-slate-200"
                    title="Create file"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                  </button>
                </form>
                <div className="flex-1 overflow-y-auto p-2 space-y-1">
                  {files.map((f) => (
                    <div
                      key={f.path}
                      className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-1.5 text-xs ${
                        activeFilePath === f.path
                          ? 'bg-studio-accent/20 text-white'
                          : 'text-slate-300 hover:bg-studio-elevated'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void openFile(f.path)}
                        className="flex-1 text-left truncate font-mono"
                      >
                        {f.path}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteFile(f.path)}
                        className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-rose-300"
                        title="Delete file"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </aside>

              {/* Editor */}
              <div className="flex-1 flex flex-col min-w-0">
                {activeFilePath ? (
                  <>
                    <div className="h-10 shrink-0 border-b border-studio-border px-3 flex items-center justify-between bg-studio-surface/40">
                      <span className="text-xs font-mono text-slate-300">
                        {activeFilePath}
                        {fileDirty ? ' •' : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleSaveFile()}
                        disabled={!fileDirty || savingFile}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-studio-accent hover:bg-studio-accent-soft disabled:opacity-40 px-3 py-1 text-xs font-semibold text-white"
                      >
                        <Save className="h-3 w-3" />
                        {savingFile ? 'Saving…' : 'Save'}
                      </button>
                    </div>
                    <textarea
                      value={fileContent}
                      onChange={(e) => {
                        setFileContent(e.target.value);
                        setFileDirty(true);
                      }}
                      spellCheck={false}
                      className="flex-1 w-full bg-studio-bg p-4 font-mono text-xs text-slate-100 leading-relaxed focus:outline-none resize-none"
                    />
                  </>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
                    Select a file on the left to view or edit it.
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'settings' && (
            <div className="flex-1 overflow-y-auto p-6">
              <div className="max-w-lg space-y-6">
                <form
                  onSubmit={handleSaveSettings}
                  className="rounded-2xl border border-studio-border bg-studio-surface p-5 space-y-4"
                >
                  <h2 className="text-sm font-semibold text-white">Space Details &amp; Lifetime</h2>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Space name</label>
                    <input
                      type="text"
                      required
                      value={settingsName}
                      onChange={(e) => setSettingsName(e.target.value)}
                      className="w-full rounded-xl border border-studio-border bg-studio-bg px-3 py-2 text-sm text-white focus:border-studio-accent focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Notes / description</label>
                    <input
                      type="text"
                      value={settingsDesc}
                      onChange={(e) => setSettingsDesc(e.target.value)}
                      className="w-full rounded-xl border border-studio-border bg-studio-bg px-3 py-2 text-sm text-white focus:border-studio-accent focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">
                      Reset temporary expiration
                    </label>
                    <select
                      value={settingsTtl}
                      onChange={(e) => setSettingsTtl(Number(e.target.value))}
                      className="w-full rounded-xl border border-studio-border bg-studio-bg px-3 py-2 text-sm text-white focus:border-studio-accent focus:outline-none"
                    >
                      <option value={24}>24 hours from now</option>
                      <option value={168}>7 days from now</option>
                      <option value={720}>30 days from now</option>
                      <option value={0}>Keep permanently</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="rounded-xl bg-studio-accent hover:bg-studio-accent-soft px-4 py-2 text-xs font-semibold text-white"
                  >
                    {savingSettings ? 'Saving…' : 'Save changes'}
                  </button>
                </form>

                <div className="rounded-2xl border border-studio-border bg-studio-surface p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-semibold text-white">Temporary Share Link</h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Anyone on your Tailnet with this link can view the live website without logging in.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleShare()}
                      className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold ${
                        shareUrl
                          ? 'bg-rose-500/15 text-rose-200 border border-rose-500/30'
                          : 'bg-studio-accent text-white'
                      }`}
                    >
                      {shareUrl ? 'Disable link' : 'Enable link'}
                    </button>
                  </div>
                  {shareUrl && (
                    <div className="flex items-center gap-2 rounded-xl border border-studio-border bg-studio-bg px-3 py-2">
                      <code className="flex-1 text-xs text-studio-mint truncate">{shareUrl}</code>
                      <button
                        type="button"
                        onClick={() => void handleCopyShare()}
                        className="text-xs text-slate-300 hover:text-white"
                      >
                        {copiedShare ? 'Copied!' : 'Copy'}
                      </button>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-rose-500/25 bg-rose-500/5 p-5 flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-sm font-semibold text-rose-200">Delete Space</h2>
                    <p className="text-xs text-rose-200/70 mt-0.5">
                      Deletes this project, its chat history, and all files in its sandbox.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteProject()}
                    className="shrink-0 rounded-xl bg-rose-600 hover:bg-rose-500 px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
