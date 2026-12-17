import type { AppConfig } from '../config.js';
import type { ProviderStatus } from '../types.js';
import { execFileSafe } from './exec.js';
import { DEFAULT_T3_PROVIDERS, filterAllowedProviders, parseT3JsonOutput } from './t3-common.js';
import { buildSandboxSystemPrompt, type AiDriver, type AiTurnInput, type AiTurnResult } from './types.js';

/**
 * Recommended T3 Code integration: talks to a dedicated, hardened `t3 serve`
 * running INSIDE an isolated Docker container (`SANDBOX_T3_CONTAINER`).
 *
 * The sandbox container only mounts the guest workspaces volume — never host
 * home folders, SSH keys, or Docker sockets — so every provider T3 offers
 * (Claude, Codex, Gemini/Antigravity, etc.) runs safely isolated from the host.
 */
export class T3SandboxDriver implements AiDriver {
  constructor(private readonly config: AppConfig) {}

  private baseExecArgs(): string[] {
    return ['exec', '-i', this.config.sandboxT3Container, 't3'];
  }

  private baseDirFlags(): string[] {
    return this.config.sandboxT3BaseDir ? ['--base-dir', this.config.sandboxT3BaseDir] : [];
  }

  async getStatus(): Promise<ProviderStatus> {
    const providers = filterAllowedProviders(DEFAULT_T3_PROVIDERS, this.config.aiAllowedProviders);
    const defaultProvider = this.config.aiDefaultProvider || providers[0].id;
    const defaultModel = this.config.aiDefaultModel || providers[0].models[0].id;

    try {
      const check = await execFileSafe(
        'docker',
        ['inspect', '-f', '{{.State.Running}}', this.config.sandboxT3Container],
        { timeoutMs: 5000 },
      );
      const running = check.code === 0 && check.stdout.trim() === 'true';
      if (!running) {
        return {
          backend: 't3-sandbox',
          isolated: true,
          isolationLevel: 'docker-sandbox',
          healthy: false,
          message: `Docker sandbox container "${this.config.sandboxT3Container}" is not running. Start it with: docker compose --profile t3 up -d`,
          providers,
          defaultProvider,
          defaultModel,
        };
      }

      const ver = await execFileSafe('docker', [...this.baseExecArgs(), '--version'], {
        timeoutMs: 5000,
      });

      return {
        backend: 't3-sandbox',
        isolated: true,
        isolationLevel: 'docker-sandbox',
        healthy: ver.code === 0,
        message:
          ver.code === 0
            ? `Connected to isolated T3 sandbox container (${ver.stdout.trim()})`
            : `Container is running, but t3 CLI returned an error: ${ver.stderr.trim() || 'unknown error'}`,
        providers,
        defaultProvider,
        defaultModel,
      };
    } catch (err) {
      return {
        backend: 't3-sandbox',
        isolated: true,
        isolationLevel: 'docker-sandbox',
        healthy: false,
        message: `Docker CLI unavailable: ${err instanceof Error ? err.message : String(err)}`,
        providers,
        defaultProvider,
        defaultModel,
      };
    }
  }

  async runTurn(input: AiTurnInput): Promise<AiTurnResult> {
    const provider = input.provider || this.config.aiDefaultProvider || 'default';
    const model = input.model || this.config.aiDefaultModel || 'default';
    const before = input.workspace.snapshotFileMtimes(input.project);

    // Ensure the project workspace is registered inside the sandboxed T3 server
    await execFileSafe(
      'docker',
      [
        ...this.baseExecArgs(),
        'project',
        'add',
        ...this.baseDirFlags(),
        '--title',
        input.project.name,
        input.containerProjectDir,
      ],
      { timeoutMs: 15_000 },
    );

    let args: string[];
    let promptPayload: string;

    if (input.project.externalThreadId) {
      args = [
        ...this.baseExecArgs(),
        'thread',
        'send',
        ...this.baseDirFlags(),
        '--wait',
        '--json',
        input.project.externalThreadId,
        '-',
      ];
      promptPayload = input.userMessage;
    } else {
      args = [
        ...this.baseExecArgs(),
        'thread',
        'start',
        ...this.baseDirFlags(),
        '--title',
        input.project.name,
        '--wait',
        '--json',
      ];
      if (provider && provider !== 'default' && model && model !== 'default') {
        args.push('--provider', provider, '--model', model);
      } else if (model && model !== 'default') {
        args.push('--model', model);
      }
      args.push(input.containerProjectDir, '-');
      promptPayload = `${buildSandboxSystemPrompt(input.project.name)}\n\nUser request:\n${input.userMessage}`;
    }

    const res = await execFileSafe('docker', args, {
      stdin: promptPayload,
      timeoutMs: this.config.sandboxTurnTimeoutMs,
    });

    if (res.timedOut) {
      throw new Error('The sandboxed T3 agent timed out while processing your request.');
    }
    if (res.code !== 0) {
      const detail = (res.stderr || res.stdout).trim();
      throw new Error(`Sandboxed T3 turn failed (exit ${res.code}): ${detail || 'no output'}`);
    }

    const parsed = parseT3JsonOutput(res.stdout);
    const after = input.workspace.snapshotFileMtimes(input.project);
    const changedFiles = input.workspace.diffSnapshots(before, after);

    return {
      reply: parsed.reply,
      provider,
      model,
      externalThreadId: parsed.threadId ?? input.project.externalThreadId,
      changedFiles,
    };
  }
}
