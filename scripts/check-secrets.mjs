#!/usr/bin/env node
/**
 * Secret & personal-data hygiene checker for open-source safety.
 * Scans tracked/source files to ensure no API keys, private keys, or host-specific tokens slip in.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const IGNORE_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'data',
  'workspaces',
  'sandbox-data',
  '.vite',
]);

const PATTERNS = [
  { name: 'OpenAI API key', regex: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { name: 'Anthropic API key', regex: /\bsk-ant-[A-Za-z0-9\-_]{20,}\b/ },
  { name: 'GitHub token', regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { name: 'Private key block', regex: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: 'Tailscale auth key', regex: /\btskey-(?:auth|api)-[A-Za-z0-9\-]{10,}\b/ },
  { name: 'Local home path leak', regex: /\/home\/[a-zA-Z0-9._-]+\/\.t3\b/ },
];

const findings = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.isFile()) {
      if (entry.name === 'check-secrets.mjs' || entry.name === 'package-lock.json') continue;
      const stat = fs.statSync(full);
      if (stat.size > 1_000_000) continue;
      const content = fs.readFileSync(full, 'utf8');
      const lines = content.split('\n');
      lines.forEach((line, idx) => {
        for (const pattern of PATTERNS) {
          if (pattern.regex.test(line)) {
            findings.push({
              file: path.relative(ROOT, full),
              line: idx + 1,
              rule: pattern.name,
            });
          }
        }
      });
    }
  }
}

walk(ROOT);

if (findings.length > 0) {
  console.error('Secret hygiene check FAILED:');
  for (const f of findings) {
    console.error(`  - ${f.file}:${f.line} matched ${f.rule}`);
  }
  process.exit(1);
}

console.log('Secret hygiene check passed (0 issues found).');
