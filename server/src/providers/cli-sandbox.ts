import type { AppConfig } from '../config.js';
import type { ProviderOption, ProviderStatus } from '../types.js';
import { execFileSafe } from './exec.js';
import { filterAllowedProviders } from './t3-common.js';
import { buildSandboxSystemPrompt, type AiDriver, type AiTurnInput, type AiTurnResult } from './types.js';

const CLI_PROVIDERS: ProviderOption[] = [
  {
    id: 'claude',
    label: 'Claude Code (Docker Sandbox)',
    description: 'Runs Claude Code CLI inside an ephemeral, locked-down container.',
    models: [
      { id: 'sonnet', label: 'Claude Sonnet' },
      { id: 'opus', label: 'Claude Opus' },
    ],
  },
  {
    id: 'codex',
    label: 'Codex CLI (Docker Sandbox)',
    description: 'Runs OpenAI Codex CLI inside an ephemeral, locked-down container.',
    models: [
      { id: 'gpt-5-codex', label: 'GPT-5 Codex' },
      { id: 'o4-mini', label: 'o4-mini' },
    ],
  },
];

/**
 * Runs Claude Code or Codex CLI inside a fresh, ephemeral, hardened Docker
 * container per turn (`--rm --cap-drop=ALL --security-opt=no-new-privileges`).
 * Only the current project's directory is bind-mounted at `/workspace`.
 */
export class CliSandboxDriver implements AiDriver {
  constructor(private readonly config: AppConfig) {}

  async getStatus(): Promise<ProviderStatus> {
    const providers = filterAllowedProviders(CLI_PROVIDERS, this.config.aiAllowedProviders);
    const defaultProvider = this.config.aiDefaultProvider || providers[0].id;
    const defaultModel = this.config.aiDefaultModel || providers[0].models[0].id;

    try {
      const check = await execFileSafe(
        'docker',
        ['image', 'inspect', this.config.sandboxDockerImage],
        { timeoutMs: 5000 },
      );
      const ok = check.code === 0;
      return {
        backend: 'cli-sandbox',
        isolated: true,
        isolationLevel: 'docker-sandbox',
        healthy: ok,
        message: ok
          ? `Docker sandbox image "${this.config.sandboxDockerImage}" is ready.`
          : `Build the sandbox runner image first: docker build -f Dockerfile.sandbox -t ${this.config.sandboxDockerImage} .`,
        providers,
        defaultProvider,
        defaultModel,
      };
    } catch (err) {
      return {
        backend: 'cli-sandbox',
        isolated: true,
        isolationLevel: 'docker-sandbox',
        healthy: false,
        message: `Docker unavailable: ${err instanceof Error ? err.message : String(err)}`,
        providers,
        defaultProvider,
        defaultModel,
      };
    }
  }

  async runTurn(input: AiTurnInput): Promise<AiTurnResult> {
    const provider = input.provider || this.config.aiDefaultProvider || 'claude';
    const model = input.model || this.config.aiDefaultModel || (provider === 'codex' ? 'gpt-5-codex' : 'sonnet');
    const before = input.workspace.snapshotFileMtimes(input.project);

    const recentContext = input.history
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      .join('\n\n');

    const prompt = [
      buildSandboxSystemPrompt(input.project.name),
      recentContext ? `Recent conversation:\n${recentContext}` : '',
      `User request:\n${input.userMessage}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const dockerArgs = [
      'run',
      '--rm',
      '-i',
      '--cap-drop=ALL',
      '--security-opt=no-new-privileges:true',
      `--memory=${this.config.sandboxMemoryLimit}`,
      `--cpus=${this.config.sandboxCpuLimit}`,
      `--pids-limit=${this.config.sandboxPidsLimit}`,
      '--workdir=/workspace',
      '-v',
      `${input.projectDir}:/workspace:rw`,
      '-v',
      'sandbox-studio-cli-auth:/home/sandbox/.auth:rw',
      '-e',
      'CLAUDE_CONFIG_DIR=/home/sandbox/.auth/claude',
      '-e',
      'CODEX_HOME=/home/sandbox/.auth/codex',
    ];

    if (this.config.sandboxDockerNetwork) {
      dockerArgs.push('--network', this.config.sandboxDockerNetwork);
    }

    dockerArgs.push(this.config.sandboxDockerImage);

    if (provider === 'codex') {
      dockerArgs.push('codex', 'exec', '--model', model, '--full-auto', '-');
    } else {
      dockerArgs.push(
        'claude',
        '-p',
        '--model',
        model,
        '--permission-mode',
        'acceptEdits',
        '--output-format',
        'text',
      );
    }

    const res = await execFileSafe('docker', dockerArgs, {
      stdin: prompt,
      timeoutMs: this.config.sandboxTurnTimeoutMs,
    });

    if (res.timedOut) {
      throw new Error('The sandboxed AI container timed out.');
    }
    if (res.code !== 0) {
      const detail = (res.stderr || res.stdout).trim();
      throw new Error(`Sandboxed CLI turn failed (exit ${res.code}): ${detail || 'no output'}`);
    }

    const after = input.workspace.snapshotFileMtimes(input.project);
    const changedFiles = input.workspace.diffSnapshots(before, after);

    return {
      reply: res.stdout.trim() || 'Done! Check the Live Preview or Files tab to see what changed.',
      provider,
      model,
      changedFiles,
    };
  }
}
