import fs from 'node:fs';
import path from 'node:path';
import { nowMs } from '../../lib/time.mjs';
import { WbError } from '../../http/errors.mjs';

function sanitizeFileName(raw) {
  return String(raw || 'note')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'note';
}

export class NoneKbAdapter {
  constructor(cfg = {}, logger = null) {
    this.mode = 'none';
    this.cfg = cfg;
    this.logger = logger;
  }

  available() {
    return false;
  }

  resetCircuit() {}

  async health() {
    return {
      state: 'unconfigured',
      mode: 'none',
      code: 'KB_NOT_CONFIGURED',
      message_zh: '未配置知识库，灵感池显示空状态，复盘卡暂存本地目录',
      checked_at: nowMs(),
    };
  }

  async inspirations() {
    return {
      status: 200,
      headers: {},
      data: {
        items: [],
        next_cursor: null,
        adapter: 'none',
        empty_reason_zh: '未连接知识库，可在用户配置中设置本地笔记目录或知识库服务地址',
      },
    };
  }

  async search() {
    return {
      status: 200,
      headers: {},
      data: {
        items: [],
        hits: [],
        adapter: 'none',
        empty_reason_zh: '未连接知识库，暂无可检索内容',
      },
    };
  }

  async getDoc() {
    return {
      status: 404,
      headers: {},
      data: { error: { code: 'KB_NOT_CONFIGURED', message: '未配置知识库，无法读取远端文档' } },
    };
  }

  async patchWorkflow() {
    return { status: 200, headers: {}, data: { ok: true, skipped: 'kb_none', adapter: 'none' } };
  }

  async ingest(body) {
    const homeDir = this.cfg?.home_dir;
    if (homeDir && body && typeof body === 'object') {
      try {
        const dir = path.join(homeDir, 'local-notes');
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        const fileName = `${Date.now()}-${sanitizeFileName(body.title)}.md`;
        const outPath = path.join(dir, fileName);
        const content = String(body.body_markdown || body.content || `# ${body.title || '复盘笔记'}\n`);
        fs.writeFileSync(outPath, content, { encoding: 'utf8', mode: 0o600 });
        return {
          status: 200,
          headers: {},
          data: { ok: true, doc_id: `local:${fileName}`, local_path: outPath, adapter: 'none' },
        };
      } catch (err) {
        this.logger?.warn?.('none kb local write failed', { err: String(err?.message || err) });
      }
    }
    throw new WbError('KB_OFFLINE', 503, '未配置知识库，已转入待补发队列');
  }

  async listAlerts() {
    return { status: 200, headers: {}, data: { items: [], open_count: 0, adapter: 'none' } };
  }

  async ackAlert() {
    return { status: 200, headers: {}, data: { ok: true, acked: 0, adapter: 'none' } };
  }

  async ackAllAlerts() {
    return { status: 200, headers: {}, data: { ok: true, acked_count: 0, adapter: 'none' } };
  }

  async listJobs() {
    return { status: 200, headers: {}, data: { items: [], adapter: 'none' } };
  }

  async listPublicJobs() {
    return { status: 200, headers: {}, data: { items: [], adapter: 'none' } };
  }

  async listMediaUrlJobs() {
    return { status: 200, headers: {}, data: { items: [], adapter: 'none' } };
  }

  async replayJob() {
    return { status: 200, headers: {}, data: { ok: false, skipped: 'kb_none', adapter: 'none' } };
  }

  async syncStatus() {
    return {
      status: 200,
      headers: {},
      data: { mode: 'manual', platforms: {}, adapter: 'none', message_zh: '未连接知识库采集服务' },
    };
  }

  async videoMode() {
    return {
      status: 200,
      headers: {},
      data: { mode: 'none', available: false, adapter: 'none', message_zh: '未启用视频理解引擎' },
    };
  }
}
