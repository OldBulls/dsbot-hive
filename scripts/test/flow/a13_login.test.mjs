import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceFromUiReadout } from '../../lib/flow/ui.mjs';

test('A13 未登录 / 余额读不出 → FLOW_LOGIN_REQUIRED / FLOW_BALANCE_UNREADABLE（不崩、不猜）', () => {
  assert.throws(() => balanceFromUiReadout({ loggedIn: false }), (e) => e.code === 'FLOW_LOGIN_REQUIRED');
  assert.throws(() => balanceFromUiReadout({ loggedIn: true, total: null, dailyRemaining: 50, monthlyResetAt: 'x' }), (e) => e.code === 'FLOW_BALANCE_UNREADABLE');
  assert.throws(() => balanceFromUiReadout({ loggedIn: true, total: 10050, dailyRemaining: null, monthlyResetAt: 'x' }), (e) => e.code === 'FLOW_BALANCE_UNREADABLE');
  assert.throws(() => balanceFromUiReadout({ loggedIn: true, total: 10050, dailyRemaining: 50, monthlyResetAt: null }), (e) => e.code === 'FLOW_BALANCE_UNREADABLE');
  const ok = balanceFromUiReadout({ loggedIn: true, total: 10050, dailyRemaining: 50, monthlyResetAt: '2027-01-17T22:10:00+08:00', planTier: 'ultra', switches: {} });
  assert.equal(ok.total, 10050);
  assert.equal(ok.monthlyRemaining, 10000);
  assert.match(ok.capturedAt, /\+08:00$/);
});
