#!/usr/bin/env node
/**
 * 环境快照（零依赖，Node ≥ 22.19，macOS / Linux / Windows 都能跑）
 *
 * 学员报错时让他跑这一条，把输出整段粘回来即可：
 *   node scripts/collect-env.mjs            # 直接打印
 *   node scripts/collect-env.mjs --out env.txt   # 写到文件
 *
 * 红线：绝不打印任何密钥/令牌/密码的值，只报「已设置 / 未设置」。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET_NAME_RE = /(?:^|_)(KEY|TOKEN|SECRET|PASSWORD|PASSWD|COOKIE|CREDENTIAL)(?:_|$)/i;
const MAX_LOG_LINES = 5;
const MAX_LINE_CHARS = 300;

/** 把环境变量按「可公开 / 只能报有无」分类；只返回名字与是否设置，绝不带值。 */
export function summarizeEnv(env = process.env) {
  const publicVars = [];
  const secretVars = [];
  for (const name of Object.keys(env).sort()) {
    const set = String(env[name] ?? '').trim() !== '';
    if (SECRET_NAME_RE.test(name)) {
      secretVars.push({ name, set });
    } else if (['SHELL', 'ComSpec', 'TERM', 'LANG', 'LC_ALL', 'NODE_ENV'].includes(name)) {
      publicVars.push({ name, value: String(env[name] ?? '') });
    }
  }
  return { publicVars, secretVars };
}

function run(cmd, args = [], timeoutMs = 6000) {
  try {
    const res = spawnSync(cmd, args, {
      encoding: 'utf8',
      timeout: timeoutMs,
      windowsHide: true,
      shell: process.platform === 'win32',
    });
    if (res.error) return { ok: false, out: '', err: String(res.error.message || res.error) };
    const out = `${res.stdout || ''}${res.stderr || ''}`.trim();
    return { ok: res.status === 0, out: out.split(/\r?\n/)[0].slice(0, MAX_LINE_CHARS), code: res.status };
  } catch (err) {
    return { ok: false, out: '', err: String(err?.message || err) };
  }
}

function osLabel() {
  const platform = process.platform;
  if (platform === 'darwin') {
    const v = run('sw_vers', ['-productVersion']);
    const b = run('sw_vers', ['-buildVersion']);
    return `macOS ${v.ok ? v.out : os.release()}${b.ok ? ` (build ${b.out})` : ''}`;
  }
  if (platform === 'win32') {
    const v = run('cmd', ['/c', 'ver']);
    return `Windows ${v.out.replace(/\s+/g, ' ').trim() || os.release()}`;
  }
  if (platform === 'linux') {
    try {
      const raw = fs.readFileSync('/etc/os-release', 'utf8');
      const pretty = /^PRETTY_NAME="?(.*?)"?$/m.exec(raw);
      return `Linux ${pretty ? pretty[1] : os.release()}`;
    } catch {
      return `Linux ${os.release()}`;
    }
  }
  return `${platform} ${os.release()}`;
}

function toolsReport() {
  const list = [
    ['node', ['-v'], `当前就是 Node ${process.version}`],
    ['npm', ['--version']],
    ['pnpm', ['--version']],
    ['dsh', ['--version']],
    ['git', ['--version']],
    ['restic', ['version']],
    ['bash', ['--version']],
  ];
  return list.map(([name, args, note]) => {
    if (name === 'node') return { name, ok: true, version: process.version, note };
    const res = run(name, args);
    if (!res.ok && !res.out) return { name, ok: false, version: '未安装/不在 PATH', code: res.code };
    return { name, ok: res.ok, version: res.out || '已安装但读不到版本', code: res.code };
  });
}

function pathReport() {
  const home = os.homedir();
  const targets = [
    ['DSH 数据目录', path.join(home, '.dsh')],
    ['DSH Bot 工作区', path.join(home, '.dsh', 'bot', 'workspace')],
    ['Agent Skills 目录', path.join(home, '.agents', 'skills')],
    ['运维日志目录', path.join(home, '.local', 'state', 'dsh-ops')],
    ['本地 Skill 仓库', REPO_ROOT],
  ];
  return targets.map(([label, p]) => {
    let exists = false;
    let kind = '不存在';
    try {
      const st = fs.statSync(p);
      exists = true;
      kind = st.isDirectory() ? '目录' : '文件';
    } catch {
      // 不存在就保持默认
    }
    return { label, path: p.replace(home, '~'), exists, kind };
  });
}

function recentErrors() {
  const dir = path.join(os.homedir(), '.local', 'state', 'dsh-ops');
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.log')) continue;
    const full = path.join(dir, name);
    try {
      const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/).filter(Boolean);
      const bad = lines.filter((l) => /error|fail|失败|错误|warn/i.test(l)).slice(-MAX_LOG_LINES);
      if (bad.length > 0) {
        out.push({ file: name, lines: bad.map((l) => l.slice(0, MAX_LINE_CHARS)) });
      }
    } catch {
      // 读不到就跳过
    }
  }
  return out;
}

export function buildSnapshot({ env = process.env } = {}) {
  const cpus = os.cpus();
  const totalMem = Math.round((os.totalmem() / 1024 ** 3) * 10) / 10;
  const freeMem = Math.round((os.freemem() / 1024 ** 3) * 10) / 10;
  const { publicVars, secretVars } = summarizeEnv(env);
  const lines = [];

  lines.push('===== 环境快照（不含任何密钥，可直接粘贴给 Agent） =====');
  lines.push(`生成时间：${new Date().toISOString()}`);
  lines.push(`系统：${osLabel()} / ${os.arch()}`);
  lines.push(`Node：${process.version}（要求 >= 22.19）`);
  lines.push(`CPU：${cpus[0]?.model || '未知'} × ${cpus.length}`);
  lines.push(`内存：总 ${totalMem} GB，可用 ${freeMem} GB`);
  lines.push(`当前目录：${process.cwd()}`);
  const shell = process.platform === 'win32' ? env.ComSpec || '未知' : env.SHELL || '未知';
  lines.push(`Shell：${shell}`);
  lines.push('');

  lines.push('-- 工具是否可用 --');
  for (const t of toolsReport()) {
    lines.push(`${t.ok ? '✓' : '✗'} ${t.name}：${t.version}${t.note ? `（${t.note}）` : ''}`);
  }
  lines.push('');

  lines.push('-- 关键路径 --');
  for (const p of pathReport()) {
    lines.push(`${p.exists ? '✓' : '✗'} ${p.label}：${p.path}（${p.kind}）`);
  }
  lines.push('');

  lines.push('-- 公开环境变量 --');
  if (publicVars.length === 0) lines.push('（无）');
  for (const v of publicVars) lines.push(`${v.name}=${v.value}`);
  lines.push('');

  lines.push('-- 密钥类变量（只报有无，不含值）--');
  if (secretVars.length === 0) lines.push('（无）');
  for (const v of secretVars) lines.push(`${v.name}：${v.set ? '已设置' : '未设置'}`);
  lines.push('');

  lines.push('-- 运维日志里的最近报错 --');
  const errs = recentErrors();
  if (errs.length === 0) lines.push('（没找到报错记录）');
  for (const e of errs) {
    lines.push(`[${e.file}]`);
    for (const l of e.lines) lines.push(`  ${l}`);
  }
  lines.push('');
  lines.push('===== 快照结束 =====');
  return lines.join('\n');
}

function parseArgs(argv) {
  const opts = { out: '', help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--out') opts.out = argv[++i] || '';
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const selfFile = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(selfFile);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(selfFile);
  }
})();
if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      console.log('用法：node scripts/collect-env.mjs [--out env.txt]');
      process.exit(0);
    }
    const text = buildSnapshot();
    if (opts.out) {
      fs.writeFileSync(path.resolve(opts.out), `${text}\n`, 'utf8');
      console.log(`已写入：${path.resolve(opts.out)}`);
      console.log('把该文件内容整段粘给 Agent 即可（不含密钥）。');
    } else {
      console.log(text);
    }
  } catch (err) {
    console.error(`采集失败：${String(err?.message || err)}`);
    process.exit(1);
  }
}
