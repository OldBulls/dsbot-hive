#!/usr/bin/env node
// 单次授权只随本次决策返回，落盘记录绝不能为下一条片授权。
import { localBins } from './lib/local-cli-paths.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export function secondOpinion({ choice, env = process.env, stateFile, home = os.homedir() } = {}) {
  const dir = path.dirname(stateFile || env.DSBOT_HIVE_STATE_FILE || path.join(home, '.dsbot-hive', 'state.json'));
  const file = path.join(dir, 'doubao-preference.json');
  const choices = ['on', 'once', 'skip', 'never', 'unset'];
  let saved;
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')).doubaoSecondOpinion; } catch {}
  if (choice !== undefined) {
    if (!choices.includes(choice)) throw Error('无效选项');
    fs.mkdirSync(dir, {recursive:true, mode:0o700});
    const tmp = file + '.' + randomUUID();
    try {
      fs.writeFileSync(tmp, JSON.stringify({doubaoSecondOpinion:choice}) + '\n', {flag:'wx', mode:0o600});
      fs.renameSync(tmp, file);
    } finally { fs.rmSync(tmp, {force:true}); }
    saved = choice;
  }
  const preference = ['on','never'].includes(saved) ? saved : 'unset';
  const binaries = localBins(home,env)('doubao');
  const installed = binaries.length > 0;
  const enabled = preference === 'on' || choice === 'once';
  return { optional:true, installed, onPath:!!binaries[0]?.onPath, preference, enabled, ask:!choice && preference === 'unset',
    askInstall:enabled && !installed,
    guidance:'可选：参考片拆解后的豆包 CLI 第二意见，开启方式见分册33' };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length === 3 && ['-h','--help'].includes(process.argv[2])) {
    console.log('用法：node scripts/doubao-preference.mjs [on|once|skip|never|unset]。不加参数只读。依次表示持续启用、仅本次、本次跳过、关闭且不问、恢复询问。');
  } else try {
    if (process.argv.length > 3) throw Error();
    console.log(JSON.stringify(secondOpinion({choice:process.argv[2]})));
  } catch {
    console.error('偏好未保存，保持本次关闭。用法：node scripts/doubao-preference.mjs [on|once|skip|never|unset]');
    process.exitCode = 2;
  }
}
