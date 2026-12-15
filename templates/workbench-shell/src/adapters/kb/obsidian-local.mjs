import fs from 'node:fs';
import path from 'node:path';
import { nowMs } from '../../lib/time.mjs';
import { sha256Hex } from '../../lib/hash.mjs';
import { WbError } from '../../http/errors.mjs';

function sanitizeFileName(raw) {
  return String(raw || 'note')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'note';
}

function walkMarkdown(rootDir, maxFiles = 200) {
  const out = [];
  const stack = [rootDir];
  while (stack.length > 0 && out.length < maxFiles) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === '_归档') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        stack.push(full);
      } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.md')) {
        out.push(full);
        if (out.length >= maxFiles) break;
      }
    }
  }
  return out;
}

function parseNoteBrief(rootDir, absPath) {
  const st = fs.statSync(absPath);
  const rel = path.relative(rootDir, absPath).split(path.sep).join('/');
  const text = fs.readFileSync(absPath, 'utf8').slice(0, 8192);
  let title = path.basename(absPath, '.md');
  const h1 = text.match(/^#\s+(.+)$/m);
  if (h1 && h1[1].trim()) title = h1[1].trim();
  const bodyNoFm = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();
  const summary = bodyNoFm
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .slice(0, 3)
    .join(' ')
    .slice(0, 200);
  const docId = `obs_${sha256Hex(rel).slice(0, 16)}`;
  return {
    doc_id: docId,
    id: docId,
    rel_path: rel,
    title,
    summary,
    source: 'obsidian',
    content_sha256: sha256Hex(text),
    updated_at: Math.trunc(st.mtimeMs),
    created_at: Math.trunc(st.birthtimeMs || st.mtimeMs),
    workflow_state: 'inbox',
    body_preview: bodyNoFm.slice(0, 600),
  };
}

export class ObsidianLocalKbAdapter {
  constructor(cfg = {}, logger = null) {
    this.mode = 'obsidian-local';
    this.cfg = cfg;
    this.logger = logger;
    this._vaultDir = String(cfg?.adapters?.kb?.vaultDir || '').trim();
  }

  available() {
    if (!this._vaultDir) return false;
    try {
      return fs.existsSync(this._vaultDir) && fs.statSync(this._vaultDir).isDirectory();
    } catch {
      return false;
    }
  }

  resetCircuit() {}

  async health() {
    if (!this.available()) {
      return {
        state: 'unconfigured',
        mode: 'obsidian-local',
        code: 'KB_VAULT_NOT_FOUND',
        message_zh: this._vaultDir
          ? `未找到本地笔记库目录：${this._vaultDir}`
          : '未填写本地 Obsidian 笔记库路径，灵感池显示空状态',
        checked_at: nowMs(),
      };
    }
    return {
      state: 'ok',
      mode: 'obsidian-local',
      code: null,
      vault_dir: this._vaultDir,
      open_alerts: 0,
      checked_at: nowMs(),
    };
  }

  async inspirations({ limit = 50 } = {}) {
    if (!this.available()) {
      return {
        status: 200,
        headers: {},
        data: {
          items: [],
          next_cursor: null,
          adapter: 'obsidian-local',
          empty_reason_zh: '尚未配置本地 Obsidian 笔记目录，配置后将自动读取其中的 Markdown 灵感笔记',
        },
      };
    }
    const maxN = Math.max(1, Math.min(50, Number(limit) || 50));
    const files = walkMarkdown(this._vaultDir, 200);
    const items = [];
    for (const f of files) {
      try {
        items.push(parseNoteBrief(this._vaultDir, f));
      } catch {
        // ignore unreadable note
      }
    }
    items.sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
    return {
      status: 200,
      headers: {},
      data: {
        items: items.slice(0, maxN),
        next_cursor: null,
        adapter: 'obsidian-local',
      },
    };
  }

  async search({ q = '', limit = 10 } = {}) {
    const query = String(q || '').trim().toLowerCase();
    if (!this.available() || !query) {
      return { status: 200, headers: {}, data: { items: [], hits: [], adapter: 'obsidian-local' } };
    }
    const maxN = Math.max(1, Math.min(50, Number(limit) || 10));
    const files = walkMarkdown(this._vaultDir, 200);
    const hits = [];
    for (const f of files) {
      try {
        const note = parseNoteBrief(this._vaultDir, f);
        const hay = `${note.title}\n${note.summary}\n${note.body_preview}`.toLowerCase();
        if (hay.includes(query)) {
          hits.push(note);
          if (hits.length >= maxN) break;
        }
      } catch {
        // skip
      }
    }
    return { status: 200, headers: {}, data: { items: hits, hits, adapter: 'obsidian-local' } };
  }

  async getDoc(docId) {
    if (!this.available()) {
      return { status: 404, headers: {}, data: { error: { code: 'KB_VAULT_NOT_FOUND', message: '本地知识库目录不可用' } } };
    }
    const files = walkMarkdown(this._vaultDir, 200);
    for (const f of files) {
      try {
        const note = parseNoteBrief(this._vaultDir, f);
        if (note.doc_id === docId || note.rel_path === docId) {
          const fullText = fs.readFileSync(f, 'utf8');
          return {
            status: 200,
            headers: { etag: `"${note.content_sha256}"` },
            data: { ...note, body_markdown: fullText, content: fullText },
          };
        }
      } catch {
        // skip
      }
    }
    return { status: 404, headers: {}, data: { error: { code: 'NOT_FOUND', message: '未找到本地笔记' } } };
  }

  async patchWorkflow() {
    return { status: 200, headers: {}, data: { ok: true, adapter: 'obsidian-local' } };
  }

  async ingest(body) {
    if (!this.available()) {
      throw new WbError('KB_OFFLINE', 503, '本地 Obsidian 目录暂不可达，已转入待补发队列');
    }
    const outDir = path.join(this._vaultDir, 'workbench-notes');
    fs.mkdirSync(outDir, { recursive: true });
    const fileName = `${sanitizeFileName(body?.title || '复盘笔记')}.md`;
    const outPath = path.join(outDir, fileName);
    const content = String(body?.body_markdown || body?.content || `# ${body?.title || '复盘笔记'}\n`);
    fs.writeFileSync(outPath, content, 'utf8');
    const rel = path.relative(this._vaultDir, outPath).split(path.sep).join('/');
    return {
      status: 200,
      headers: {},
      data: {
        ok: true,
        doc_id: `obs_${sha256Hex(rel).slice(0, 16)}`,
        rel_path: rel,
        adapter: 'obsidian-local',
      },
    };
  }

  async listAlerts() {
    return { status: 200, headers: {}, data: { items: [], open_count: 0, adapter: 'obsidian-local' } };
  }

  async ackAlert() {
    return { status: 200, headers: {}, data: { ok: true, acked: 0, adapter: 'obsidian-local' } };
  }

  async ackAllAlerts() {
    return { status: 200, headers: {}, data: { ok: true, acked_count: 0, adapter: 'obsidian-local' } };
  }

  async listJobs() {
    return { status: 200, headers: {}, data: { items: [], adapter: 'obsidian-local' } };
  }

  async listPublicJobs() {
    return { status: 200, headers: {}, data: { items: [], adapter: 'obsidian-local' } };
  }

  async listMediaUrlJobs() {
    return { status: 200, headers: {}, data: { items: [], adapter: 'obsidian-local' } };
  }

  async replayJob() {
    return { status: 200, headers: {}, data: { ok: false, skipped: 'obsidian_local', adapter: 'obsidian-local' } };
  }

  async syncStatus() {
    return {
      status: 200,
      headers: {},
      data: { mode: 'manual', platforms: {}, adapter: 'obsidian-local', message_zh: '本地笔记库模式不启用云端采集通道' },
    };
  }

  async videoMode() {
    return {
      status: 200,
      headers: {},
      data: { mode: 'none', available: false, adapter: 'obsidian-local', message_zh: '未启用视频理解引擎' },
    };
  }
}
