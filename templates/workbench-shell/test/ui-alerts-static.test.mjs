import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs } from './helpers/frontend-sources.mjs';
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('frontend removes manual alert ack buttons/calls and enforces P2-4 opener=null & Unicode-safe truncation', () => {
  const appJs = readAllFrontendJs();

  // Manual alert ack buttons and endpoints MUST NOT exist in frontend UI (§3.6)
  assert.equal(appJs.includes('btn-alerts-ack-all'), false, 'btn-alerts-ack-all must be removed');
  assert.equal(appJs.includes('全部标为已处理'), false, '全部标为已处理 must be removed');
  assert.equal(/\/api\/ops\/alerts\/[^'"\s]*\/ack/.test(appJs), false, 'frontend must not call /alerts/*/ack');
  assert.equal(appJs.includes('/api/ops/alerts/ack-all'), false, 'frontend must not call /alerts/ack-all');

  // Two-tier Attention Center + Universal Media Ingest card MUST exist
  assert.ok(appJs.includes('/api/ops/attention'), 'frontend must read /api/ops/attention');
  assert.ok(appJs.includes('card-media-ingest'), 'frontend must render #card-media-ingest');
  assert.ok(appJs.includes('/api/ops/ingest/media-url'), 'frontend must submit to /api/ops/ingest/media-url');

  // P2-4: placeholder.opener = null immediately after window.open('about:blank') before any await
  const openIdx = appJs.indexOf("window.open('about:blank', '_blank')");
  assert.ok(openIdx > 0, 'sync placeholder window.open missing');
  const snippet = appJs.slice(openIdx, openIdx + 220);
  const openerIdx = snippet.indexOf('placeholder.opener = null');
  const awaitIdx = snippet.indexOf('await ');
  assert.ok(openerIdx > 0 && (awaitIdx === -1 || openerIdx < awaitIdx), 'placeholder.opener = null must run synchronously before await');

  // Unicode-safe truncation for emoji account labels
  assert.ok(appJs.includes('function safeTruncate(') && appJs.includes('Array.from('), 'safeTruncate with Array.from missing');
});
