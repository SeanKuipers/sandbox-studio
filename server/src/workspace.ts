import fs from 'node:fs';
import path from 'node:path';
import type { Writable } from 'node:stream';
import archiver from 'archiver';
import type { AppConfig } from './config.js';
import type { FileEntry, ProjectRecord } from './types.js';
import { resolveSafeWorkspacePath } from './security.js';
import { getTemplateById } from './templates.js';

const IGNORED_DIRS = new Set(['node_modules', '.git', '.cache', '.npm']);

export class WorkspaceManager {
  constructor(private readonly config: AppConfig) {
    fs.mkdirSync(this.config.workspacesDir, { recursive: true });
  }

  getProjectDir(project: Pick<ProjectRecord, 'ownerId' | 'id'>): string {
    const dir = path.resolve(this.config.workspacesDir, project.ownerId, project.id);
    if (!dir.startsWith(this.config.workspacesDir + path.sep)) {
      throw new Error('Invalid project workspace directory');
    }
    return dir;
  }

  initProjectWorkspace(project: Pick<ProjectRecord, 'ownerId' | 'id' | 'templateId'>): string {
    const dir = this.getProjectDir(project);
    fs.mkdirSync(dir, { recursive: true });
    const template = getTemplateById(project.templateId);
    for (const [relPath, content] of Object.entries(template.files)) {
      const target = resolveSafeWorkspacePath(dir, relPath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, 'utf8');
    }
    return dir;
  }

  deleteProjectWorkspace(project: Pick<ProjectRecord, 'ownerId' | 'id'>): void {
    const dir = this.getProjectDir(project);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  listFiles(project: Pick<ProjectRecord, 'ownerId' | 'id'>): FileEntry[] {
    const root = this.getProjectDir(project);
    if (!fs.existsSync(root)) return [];

    const results: FileEntry[] = [];
    const walk = (current: string) => {
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.env')) continue;
        const full = path.join(current, entry.name);
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile()) {
          const stat = fs.statSync(full);
          results.push({
            path: path.relative(root, full).replace(/\\/g, '/'),
            size: stat.size,
            updatedAt: stat.mtime.toISOString(),
          });
        }
      }
    };
    walk(root);
    return results.sort((a, b) => a.path.localeCompare(b.path));
  }

  getTotalSizeBytes(project: Pick<ProjectRecord, 'ownerId' | 'id'>): number {
    return this.listFiles(project).reduce((acc, f) => acc + f.size, 0);
  }

  readFile(project: Pick<ProjectRecord, 'ownerId' | 'id'>, relPath: string): string {
    const root = this.getProjectDir(project);
    const full = resolveSafeWorkspacePath(root, relPath);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      throw new Error(`File not found: ${relPath}`);
    }
    const stat = fs.statSync(full);
    if (stat.size > this.config.maxFileSizeBytes) {
      throw new Error(`File exceeds maximum size limit (${this.config.maxFileSizeBytes} bytes)`);
    }
    return fs.readFileSync(full, 'utf8');
  }

  writeFile(project: Pick<ProjectRecord, 'ownerId' | 'id'>, relPath: string, content: string): FileEntry {
    const root = this.getProjectDir(project);
    fs.mkdirSync(root, { recursive: true });
    const full = resolveSafeWorkspacePath(root, relPath);
    const byteLength = Buffer.byteLength(content, 'utf8');
    if (byteLength > this.config.maxFileSizeBytes) {
      throw new Error(`File exceeds max size of ${this.config.maxFileSizeBytes} bytes`);
    }
    const currentSize = this.getTotalSizeBytes(project);
    const existingSize = fs.existsSync(full) && fs.statSync(full).isFile() ? fs.statSync(full).size : 0;
    if (currentSize - existingSize + byteLength > this.config.maxProjectSizeBytes) {
      throw new Error(`Project exceeds max storage quota of ${this.config.maxProjectSizeBytes} bytes`);
    }

    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
    const stat = fs.statSync(full);
    return {
      path: path.relative(root, full).replace(/\\/g, '/'),
      size: stat.size,
      updatedAt: stat.mtime.toISOString(),
    };
  }

  deleteFile(project: Pick<ProjectRecord, 'ownerId' | 'id'>, relPath: string): void {
    const root = this.getProjectDir(project);
    const full = resolveSafeWorkspacePath(root, relPath);
    if (!fs.existsSync(full)) {
      throw new Error(`File not found: ${relPath}`);
    }
    fs.rmSync(full, { force: true });
  }

  /**
   * Resolves a preview/share request path inside the project workspace.
   * Supports serving from either `dist/` (if built), `public/`, or project root.
   */
  resolvePreviewFile(project: Pick<ProjectRecord, 'ownerId' | 'id'>, rawRequestPath: string): string | null {
    const root = this.getProjectDir(project);
    if (!fs.existsSync(root)) return null;

    const clean = (rawRequestPath || '').replace(/^\/+/, '');
    const candidateRel = clean === '' ? 'index.html' : clean;

    const searchRoots = [
      path.join(root, 'dist'),
      path.join(root, 'public'),
      root,
    ].filter((r) => fs.existsSync(r));

    for (const base of searchRoots) {
      try {
        const direct = resolveSafeWorkspacePath(base, candidateRel);
        if (fs.existsSync(direct) && fs.statSync(direct).isFile()) {
          return direct;
        }
        if (fs.existsSync(direct) && fs.statSync(direct).isDirectory()) {
          const nestedIndex = resolveSafeWorkspacePath(base, `${candidateRel}/index.html`);
          if (fs.existsSync(nestedIndex) && fs.statSync(nestedIndex).isFile()) {
            return nestedIndex;
          }
        }
      } catch {
        // Invalid path or traversal attempt — ignore and return null
      }
    }

    return null;
  }

  snapshotFileMtimes(project: Pick<ProjectRecord, 'ownerId' | 'id'>): Map<string, string> {
    const map = new Map<string, string>();
    for (const f of this.listFiles(project)) {
      map.set(f.path, `${f.size}:${f.updatedAt}`);
    }
    return map;
  }

  diffSnapshots(before: Map<string, string>, after: Map<string, string>): string[] {
    const changed: string[] = [];
    for (const [p, sig] of after.entries()) {
      if (before.get(p) !== sig) {
        changed.push(p);
      }
    }
    return changed.sort();
  }

  async streamProjectZip(project: Pick<ProjectRecord, 'ownerId' | 'id'>, output: Writable): Promise<void> {
    const root = this.getProjectDir(project);
    const archive = archiver('zip', { zlib: { level: 9 } });

    return new Promise((resolve, reject) => {
      output.on('close', () => resolve());
      archive.on('error', (err) => reject(err));
      archive.pipe(output);

      for (const f of this.listFiles(project)) {
        const full = resolveSafeWorkspacePath(root, f.path);
        archive.file(full, { name: f.path });
      }
      void archive.finalize();
    });
  }
}
