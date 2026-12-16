import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isUpgradeConflictPath } from './helpers/frontend-sources.mjs';
import {
  describeCodeZh,
  ERROR_CODES_ZH,
  INGEST_JOB_STATE_LABELS,
  MEDIA_TIER_LABELS,
  PLATFORM_LABELS,
} from '../src/lib/zh-codes.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('all M2.3 media-url & alert codes, tiers, job states, and platforms have Chinese labels', () => {
  const requiredCodes = [
    'MEDIA_URL_INVALID',
    'URL_SSRF_BLOCKED',
    'YTDLP_NOT_INSTALLED',
    'YTDLP_VERSION_TOO_OLD',
    'YTDLP_UNSUPPORTED',
    'YTDLP_TIMEOUT',
    'YTDLP_EXTRACT_FAILED',
    'MEDIA_TOO_LARGE',
    'MEDIA_PROXY_REQUIRED',
    'MEDIA_EGO_REQUIRED',
    'MEDIA_LOGIN_REQUIRED',
    'MEDIA_URL_DAILY_CAP',
    'COMPILER_DEGRADED',
  ];
  for (const code of requiredCodes) {
    assert.ok(code in ERROR_CODES_ZH, `Missing Chinese label for ${code}`);
    const zh = describeCodeZh(code);
    assert.equal(zh.includes('未登记'), false, `Code ${code} fell back to unknown`);
  }

  for (const t of [0, 1, 2, 3]) {
    assert.ok(typeof MEDIA_TIER_LABELS[t] === 'string' && MEDIA_TIER_LABELS[t].length > 0);
  }
  for (const st of ['QUEUED', 'FETCHING', 'FETCHED', 'MEDIA_PROCESSED', 'COMPILED', 'INDEXED', 'DEAD_LETTER']) {
    assert.ok(typeof INGEST_JOB_STATE_LABELS[st] === 'string' && INGEST_JOB_STATE_LABELS[st].length > 0);
  }
  assert.equal(PLATFORM_LABELS.youtube, 'YouTube');
  assert.equal(PLATFORM_LABELS.podcast, '播客');
  assert.equal(PLATFORM_LABELS.web_media, '全网音视频');

  if (!isUpgradeConflictPath('public/components/i18n.js')) {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/zh-codes.mjs'), 'utf8');
    const pub = fs.readFileSync(path.join(REPO_ROOT, 'public/components/i18n.js'), 'utf8');
    assert.equal(src, pub, 'src/lib/zh-codes.mjs and public/components/i18n.js must stay byte-identical');
  }
});
