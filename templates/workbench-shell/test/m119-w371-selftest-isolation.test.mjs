import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestEnv } from './helpers.mjs';
import {
  getUpgradeConflictPaths,
  isUpgradeConflictPath,
  readFrontendFile,
} from './helpers/frontend-sources.mjs';

test('W371 P1-2: createTestEnv isolates userDir from student user/workbench.json (empty publishDetect.connectors)', async () => {
  const pollutedUserDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-polluted-user-'));
  const prevUserDirEnv = process.env.WB_USER_DIR;
  try {
    fs.writeFileSync(
      path.join(pollutedUserDir, 'workbench.json'),
      JSON.stringify(
        {
          schema: 2,
          brand: { name: '学员自定义工作台' },
          publishDetect: { enabled: false, connectors: {} },
        },
        null,
        2
      ),
      'utf8'
    );
    // 即使进程环境指向含 connectors: {} 的学员配置目录，createTestEnv 仍使用独立空 userDir
    process.env.WB_USER_DIR = pollutedUserDir;

    const env = await createTestEnv();
    try {
      assert.notEqual(path.resolve(env.userDir), path.resolve(pollutedUserDir));
      assert.equal(env.cfg.has_user_config, false);
      assert.ok(
        env.cfg.publishDetect?.connectors && typeof env.cfg.publishDetect.connectors === 'object',
        'publishDetect.connectors 必须存在'
      );
      assert.ok(
        Object.keys(env.cfg.publishDetect.connectors).length > 0,
        '隔离单测必须保留默认 connectors，不被学员 connectors: {} 清空'
      );
    } finally {
      await env.cleanup();
    }
  } finally {
    if (prevUserDirEnv === undefined) delete process.env.WB_USER_DIR;
    else process.env.WB_USER_DIR = prevUserDirEnv;
    fs.rmSync(pollutedUserDir, { recursive: true, force: true });
  }
});

test('W371 P2: WB_UPGRADE_CONFLICT_PATHS toggles static copy exemption without affecting normal test runs', () => {
  const prev = process.env.WB_UPGRADE_CONFLICT_PATHS;
  try {
    delete process.env.WB_UPGRADE_CONFLICT_PATHS;
    assert.equal(getUpgradeConflictPaths().size, 0);
    assert.equal(isUpgradeConflictPath('public/components/help.js'), false);
    assert.equal(isUpgradeConflictPath('components/help.js'), false);
    assert.ok(readFrontendFile('components/help.js').length > 0);

    process.env.WB_UPGRADE_CONFLICT_PATHS = JSON.stringify(['public/components/help.js', 'public/views/inspirations.js']);
    assert.equal(isUpgradeConflictPath('public/components/help.js'), true);
    assert.equal(isUpgradeConflictPath('components/help.js'), true);
    assert.equal(isUpgradeConflictPath('views/inspirations.js'), true);
    assert.equal(isUpgradeConflictPath('public/views/overview.js'), false);

    // 畸形 JSON 优雅回落为空集合不崩
    process.env.WB_UPGRADE_CONFLICT_PATHS = '{bad-json';
    assert.equal(getUpgradeConflictPaths().size, 0);
    assert.equal(isUpgradeConflictPath('public/components/help.js'), false);
  } finally {
    if (prev === undefined) delete process.env.WB_UPGRADE_CONFLICT_PATHS;
    else process.env.WB_UPGRADE_CONFLICT_PATHS = prev;
  }
});
