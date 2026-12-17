import type { AppConfig } from '../config.js';
import type { ProviderStatus } from '../types.js';
import { execFileSafe } from './exec.js';
import { DEFAULT_T3_PROVIDERS, filterAllowedProviders, parseT3JsonOutput } from './t3-common.js';
import { buildSandboxSystemPrompt, type AiDriver, type AiTurnInput, type AiTurnResult } from './types.js';

/**
 * Opt-in local bridge to an already-running `t3 serve` on the host machine.
 *
 * Security notice: Unlike `t3-sandbox`, agents executed by the host T3 server
 * run with the host OS user's permissions. Only use this mode for highly trusted
 * users or while testing; prefer `t3-sandbox` for true container isolation.
 */
export class T3HostDriver implements AiDriver {
  constructor(private readonly config: AppConfig) {}

  private baseDirFlags(): string[] {
    return this.config.t3BaseDir ? ['--base-dir', this.config.t3BaseDir] : [];
  }

  async getStatus(): Promise<ProviderStatus> {
    const providers = filterAllowedProviders(DEFAULT_T3_PROVIDERS, this.config.aiAllowedProviders);
    const defaultProvider = this.config.aiDefaultProvider || providers[0].id;
    const defaultModel = this.config.aiDefaultModel || providers[0].models[0].id;

    try {
      const ver = await execFileSafe(this.config.t3Bin, ['--version'], { timeoutMs: 5000 });
      return {
        backend: 't3-host',
        isolated: false,
        isolationLevel: 'host-bridge',
        healthy: ver.code === 0,
        message:
          ver.code === 0
            ? `Host T3 bridge active (${ver.stdout.trim()}). Warning: host-level T3 does not isolate the host OS — switch to AI_BACKEND=t3-sandbox for Docker isolation.`
            : `t3 binary "${this.config.t3Bin}" returned exit ${ver.code}: ${ver.stderr.trim()}`,
        providers,
        defaultProvider,
        defaultModel,
      };
    } catch (err) {
      return {
        backend: 't3-host',
        isolated: false,
        isolationLevel: 'host-bridge',
        healthy: false,
        message: `Could not execute "${this.config.t3Bin}": ${err instanceof Error ? err.message : String(err)}`,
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

    await execFileSafe(
      this.config.t3Bin,
      ['project', 'add', ...this.baseDirFlags(), '--title', input.project.name, input.projectDir],
      { timeoutMs: 15_000 },
    );

    let args: string[];
    let promptPayload: string;

    if (input.project.externalThreadId) {
      args = [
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
      args.push(input.projectDir, '-');
      promptPayload = `${buildSandboxSystemPrompt(input.project.name)}\n\nUser request:\n${input.userMessage}`;
    }

    const res = await execFileSafe(this.config.t3Bin, args, {
      stdin: promptPayload,
      timeoutMs: this.config.sandboxTurnTimeoutMs,
    });

    if (res.timedOut) {
      throw new Error('The T3 host agent timed out while processing your request.');
    }
    if (res.code !== 0) {
      const detail = (res.stderr || res.stdout).trim();
      throw new Error(`T3 host turn failed (exit ${res.code}): ${detail || 'no output'}`);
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
