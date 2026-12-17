import type { AppConfig } from '../config.js';
import type { ProviderOption, ProviderStatus } from '../types.js';
import { buildSandboxSystemPrompt, type AiDriver, type AiTurnInput, type AiTurnResult } from './types.js';

interface OpenAiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

interface OpenAiChatResponse {
  choices?: Array<{
    message?: {
      role?: string;
      content?: string | null;
      tool_calls?: OpenAiToolCall[];
    };
  }>;
}

const FILE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List all files currently in the project workspace.',
      parameters: { type: 'object', properties: {}, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a text file from the project workspace.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Relative file path, e.g. index.html' } },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create or overwrite a file in the project workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative file path, e.g. index.html' },
          content: { type: 'string', description: 'Complete file content' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_file',
      description: 'Delete a file in the project workspace.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Relative file path to delete' } },
        required: ['path'],
      },
    },
  },
];

/**
 * Direct HTTP API driver (OpenAI-compatible or Anthropic Messages API) with
 * safe, non-shell workspace file tools. Zero shell execution ever occurs!
 */
export class ApiDriver implements AiDriver {
  constructor(private readonly config: AppConfig) {}

  private hasOpenAi(): boolean {
    return Boolean(this.config.openaiApiKey);
  }

  private hasAnthropic(): boolean {
    return Boolean(this.config.anthropicApiKey);
  }

  async getStatus(): Promise<ProviderStatus> {
    const providers: ProviderOption[] = [];
    if (this.hasOpenAi()) {
      providers.push({
        id: 'openai',
        label: 'OpenAI-Compatible API',
        description: `Connected to ${this.config.openaiBaseUrl} with sandboxed file tools (no shell).`,
        models: [{ id: this.config.openaiModel, label: this.config.openaiModel }],
      });
    }
    if (this.hasAnthropic()) {
      providers.push({
        id: 'anthropic',
        label: 'Anthropic API',
        description: 'Connected to Anthropic Messages API with sandboxed file tools (no shell).',
        models: [{ id: this.config.anthropicModel, label: this.config.anthropicModel }],
      });
    }

    const healthy = providers.length > 0;
    return {
      backend: 'api',
      isolated: true,
      isolationLevel: 'api-file-sandbox',
      healthy,
      message: healthy
        ? 'API backend ready with strict workspace-only file tools (no shell access).'
        : 'Set OPENAI_API_KEY or ANTHROPIC_API_KEY in .env to enable AI_BACKEND=api.',
      providers,
      defaultProvider: providers[0]?.id ?? 'openai',
      defaultModel: providers[0]?.models[0]?.id ?? this.config.openaiModel,
    };
  }

  private executeWorkspaceTool(
    name: string,
    argsJson: string,
    input: AiTurnInput,
    changed: Set<string>,
  ): string {
    try {
      const args = argsJson ? (JSON.parse(argsJson) as Record<string, string>) : {};
      switch (name) {
        case 'list_files':
          return JSON.stringify(input.workspace.listFiles(input.project));
        case 'read_file':
          return input.workspace.readFile(input.project, args.path);
        case 'write_file': {
          const entry = input.workspace.writeFile(input.project, args.path, args.content ?? '');
          changed.add(entry.path);
          return JSON.stringify({ ok: true, path: entry.path, size: entry.size });
        }
        case 'delete_file':
          input.workspace.deleteFile(input.project, args.path);
          changed.add(args.path);
          return JSON.stringify({ ok: true, deleted: args.path });
        default:
          return JSON.stringify({ error: `Unknown tool: ${name}` });
      }
    } catch (err) {
      return JSON.stringify({ error: err instanceof Error ? err.message : String(err) });
    }
  }

  async runTurn(input: AiTurnInput): Promise<AiTurnResult> {
    const provider =
      input.provider || (this.hasOpenAi() ? 'openai' : this.hasAnthropic() ? 'anthropic' : 'openai');
    if (provider === 'anthropic' && this.hasAnthropic()) {
      return this.runAnthropicTurn(input);
    }
    if (this.hasOpenAi()) {
      return this.runOpenAiTurn(input);
    }
    throw new Error('No API key configured. Set OPENAI_API_KEY or ANTHROPIC_API_KEY in .env.');
  }

  private async runOpenAiTurn(input: AiTurnInput): Promise<AiTurnResult> {
    const model = input.model || this.config.openaiModel;
    const changed = new Set<string>();

    const messages: Array<Record<string, unknown>> = [
      { role: 'system', content: buildSandboxSystemPrompt(input.project.name) },
      ...input.history.slice(-12).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: input.userMessage },
    ];

    for (let step = 0; step < 8; step += 1) {
      const response = await fetch(`${this.config.openaiBaseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.openaiApiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          tools: FILE_TOOLS,
        }),
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`API error (${response.status}): ${text.slice(0, 300)}`);
      }

      const data = (await response.json()) as OpenAiChatResponse;
      const msg = data.choices?.[0]?.message;
      if (!msg) {
        throw new Error('API returned an empty response');
      }

      if (msg.tool_calls && msg.tool_calls.length > 0) {
        messages.push({
          role: 'assistant',
          content: msg.content ?? '',
          tool_calls: msg.tool_calls,
        });
        for (const call of msg.tool_calls) {
          const toolResult = this.executeWorkspaceTool(
            call.function.name,
            call.function.arguments,
            input,
            changed,
          );
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: toolResult,
          });
        }
        continue;
      }

      return {
        reply: msg.content?.trim() || 'Done! Check the Live Preview to see your updates.',
        provider: 'openai',
        model,
        changedFiles: [...changed].sort(),
      };
    }

    return {
      reply: 'Updated your workspace files! Check the Live Preview on the right.',
      provider: 'openai',
      model,
      changedFiles: [...changed].sort(),
    };
  }

  private async runAnthropicTurn(input: AiTurnInput): Promise<AiTurnResult> {
    const model = input.model || this.config.anthropicModel;
    const changed = new Set<string>();

    const anthropicTools = FILE_TOOLS.map((t) => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters,
    }));

    const messages: Array<Record<string, unknown>> = [
      ...input.history
        .slice(-12)
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: input.userMessage },
    ];

    for (let step = 0; step < 8; step += 1) {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.config.anthropicApiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 4096,
          system: buildSandboxSystemPrompt(input.project.name),
          tools: anthropicTools,
          messages,
        }),
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Anthropic API error (${response.status}): ${text.slice(0, 300)}`);
      }

      const data = (await response.json()) as {
        content?: Array<{ type: string; id?: string; name?: string; input?: unknown; text?: string }>;
      };
      const blocks = data.content ?? [];
      const toolUses = blocks.filter((b) => b.type === 'tool_use');

      if (toolUses.length > 0) {
        messages.push({ role: 'assistant', content: blocks });
        const results = toolUses.map((tu) => ({
          type: 'tool_result',
          tool_use_id: tu.id,
          content: this.executeWorkspaceTool(
            tu.name ?? '',
            JSON.stringify(tu.input ?? {}),
            input,
            changed,
          ),
        }));
        messages.push({ role: 'user', content: results });
        continue;
      }

      const text = blocks
        .filter((b) => b.type === 'text' && b.text)
        .map((b) => b.text)
        .join('\n')
        .trim();

      return {
        reply: text || 'Done! Check the Live Preview to see your updates.',
        provider: 'anthropic',
        model,
        changedFiles: [...changed].sort(),
      };
    }

    return {
      reply: 'Updated your workspace files! Check the Live Preview on the right.',
      provider: 'anthropic',
      model,
      changedFiles: [...changed].sort(),
    };
  }
}
