import type { AppConfig } from '../config.js';
import { ApiDriver } from './api.js';
import { CliSandboxDriver } from './cli-sandbox.js';
import { DemoDriver } from './demo.js';
import { T3HostDriver } from './t3-host.js';
import { T3SandboxDriver } from './t3-sandbox.js';
import type { AiDriver } from './types.js';

export function createAiDriver(config: AppConfig): AiDriver {
  switch (config.aiBackend) {
    case 't3-sandbox':
      return new T3SandboxDriver(config);
    case 'cli-sandbox':
      return new CliSandboxDriver(config);
    case 't3-host':
      return new T3HostDriver(config);
    case 'api':
      return new ApiDriver(config);
    case 'demo':
    default:
      return new DemoDriver();
  }
}

export type { AiDriver, AiTurnInput, AiTurnResult } from './types.js';
