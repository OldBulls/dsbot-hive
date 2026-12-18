import fs from 'node:fs';
import { chapterSource, chapterBlock } from '../lib/native-chapters.mjs';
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
    } else if (entry.isFile() && chapterSource(entry.name)) {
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
  const updated = new Set();

  for (const file of files) {
    const relChap = path.relative(rootReal, fs.realpathSync(file)).split(path.sep).join('/');
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    const source = chapterSource(path.basename(file));
    for (const key of keys) {
      if (source.specific && source.key !== key) continue;
      const block = data?.[key] ?? (source.specific && Array.isArray(data?.chapters) ? data : null);
      if (!block || typeof block.video_path !== 'string') continue;
      const vidAbs = path.resolve(rootReal, block.video_path);
      if (!vidAbs.startsWith(rootReal + path.sep)) continue;
      const vidRel = path.relative(rootReal, vidAbs).split(path.sep).join('/');

      const work = db.prepare(`SELECT id, platform, short_title, native_chapters_path, chapters_key
        FROM works WHERE video_path = ? AND status NOT IN ('published', 'restricted')`).all(vidRel)
        .find(row => chapterSource(path.basename(file), row.platform)?.key === key &&
          (!source.specific || chapterBlock(data, row.platform, key)));
      if (!work) continue;
      // 台账已选中的专属章节优先，目录遍历顺序不能让通用文件将其覆盖。
      if (!source.specific && work.native_chapters_path &&
          chapterSource(path.basename(work.native_chapters_path), work.platform)?.specific &&
          fs.existsSync(path.join(rootReal, work.native_chapters_path))) continue;
      matched += 1;
      if (!dryRun) {
        const shortTitle =
          shortTitleKeys.has(key) && typeof block.short_title === 'string' && block.short_title.trim()
            ? block.short_title.trim()
            : work.short_title;
        if (work.native_chapters_path === relChap && work.chapters_key === key &&
            work.short_title === shortTitle) continue;
        const result = db.prepare(
          `UPDATE works
              SET native_chapters_path = ?, chapters_key = ?, short_title = COALESCE(?, short_title), updated_at = ?
            WHERE id = ? AND status NOT IN ('published', 'restricted')`
        ).run(relChap, key, shortTitle, nowMs(), work.id);
        if (result.changes) updated.add(work.id);
      }
    }
  }
  return { files: files.length, matched, updated: updated.size, updated_ids: [...updated] };
}
