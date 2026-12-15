import fs from 'node:fs';
import path from 'node:path';
import { nowMs } from '../lib/time.mjs';
import { loadPlatformsConfig } from '../lib/rules-loader.mjs';

function getChapterKeysConfig() {
  const cfg = loadPlatformsConfig();
  const keys = Array.isArray(cfg.videoChapterKeys) ? cfg.videoChapterKeys : [];
  const shortTitleKeys = new Set(
    (cfg.variants || [])
      .filter((v) => v.chaptersShortTitleFromBlock && v.chaptersKey)
      .map((v) => v.chaptersKey)
  );
  return { keys, shortTitleKeys };
}

function findChapterFiles(dir) {
  const results = [];
  if (!dir || !fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findChapterFiles(full));
    } else if (entry.isFile() && entry.name === 'native-chapters.json') {
      results.push(full);
    }
  }
  return results;
}

export function importChapters(db, cfg, { dryRun = false } = {}) {
  if (!cfg?.asset_root || !fs.existsSync(cfg.asset_root)) {
    return { files: 0, matched: 0 };
  }
  const rootReal = fs.realpathSync(cfg.asset_root);
  const files = findChapterFiles(cfg.sources?.chapters_glob_dir);
  const { keys, shortTitleKeys } = getChapterKeysConfig();
  let matched = 0;

  for (const file of files) {
    const relChap = path.relative(rootReal, fs.realpathSync(file)).split(path.sep).join('/');
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    for (const key of keys) {
      const block = data[key];
      if (!block || typeof block.video_path !== 'string') continue;
      const vidAbs = path.resolve(block.video_path);
      if (!vidAbs.startsWith(rootReal + path.sep)) continue;
      const vidRel = path.relative(rootReal, vidAbs).split(path.sep).join('/');

      const work = db.prepare('SELECT id, short_title FROM works WHERE video_path = ?').get(vidRel);
      if (!work) continue;
      matched += 1;
      if (!dryRun) {
        const shortTitle =
          shortTitleKeys.has(key) && typeof block.short_title === 'string' && block.short_title.trim()
            ? block.short_title.trim()
            : work.short_title;
        db.prepare(
          `UPDATE works
              SET native_chapters_path = ?, chapters_key = ?, short_title = COALESCE(?, short_title), updated_at = ?
            WHERE id = ?`
        ).run(relChap, key, shortTitle, nowMs(), work.id);
      }
    }
  }
  return { files: files.length, matched };
}
