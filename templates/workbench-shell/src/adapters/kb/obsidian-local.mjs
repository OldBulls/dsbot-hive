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

function walkMarkdown(rootDir) {
  const out = [];
  const stack = [rootDir];
  while (stack.length > 0) {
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
      }
    }
  }
  return out;
}

function parseNoteBrief(rootDir, absPath, fullText = fs.readFileSync(absPath, 'utf8')) {
  const st = fs.statSync(absPath);
  const rel = path.relative(rootDir, absPath).split(path.sep).join('/');
  const text = fullText.slice(0, 8192);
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
    content_sha256: sha256Hex(fullText),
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

  async inspirations({ limit = 50, cursor = null, allLocal = false } = {}) {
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
    const files = walkMarkdown(this._vaultDir);
    const items = [];
    for (const f of files) {
      try {
        const rel = path.relative(this._vaultDir, f).split(path.sep).join('/');
        if (/^(?:90_system|95_deprecated|10_wiki|20_projects|workbench-notes)\//i.test(rel) ||
            rel === '00. 顶层：索引与导航.md') continue;
        items.push(parseNoteBrief(this._vaultDir, f));
      } catch {
        // ignore unreadable note
      }
    }
    items.sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0) || a.doc_id.localeCompare(b.doc_id));
    const start = Number(cursor || 0);
    if (!Number.isSafeInteger(start) || start < 0) throw new WbError('BAD_REQUEST', 400, '分页位置无效');
    return {
      status: 200,
      headers: {},
      data: {
        items: allLocal ? items : items.slice(start, start + maxN),
        next_cursor: !allLocal && start + maxN < items.length ? String(start + maxN) : null,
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
    const files = walkMarkdown(this._vaultDir);
    const hits = [];
    for (const f of files) {
      try {
        const text = fs.readFileSync(f, 'utf8');
        const note = parseNoteBrief(this._vaultDir, f, text);
        const hay = (note.title + '\n' + text).toLowerCase();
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
    const files = walkMarkdown(this._vaultDir);
    for (const f of files) {
      try {
        const rel = path.relative(this._vaultDir, f).split(path.sep).join('/');
        if (rel === docId || 'obs_' + sha256Hex(rel).slice(0, 16) === docId) {
          const fullText = fs.readFileSync(f, 'utf8');
          const note = parseNoteBrief(this._vaultDir, f, fullText);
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

  async ingest(body, { idempotencyKey } = {}) {
    if (!this.available()) {
      throw new WbError('KB_OFFLINE', 503, '本地 Obsidian 目录暂不可达，已转入待补发队列');
    }
    const outDir = path.join(this._vaultDir, 'workbench-notes');
    fs.mkdirSync(outDir, { recursive: true });
    if (!fs.lstatSync(outDir).isDirectory()) throw new WbError('KB_CONFLICT', 409, '笔记目录不是独立目录，已停止写入');
    const title = sanitizeFileName(body?.title || '复盘笔记');
    const content = String(body?.body_markdown || body?.content || `# ${body?.title || '复盘笔记'}\n`);
    // 有投递键时以键定位，改标题也不能让一次投递产生两份文件。
    const key = String(idempotencyKey || '').trim();
    const name = key ? 'note-' + sha256Hex(key) : title;
    let outPath = path.join(outDir, name + '.md');
    function createOrMatch(file) {
      try {
        fs.writeFileSync(file, content, { flag: 'wx', mode: 0o600 });
        return true;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        return fs.lstatSync(file).isFile() && fs.readFileSync(file).equals(Buffer.from(content));
      }
    }
    if (!createOrMatch(outPath)) {
      outPath = path.join(outDir, title.slice(0, 48) + '-' + sha256Hex(content) + '.md');
      if (key || !createOrMatch(outPath)) {
        throw new WbError('KB_CONFLICT', 409, '已有笔记内容不同，已保留原件，请核对后再试');
      }
    }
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
