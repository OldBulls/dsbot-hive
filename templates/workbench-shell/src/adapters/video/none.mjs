export class NoneVideoAiAdapter {
  constructor(cfg = {}) {
    this.mode = 'none';
    this.cfg = cfg;
  }

  available() {
    return false;
  }

  async getMode() {
    return {
      status: 200,
      headers: {},
      data: {
        mode: 'none',
        available: false,
        deep_keywords: [],
        message_zh: '当前未启用视频理解引擎，可继续正常管理图文与视频作品',
      },
    };
  }

  async switchMode() {
    return {
      status: 503,
      headers: {},
      data: { error: { code: 'VIDEO_AI_UNAVAILABLE', message: '未启用视频理解引擎，无法切换模式' } },
    };
  }

  async repair() {
    return {
      status: 503,
      headers: {},
      data: { error: { code: 'VIDEO_AI_UNAVAILABLE', message: '未启用视频理解引擎，无法执行依赖修复' } },
    };
  }

  async ingestUrl() {
    return {
      status: 503,
      headers: {},
      data: { error: { code: 'VIDEO_AI_UNAVAILABLE', message: '未启用视频理解引擎，无法执行全网音视频入库' } },
    };
  }

  async deepWatch() {
    return {
      status: 503,
      headers: {},
      data: { error: { code: 'VIDEO_AI_UNAVAILABLE', message: '未启用视频理解引擎，无法执行深度看片' } },
    };
  }

  async deepWatchByUrl() {
    return {
      status: 503,
      headers: {},
      data: { error: { code: 'VIDEO_AI_UNAVAILABLE', message: '未启用视频理解引擎，无法按链接深度看片' } },
    };
  }

  async listMediaUrlJobs() {
    return {
      status: 200,
      headers: {},
      data: { items: [], available: false, message_zh: '未启用视频理解引擎' },
    };
  }
}
