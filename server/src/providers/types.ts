import type { ChatMessageRecord, ProjectRecord, ProviderStatus } from '../types.js';
import type { WorkspaceManager } from '../workspace.js';

export interface AiTurnInput {
  project: ProjectRecord;
  projectDir: string;
  /** Path to the project directory as seen inside the sandbox container (if applicable) */
  containerProjectDir: string;
  userMessage: string;
  history: ChatMessageRecord[];
  provider?: string;
  model?: string;
  workspace: WorkspaceManager;
}

export interface AiTurnResult {
  reply: string;
  provider: string;
  model: string;
  externalThreadId?: string;
  changedFiles?: string[];
}

export interface AiDriver {
  getStatus(): Promise<ProviderStatus>;
  runTurn(input: AiTurnInput): Promise<AiTurnResult>;
}

export function buildSandboxSystemPrompt(projectName: string): string {
  return [
    `You are a friendly, creative AI assistant inside Sandbox Studio helping the user with their project "${projectName}".`,
    'Rules:',
    '- Only read or modify files inside the current project workspace directory.',
    '- When building or editing a website, put the entry point at index.html (with relative ./styles.css and ./app.js or self-contained HTML/CSS/JS) so it previews immediately without a build step.',
    '- Keep responses warm, concise, and accessible for non-technical users. Summarize what you created or updated clearly.',
    '- Never attempt to inspect parent directories, host files, environment variables, or credentials.',
  ].join('\n');
}
