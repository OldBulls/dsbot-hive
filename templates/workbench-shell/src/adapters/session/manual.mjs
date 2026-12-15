export class ManualSessionAdapter {
  constructor(cfg = {}) {
    this.mode = 'manual';
    this.cfg = cfg;
  }

  available() {
    return false;
  }

  async syncStatus() {
    return {
      status: 200,
      headers: {},
      data: {
        mode: 'manual',
        available: false,
        platforms: {},
        message_zh: '当前为手动模式，请在各平台创作者后台登录后手动回填上线链接',
      },
    };
  }

  async status(platform) {
    return {
      status: 200,
      headers: {},
      data: {
        mode: 'manual',
        platform,
        state: 'none',
        verified: false,
        message_zh: '当前为手动模式，无需自动扫码托管登录',
      },
    };
  }

  async startLogin(platform) {
    return {
      status: 200,
      headers: {},
      data: {
        ok: false,
        mode: 'manual',
        platform,
        state: 'manual',
        message_zh: '当前未启用采集引擎，请在本机浏览器直接登录该平台后台',
      },
    };
  }

  async verifyLogin(platform) {
    return {
      status: 200,
      headers: {},
      data: { ok: false, verified: false, mode: 'manual', platform, message_zh: '当前为手动模式' },
    };
  }

  async cancelLogin(platform) {
    return { status: 200, headers: {}, data: { ok: true, mode: 'manual', platform } };
  }

  async dryRun(platform) {
    return {
      status: 200,
      headers: {},
      data: { ok: false, mode: 'manual', platform, message_zh: '当前为手动模式，未启用自动采集试跑' },
    };
  }

  async resetBreaker(platform) {
    return {
      status: 200,
      headers: {},
      data: { ok: true, mode: 'manual', platform, message_zh: '当前为手动模式，无采集熔断状态' },
    };
  }
}
