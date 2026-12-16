import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { defaultConfig, loadConfig } from '../src/config.mjs';
import { randomToken, sha256Hex } from '../src/lib/hash.mjs';
import { createApp } from '../src/server.mjs';

export async function createTestEnv({
  kbBaseUrl = 'http://127.0.0.1:19999/api/v1',
  kbToken = 'ckb_test_secret_token_1234567890',
  kbVaultDir = undefined,
  assetRoot = undefined,
  userDir = undefined,
  useRealSources = false,
} = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-test-'));
  fs.chmodSync(tmpDir, 0o700);
  for (const sub of ['logs', 'exports', 'backups']) {
    fs.mkdirSync(path.join(tmpDir, sub), { recursive: true, mode: 0o700 });
  }

  // 默认使用空隔离 userDir，绝不误读学员真实 <workbench>/user/workbench.json 污染单测环境（P1-2）
  const isolatedUserDir = userDir !== undefined ? path.resolve(userDir) : path.join(tmpDir, 'user');
  if (userDir === undefined) {
    fs.mkdirSync(isolatedUserDir, { recursive: true, mode: 0o700 });
  }

  const tokenFile = path.join(tmpDir, 'workbench.token');
  fs.writeFileSync(tokenFile, kbToken + '\n', { mode: 0o600 });
  fs.chmodSync(tokenFile, 0o600);

  const adminKey = `wba_${randomToken(24)}`;
  const readonlyKey = `wbr_${randomToken(24)}`;
  const botKey = `wbb_${randomToken(24)}`;

  const cfgObj = defaultConfig(
    {
      admin_sha256: sha256Hex(adminKey),
      readonly_sha256: sha256Hex(readonlyKey),
      bot_sha256: sha256Hex(botKey),
    },
    { userDir: isolatedUserDir }
  );
  cfgObj.kb.base_url = kbBaseUrl;
  cfgObj.kb.token_file = tokenFile;
  cfgObj.kb.vault_dir = kbVaultDir !== undefined ? kbVaultDir : '';
  cfgObj.publish_detect = {
    ...(cfgObj.publish_detect || {}),
    secrets_dir: path.join(tmpDir, 'hive-secrets'),
  };
  cfgObj.adapters = {
    ...(cfgObj.adapters || {}),
    kb: {
      mode: 'http',
      vaultDir: kbVaultDir !== undefined ? kbVaultDir : '',
      http: { baseUrl: kbBaseUrl, tokenFile, timeoutMs: 5000 },
    },
    session: { mode: 'kb-engine' },
    videoAi: { mode: 'kb-engine' },
  };
  // 强制隔离到临时 asset_root，绝不继承 user/workbench.json 中的真实项目素材目录（除非调用方显式指定 assetRoot）
  const testAssetsDir = assetRoot ? path.resolve(assetRoot) : path.join(tmpDir, 'assets');
  if (!assetRoot) {
    for (const sub of ['文案稿', '视觉海报', '视频成片', '封面图']) {
      fs.mkdirSync(path.join(testAssetsDir, sub), { recursive: true });
    }
  }
  cfgObj.asset_root = testAssetsDir;
  if (!Array.isArray(cfgObj.asset_dirs) || cfgObj.asset_dirs.length === 0) {
    cfgObj.asset_dirs = ['文案稿', '视觉海报', '视频成片', '封面图'];
  }
  if (!useRealSources) {
    cfgObj.sources = {
      ledger: '',
      question_pool: '',
      chapters_glob_dir: '',
    };
  }

  const cfgPath = path.join(tmpDir, 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify(cfgObj, null, 2), { mode: 0o600 });
  fs.chmodSync(cfgPath, 0o600);

  const prevPort = process.env.WB_TEST_PORT;
  process.env.WB_TEST_PORT = '0';
  const cfg = loadConfig(tmpDir, { userDir: isolatedUserDir });
  if (prevPort === undefined) delete process.env.WB_TEST_PORT;
  else process.env.WB_TEST_PORT = prevPort;

  const app = createApp(cfg, { startTimers: false });
  const { port } = await app.listen(0);

  async function cleanup() {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return {
    tmpDir,
    userDir: isolatedUserDir,
    cfg,
    app,
    port,
    keys: { adminKey, readonlyKey, botKey, kbToken },
    cleanup,
  };
}

export function httpRequest({ port, method = 'GET', path: reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const hdrs = {
      Host: `127.0.0.1:${port}`,
      Connection: 'close',
      ...headers,
    };
    let payload = null;
    if (body !== null && body !== undefined) {
      payload = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
      if (!hdrs['Content-Type'] && !hdrs['content-type']) {
        hdrs['Content-Type'] = 'application/json';
      }
      hdrs['Content-Length'] = String(payload.length);
    }

    let settled = false;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers: hdrs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          settled = true;
          const buf = Buffer.concat(chunks);
          let json = null;
          try {
            json = JSON.parse(buf.toString('utf8'));
          } catch {
            json = null;
          }
          resolve({
            status: res.statusCode,
            headers: res.headers,
            buf,
            text: buf.toString('utf8'),
            json,
          });
        });
      }
    );
    req.on('error', (err) => {
      if (!settled) {
        // Wait a tick in case response already arrived before write ECONNRESET (e.g., 413 early close)
        setTimeout(() => {
          if (!settled) reject(err);
        }, 20);
      }
    });
    if (payload) req.write(payload);
    req.end();
  });
}

export async function loginRole(port, rawKey) {
  const res = await httpRequest({
    port,
    method: 'POST',
    path: '/api/auth/login',
    body: { key: rawKey },
  });
  const setCookie = res.headers['set-cookie']?.[0] || '';
  const cookie = setCookie.split(';')[0];
  return {
    status: res.status,
    cookie,
    csrf: res.json?.csrf_token,
    role: res.json?.role,
  };
}
