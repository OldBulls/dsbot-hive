import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAttention } from '../src/lib/attention.mjs';

test('W158 提醒中心默认动作文案精简：人工 19 字与自动 11 字保证窄屏移动端单行不折行且保留语义', () => {
  const att = buildAttention({
    wbFaults: [
      {
        id: 'SYNC_NOT_LOGGED_IN:douyin',
        rule_id: 'SYNC_NOT_LOGGED_IN',
        level: 'red',
        message_zh: '抖音采集通道未登录',
      },
      {
        id: 'SYNC_STALE:bilibili',
        rule_id: 'SYNC_STALE',
        level: 'orange',
        message_zh: 'B站收藏同步延迟',
      },
    ],
  });

  assert.equal(att.human.length, 1);
  assert.equal(att.human[0].action_zh, '需你亲自确认或操作，完成后系统自动核销');
  assert.equal([...att.human[0].action_zh].length, 19);
  assert.ok(att.human[0].action_zh.includes('确认或操作') && att.human[0].action_zh.includes('自动核销'));

  assert.equal(att.auto.length, 1);
  assert.equal(att.auto[0].action_zh, '系统自动处理，无需操作');
  assert.equal([...att.auto[0].action_zh].length, 11);
});
