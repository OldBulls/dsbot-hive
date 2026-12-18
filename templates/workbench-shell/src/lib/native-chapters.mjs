import { chaptersKeyOf, loadPlatformsConfig, variantMetaOf } from './rules-loader.mjs';

const normalize = value => String(value ?? '').trim().toLowerCase().replace(/[_-]/g, '');

function matches(variant, name) {
  return [variant.id, variant.chaptersKey, ...(variant.chapterFileAliases || [])]
    .some(alias => alias && normalize(alias) === normalize(name));
}

// 同一目录常有多条成片。只按已登记的视频平台匹配，不能用模糊子串猜平台。
export function chapterSource(basename, platform) {
  const m = /^(?:(.+)-)?native-chapters\.json$/i.exec(basename);
  if (!m) return null;
  const variant = platform ? variantMetaOf(platform) : null;
  if (platform && !variant?.isVideo) return null;
  if (!m[1]) return { key: variant?.chaptersKey || platform || null, specific: false };
  const target = variant || loadPlatformsConfig().variants.find(v => v.isVideo && matches(v, m[1]));
  if (!target || !matches(target, m[1])) return null;
  return { key: chaptersKeyOf(target.id), specific: true };
}

// 台账、详情与预检共享一个时间轴。只在内存中适配，不改写原始章节文件。
export function chapterBlock(data, platform, key = chaptersKeyOf(platform), basename = '') {
  // 旧台账可能已绑定错文件。无平台字段的平铺时间轴也必须与文件前缀一致。
  if (/-native-chapters\.json$/i.test(basename) && !chapterSource(basename, platform)) return null;
  const variant = variantMetaOf(platform);
  if (!data || !variant?.isVideo || !matches(variant, key)) return null;
  const isTarget = value => matches(variant, value);
  const block = data[key] ?? Object.entries(data).find(([name, v]) =>
    isTarget(name) && Array.isArray(v?.chapters))?.[1] ?? data;
  if (!Array.isArray(block.chapters)) return null;
  const platforms = block.applicable_platforms;
  if (platforms != null && (!Array.isArray(platforms) || !platforms.some(isTarget))) return null;
  if (normalize(block.platform) === 'universal') {
    if (!platforms) return null;
  } else if (block.platform && !isTarget(block.platform)) return null;
  const duration = block.duration_seconds ?? block.total_duration_sec;
  const chapters = block.chapters.map((ch, i, list) => {
    const next = list[i + 1];
    const start = ch?.start_seconds ?? ch?.start_sec;
    return {
      ...ch,
      start_seconds: start,
      end_seconds: ch?.end_seconds ?? ch?.end_sec ?? next?.start_seconds ?? next?.start_sec ?? duration,
      start_time: ch?.start_time ?? ch?.timestamp,
    };
  });
  return { ...block, duration_seconds: duration, chapters };
}
