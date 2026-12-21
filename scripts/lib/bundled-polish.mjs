// 自研技能随底座发放，按受审字节校验，绝不从第三方安装或覆盖个人目录。
import fs from 'node:fs';
import {resolveHostRoot as resolveHome} from './paths.mjs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const NAME = 'zh-draft-polish';
const SHA = '77d5cb429c2eedce4f0d558f1bc121d8ca34913cca7a2c497fb81f1282d36633';
const digest = data => createHash('sha256').update(data).digest('hex');
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });

export function verifyPolish(root) {
  const dir = path.join(root, 'templates', NAME);
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'SKILL.lock'), 'utf8')).bundledSkills?.[NAME];
  if (lock?.sha256 !== SHA || lock.files !== 9 || !stat(dir)?.isDirectory() ||
      !stat(path.dirname(dir))?.isDirectory()) throw Error('中文审校包或锁表不完整');
  return fingerprint(dir);
}

function fingerprint(dir) {
  const files = [];
  function walk(base, prefix) {
    for (const name of fs.readdirSync(base)) {
      const file = path.join(base, name);
      const info = fs.lstatSync(file);
      if (info.isDirectory()) walk(file, prefix + name + '/');
      else if (info.isFile()) files.push(prefix + name);
      else throw Error('中文审校包含非常规文件');
    }
  }
  walk(dir, '');
  if (files.length !== 9) throw Error('中文审校包指纹不匹配');
  const lines = files.sort().map(rel => digest(fs.readFileSync(path.join(dir, rel))) + '  ' + rel + '\n');
  if (digest(lines.join('')) !== SHA) throw Error('中文审校包指纹不匹配');
  return { dir: fs.realpathSync(dir), sha256: SHA, files };
}

function rootsFor(home, env, dir) {
  const shared = resolveHome(home, env.DSH_AGENTS_HOME, '.agents');
  const roots = [{cli:'shared', base:dir ? path.resolve(dir) : path.join(shared,'skills')}];
  if (dir) return roots;
  for (const cli of ['claude','codex','opencode','dsh']) {
    const configured = cli === 'dsh' && env.DSH_HOME?.trim();
    const parent = resolveHome(home, configured ? env.DSH_HOME : undefined, '.'+cli);
    if (configured || fs.existsSync(parent)) roots.push({cli, base:path.join(parent,'skills')});
  }
  return roots;
}

// 与宿主使用同版 YAML 解析器。离线校验后加载，缺件或字节变更时停止写入。
const yamlFile = new URL('./vendor/yaml.cjs', import.meta.url);
const yamlSha = '2cbe948b049f127c3101376bf57b71a7e1ed667f8ab7c77f01a4bec75395fc67';
function loadParser() {
  if (!stat(yamlFile)?.isFile() || digest(fs.readFileSync(yamlFile)) !== yamlSha)
    throw Error('技能声明解析器缺失或校验不符，请从同版底座恢复后再试。');
  return createRequire(import.meta.url)('./vendor/yaml.cjs').parse;
}

// 名称固定且合法。描述和调用策略也必须能被宿主接受，开关为假仍占用名称。
const legacyKeys = ['disableModelInvocation', 'modelInvocable', 'userInvocable'];
const flags = ['disable-model-invocation', 'user-invocable'];
const boolStrings = new Set(['0','1','true','false','on','off','yes','no']);
function registersPolish(data) {
  if (data?.name !== NAME || typeof data.description !== 'string' || !data.description.length)
    return false;
  if (legacyKeys.some(key => Object.hasOwn(data, key))) return false;
  return flags.every(key => {
    if (!Object.hasOwn(data, key)) return true;
    const value = data[key];
    return typeof value === 'boolean' || value === 0 || value === 1 ||
      (typeof value === 'string' && boolStrings.has(value.toLowerCase()));
  });
}

// 只读取文件头。超长且未找到结束行时交由人工核对，避免截断后猜测名称。
function header(file) {
  const limit = 1024 * 1024;
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(Math.min(fs.fstatSync(fd).size, limit + 1));
    let n = 0;
    while (n < buf.length) {
      const size = fs.readSync(fd, buf, n, buf.length - n, null);
      if (!size) break;
      n += size;
    }
    const text = buf.toString('utf8', 0, n);
    if (!/^---\r?\n/.test(text)) return;
    const match = /^---\r?\n([\s\S]*?\n)---\r?(?=\n|$)/.exec(text);
    if (n > limit && (!match || match[0].length === text.length))
      throw Object.assign(Error('声明过长'), {code:'HEADER_LIMIT'});
    return match?.[1];
  } finally { fs.closeSync(fd); }
}

// 只有宿主专用根跳过 .system，共享根仍需检查该目录。
function scanDeclarations(base, cli, parse, notices, declarations) {
  if (!stat(base)) return;
  let unreadable;
  for (const item of fs.readdirSync(base)) {
    if (item === NAME || (cli === 'dsh' && item === '.system')) continue;
    const entry = path.join(base, item);
    let file, head;
    try {
      const info = fs.statSync(entry, {throwIfNoEntry:false});
      file = info?.isDirectory() ? path.join(entry,'SKILL.md') : entry;
      if (!file.endsWith('.md') || !fs.statSync(file,{throwIfNoEntry:false})?.isFile()) continue;
      head = header(file);
    } catch (e) {
      // 一个不可读的文件不能掩盖同根下其他可加载的个人技能。
      if (e.code === 'HEADER_LIMIT') declarations.push({file,cli,status:'unverified'});
      else unreadable ??= e;
      continue;
    }
    if (!head) continue;
    let data;
    try {
      data = parse(head, {logLevel:'error', prettyErrors:false, maxAliasCount:100});
    } catch {
      notices.push({file, cli, message:'宿主忽略无效声明，已保留原件，请按需核对。'});
      continue;
    }
    if (registersPolish(data)) declarations.push({file,cli,status:'conflict'});
  }
  if (unreadable) throw unreadable;
}

function createCanonical(pkg, target) {
  fs.mkdirSync(path.dirname(target), {recursive:true});
  fs.mkdirSync(target); // 独占目录；竞态时失败，不覆盖已存在的文件
  for (const rel of pkg.files) {
    const file = path.join(target, rel);
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.copyFileSync(path.join(pkg.dir, rel), file, fs.constants.COPYFILE_EXCL);
  }
}

// 自研技能只安装一份。先检查所有入口，已有个人目录、错链、断链均不覆盖。
export function polishLinks({root, home, dir, env = {}, apply = false,
  platform = process.platform, link = fs.symlinkSync}) {
  const pkg = verifyPolish(root);
  const parse = loadParser();
  const roots = rootsFor(home, env, dir);
  const canonical = path.join(roots[0].base, NAME);
  const paths = new Map();
  const errors = [];
  const notices = [];
  const declarations = [];
  for (const {base, cli} of roots) {
    try {
      let parent = base;
      while (!stat(parent)) {
        if (parent === path.dirname(parent)) throw Error('找不到技能目录所在磁盘');
        parent = path.dirname(parent);
      }
      if (!fs.statSync(parent).isDirectory()) throw Error('技能根路径不是目录');
      const dest = path.resolve(fs.realpathSync(parent), path.relative(parent, base));
      const rel = path.relative(pkg.dir, dest);
      if (!rel || (!path.isAbsolute(rel) && rel.split(path.sep)[0] !== '..')) throw Error('不能在受审包内创建入口');
      if (paths.has(dest)) continue;
      // 枚举、读声明及入口检查都属于当前端。坏根不能中止其他客户端。
      scanDeclarations(base, cli, parse, notices, declarations);
      const file = path.join(base, NAME);
      stat(file);
      paths.set(dest, {file, cli});
    } catch (e) {
      errors.push({file:base, cli, code:e.code || 'INVALID_ROOT', status:'root-error',
        message:'无法核实技能目录或声明，已保留原件，请核对目录、权限或链接。'});
    }
  }
  // 共享根不可用时不能将某个客户端提升为共享实体。
  if (errors.some(e => e.cli === 'shared'))
    return {ok:false, conflict:true, canonical, entries:[...declarations,...errors], errors, notices, sha256:pkg.sha256};
  const aliases = [...paths.values()].slice(1);
  function inspect() {
    const entries = [...declarations];
    const info = stat(canonical);
    let target;
    if (info?.isDirectory()) {
      try { target = fingerprint(canonical).dir; } catch { /* 用户自有或已修改 */ }
    }
    entries.push({file:canonical, status: !info ? 'missing' : target ? 'ok' : 'conflict'});
    for (const {file,cli} of aliases) {
      const entry = stat(file);
      let correct = false;
      try { correct = !!target && entry?.isSymbolicLink() && fs.realpathSync(file) === target; }
      catch { /* 保留悬空链接 */ }
      entries.push({file,cli,status: !entry ? 'missing' : correct ? 'ok' : 'conflict'});
    }
    return entries;
  }
  const blocked = e => e.status === 'conflict' || e.status === 'unverified';
  let entries = inspect();
  if (apply && !entries.some(blocked)) {
    if (!stat(canonical)) createCanonical(pkg, canonical);
    fingerprint(canonical);
    for (const {file,cli} of aliases) {
      try {
        if (stat(file)) continue;
        fs.mkdirSync(path.dirname(file), {recursive:true});
        link(canonical, file, platform === 'win32' ? 'junction' : 'dir');
      } catch (e) {
        errors.push({file, cli, code:e.code, message:'无法建立技能链接，请核对目录权限。保留已有文件，修复后重试。'});
      }
    }
    entries = inspect();
  }
  entries.push(...errors.filter(e => e.status === 'root-error'));
  const conflict = entries.some(blocked);
  const ok = !errors.length && entries.every(e => e.status === 'ok');
  return {ok, conflict, canonical, entries, errors, notices, sha256:pkg.sha256};
}
