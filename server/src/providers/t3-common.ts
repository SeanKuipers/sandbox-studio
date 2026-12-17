import type { ProviderOption } from '../types.js';

/**
 * Default catalog of T3 Code provider options presented in the UI.
 * When `provider` is empty / "default", T3 uses the project's configured default provider & model.
 */
export const DEFAULT_T3_PROVIDERS: ProviderOption[] = [
  {
    id: 'default',
    label: 'T3 Default',
    description: 'Uses whatever default provider and model is active in your T3 Code server.',
    models: [{ id: 'default', label: 'Server Default Model' }],
  },
  {
    id: 'claude',
    label: 'Claude (via T3)',
    description: 'Uses your Claude Pro/Max subscription through T3 Code.',
    models: [
      { id: 'claude-sonnet-4-5', label: 'Claude Sonnet' },
      { id: 'claude-opus-4-1', label: 'Claude Opus' },
    ],
  },
  {
    id: 'codex',
    label: 'Codex (via T3)',
    description: 'Uses your ChatGPT Plus/Pro subscription through T3 Code.',
    models: [
      { id: 'gpt-5-codex', label: 'GPT-5 Codex' },
      { id: 'gpt-5', label: 'GPT-5' },
    ],
  },
  {
    id: 'antigravity',
    label: 'Gemini / Antigravity (via T3)',
    description: 'Uses your Google / Antigravity subscription through T3 Code.',
    models: [
      { id: 'gemini-2.5-pro', label: 'Gemini Pro' },
      { id: 'gemini-2.5-flash', label: 'Gemini Flash' },
    ],
  },
];

export function filterAllowedProviders(
  providers: ProviderOption[],
  allowlist: string[],
): ProviderOption[] {
  if (allowlist.length === 0) return providers;
  const set = new Set(allowlist.map((s) => s.toLowerCase()));
  const filtered = providers.filter((p) => p.id === 'default' || set.has(p.id.toLowerCase()));
  return filtered.length > 0 ? filtered : providers.slice(0, 1);
}

export interface ParsedT3Reply {
  threadId?: string;
  reply: string;
}

/**
 * Extracts threadId and assistant reply from `t3 thread start/send --wait --json` output.
 * Handles both strict JSON and mixed log + JSON lines gracefully.
 */
export function parseT3JsonOutput(stdout: string): ParsedT3Reply {
  const trimmed = stdout.trim();
  if (!trimmed) {
    return { reply: 'Done! Check the preview or files tab to see the latest changes.' };
  }

  const tryParse = (candidate: string): Record<string, unknown> | null => {
    try {
      const obj = JSON.parse(candidate);
      return obj && typeof obj === 'object' ? (obj as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  };

  let parsed = tryParse(trimmed);
  if (!parsed) {
    const lines = trimmed.split('\n').reverse();
    for (const line of lines) {
      parsed = tryParse(line.trim());
      if (parsed) break;
    }
  }

  if (!parsed) {
    return { reply: trimmed };
  }

  const threadId =
    typeof parsed.threadId === 'string'
      ? parsed.threadId
      : typeof parsed.id === 'string'
        ? parsed.id
        : undefined;

  const textCandidates = [
    parsed.reply,
    parsed.text,
    parsed.message,
    parsed.output,
    parsed.lastAssistantMessage,
  ];
  for (const c of textCandidates) {
    if (typeof c === 'string' && c.trim()) {
      return { threadId, reply: c.trim() };
    }
    if (c && typeof c === 'object' && typeof (c as Record<string, unknown>).text === 'string') {
      return { threadId, reply: ((c as Record<string, unknown>).text as string).trim() };
    }
  }

  // Some T3 JSON outputs include a messages array
  if (Array.isArray(parsed.messages)) {
    const lastAssistant = [...parsed.messages]
      .reverse()
      .find(
        (m) =>
          m &&
          typeof m === 'object' &&
          (m as Record<string, unknown>).role === 'assistant' &&
          typeof (m as Record<string, unknown>).content === 'string',
      ) as { content?: string } | undefined;
    if (lastAssistant?.content) {
      return { threadId, reply: lastAssistant.content.trim() };
    }
  }

  return {
    threadId,
    reply: 'Finished running your request in T3! Check the Live Preview or Files tab to see the updates.',
  };
}
