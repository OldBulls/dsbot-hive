// 随包 yt-dlp-watch：只能从受审的 templates/yt-dlp-watch 复制，不联网、不覆盖已有个人目录。
import fs from 'node:fs';
import path from 'node:path';
import { verifyYtDlpWatch, sha } from './upgrade-coverage.mjs';

const NAME = 'yt-dlp-watch';

function stat(file) {
  try {
    return fs.lstatSync(file, { throwIfNoEntry: false });
  } catch {
    return null;
  }
}

function rootsFor(home, env, dir) {
  const shared = env?.DSH_AGENTS_HOME?.trim()
    ? path.resolve(env.DSH_AGENTS_HOME)
    : path.join(home, '.agents');
  const roots = [{ cli: 'shared', base: dir ? path.resolve(dir) : path.join(shared, 'skills') }];
  if (dir) return roots;
  for (const cli of ['claude', 'codex', 'opencode', 'dsh']) {
    const configured = cli === 'dsh' && env?.DSH_HOME?.trim();
    const parent = configured ? path.resolve(env.DSH_HOME) : path.join(home, '.' + cli);
    if (configured || fs.existsSync(parent)) roots.push({ cli, base: path.join(parent, 'skills') });
  }
  return roots;
}

function readTree(dir) {
  const files = [];
  const walk = (base, prefix) => {
    for (const name of fs.readdirSync(base).sort()) {
      const full = path.join(base, name);
      const info = fs.lstatSync(full);
      if (info.isDirectory()) walk(full, prefix + name + '/');
      else if (info.isFile() && info.nlink === 1) files.push(prefix + name);
      else throw Error('随包 yt-dlp-watch 含非常规文件');
    }
  };
  walk(dir, '');
  return files;
}

export function ytdlpLinks({ root, home, dir, env = {}, apply = false, platform = process.platform, link = fs.symlinkSync }) {
  const pkg = verifyYtDlpWatch(root);
  const roots = rootsFor(home, env, dir);
  const canonical = path.join(roots[0].base, NAME);
  const targets = roots.slice(1).map(r => ({ file: path.join(r.base, NAME), cli: r.cli }));
  const errors = [];
  const entries = [];

  for (const r of roots) {
    let parent = r.base;
    while (!stat(parent)) {
      if (parent === path.dirname(parent)) {
        errors.push({ file: r.base, cli: r.cli, status: 'root-error', message: '找不到技能目录所在磁盘' });
        break;
      }
      parent = path.dirname(parent);
    }
    if (errors.some(e => e.file === r.base)) continue;
    const dest = path.resolve(fs.realpathSync(parent), path.relative(parent, r.base));
    const rel = path.relative(pkg.dir, dest);
    if (!rel || (!path.isAbsolute(rel) && rel.split(path.sep)[0] !== '..')) {
      errors.push({ file: r.base, cli: r.cli, status: 'root-error', message: '不能在受审包内创建入口' });
    }
  }
  if (errors.some(e => e.cli === 'shared')) {
    return { ok: false, conflict: true, canonical, entries: errors, errors, sha256: pkg.sha256 };
  }

  const inspect = () => {
    entries.length = 0;
    const info = stat(canonical);
    let verifiedDir = '';
    if (info?.isDirectory()) {
      try {
        const files = readTree(canonical);
        const sum = sha(files.map(rel => sha(fs.readFileSync(path.join(canonical, rel))) + '  ' + rel + '\n').join(''));
        if (files.length === pkg.files.length && sum === pkg.sha256) verifiedDir = fs.realpathSync(canonical);
      } catch { /* 用户自有或已修改，保留原件 */ }
    }
    entries.push({ file: canonical, status: !info ? 'missing' : verifiedDir ? 'ok' : 'conflict' });
    for (const { file, cli } of targets) {
      const e = stat(file);
      let correct = false;
      try {
        correct = !!verifiedDir && e?.isSymbolicLink() && fs.realpathSync(file) === verifiedDir;
      } catch { /* 保留悬空链接 */ }
      entries.push({ file, cli, status: !e ? 'missing' : correct ? 'ok' : 'conflict' });
    }
  };
  inspect();
  const conflict = entries.some(e => e.status === 'conflict');
  if (apply && !conflict) {
    if (!stat(canonical)) {
      fs.mkdirSync(path.dirname(canonical), { recursive: true });
      fs.mkdirSync(canonical);
      for (const rel of pkg.files) {
        const file = path.join(canonical, rel);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.copyFileSync(path.join(pkg.dir, rel), file, fs.constants.COPYFILE_EXCL);
      }
    }
    const okCanonical = (() => {
      try {
        const files = readTree(canonical);
        const sum = sha(files.map(rel => sha(fs.readFileSync(path.join(canonical, rel))) + '  ' + rel + '\n').join(''));
        return files.length === pkg.files.length && sum === pkg.sha256;
      } catch { return false; }
    })();
    if (!okCanonical) {
      errors.push({ file: canonical, status: 'root-error', message: '随包 yt-dlp-watch 复制后指纹不符，已保留现场。' });
    } else {
      for (const { file, cli } of targets) {
        try {
          if (stat(file)) continue;
          fs.mkdirSync(path.dirname(file), { recursive: true });
          link(canonical, file, platform === 'win32' ? 'junction' : 'dir');
        } catch (e) {
          errors.push({ file, cli, status: 'root-error', code: e.code, message: '无法建立技能链接，请核对目录权限。保留已有文件，修复后重试。' });
        }
      }
    }
    inspect();
  }
  entries.push(...errors);
  const ok = !errors.length && entries.every(e => e.status === 'ok');
  return { ok, conflict: entries.some(e => e.status === 'conflict'), canonical, entries, errors, sha256: pkg.sha256 };
}
