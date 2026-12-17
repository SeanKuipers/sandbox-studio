import crypto from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';

export const AiBackendSchema = z.enum([
  't3-sandbox',
  'cli-sandbox',
  't3-host',
  'api',
  'demo',
]);

export type AiBackend = z.infer<typeof AiBackendSchema>;

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4173),
  HOST: z.string().min(1).default('127.0.0.1'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PUBLIC_ORIGIN: z.string().default(''),
  SESSION_SECRET: z.string().default(''),
  ADMIN_USERNAME: z.string().min(2).max(40).default('admin'),
  ADMIN_PASSWORD: z.string().default('admin-change-me'),
  ADMIN_DISPLAY_NAME: z.string().min(1).max(60).default('Admin'),
  TRUST_TAILSCALE_HEADERS: z
    .string()
    .default('false')
    .transform((v) => v.toLowerCase() === 'true'),

  DATA_DIR: z.string().default('./data'),
  WORKSPACES_DIR: z.string().default('./workspaces'),
  MAX_PROJECTS_PER_USER: z.coerce.number().int().min(1).max(200).default(20),
  MAX_FILE_SIZE_BYTES: z.coerce.number().int().min(1024).default(2 * 1024 * 1024),
  MAX_PROJECT_SIZE_BYTES: z.coerce.number().int().min(10240).default(50 * 1024 * 1024),
  DEFAULT_TEMP_TTL_HOURS: z.coerce.number().int().min(0).max(8760).default(168),

  AI_BACKEND: AiBackendSchema.default('demo'),
  AI_DEFAULT_PROVIDER: z.string().default(''),
  AI_DEFAULT_MODEL: z.string().default(''),
  AI_ALLOWED_PROVIDERS: z.string().default(''),

  SANDBOX_DOCKER_IMAGE: z.string().default('sandbox-studio-runner:latest'),
  SANDBOX_T3_CONTAINER: z.string().default('sandbox-studio-t3'),
  SANDBOX_T3_BASE_DIR: z.string().default('/sandbox-t3'),
  SANDBOX_MEMORY_LIMIT: z.string().default('1g'),
  SANDBOX_CPU_LIMIT: z.string().default('1.5'),
  SANDBOX_PIDS_LIMIT: z.coerce.number().int().min(32).max(4096).default(256),
  SANDBOX_TURN_TIMEOUT_MS: z.coerce.number().int().min(5000).max(600000).default(180000),
  SANDBOX_DOCKER_NETWORK: z.string().default('sandbox-studio-net'),

  T3_BIN: z.string().default('t3'),
  T3_BASE_DIR: z.string().default(''),

  OPENAI_API_KEY: z.string().default(''),
  OPENAI_BASE_URL: z.string().default('https://api.openai.com/v1'),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  ANTHROPIC_API_KEY: z.string().default(''),
  ANTHROPIC_MODEL: z.string().default('claude-3-5-sonnet-latest'),
});

export interface AppConfig {
  port: number;
  host: string;
  nodeEnv: 'development' | 'production' | 'test';
  publicOrigin: string;
  sessionSecret: string;
  isDefaultSecret: boolean;
  adminUsername: string;
  adminPassword: string;
  adminDisplayName: string;
  trustTailscaleHeaders: boolean;
  dataDir: string;
  workspacesDir: string;
  maxProjectsPerUser: number;
  maxFileSizeBytes: number;
  maxProjectSizeBytes: number;
  defaultTempTtlHours: number;
  aiBackend: AiBackend;
  aiDefaultProvider: string;
  aiDefaultModel: string;
  aiAllowedProviders: string[];
  sandboxDockerImage: string;
  sandboxT3Container: string;
  sandboxT3BaseDir: string;
  sandboxMemoryLimit: string;
  sandboxCpuLimit: string;
  sandboxPidsLimit: number;
  sandboxTurnTimeoutMs: number;
  sandboxDockerNetwork: string;
  t3Bin: string;
  t3BaseDir: string;
  openaiApiKey: string;
  openaiBaseUrl: string;
  openaiModel: string;
  anthropicApiKey: string;
  anthropicModel: string;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = EnvSchema.parse(env);
  const placeholderSecrets = new Set(['', 'change-me-to-a-long-random-hex-string']);
  const isDefaultSecret = placeholderSecrets.has(parsed.SESSION_SECRET.trim());
  const sessionSecret = isDefaultSecret
    ? crypto.randomBytes(32).toString('hex')
    : parsed.SESSION_SECRET.trim();

  const publicOrigin =
    parsed.PUBLIC_ORIGIN.trim().replace(/\/+$/, '') ||
    `http://${parsed.HOST === '0.0.0.0' ? 'localhost' : parsed.HOST}:${parsed.PORT}`;

  const aiAllowedProviders = parsed.AI_ALLOWED_PROVIDERS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    port: parsed.PORT,
    host: parsed.HOST,
    nodeEnv: parsed.NODE_ENV,
    publicOrigin,
    sessionSecret,
    isDefaultSecret,
    adminUsername: parsed.ADMIN_USERNAME.toLowerCase(),
    adminPassword: parsed.ADMIN_PASSWORD,
    adminDisplayName: parsed.ADMIN_DISPLAY_NAME,
    trustTailscaleHeaders: parsed.TRUST_TAILSCALE_HEADERS,
    dataDir: path.resolve(parsed.DATA_DIR),
    workspacesDir: path.resolve(parsed.WORKSPACES_DIR),
    maxProjectsPerUser: parsed.MAX_PROJECTS_PER_USER,
    maxFileSizeBytes: parsed.MAX_FILE_SIZE_BYTES,
    maxProjectSizeBytes: parsed.MAX_PROJECT_SIZE_BYTES,
    defaultTempTtlHours: parsed.DEFAULT_TEMP_TTL_HOURS,
    aiBackend: parsed.AI_BACKEND,
    aiDefaultProvider: parsed.AI_DEFAULT_PROVIDER,
    aiDefaultModel: parsed.AI_DEFAULT_MODEL,
    aiAllowedProviders,
    sandboxDockerImage: parsed.SANDBOX_DOCKER_IMAGE,
    sandboxT3Container: parsed.SANDBOX_T3_CONTAINER,
    sandboxT3BaseDir: parsed.SANDBOX_T3_BASE_DIR,
    sandboxMemoryLimit: parsed.SANDBOX_MEMORY_LIMIT,
    sandboxCpuLimit: parsed.SANDBOX_CPU_LIMIT,
    sandboxPidsLimit: parsed.SANDBOX_PIDS_LIMIT,
    sandboxTurnTimeoutMs: parsed.SANDBOX_TURN_TIMEOUT_MS,
    sandboxDockerNetwork: parsed.SANDBOX_DOCKER_NETWORK,
    t3Bin: parsed.T3_BIN,
    t3BaseDir: parsed.T3_BASE_DIR,
    openaiApiKey: parsed.OPENAI_API_KEY,
    openaiBaseUrl: parsed.OPENAI_BASE_URL.replace(/\/+$/, ''),
    openaiModel: parsed.OPENAI_MODEL,
    anthropicApiKey: parsed.ANTHROPIC_API_KEY,
    anthropicModel: parsed.ANTHROPIC_MODEL,
  };
}
