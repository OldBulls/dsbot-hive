/**
 * DeepSeek Harness (DSH) 组合包入口：将 dsbot-hive 注册为内置 Skill Provider。
 *
 * 设计要点：
 * - 零第三方依赖、纯 ESM JavaScript，从 Git 安装时不触发 pnpm prepare/build 授权拦截。
 * - 读取包根目录 SKILL.md（自动剥离顶部 YAML frontmatter，与 dsh-skill-filesystem 行为一致），
 *   并将 resourceBase 指向包根目录，使 Agent 可按相对路径按需读取 references/、scripts/ 与 templates/。
 * - rank 采用 DSH 标准内置值 600（BUNDLED_SKILL_RANK）；若用户同时在 ~/.agents/skills/dsbot-hive
 *   （rank 500）放了手动副本，文件系统副本优先级更高，因此两种安装方式建议二选一。
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const PROVIDER_NAME = 'dsbot-hive';
export const SKILL_NAME = 'dsbot-hive';
/** 与 @deepseek-ai/dsh-skill 的 BUNDLED_SKILL_RANK 常量保持一致，避免强耦合外部包。 */
export const BUNDLED_SKILL_RANK = 600;

const DEFAULT_DESCRIPTION =
  '个人 AI 团队与知识库底座搭建向导（dsbot-hive）：多 Bot 协作、Obsidian 知识库、网页剪藏、2.0 通用工作台与本机自动备份巡检，支持 1.x→2.0 增量升级。';

const INVOCATION = Object.freeze({
  modelInvocable: true,
  userInvocable: true,
});

const PACKAGE_ROOT_URL = new URL('./', import.meta.url);
const SKILL_MD_URL = new URL('./SKILL.md', import.meta.url);

/**
 * 解析 SKILL.md 顶部的简单 YAML frontmatter，返回 name / description 与去头后的纯正文。
 * @param {string} raw
 * @returns {{ name: string, description: string, content: string }}
 */
export function parseSkillMarkdown(raw) {
  const text = String(raw ?? '').replace(/^\uFEFF/, '');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return {
      name: SKILL_NAME,
      description: DEFAULT_DESCRIPTION,
      content: text.trim(),
    };
  }

  const header = match[1];
  const body = text.slice(match[0].length).trim();
  const fields = {};
  for (const line of header.split(/\r?\n/)) {
    const kv = line.match(/^\s*([A-Za-z0-9_-]+)\s*:\s*(.*)\s*$/);
    if (!kv) continue;
    let val = kv[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    fields[kv[1]] = val;
  }

  return {
    name: fields.name && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fields.name) ? fields.name : SKILL_NAME,
    description: fields.description && fields.description.trim() ? fields.description.trim() : DEFAULT_DESCRIPTION,
    content: body,
  };
}

/**
 * 创建 dsbot-hive 的 DSH SkillProvider 实例。
 * @param {{ skillMdUrl?: URL, packageRootUrl?: URL }} [options]
 */
export function createDsbotHiveSkillProvider(options = {}) {
  const skillMdUrl = options.skillMdUrl || SKILL_MD_URL;
  const packageRootUrl = options.packageRootUrl || PACKAGE_ROOT_URL;
  const resourceBase = Object.freeze({
    kind: 'directory',
    path: fileURLToPath(packageRootUrl),
  });

  async function router(load=false) {
    const base=new URL('./templates/skill-orchestrator/',packageRootUrl);
    const locator=new URL('SKILL.md',base);
    const {lstat,realpath}=await import('node:fs/promises');
    if(!(await lstat(locator)).isFile()||await realpath(locator)!==fileURLToPath(locator))throw Error('编排入口异常');
    const item={name:'skill-orchestrator',description:'仅按当前动作定位和读取选中技能',locator,
      provider:PROVIDER_NAME,invocation:INVOCATION,source:'bundled',rank:BUNDLED_SKILL_RANK,
      resourceBase:{kind:'directory',path:fileURLToPath(base)}};
    if(load){
      const {createHash}=await import('node:crypto');
      const body=await readFile(locator);
      if(createHash('sha256').update(body).digest('hex')!=='853c81074970d9852c8989abcf2c708fc91f7eaf6cb59f585eddf0b8345963a4')throw Error('编排入口已变动');
      item.content=parseSkillMarkdown(body.toString()).content;
    }
    return item;
  }
  async function polish() {
    const {verifyPolish} = await import('./scripts/lib/bundled-polish.mjs');
    verifyPolish(fileURLToPath(packageRootUrl));
    const base = new URL('./templates/zh-draft-polish/', packageRootUrl);
    const locator = new URL('SKILL.md', base);
    const parsed = parseSkillMarkdown(await readFile(locator, 'utf8'));
    return { ...parsed, locator, provider: PROVIDER_NAME, invocation: INVOCATION,
      source: 'bundled', rank: BUNDLED_SKILL_RANK,
      resourceBase: { kind: 'directory', path: fileURLToPath(base) } };
  }

  async function loadParsed() {
    const raw = await readFile(skillMdUrl, 'utf8');
    return parseSkillMarkdown(raw);
  }

  return {
    name: PROVIDER_NAME,
    async list() {
      const parsed = await loadParsed();
      const candidates = [
        {
          name: parsed.name,
          description: parsed.description,
          invocation: INVOCATION,
          provider: PROVIDER_NAME,
          source: 'bundled',
          resourceBase,
          rank: BUNDLED_SKILL_RANK,
          locator: skillMdUrl,
        },
      ];
      try {
        const { content, ...entry } = await polish();
        candidates.push(entry);
      } catch {
        // 保留底座修复入口。缺件、指纹异常由 upgrade-audit 明示。
      }
      try { candidates.push(await router()); } catch {}
      return candidates;
    },
    async get(candidate) {
      if(candidate?.name==='skill-orchestrator')return router(true);
      if (candidate?.name === 'zh-draft-polish') return polish();
      const parsed = await loadParsed();
      return {
        name: candidate?.name || parsed.name,
        description: candidate?.description || parsed.description,
        invocation: candidate?.invocation || INVOCATION,
        provider: PROVIDER_NAME,
        source: candidate?.source || 'bundled',
        resourceBase,
        content: parsed.content,
      };
    },
  };
}

/** Cordis 插件名称。 */
export const name = 'dsbot-hive-skill';

/** 声明依赖 DSH 的 skills 服务。 */
export const inject = ['skills'];

/** 将 dsbot-hive SkillProvider 注册到 DSH ctx.skills。 */
export function apply(ctx) {
  const provider = createDsbotHiveSkillProvider();
  return ctx.skills.registerProvider(() => provider);
}
