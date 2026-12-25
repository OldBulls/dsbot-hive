// 随包原创视觉灵感六库（MIT）只读完整性校验，绝不覆盖用户同名个人技能目录。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { roots } from './bundled-router.mjs';

export const NAME = 'visual-inspiration';
const FILES_COUNT = 11;
const SHA = 'bdb83c732aace24b463e0a69362ae747d1e4ec1666065c09093f507d43e81237';
const digest = (data) => createHash('sha256').update(data).digest('hex');
const stat = (p) => fs.lstatSync(p, { throwIfNoEntry: false });

export function verifyVisual(root) {
  const dir = path.join(root, 'templates', NAME);
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'SKILL.lock'), 'utf8')).bundledSkills?.[NAME];
  if (
    lock?.sha256 !== SHA ||
    lock.files !== FILES_COUNT ||
    lock.license !== 'MIT' ||
    !stat(dir)?.isDirectory() ||
    !stat(path.dirname(dir))?.isDirectory()
  ) {
    throw new Error('随包视觉灵感六库或锁表不完整');
  }
  const files = [];
  function walk(base, prefix = '') {
    if (!stat(base)?.isDirectory()) throw new Error('随包视觉灵感六库目录异常');
    for (const name of fs.readdirSync(base)) {
      const full = path.join(base, name);
      const info = stat(full);
      if (info.isDirectory()) walk(full, prefix + name + '/');
      else if (info.isFile() && info.nlink === 1) files.push(prefix + name);
      else throw new Error('随包视觉灵感六库含非常规文件');
    }
  }
  walk(dir, '');
  if (files.length !== FILES_COUNT) throw new Error('随包视觉灵感六库指纹不匹配');
  const lines = files.sort().map((rel) => digest(fs.readFileSync(path.join(dir, rel))) + '  ' + rel + '\n');
  const sum = digest(lines.join(''));
  if (sum !== SHA) throw new Error('随包视觉灵感六库指纹不匹配');
  return { dir: fs.realpathSync(dir), sha256: sum, files: files.length };
}

export function visualStatus(root, home, env = process.env) {
  const bundle = verifyVisual(root);
  const clients = [];
  for (const t of roots(home, env)) {
    const s = stat(t.rootDir);
    if (!s) continue;
    const uncertain = !s.isDirectory() || !!(stat(t.skillsDir) && !stat(t.skillsDir).isDirectory());
    clients.push({
      cli: t.cli,
      status: uncertain ? '归属待核' : stat(path.join(t.skillsDir, NAME)) ? '同名保留' : '随包可用',
    });
  }
  return { bundle, program: '完整', clients, personalPreserved: true };
}
