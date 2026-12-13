/**
 * 业务空间注册表（通用层）
 *
 * 业务模块不写进代码：读 `.workbench/modules/*.json`，字段说明见 example-module.json。
 * - status=archived 的模块自动隐藏（优雅归档，零死链）；
 * - 模块数 >= collapseThreshold 时，前端把导航收成一个入口，避免窄屏挤爆；
 * - 解析失败的文件只计数不抛出，坏一个模块不影响整个工作台。
 */
import fs from 'node:fs';
import path from 'node:path';

export const BASE_TABS = Object.freeze([
  { id: 'overview', label: '总览', kind: 'base' },
  { id: 'kb', label: '知识库', kind: 'base' },
  { id: 'team', label: '团队与定时', kind: 'base' },
  { id: 'ops', label: '运维', kind: 'base' },
]);

export const COLLAPSE_THRESHOLD = 3;

export class ModuleRegistry {
  constructor(modulesDir) {
    this.modulesDir = modulesDir;
    this.modules = [];
    this.invalidFiles = [];
    this.load();
  }

  load() {
    if (!fs.existsSync(this.modulesDir)) {
      this.modules = [];
      this.invalidFiles = [];
      return { modules: [], invalidFiles: [] };
    }
    const modules = [];
    const invalidFiles = [];
    for (const ent of fs.readdirSync(this.modulesDir, { withFileTypes: true })) {
      if (!ent.isFile() || !ent.name.endsWith('.json') || ent.name.startsWith('.')) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(this.modulesDir, ent.name), 'utf8'));
        if (!raw || typeof raw !== 'object' || !raw.id || !raw.name) {
          invalidFiles.push(ent.name);
          continue;
        }
        if (raw.status === 'archived') continue;
        modules.push({
          id: String(raw.id),
          name: String(raw.name),
          shortName: String(raw.shortName || raw.name).slice(0, 10),
          summary: String(raw.summary || ''),
          status: String(raw.status || 'active'),
          updatedAt: String(raw.updatedAt || ''),
          widgets: Array.isArray(raw.widgets) ? raw.widgets : [],
        });
      } catch {
        invalidFiles.push(ent.name);
      }
    }
    modules.sort((a, b) => a.id.localeCompare(b.id));
    this.modules = modules;
    this.invalidFiles = invalidFiles;
    return { modules, invalidFiles };
  }

  snapshot() {
    return {
      baseTabs: BASE_TABS,
      collapseThreshold: COLLAPSE_THRESHOLD,
      modules: this.modules,
      invalidCount: this.invalidFiles.length,
    };
  }
}
