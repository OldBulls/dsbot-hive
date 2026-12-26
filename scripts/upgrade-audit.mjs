#!/usr/bin/env node
/**
 * 老版本用户升级后「补装 + 补引导」只读体检脚本（scripts/upgrade-audit.mjs）
 *
 * 硬约束：
 * - 100% 只读：绝不创建/修改/删除任何文件，绝不自动安装、卸载或重启任何服务；
 * - 逐项核对真实磁盘与运行态（不只信 state.json 标记），对「标记完成但产物缺失」报警并给精确修复命令；
 * - 复用 install-skills.mjs / paths.mjs / preflight.mjs / update.mjs 既有检测逻辑，不重复造轮子；
 * - 明确标出需主 Bot 用工具复核的项目（list_bots 对照花名册分组与顺序、权限人工确认、schedule_list 清理临时任务）。
 *
 * 用法：
 *   node scripts/upgrade-audit.mjs [--json] [--skill-dir <技能目录>] [--target <工作台目录>]
 *        [--state-file <state.json 路径>] [--vault <知识库目录>] [--private-vault <私密库目录>]
 *        [--probe-health] [--help|-h]
 */
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import {mergePlaybooks} from './playbook-merge.mjs';
import {discoverTargets} from './lib/upgrade-disk.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSkillReceipt, NOT_BUNDLED_NOTICE, buildCatalog, buildRestrictedSummary, loadLock } from './install-skills.mjs';
import {
  compareSemverFull,
  detectDsBotRuntimeStatus,
  detectDshHostVersion,
  detectDualSkillCopies,
  detectPluginCompatibility,
  probeOptionalTranscription,
} from './lib/paths.mjs';
import { normalizeCompletedSteps } from './preflight.mjs';
import { decide, readSkillManifest } from './update.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const SKILL_ROOT = path.resolve(__dirname, '..');

import { verifyInventory } from './lib/upgrade-coverage.mjs';
import { runProbe as probePortraitMatting } from './portrait-matting.mjs';
const REQUIRED_SKILL_FILES = [
  'scripts/release/attempt.mjs',
  'scripts/release/business.mjs',
  'scripts/release/first-dir.c',
  'scripts/release/first.mjs',
  'scripts/release/first_host.py',
  'scripts/release/host.mjs',
  'scripts/release/installed.mjs',
  'scripts/release/local.mjs',
  'scripts/release/managed-app.mjs',
  'scripts/本地.mjs',
  'scripts/本地.py',
  'SKILL.md',
  'SKILL.lock',
  'versions.manifest.json',
  'templates/bot-roster.json',
  'scripts/lib/bundled-polish.mjs',
  'scripts/vault-backup.mjs',
  'scripts/lib/render-policy.mjs',
  'scripts/lib/vendor/yaml.cjs',
  'templates/zh-draft-polish/SKILL.md',
  'templates/zh-draft-polish/examples/短.json',
  'templates/zh-draft-polish/examples/短.md',
  'templates/zh-draft-polish/examples/长.json',
  'templates/zh-draft-polish/examples/长.md',
  'templates/zh-draft-polish/references/edit.md',
  'templates/zh-draft-polish/references/io.md',
  'templates/zh-draft-polish/scripts/polish.mjs',
  'templates/zh-draft-polish/tests/run.mjs',
  'references/17-playbook/README.md',
  'references/18-install-v2-stages.md',
  'references/20-update-prompt.md',
  'scripts/fetch-ego-media.mjs',
  'scripts/lib/ego-media-page.mjs',
  'scripts/lib/public-media.mjs',
  'scripts/preflight.mjs',
  'scripts/state-ctl.mjs',
  'scripts/install-skills.mjs',
  'scripts/install-workbench.mjs',
  'scripts/init-kb-vault.mjs',
  'scripts/update.mjs',
  'scripts/secret.mjs',
  'scripts/playbook-merge.mjs',
  'scripts/upgrade-audit.mjs',
  'scripts/local-transcribe.mjs',
  'scripts/lib/local-asr.mjs',
  'scripts/lib/local-asr.py',
  'references/04j-platform-visual-specs.md',
  'references/29-local-transcription.md',
  'references/30-content-visual-skill-pack.md',
  'references/31-draft-prefill-and-verify.md',
  'references/32-skill-collaboration-and-selection.md',
  'references/33-doubao-cli-second-opinion.md',
  'references/34-copy-atomic-blocks.md',
  'references/35-douyin-video-deconstruct.md',
  'scripts/video-showcase.mjs',
  'references/36-local-cli-sandbox-readonly.md',
  'references/37-demand-calibration-and-benchmark-gate.md',
  'references/38-video-extraction-deps.md',
  'scripts/video-deps.mjs',
  'scripts/lib/video-deps.mjs',
  'scripts/lib/video-ocr.py',
  'scripts/doubao-preference.mjs',
  'scripts/local-cli-sandbox.mjs',
  'scripts/lib/local-cli-paths.mjs',
  'templates/video-components/showcase/index.html',
  'templates/video-components/showcase/assets.json',
  'templates/kb-copy-engine/README.md',
  'templates/kb-copy-engine/20_Projects/selfmedia/已发索引.md',
  'templates/kb-copy-engine/90_System/写作积木池.md',
  'templates/kb-copy-engine/90_System/表达偏好_全局铁律.md',
  'templates/kb-copy-engine/90_System/题材切片/_模板.md',
  'templates/growth-calibration/README.md',
  'templates/growth-calibration/需求加权归因模板.md',
  'templates/growth-calibration/对标账号商业闭环准入卡.md',
  'templates/growth-calibration/增长漏斗分段复盘模板.md',
  'scripts/doubao-login-qr.mjs',
  'references/39-google-flow-optional-broll.md',
  'references/17-playbook/platforms/google-flow.md',
  'scripts/flow-media.mjs',
  'scripts/lib/flow/allocate.mjs',
  'scripts/lib/flow/approval.mjs',
  'scripts/lib/flow/canonical.mjs',
  'scripts/lib/flow/errors.mjs',
  'scripts/lib/flow/guard.mjs',
  'scripts/lib/flow/jobs.mjs',
  'scripts/lib/flow/ledger.mjs',
  'scripts/lib/flow/plan.mjs',
  'scripts/lib/flow/preflight.mjs',
  'scripts/lib/flow/pricing.mjs',
  'scripts/lib/flow/qc.mjs',
  'scripts/lib/flow/render-guard.mjs',
  'scripts/lib/flow/run.mjs',
  'scripts/lib/flow/sources.mjs',
  'scripts/lib/flow/store.mjs',
  'scripts/lib/flow/ui.mjs',
  'references/40-portrait-matting.md',
  'scripts/portrait-matting.mjs',
  'scripts/lib/matting/env-and-venv.mjs',
  'scripts/lib/matting/model-store.mjs',
  'scripts/lib/matting/ffmpeg-chromakey.mjs',
  'scripts/lib/matting/runner.mjs',
  'scripts/lib/matting/matting_worker.py',
  'references/41-bilingual-subtitles.md',
  'scripts/bilingual-subtitles.mjs',
  'scripts/lib/subtitles/splitter.mjs',
  'scripts/lib/subtitles/ir-builder.mjs',
  'scripts/lib/subtitles/exporters.mjs',
  'scripts/lib/subtitles/ffmpeg-burn.mjs',
  'templates/video-components/original/primitives/blind-slot-reveal-matrix.mjs',
  'templates/video-components/original/primitives/strike-to-rulebook-ledger.mjs',
  'templates/video-components/original/primitives/wallclock-milestone-sprint.mjs',
  'templates/video-components/original/primitives/detour-vs-direct-path-stage.mjs',
  'templates/video-components/original/primitives/synced-excerpt-metric-plaque.mjs',
  'templates/video-components/original/primitives/remotion-adapter.mjs',
  'templates/video-components/original/primitives/tests/primitives-v2190.test.mjs',
  'references/42-motion-design-references.md',
  'references/43-visual-inspiration.md',
  'references/44-wechat-format-and-source-gate.md',
  'templates/workbench-shell/src/lib/wechat-format-check.mjs',
  'templates/workbench-shell/src/lib/wechat-source-registry.mjs',
  'scripts/lib/bundled-visual.mjs',
  'templates/skill-orchestrator/scripts/visual-stage.mjs',
  'templates/visual-inspiration/SKILL.md',
  'templates/visual-inspiration/references/anchors.json',
  'templates/visual-inspiration/references/methods.json',
  'templates/visual-inspiration/references/source-adapters.json',
  'templates/visual-inspiration/references/usage.md',
  'templates/visual-inspiration/scripts/image-request.mjs',
  'templates/visual-inspiration/scripts/library.mjs',
  'templates/visual-inspiration/scripts/methods.mjs',
  'templates/visual-inspiration/scripts/schema.sql',
  'templates/visual-inspiration/scripts/sources.mjs',
  'templates/visual-inspiration/scripts/visual-inspiration.mjs',
  'references/45-jianying-draft-export.md',
  'references/46-ai-edit-brief-handbook.md',
  'references/17-playbook/platforms/douyin.md',
  'scripts/draft-export.mjs',
  'scripts/lib/draft-export/probe.mjs',
  'scripts/lib/draft-export/media-probe.mjs',
  'scripts/lib/draft-export/builder.mjs',
  'scripts/lib/draft-export/validator.mjs',
];

const REQUIRED_VAULT_DIRS = [
  '00_Inbox',
  '10_Wiki',
  '20_Projects',
  '30_Sources',
  '90_System',
  '95_Deprecated',
  'assets',
];

const REQUIRED_VAULT_FILES = [
  '00. 顶层：索引与导航.md',
  '.gitignore',
  '.obsidian/app.json',
  '.obsidian/appearance.json',
  '.obsidian/templates.json',
  '.obsidian/snippets/cn-folders.css',
  '知识库总览.base',
  '90_System/Templates/web-clipper-default.json',
];

const STAGE_GUIDE_MAP = Object.freeze({
  's0-probe': { title: '阶段 0 环境探测', doc: 'references/18a-prompt-stage1.md' },
  's1-install': { title: '阶段 1 宿主与 ds-bot 插件', doc: 'references/02-dsbot-setup-and-upgrade.md' },
  's2-workbench': { title: '阶段 2 工作台与自启', doc: 'references/18-install-v2-stages.md（第 2 节）' },
  's3-deps': { title: '阶段 3 依赖、A 类技能与知识库初始化', doc: 'references/18-install-v2-stages.md（第 3 节）' },
  's4-xpan': { title: '阶段 4 XPAN MCP（可选，非会员可 skip）', doc: 'references/04g-xpan-mcp-setup.md / 04l-xpan-mcp-key-guide.md' },
  's5-team': { title: '阶段 5 Bot 团队搭建与分组/权限', doc: 'references/14-team-bootstrap-execution.md' },
  's6-verify': { title: '阶段 6 14 项验收', doc: 'references/18-install-v2-stages.md（第 6 节）' },
  's7-first-run': { title: '阶段 7 手机远程、扫码取 ID、首群与定时任务', doc: 'references/18-install-v2-stages.md（第 7 节） / 04d / 22' },
});

function getHomeDir() {
  return process.env.HOME || process.env.USERPROFILE || os.homedir();
}

function readJsonQuiet(filePath, fsMod = fs) {
  try {
    if (!filePath || !fsMod.existsSync(filePath)) return null;
    return JSON.parse(fsMod.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function defaultProbeHealth(port, timeoutMs = 800) {
  return new Promise((resolve) => {
    if (!Number.isInteger(port) || port <= 0 || port>65535) {
      resolve({ reachable: false, status: 0 });
      return;
    }
    const req = http.get({ hostname: '127.0.0.1', port, path: '/api/health', timeout: timeoutMs }, (res) => {
      let body='';
      res.on('data',chunk=>{body+=chunk;if(body.length>65536) req.destroy(new Error('响应过大'));});
      res.on('error',()=>resolve({reachable:false,status:0}));
      res.on('end',()=>{
        let obj;
        try {obj=JSON.parse(body);} catch {}
        resolve({reachable:res.statusCode===200 && obj?.ok===true && !['error','failed','down'].includes(obj?.status),status:res.statusCode||0,
          version:obj?.workbenchVersion??obj?.version??null, fingerprint:obj?.coreManifestSha256??null});
      });
    });
    req.once('timeout', () => {
      req.destroy();
      resolve({ reachable: false, status: 0 });
    });
    req.once('error', () => resolve({ reachable: false, status: 0 }));
  });
}

function parseNodeMajorMinor(nodeVer) {
  const m = /^v?(\d+)\.(\d+)/.exec(String(nodeVer || ''));
  if (!m) return { major: 0, minor: 0 };
  return { major: Number(m[1]), minor: Number(m[2]) };
}

function quoteArg(p) {
  return `"${String(p || '').replace(/"/g, '\\"')}"`;
}

function canonicalizeJson(val) {
  if (Array.isArray(val)) return val.map(canonicalizeJson);
  if (val && typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      if (val[k] !== undefined) out[k] = canonicalizeJson(val[k]);
    }
    return out;
  }
  return val;
}

function canonicalFileSha256(filePath, fsMod = fs) {
  const raw = fsMod.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const parsed = JSON.parse(raw);
  const canonical = JSON.stringify(canonicalizeJson(parsed));
  return {
    data: parsed,
    sha256: crypto.createHash('sha256').update(canonical, 'utf8').digest('hex'),
  };
}

/**
 * 100% 只读检查：核对本机 templates/video-components/ 55 目录（v0.8.0）与 157 镜头卡索引完整性，
 * 若本机已安装真实 director-cut-studio，进一步交叉核验其 assets/official-catalog-hashes.json 白名单哈希一致性。
 */
export function checkVideoFlywheelAssetSync({
  skillDir = SKILL_ROOT,
  dcsDir = '',
  homeDir = getHomeDir(),
  fsMod = fs,
} = {}) {
  const absSkill = path.resolve(skillDir);
  const vcDir = path.join(absSkill, 'templates', 'video-components');
  const catPath = path.join(vcDir, 'catalog.json');
  const idxPath = path.join(vcDir, 'shot-cards-index.json');
  const ovPath = path.join(vcDir, 'shot-cards-overrides.json');
  const recPath = path.join(vcDir, 'sequence-recipes.json');

  const missingFiles = [catPath, idxPath, ovPath, recPath]
    .filter((p) => !fsMod.existsSync(p))
    .map((p) => path.relative(absSkill, p).split(path.sep).join('/'));

  if (missingFiles.length > 0) {
    return {
      id: 'videoFlywheelSync',
      title: '视频组件库 55+157 资产与双端哈希同步',
      status: 'missing',
      autoFixable: true,
      detail: `技能目录缺少视频推荐核心资产：${missingFiles.join('、')}`,
      fix: '先核对独立制品与对应能力，缺件时保护现场，逐项预演。',
      evidence: { vcDir, missingFiles, syncedWithDcs: false },
    };
  }

  let catInfo;
  let idxInfo;
  try {
    catInfo = canonicalFileSha256(catPath, fsMod);
    idxInfo = canonicalFileSha256(idxPath, fsMod);
  } catch (err) {
    return {
      id: 'videoFlywheelSync',
      title: '视频组件库 55+157 资产与双端哈希同步',
      status: 'misconfigured',
      autoFixable: false,
      detail: `视频组件库 JSON 损坏无法解析：${err.message}`,
      fix: `请重新拉取 dsbot-hive 恢复 templates/video-components/ 资产。`,
      evidence: { vcDir, error: err.message, syncedWithDcs: false },
    };
  }

  const catVersion = String(catInfo.data?.version || '');
  const catCount = Array.isArray(catInfo.data?.components) ? catInfo.data.components.length : 0;
  const idxCount = Array.isArray(idxInfo.data?.items) ? idxInfo.data.items.length : 0;
  if (catVersion !== '0.8.0' || catCount !== 55 || idxCount !== 157) {
    return {
      id: 'videoFlywheelSync',
      title: '视频组件库 55+157 资产与双端哈希同步',
      status: 'misconfigured',
      autoFixable: true,
      detail: `视频组件库版本或条目数异常（catalog=${catVersion}/${catCount}条，shot-cards=${idxCount}条，期望 0.8.0/55 与 157）`,
      fix: '先核对独立制品与对应能力，缺件时保护现场，逐项预演。',
      evidence: { vcDir, catVersion, catCount, idxCount, syncedWithDcs: false },
    };
  }

  const dcsCandidates = [
    dcsDir ? path.resolve(dcsDir) : '',
    path.join(homeDir, '.agents', 'skills', 'director-cut-studio'),
    path.resolve(absSkill, '..', 'director-cut-studio'),
  ].filter(Boolean);
  const resolvedDcs = dcsCandidates.find((d) => fsMod.existsSync(path.join(d, 'SKILL.md'))) || '';

  if (!resolvedDcs) {
    return {
      id: 'videoFlywheelSync',
      title: '视频组件库 55+157 资产与双端哈希同步',
      status: 'ok',
      autoFixable: false,
      detail: `本地 55 组件（v0.8.0）与 157 镜头卡索引齐全；可选技能 director-cut-studio 尚未安装（不影响底座运行）`,
      fix: '',
      evidence: {
        vcDir,
        catalogSha256: catInfo.sha256,
        shotIndexSha256: idxInfo.sha256,
        dcsInstalled: false,
        syncedWithDcs: false,
      },
    };
  }

  const hashesPath = path.join(resolvedDcs, 'assets', 'official-catalog-hashes.json');
  const gateScriptPath = path.join(resolvedDcs, 'scripts', 'component-gate.mjs');
  if (!fsMod.existsSync(hashesPath)) {
    if (!fsMod.existsSync(gateScriptPath)) {
      return {
        id: 'videoFlywheelSync',
        title: '视频组件库 55+157 资产与双端哈希同步',
        status: 'ok',
        autoFixable: false,
        detail: `本地 55 组件（v0.8.0）与 157 镜头卡索引齐全（已跳过未展开脚本的 director-cut-studio 目录校验）`,
        fix: '',
        evidence: {
          vcDir,
          dcsDir: resolvedDcs,
          catalogSha256: catInfo.sha256,
          shotIndexSha256: idxInfo.sha256,
          dcsInstalled: true,
          syncedWithDcs: false,
        },
      };
    }
    return {
      id: 'videoFlywheelSync',
      title: '视频组件库 55+157 资产与双端哈希同步',
      status: 'misconfigured',
      autoFixable: true,
      detail: `检测到旧版 director-cut-studio（缺少 assets/official-catalog-hashes.json 白名单），与当前 2.19.0 视频组件库不同步`,
      fix: `node ${quoteArg(path.join(absSkill, 'scripts', 'install-skills.mjs'))} --only director-cut-studio --force`,
      evidence: {
        vcDir,
        dcsDir: resolvedDcs,
        code: 'DCS_OUTDATED_MISSING_HASH_WHITELIST',
        catalogSha256: catInfo.sha256,
        shotIndexSha256: idxInfo.sha256,
        syncedWithDcs: false,
      },
    };
  }

  let registry;
  try {
    registry = JSON.parse(fsMod.readFileSync(hashesPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    return {
      id: 'videoFlywheelSync',
      title: '视频组件库 55+157 资产与双端哈希同步',
      status: 'misconfigured',
      autoFixable: true,
      detail: `director-cut-studio 白名单文件损坏：${err.message}`,
      fix: `node ${quoteArg(path.join(absSkill, 'scripts', 'install-skills.mjs'))} --only director-cut-studio --force`,
      evidence: { vcDir, dcsDir: resolvedDcs, hashesPath, syncedWithDcs: false },
    };
  }

  const trustedCats = new Set((registry.trustedCatalogs || []).map((x) => String(x.canonicalSha256 || '').toLowerCase()));
  const trustedIdxs = new Set((registry.trustedShotIndexes || []).map((x) => String(x.canonicalSha256 || '').toLowerCase()));
  const catMatched = trustedCats.has(catInfo.sha256.toLowerCase());
  const idxMatched = trustedIdxs.has(idxInfo.sha256.toLowerCase());

  if (!catMatched || !idxMatched) {
    return {
      id: 'videoFlywheelSync',
      title: '视频组件库 55+157 资产与双端哈希同步',
      status: 'misconfigured',
      autoFixable: true,
      detail: `dsbot-hive 视频资产哈希与本机 director-cut-studio 白名单不一致（catalog=${catMatched ? '一致' : '失配'}，shot-index=${idxMatched ? '一致' : '失配'}）`,
      fix: '先核对独立制品与对应能力，缺件时保护现场，逐项预演。',
      evidence: {
        vcDir,
        dcsDir: resolvedDcs,
        code: 'DCS_HASH_SYNC_MISMATCH',
        catalogSha256: catInfo.sha256,
        shotIndexSha256: idxInfo.sha256,
        catMatched,
        idxMatched,
        syncedWithDcs: false,
      },
    };
  }

  return {
    id: 'videoFlywheelSync',
    title: '视频组件库 55+157 资产与双端哈希同步',
    status: 'ok',
    autoFixable: false,
    detail: `55 组件（v0.8.0）与 157 镜头卡索引 Canonical JSON SHA-256 与 director-cut-studio 白名单 100% 同步`,
    fix: '',
    evidence: {
      vcDir,
      dcsDir: resolvedDcs,
      catalogSha256: catInfo.sha256,
      shotIndexSha256: idxInfo.sha256,
      catMatched: true,
      idxMatched: true,
      syncedWithDcs: true,
    },
  };
}

/**
 * 执行只读升级体检（纯读取，不改盘）
 */
export const PORTRAIT_MATTING_STATUS_ZH = Object.freeze({
  ready: '已就绪',
  partial: '部分就绪（仅静态图）',
  chromakey_only: '仅绿幕就绪',
  not_installed: '未安装（按需）',
  prereq_missing: '缺少前置依赖（按需）',
});

export function formatPortraitMattingStatusZh(status) {
  return PORTRAIT_MATTING_STATUS_ZH[status] || PORTRAIT_MATTING_STATUS_ZH.not_installed;
}

export async function runUpgradeAudit({
  skillDir = SKILL_ROOT,
  target = '',
  stateFile = '',
  vaultDir = '',
  privateVaultDir = '',
  playbookLocalDir = '',
  homeDir = getHomeDir(),
  platform = process.platform,
  env = process.env,
  nodeVersion = process.version.replace(/^v/, ''),
  fsMod = fs,
  runCmd = undefined,
  isPidAlive = undefined,
  getPidStart = undefined,
  probeHealth = false,
  checkHealth = defaultProbeHealth,
} = {}) {
  const absSkill = path.resolve(skillDir);
  const resolvedStateFile =
    stateFile || env?.DSBOT_HIVE_STATE_FILE || path.join(homeDir, '.dsbot-hive', 'state.json');
  const resolvedPlaybookDir = playbookLocalDir || path.join(homeDir, '.dsbot-hive', 'playbook-local');
  const skillsInstallRoot = path.join(homeDir, '.agents', 'skills');

  const manifest = readSkillManifest(absSkill);
  const currentSkillVersion = manifest.skillVersion || '2.0.0';

  const stateExists = fsMod.existsSync(resolvedStateFile);
  const state = stateExists ? readJsonQuiet(resolvedStateFile, fsMod) : null;
  const stateCorrupt = stateExists && !state;

  const installedSkillVersion = typeof state?.skillVersion === 'string' ? state.skillVersion.trim() : '';
  const workDir = String(state?.workDir || '').trim() || path.join(homeDir, 'ai-team');

  // 定位工作台目录（显式 --target > state.workbenchDir > <workDir>/workbench）
  const candidateWb =
    String(target || '').trim() ||
    String(state?.workbenchDir || '').trim() ||
    (fsMod.existsSync(path.join(workDir, 'workbench')) ? path.join(workDir, 'workbench') : '');
  const resolvedWb = candidateWb ? path.resolve(candidateWb) : '';

  const wbInstalled = resolvedWb ? readJsonQuiet(path.join(resolvedWb, '.workbench', 'installed.json'), fsMod) : null;
  const wbUserCfg = resolvedWb ? readJsonQuiet(path.join(resolvedWb, 'user', 'workbench.json'), fsMod) : null;
  const wbConfig = resolvedWb ? readJsonQuiet(path.join(resolvedWb, 'config.json'), fsMod) : null;

  // 定位知识库目录（显式 --vault > state.vaultPath > workbench.json adapters.kb.vaultDir > <workDir>/kb）
  const candidateVault =
    String(vaultDir || '').trim() ||
    String(state?.vaultPath || '').trim() ||
    String(wbUserCfg?.adapters?.kb?.vaultDir || '').trim() ||
    (fsMod.existsSync(path.join(workDir, 'kb')) ? path.join(workDir, 'kb') : '');
  const resolvedVault = candidateVault ? path.resolve(candidateVault) : '';

  const legacySteps = Array.isArray(state?.completedSteps)
    ? state.completedSteps.filter((s) => ['probe', 'host-ready', 'vault-init', 'skills-installed', 'bot-roster'].includes(String(s)))
    : [];
  const versionCmp = installedSkillVersion ? compareSemverFull(installedSkillVersion, currentSkillVersion) : null;
  const wbDecision = resolvedWb ? decide(resolvedWb, { skillDir: absSkill }) : { kind: 'fresh' };
  const isLegacyInstall = Boolean(
    (versionCmp !== null && versionCmp < 0) ||
      legacySteps.length > 0 ||
      wbDecision.kind === 'migrate-1x-to-2' ||
      wbInstalled?.schema === 1
  );
  const isExistingInstall = Boolean(stateExists || (resolvedWb && fsMod.existsSync(resolvedWb)));

  const checks = [];

  let status='ok';
  try {
    const inv=verifyInventory(absSkill);
    const required=JSON.parse(fsMod.readFileSync(path.join(absSkill,'versions.manifest.json'))).opsTooling.localBaseline;
    if (![required.script,...required.dependencies].every(k=>inv.files[k])) throw Error();
  } catch {status='misconfigured'}
  checks.push({id:'localBaseline',title:'独立安装入口与随包依赖完整性',status,
    detail:status==='ok'?'制品清单一致，运行授权仍须另核':'文件、能力目录或摘要不符，保留原版',
    autoFixable:false,fix:status==='ok'?'':'请从独立入口重新核对制品，禁止自动更新'});
  // 1. 技能目录关键文件完整性 + 双副本冲突
  const missingSkillFiles = REQUIRED_SKILL_FILES.filter((rel) => !fsMod.existsSync(path.join(absSkill, ...rel.split('/'))));
  const dualCopies = detectDualSkillCopies({ platform, homeDir, env, fsMod });
  let skillStatus = 'ok';
  let skillDetail = `技能目录 ${absSkill} 关键脚本与参考文件齐全（v${currentSkillVersion}）`;
  let skillFix = '';
  if (missingSkillFiles.length > 0) {
    skillStatus = 'missing';
    skillDetail = `技能目录缺少 ${missingSkillFiles.length} 个关键文件（可能未升级完整）：${missingSkillFiles.slice(0, 6).join('、')}`;
    skillFix = `按 references/20-update-prompt.md 核验，禁止自动覆盖。`;
  } else if (dualCopies.hasDualCopy) {
    skillStatus = 'misconfigured';
    skillDetail = `检测到多个技能副本，需核实宿主目录、共享目录和插件来源`;
    skillFix = '先备份并定位当前生效副本，未经确认不得移除任何副本';
  }
  checks.push({
    id: 'skillIntegrity',
    title: '技能目录完整性与副本唯一性',
    status: skillStatus,
    autoFixable: false,
    detail: skillDetail,
    fix: skillFix,
    evidence: {
      skillDir: absSkill,
      currentSkillVersion,
      missingSkillFiles,
      hasDualCopy: dualCopies.hasDualCopy,
    },
  });

  try {
    const {routerStatus}=await import('./lib/bundled-router.mjs');
    const evidence=routerStatus(absSkill,homeDir,env);
    checks.push({id:'skillOrchestrator',title:'随包编排程序',status:'ok',autoFixable:false,
      evidence,detail:'程序完整。外部依赖、挂载与真实加载单独核对。'});
  } catch {
    checks.push({id:'skillOrchestrator',title:'随包编排程序',status:'misconfigured',autoFixable:false,
      detail:'缺件或变更，保留个人选择，禁止自动补写。'});
  }
  // 自研包独立核对，不改变第三方授权分类。仅提供修复动作，不在体检中写盘。
  let polish;
  try {
    if (missingSkillFiles.includes('scripts/lib/bundled-polish.mjs')) throw Error();
    const { polishLinks } = await import('./lib/bundled-polish.mjs');
    const evidence = polishLinks({ root: absSkill, home: homeDir, env });
    const { ok, entries } = evidence;
    const conflict = evidence.conflict || evidence.errors.length > 0;
    polish = {
      status: ok ? 'ok' : conflict ? 'misconfigured' : 'missing',
      autoFixable: !ok && !conflict, evidence,
      detail: ok ? '受审指纹与本机入口一致' : entries.filter(e => e.status !== 'ok')
        .map(e => ({conflict:'同名冲突 ',unverified:'声明过长 ', 'root-error':'目录异常 ',missing:'待补装 '}[e.status]) + e.file).join('、'),
      fix: ok ? '' : conflict ? '保留原件，先核对同名声明、目录权限或失效链接。'
        : 'node ' + quoteArg(path.join(absSkill, 'scripts', 'install-skills.mjs')) + ' --only zh-draft-polish',
    };
  } catch {
    polish = {status: 'misconfigured', autoFixable: false, detail: '无法核实受审包指纹或技能目录',
      fix: '先核对目录权限、随包文件和锁表。保留自定义内容，恢复受审包后复检。'};
  }
  checks.push({id: 'zhDraftPolish', title: '中文审校 zh-draft-polish', ...polish});

  // 2. A 类依赖技能实盘核对 + 历史上误装的排除项核对 + 受限可选 Skill（未装不算缺失）
  const unverifiedClassA=[];
  let missingClassA = [];
  let installedClassA = [];
  let misinstalledExcluded = [];
  let optionalRestrictedSkills = [];
  let lockError = '';
  try {
    const lock = loadLock(path.join(absSkill, 'SKILL.lock'));
    const catalog = buildCatalog(lock);
    for (const entry of catalog) {
      if (entry.installable) {
        const skillMd = path.join(skillsInstallRoot, entry.skill, 'SKILL.md');
        if (fsMod.existsSync(skillMd)) {
          installedClassA.push(entry.skill);
          if(!checkSkillReceipt(path.dirname(skillMd),entry)) unverifiedClassA.push(entry.skill);
        }
        else missingClassA.push(entry.skill);
      }
    }
    for (const source of lock.sources || []) {
      for (const sk of source.skills || []) {
        if (sk.excluded === true || sk.autoInstall === false) {
          const excludedDir = path.join(skillsInstallRoot, String(sk.name || ''));
          if (sk.name && fsMod.existsSync(excludedDir)) {
            misinstalledExcluded.push({
              skill: String(sk.name),
              path: excludedDir,
              reason: String(sk.exclusionReason || '锁表已排除（付费或合集不自动装）'),
            });
          }
        }
      }
    }
    for (const src of buildRestrictedSummary(lock)) {
      const installed = [];
      const notInstalled = [];
      for (const name of src.skills) {
        if (fsMod.existsSync(path.join(skillsInstallRoot, name, 'SKILL.md'))) installed.push(name);
        else notInstalled.push(name);
      }
      optionalRestrictedSkills.push({
        sourceId: src.sourceId,
        displayName: src.displayName,
        license: src.license,
        optional: true,
        countsAsMissing: false,
        status: installed.length > 0 ? 'installed' : 'optional-available',
        installedSkills: installed,
        totalListedSkills: src.skills.length,
        recommendedBots: src.recommendedBots,
        officialCommand: src.officialCommand,
        authorizedCommand: `node ${quoteArg(path.join(absSkill, 'scripts', 'install-skills.mjs'))} --install-restricted ${src.sourceId} --user-authorized`,
      });
    }
  } catch (err) {
    lockError = String(err?.message || err);
  }

  let skillsStatus = 'ok';
  let skillsDetail = `全部 ${installedClassA.length} 个 A 类依赖技能均已落盘 ${skillsInstallRoot}，无误装排除项`;
  let skillsFix = '';
  let skillsAutoFixable = false;
  if (lockError) {
    skillsStatus = 'misconfigured';
    skillsDetail = `无法读取 SKILL.lock：${lockError}`;
      skillsFix = '请核对已验证离线包的 SKILL.lock，核对前保留现状。';
  } else if (missingClassA.length > 0) {
    skillsStatus = 'missing';
    skillsAutoFixable = true;
    skillsDetail = `缺少 ${missingClassA.length} 个 A 类依赖技能（${missingClassA.join('、')}）` +
      (misinstalledExcluded.length > 0
        ? `；另检出历史误装排除项：${misinstalledExcluded.map((x) => x.skill).join('、')}`
        : '');
    skillsFix = `node ${quoteArg(path.join(absSkill, 'scripts', 'install-skills.mjs'))} --only ${missingClassA.join(',')}` +
      (misinstalledExcluded.length > 0
        ? `（历史误装项请提示用户确认后手动移走：${misinstalledExcluded.map((x) => x.path).join('、')}，脚本不自动删除）`
        : '');
  } else if (misinstalledExcluded.length > 0) {
    skillsStatus = 'misconfigured';
    skillsDetail = `全部 A 类技能齐全，但检出历史误装的排除项：${misinstalledExcluded.map((x) => `${x.skill}（${x.reason}）`).join('；')}`;
    skillsFix = `请提示用户确认后手动移除排除技能目录（严禁自动删除）：${misinstalledExcluded.map((x) => x.path).join('、')}`;
  }
  if(skillsStatus==='ok' && unverifiedClassA.length){
    skillsStatus='misconfigured';
    skillsDetail='锁定来源、提交或文件指纹待核：'+unverifiedClassA.join('、');
    skillsFix='保留本地目录，先备份对照，再经授权隔离安装锁定版并复验，禁止强制覆盖';
  }
  checks.push({
    id: 'classASkills',
    title: 'A 类依赖技能与排除项核对',
    status: skillsStatus,
    autoFixable: skillsAutoFixable,
    detail: skillsDetail,
    fix: skillsFix,
    evidence: {
      skillsDir: skillsInstallRoot,
      unverifiedClassA,installedCount: installedClassA.length,
      missingClassA,
      misinstalledExcluded,
      optionalRestrictedSkills,
    },
  });

  // 3. 工作台实盘核对（版本 / schema / depsRefreshedAt / 可选只读健康探测）
  let wbStatus = 'ok';
  let wbDetail = '';
  let wbFix = '';
  let wbAutoFixable = false;
  let wbHealth = null;

  if (!resolvedWb || !fsMod.existsSync(resolvedWb)) {
    wbStatus = 'missing';
    wbAutoFixable = false;
    wbDetail = '未检测到已安装的工作台目录（可能被旧引导漏装或路径未登记）';
    wbFix = '按 references/20-update-prompt.md 核验，保留原状。';
  } else if (wbDecision.kind === 'migrate-1x-to-2') {
    wbStatus = 'misconfigured';
    wbAutoFixable = false;
    wbDetail = `检测到 1.x 旧版工作台（${wbDecision.fromVersion || wbDecision.inferredVersion || '1.x'}），尚未完成 2.0 架构迁移`;
    wbFix = `node ${quoteArg(path.join(absSkill, 'scripts', 'update.mjs'))} flow --json --target ${quoteArg(resolvedWb)}`;
  } else if (wbDecision.kind === 'incremental-v2') {
    wbStatus = 'misconfigured';
    wbAutoFixable = false;
    wbDetail = `工作台版本 ${wbDecision.fromVersion} 落后于目标版本 ${wbDecision.toVersion}，待执行 2.0 增量升级`;
    wbFix = `node ${quoteArg(path.join(absSkill, 'scripts', 'update.mjs'))} flow --json --target ${quoteArg(resolvedWb)}`;
  } else if (wbDecision.kind === 'blocked') {
    wbStatus = 'misconfigured';
    wbDetail = `工作台目录状态异常（${wbDecision.code}）：${wbDecision.msg}`;
    wbFix = `请先查看工作台 .workbench/installed.json 与 ~/.dsbot-hive/backups/ 备份，切勿强行覆盖。定位后执行 node ${quoteArg(path.join(absSkill,'scripts','update.mjs'))} flow --json --target ${quoteArg(resolvedWb)}`;
  } else if (!wbInstalled || wbInstalled.schema !== 2 || !wbUserCfg) {
    wbStatus = 'misconfigured';
    wbDetail = `工作台缺少 schema=2 的 .workbench/installed.json 或 user/workbench.json`;
    wbFix = `检查 ${resolvedWb} 是否为有效工作台，或运行 update.mjs flow --target ${quoteArg(resolvedWb)} --json 诊断。`;
  } else if (!String(wbUserCfg.depsRefreshedAt || '').trim()) {
    wbStatus = 'misconfigured';
    wbAutoFixable = false;
    wbDetail = `工作台（v${wbInstalled.workbenchVersion}）已安装，但未刷新本机依赖路径`;
    wbFix = '按 references/20-update-prompt.md 核验，保留原状。';
  } else {
    const port = Number(wbUserCfg?.listen?.port || wbConfig?.listen?.port || 0);
    if (probeHealth && port > 0) {
      wbHealth = await checkHealth(port);
    }
    wbStatus = 'ok';
    wbDetail =
      `工作台已就绪（${resolvedWb}，v${wbInstalled.workbenchVersion}，schema=2` +
      (wbHealth ? `，端口 ${port} 健康检查=${wbHealth.reachable ? '200' : `未响应(${wbHealth.status})`}` : '') +
      '）';
  }
  // 文件差异、依赖待刷新与服务可达性分别取证，续装不能因前两项跳过探测。
  if(probeHealth && !wbHealth && wbInstalled?.schema===2 && wbUserCfg){
    const port=Number(wbUserCfg.listen?.port||wbConfig?.listen?.port||0);
    if(port>0) wbHealth=await checkHealth(port);
  }
  if(wbStatus==='ok'&&probeHealth&&(!wbHealth?.reachable || (wbHealth.version && wbHealth.version!==wbInstalled.workbenchVersion))) {
    wbStatus='misconfigured';wbDetail='配置端口健康或版本检查失败';wbFix='检查服务、实际监听端口与启动版本后复测';
  }
  checks.push({
    id: 'workbench',
    title: '工作台安装、代数与依赖状态',
    status: wbStatus,
    autoFixable: wbAutoFixable,
    detail: wbDetail,
    fix: wbFix,
    evidence: {
      workbenchDir: resolvedWb || null,
      decisionKind: wbDecision.kind,
      schema: wbInstalled?.schema ?? null,
      workbenchVersion: wbInstalled?.workbenchVersion ?? null,
      depsRefreshedAt: wbUserCfg?.depsRefreshedAt ?? null,
      health: wbHealth,
    },
  });

  // 4. 知识库 7+1 骨架、私密库、模板与工作台绑定核对
  const missingVaultDirs = [];
  const missingVaultFiles = [];
  const noPrivateVault = state?.noPrivateVault === true;
  const explicitPrivateVault =
    String(privateVaultDir || '').trim() ||
    String(state?.privateVaultPath || '').trim() ||
    String(wbUserCfg?.adapters?.kb?.privateVaultDir || '').trim();
  const privateVaultIsDefaultConvention = !explicitPrivateVault;
  const resolvedPrivateVault = noPrivateVault
    ? ''
    : explicitPrivateVault
      ? path.resolve(explicitPrivateVault)
      : resolvedVault
        ? `${resolvedVault}_Private`
        : '';
  // 跟随随包骨架检查实际文件类型，允许用户编辑，空目录不能冒充文件。
  const valid = (name, dir) => {
    try {
      const entry = fsMod.lstatSync(name);
      return dir ? entry.isDirectory() : entry.isFile() && entry.size > 0;
    } catch { return false; }
  };
  function inspectSkeleton(root, template, extraDirs, extraFiles, prefix) {
    const dirs = new Set(extraDirs), files = new Set(extraFiles);
    const source = path.join(absSkill, 'templates', template);
    function walk(rel) {
      for (const ent of fsMod.readdirSync(path.join(source, rel), {withFileTypes:true})) {
        const name = rel ? rel + '/' + ent.name : ent.name;
        if (ent.isDirectory()) { dirs.add(name); walk(name); }
        else if (ent.name !== '.gitkeep') files.add(name);
      }
    }
    try { walk(''); } catch { missingVaultDirs.push(prefix + '随包骨架缺失'); }
    for (const name of dirs) if (!valid(path.join(root,name),true)) missingVaultDirs.push(prefix+name);
    for (const name of files) if (!valid(path.join(root,name),false)) missingVaultFiles.push(prefix+name);
  }
  let privateVaultExists = false;
  if (resolvedVault && valid(resolvedVault,true)) {
    inspectSkeleton(resolvedVault, 'vault-skeleton', REQUIRED_VAULT_DIRS, REQUIRED_VAULT_FILES, '');
    privateVaultExists = noPrivateVault || Boolean(resolvedPrivateVault && valid(resolvedPrivateVault,true) &&
      fsMod.realpathSync(resolvedPrivateVault) !== fsMod.realpathSync(resolvedVault));
    if (!noPrivateVault && privateVaultExists) {
      inspectSkeleton(resolvedPrivateVault, 'private-vault-skeleton', [], ['.obsidian/snippets/cn-folders.css'], '私密库/');
    }
  }
  const kbMode = String(wbUserCfg?.adapters?.kb?.mode || 'none');
  const realDir = value=>{try{return fsMod.realpathSync(value);}catch{return path.resolve(value);}};
  const kbVaultBoundInWb = Boolean(resolvedWb && wbUserCfg && ['obsidian-local','http'].includes(kbMode) && wbUserCfg?.adapters?.kb?.vaultDir && realDir(wbUserCfg.adapters.kb.vaultDir)===realDir(resolvedVault));
  const kbVaultInState = Boolean(String(state?.vaultPath || '').trim());

  let kbStatus = 'ok';
  let kbDetail = '';
  let kbFix = '';
  let kbAutoFixable = false;
  const plannedVault = resolvedVault || path.join(workDir, 'kb');
  const privateFlag = noPrivateVault ? ' --no-private' : explicitPrivateVault ? ` --private-vault ${quoteArg(resolvedPrivateVault)}` : '';

  if (!resolvedVault || !fsMod.existsSync(resolvedVault)) {
    kbStatus = 'missing';
    kbAutoFixable = true;
    kbDetail = '未检测到 Obsidian 知识库目录（可能被旧版本引导漏建）';
    kbFix = `node ${quoteArg(path.join(absSkill, 'scripts', 'init-kb-vault.mjs'))} --vault ${quoteArg(plannedVault)}${privateFlag}`;
  } else if (missingVaultDirs.length > 0 || missingVaultFiles.length > 0 || !privateVaultExists) {
    kbStatus = 'missing';
    kbAutoFixable = true;
    const parts = [];
    if (missingVaultDirs.length > 0) parts.push(`缺核心目录 ${missingVaultDirs.join('、')}`);
    if (missingVaultFiles.length > 0) parts.push(`缺模板/配置 ${missingVaultFiles.join('、')}`);
    if (!privateVaultExists) {
      parts.push(
        privateVaultIsDefaultConvention
          ? `缺独立私密库（按默认约定检查 ${resolvedPrivateVault}；若位于自定义路径，可传 --private-vault <目录> 或在 state.json 登记 privateVaultPath）`
          : `缺已登记的独立私密库 ${resolvedPrivateVault}`
      );
    }
    kbDetail = `知识库（${resolvedVault}）骨架或模板不完整：${parts.join('；')}（init-kb-vault 非破坏性补齐，绝不覆盖已有笔记）`;
    kbFix = `node ${quoteArg(path.join(absSkill, 'scripts', 'init-kb-vault.mjs'))} --vault ${quoteArg(resolvedVault)}${privateFlag}`;
  } else if (!kbVaultBoundInWb) {
    kbStatus = 'misconfigured';
    kbAutoFixable = false;
    kbDetail = `知识库骨架已完整（${resolvedVault}），但工作台 adapters.kb.mode 仍为 "${kbMode}"，未完成回绑`;
    kbFix = '按 references/20-update-prompt.md 核验，保留原状。';
  } else if (state && !kbVaultInState) {
    kbStatus = 'misconfigured';
    kbAutoFixable = true;
    kbDetail = `知识库已就绪，但 state.json 未登记 vaultPath`;
    kbFix = `node ${quoteArg(path.join(absSkill, 'scripts', 'init-kb-vault.mjs'))} --vault ${quoteArg(resolvedVault)}${privateFlag}`;
  } else {
    kbStatus = 'ok';
    const privDesc = noPrivateVault
      ? '（已声明跳过独立私密库）'
      : privateVaultIsDefaultConvention
        ? `（私密库默认路径：${resolvedPrivateVault}）`
        : `（自定义私密库：${resolvedPrivateVault}）`;
    kbDetail = `知识库 7+1 骨架与全部预设模板完整（${resolvedVault}）${privDesc}，工作台已绑定（${kbMode === 'obsidian-local' ? '本地手动模式，未启用采集及视频引擎' : '已配置，服务可用性需另验'}）`;
  }
  checks.push({
    id: 'knowledgeBase',
    title: 'Obsidian 知识库骨架、模板与工作台绑定',
    status: kbStatus,
    autoFixable: kbAutoFixable,
    detail: kbDetail,
    fix: kbFix,
    evidence: {
      vaultDir: resolvedVault || null,
      privateVaultDir: resolvedPrivateVault || null,
      privateVaultIsDefaultConvention,
      privateVaultSkipped: noPrivateVault,
      missingVaultDirs,
      missingVaultFiles,
      privateVaultExists,
      workbenchKbMode: kbMode,
      kbVaultBoundInWb,
      kbVaultInState,
    },
  });

  // 5. 官方经验与用户个人经验整合状态
  const syncMeta = readJsonQuiet(path.join(resolvedPlaybookDir, '.sync.json'), fsMod);
  const officialMirrorDir = path.join(resolvedPlaybookDir, '_official');
  const indexExists =
    fsMod.existsSync(path.join(resolvedPlaybookDir, 'INDEX.md')) ||
    fsMod.existsSync(path.join(resolvedPlaybookDir, '_index.md'));
  let pbStatus = 'ok';
  let pbDetail = '';
  let pbFix = '';
  let pbAutoFixable = false;
  let mirrorComplete = false;
  if (syncMeta && indexExists && valid(officialMirrorDir, true)) {
    try {
      const plan = mergePlaybooks({skillDir:absSkill, localDir:resolvedPlaybookDir, dryRun:true});
      mirrorComplete = plan.ok && !plan.changed && plan.officialTotal > 0;
    } catch { /* 不可读取的镜像保留待修状态 */ }
  }
  if (!syncMeta || !fsMod.existsSync(officialMirrorDir) || !indexExists) {
    pbStatus = 'missing';
    pbAutoFixable = true;
    pbDetail = `尚未将官方实战经验同步整合到 ${resolvedPlaybookDir}`;
    pbFix = `node ${quoteArg(path.join(absSkill, 'scripts', 'playbook-merge.mjs'))} --json`;
  } else if (syncMeta.lastSyncedSkillVersion !== currentSkillVersion) {
    pbStatus = 'misconfigured';
    pbAutoFixable = true;
    pbDetail = `本地经验镜像停留在 v${syncMeta.lastSyncedSkillVersion || 'unknown'}，落后于当前 v${currentSkillVersion}`;
    pbFix = `node ${quoteArg(path.join(absSkill, 'scripts', 'playbook-merge.mjs'))} --json`;
  } else if (!mirrorComplete) {
    pbStatus = 'misconfigured';
    pbAutoFixable = true;
    pbDetail = '经验镜像或索引不完整，版本号相同也需要核对';
    pbFix = `node ${quoteArg(path.join(absSkill,'scripts','playbook-merge.mjs'))} --json`;
  } else {
    pbStatus = 'ok';
    pbDetail = `官方经验与个人经验索引已同步至 v${currentSkillVersion}（${resolvedPlaybookDir}）`;
  }
  checks.push({
    id: 'playbookIntegration',
    title: '官方与个人实战经验安全整合',
    status: pbStatus,
    autoFixable: pbAutoFixable,
    detail: pbDetail,
    fix: pbFix,
    evidence: {
      playbookLocalDir: resolvedPlaybookDir,
      lastSyncedSkillVersion: syncMeta?.lastSyncedSkillVersion || null,
      indexExists,
    },
  });

  // 预计算运行时、宿主版本与插件兼容性（供 s1-install 假完成校验与第 7 项共用，复用 paths.mjs 唯一真源）
  const { major: nMaj, minor: nMin } = parseNodeMajorMinor(nodeVersion);
  const nodeOk = nMaj > 22 || (nMaj === 22 && nMin >= 19);
  const dshVersion = detectDshHostVersion({
    platform,
    homeDir,
    env,
    fsMod,
    ...(typeof runCmd === 'function' ? { runCmd } : {}),
  });
  const dsBotRuntime = detectDsBotRuntimeStatus({
    platform,
    homeDir,
    env,
    fsMod,
    ...(typeof isPidAlive === 'function' ? { isPidAlive } : {}),
    ...(typeof getPidStart === 'function' ? { getPidStart } : {}),
    ...(typeof runCmd === 'function' ? { runCmd } : {}),
  });
  const pluginCompatibility = detectPluginCompatibility({
    platform,
    homeDir,
    env,
    fsMod,
    dshVersion,
    ...(typeof runCmd === 'function' ? { runCmd } : {}),
  });

  const rtIssues = [];
  const rtFixes = [];
  if (!nodeOk) {
    rtIssues.push(`Node ${nodeVersion} 低于 22.19`);
    rtFixes.push('请先升级本机 Node.js 至 >= 22.19');
  }
  if (!pluginCompatibility.ok) {
    const blockSummary = pluginCompatibility.blocking.map((b) => `[${b.code}] ${b.msg}`).join('；');
    rtIssues.push(`插件/Profile 兼容阻断 ${pluginCompatibility.blocking.length} 项：${blockSummary}`);
    rtFixes.push(pluginCompatibility.upgradeOrderHint);
  }
  if (dsBotRuntime.status !== 'active_ready') {
    rtIssues.push(`ds-bot 运行态=${dsBotRuntime.status}（${dsBotRuntime.reasons.join('；')}）`);
    rtFixes.push(dsBotRuntime.nextAction);
  }

  let rtStatus = 'ok';
  if (rtIssues.length > 0) {
    rtStatus = dsBotRuntime.status === 'not_installed' && nodeOk && pluginCompatibility.ok ? 'missing' : 'misconfigured';
  }

  // 6. state.json 阶段 s0–s7 真实完成度与「标记完成但实盘/证据缺失」检测
  const { completed, skipped } = normalizeCompletedSteps(state || {});
  const allStages = ['s0-probe', 's1-install', 's2-workbench', 's3-deps', 's4-xpan', 's5-team', 's6-verify', 's7-first-run'];
  const stageMatrix = {};
  for (const st of allStages) {
    stageMatrix[st] = completed.has(st) ? 'completed' : st==='s4-xpan' && skipped.has(st) ? 'skipped' : 'pending';
  }

  const isSha256Hex = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/i.test(v.trim());
  const ic = state?.installedComponents && typeof state.installedComponents === 'object' ? state.installedComponents : {};

  const falseCompletions = [];
  if (completed.has('s1-install')) {
    if (skillStatus !== 'ok') {
      falseCompletions.push({
        step: 's1-install',
        reason: `state.json 标记 s1-install 已完成，但技能目录实盘为 ${skillStatus}（${skillDetail}）`,
        fix: skillFix,
      });
    }
    if (rtStatus !== 'ok') {
      falseCompletions.push({
        step: 's1-install',
        reason: `state.json 标记 s1-install 已完成，但运行时/DSH 兼容/ds-bot 状态异常（${rtIssues.join('；')}）`,
        fix: rtFixes.join(' '),
      });
    }
  }
  if (completed.has('s2-workbench') && wbStatus !== 'ok' && wbDecision.kind !== 'incremental-v2') {
    falseCompletions.push({
      step: 's2-workbench',
      reason: `state.json 标记 s2-workbench 已完成，但实盘核对为 ${wbStatus}（${wbDetail}）`,
      fix: wbFix,
    });
  }
  if (completed.has('s3-deps')) {
    if (polish.status !== 'ok') falseCompletions.push({
      step: 's3-deps', reason: '中文审校入口未核实：' + polish.detail, fix: polish.fix,
    });
    if (skillsStatus === 'missing') {
      falseCompletions.push({
        step: 's3-deps',
        reason: `state.json 标记 s3-deps 已完成，但实盘缺少 A 类依赖技能：${missingClassA.join('、')}`,
        fix: skillsFix,
      });
    }
    if (kbStatus === 'missing' || kbStatus === 'misconfigured') {
      falseCompletions.push({
        step: 's3-deps',
        reason: `state.json 标记 s3-deps 已完成，但知识库实盘为 ${kbStatus}（${kbDetail}）`,
        fix: kbFix,
      });
    }
    if (resolvedWb && wbUserCfg && !String(wbUserCfg.depsRefreshedAt || '').trim()) {
      falseCompletions.push({
        step: 's3-deps',
        reason: 'state.json 标记 s3-deps 已完成，但 user/workbench.json 缺少 depsRefreshedAt',
        fix: '按 references/20-update-prompt.md 核验。',
      });
    }
  }
  if (completed.has('s4-xpan')) {
    const hasS4Evidence = isSha256Hex(ic.s4EvidenceSha256) || Number.isInteger(ic.xpanFoldersCount);
    if (!hasS4Evidence) {
      falseCompletions.push({
        step: 's4-xpan',
        reason: 'state.json 标记 s4-xpan 已完成，但 installedComponents 缺少 s4EvidenceSha256 或 xpanFoldersCount 客观连通证据',
        fix: `请用 state-ctl.mjs verify-and-advance --step s4-xpan --evidence <回执文件> 复验；非会员请运行 state-ctl.mjs skip --step s4-xpan`,
      });
    }
  }
  if (completed.has('s5-team')) {
    const validTeamMode = state?.teamMode === 'core5' || state?.teamMode === 'full11';
    const teamModeZh =
      state?.teamMode === 'core5'
        ? '5 人核心团队'
        : state?.teamMode === 'full11'
          ? '11 人完整团队'
          : state?.teamMode || '空';
    const hasRosterHash = isSha256Hex(ic.botRosterEvidenceSha256);
    if (!validTeamMode || !hasRosterHash) {
      falseCompletions.push({
        step: 's5-team',
        reason: `state.json 标记 s5-team 已完成，但缺少有效客观记录（团队规模=${teamModeZh}，botRosterEvidenceSha256=${hasRosterHash ? '已记录' : '缺失'}）`,
        fix: `请由主 Bot 调 list_bots 保存脱敏回执后运行 state-ctl.mjs verify-and-advance --step s5-team --evidence <回执文件> --roster-tier 5|11（5 人核心团队传 5，11 人完整团队传 11）`,
      });
    }
  }
  if (completed.has('s6-verify')) {
    const hasS6Hash = isSha256Hex(ic.s6VerifySha256);
    const wbReadyForS6 = wbStatus === 'ok' || wbDecision.kind === 'incremental-v2';
    if (!hasS6Hash || !wbReadyForS6) {
      falseCompletions.push({
        step: 's6-verify',
        reason: `state.json 标记 s6-verify 已完成，但缺少验收报告摘要或工作台未就绪（s6VerifySha256=${hasS6Hash ? '已记录' : '缺失'}，工作台=${wbStatus}）`,
        fix: `请按阶段 6 核对 14 项验收清单并运行 state-ctl.mjs verify-and-advance --step s6-verify --evidence <三栏验收报告>`,
      });
    }
  }
  if (completed.has('s7-first-run')) {
    const hasS7Evidence = isSha256Hex(ic.s7FirstRunSha256) || Boolean(String(ic.s7GroupName || '').trim());
    if (!hasS7Evidence) {
      falseCompletions.push({
        step: 's7-first-run',
        reason: 'state.json 标记 s7-first-run 已完成，但 installedComponents 缺少 s7FirstRunSha256 回执摘要或 s7GroupName 首群记录',
        fix: `请完成阶段 7 首次实战建群并运行 state-ctl.mjs verify-and-advance --step s7-first-run --evidence <回执文件>（或 --group-name <项目群名>）`,
      });
    }
  }

  const pendingStages = allStages
    .filter((st) => stageMatrix[st] === 'pending')
    .map((st) => ({ step: st, ...STAGE_GUIDE_MAP[st] }));

  let stageStatus = 'ok';
  let stageDetail = 'state.json 阶段 s0–s7 均已完成/合法跳过，且与实盘产物一致';
  let stageFix = '';
  if (stateCorrupt) {
    stageStatus = 'misconfigured';
    stageDetail = `${resolvedStateFile} 存在但 JSON 损坏，无法读取安装阶段`;
    stageFix = '先定位并保护原目录与状态备份，禁止直接初始化。';
  } else if (!stateExists) {
    stageStatus = 'needsGuide';
    stageDetail = '未检测到 ~/.dsbot-hive/state.json（可能为早期手动安装或尚未完成初始化）';
    stageFix = '运行 node scripts/update.mjs flow --json，先排除已有产物才可经授权初始化。';
  } else if (falseCompletions.length > 0) {
    stageStatus = 'misconfigured';
    stageDetail = `发现 ${falseCompletions.length} 处「state.json 标记完成但实际产物或客观证据缺失」：${falseCompletions.map((x) => x.step).join('、')}`;
    stageFix = falseCompletions.map((x) => `[${x.step}] ${x.fix}`).join('；');
  } else if (pendingStages.length > 0) {
    stageStatus = 'needsGuide';
    stageDetail = `安装阶段尚未全部完成，剩余 ${pendingStages.length} 步待补引导：${pendingStages.map((p) => `${p.step}（${p.title}）`).join('、')}`;
    stageFix = `按未完成阶段逐项引导补齐：${pendingStages.map((p) => `${p.step} → 读 ${p.doc}`).join('；')}`;
  }
  checks.push({
    id: 'stateStages',
    title: '安装状态机 s0–s7 与实盘一致性',
    status: stageStatus,
    autoFixable: false,
    detail: stageDetail,
    fix: stageFix,
    evidence: {
      stateFile: resolvedStateFile,
      stateExists,
      stateCorrupt,
      installedSkillVersion: installedSkillVersion || null,
      legacySteps,
      stageMatrix,
      falseCompletions,
      pendingStages,
    },
  });

  // 7. 运行时、宿主版本与插件兼容性（沿用上方唯一真源计算结果）
  checks.push({
    id: 'runtimeAndCompat',
    title: '运行时、DSH 宿主与插件兼容性',
    status: rtStatus,
    autoFixable: false,
    detail:
      rtIssues.length > 0
        ? rtIssues.join('；')
        : `Node ${nodeVersion}、DSH ${dshVersion || 'unknown'}、ds-bot ${dsBotRuntime.installedVersion || 'active'} 运行态与插件兼容性全部正常`,
    fix: rtFixes.join(' '),
    evidence: {
      nodeVersion,
      nodeOk,
      dshVersion: dshVersion || null,
      dsBotStatus: dsBotRuntime.status,
      dsBotVersion: dsBotRuntime.installedVersion || null,
      authStatus: dsBotRuntime.authStatus || 'unverified',
      requestedProfile: pluginCompatibility.requestedProfile || null,
      activeProfile: pluginCompatibility.activeProfile || null,
      pluginCompatOk: pluginCompatibility.ok,
      pluginCompatBlocking: pluginCompatibility.blocking,
      pluginCompatWarnings: pluginCompatibility.warnings || [],
    },
  });

  // 7.5 视频组件库 46+157 资产（兼容历史 42 目录）与 director-cut-studio 双端哈希只读同步核对
  checks.push(
    checkVideoFlywheelAssetSync({
      skillDir: absSkill,
      homeDir,
      fsMod,
    })
  );

  // 8. 需主 Bot 用工具复核与引导的项目（脚本无法调用 DS Bot 内部工具，只列判据与动作）
  const roster = readJsonQuiet(path.join(absSkill, 'templates', 'bot-roster.json'), fsMod);
  const rosterSections = Array.isArray(roster?.sections) ? roster.sections : [];
  const sectionOrderText = rosterSections.map((s) => `${s.name}（${(s.botIds || []).length}）`).join(' → ');
  const teamMode =
    state?.teamMode === 'core5'
      ? '5 人核心团队'
      : state?.teamMode === 'full11'
        ? '11 人完整团队'
        : '未登记（5 人核心团队或 11 人完整团队）';
  const mainBotItems = [
    {
      item: 'Bot 阵型完整性（list_bots 对照 bot-roster.json）',
      tool: 'list_bots',
      criteria: `核对现有 Bot 是否齐备（当前登记规模：${teamMode}；5 人核心团队至少 5 位，11 人完整团队至少 11 位），绝不删除或覆盖用户自建 Bot`,
      action: '缺的角色逐一征求同意后按 references/14-team-bootstrap-execution.md 增量补建',
    },
    {
      item: '角色 Bot 分组与侧栏顺序对齐（1→2→3）',
      tool: 'list_bots + update_bot',
      criteria: `主助理不分组；角色 Bot 按 ${sectionOrderText || '1️⃣人知识库 → 2️⃣研发小组 → 3️⃣内容小组'} 归组（5 人核心团队仅建第 1、2 组：1️⃣人知识库 与 2️⃣研发小组，不建空的第 3 组 3️⃣内容小组）`,
      action: '按 references/20-update-prompt.md 第 4 步仅调 update_bot(bot=..., section=...) 对齐，不改名/不改指令；顺序不对提示用户在侧栏用「上移分组/下移分组」调整',
    },
    {
      item: 'Bot 权限档位人工复核',
      tool: '用户界面确认',
      criteria: '确认所有角色 Bot 均已设为「完全权限」（路径：设置 → Team（团队） → Bots → 具体 Bot，或 Bot 页右上角「详情」抽屉）',
      action: '严禁 Bot 代点；有漏设时列出具体 Bot 名单请用户手动勾选',
    },
    {
      item: '定时任务巡检与临时任务清理',
      tool: 'schedule_list',
      criteria: '确认无安装期残留的「进度汇报」类临时定时任务，并检查模板 C（周日 20:00 经验扫描）及内容模板 A/B（如启用内容平台）是否完整',
      action: '按 references/22-scheduled-task-templates.md 补建缺失项（target="this_session" + 两行 DTSTART/RRULE）',
    },
    {
      item: '需用户配合的补引导项（模型 / 手机远程 / 扫码登录取 ID / 发布检测）',
      tool: '主 Bot 分步引导',
      criteria: '仅补缺失项，绝不重做已配好且正常的部分',
      action: '缺什么引什么：手机远程读 04d；平台配置按 README.md#hive-start 首屏原句核验；未配模型引 设置 → Models',
    },
  ];
  checks.push({
    id: 'mainBotVerification',
    title: '需主 Bot 用工具核对与分步补引导项',
    status: 'needsMainBot',
    autoFixable: false,
    detail: `共 ${mainBotItems.length} 项须由主 Bot 调 list_bots / schedule_list 实查或向用户确认（含 Bot 齐备度、1→2→3 分组顺序、权限与定时任务）`,
    fix: '请按 references/20-update-prompt.md 逐项复核：经授权按项补齐，只有统一入口复验通过才能报完成。',
    evidence: {
      teamMode,
      expectedSections: rosterSections.map((s) => ({ name: s.name, tiers: s.tiers, count: (s.botIds || []).length })),
      items: mainBotItems,
    },
  });

  const summary = {
    ok: 0,
    missing: 0,
    misconfigured: 0,
    needsGuide: 0,
    needsMainBot: 0,
    autoFixableCount: 0,
    guideCount: 0,
  };
  for (const c of checks) {
    if (Object.prototype.hasOwnProperty.call(summary, c.status)) summary[c.status] += 1;
    if (c.autoFixable && (c.status === 'missing' || c.status === 'misconfigured')) summary.autoFixableCount += 1;
    if (c.status === 'needsGuide' || c.status === 'needsMainBot') summary.guideCount += 1;
  }

  const lines = [
    `=== 老版本 / 升级后补装与补引导体检（只读，当前技能 v${currentSkillVersion}）===`,
    `识别结果：${isLegacyInstall ? '老版本升级用户' : isExistingInstall ? '已有安装用户' : '全新或未登记状态'}（state.json 版本=${installedSkillVersion || '未记录'}，工作台=${resolvedWb || '未检测到'}）`,
    `总览：正常 ${summary.ok} / 缺失 ${summary.missing} / 配置异常 ${summary.misconfigured} / 需补引导 ${summary.needsGuide} / 需主 Bot 工具复核 ${summary.needsMainBot}`,
    '',
  ];
  const LABEL = {
    ok: '已就绪',
    missing: '缺失',
    misconfigured: '异常/错装',
    needsGuide: '需补引导',
    needsMainBot: '需主 Bot 复核',
  };
  for (const c of checks) {
    lines.push(`- [${LABEL[c.status] || c.status}] ${c.title}：${c.detail}`);
    if (c.fix && c.status !== 'ok') lines.push(`  → 修复/引导：${c.fix}`);
  }
  if (optionalRestrictedSkills.length > 0) {
    lines.push('');
    lines.push(`可选受限 Skill（未装不算缺失；${NOT_BUNDLED_NOTICE}）：`);
    for (const opt of optionalRestrictedSkills) {
      const tag = opt.status === 'installed'
        ? `受限已装（${opt.installedSkills.length}/${opt.totalListedSkills}）`
        : '可授权安装（未装，可选）';
      lines.push(`- [可选] ${opt.sourceId}（${opt.license}）：${tag}｜主用 Bot：${opt.recommendedBots.join('、') || '按需'}`);
      if (opt.status !== 'installed') {
        lines.push(`  → 用户明确同意许可后可运行：${opt.authorizedCommand}`);
      }
    }
  }

  // Optional capability. Missing speech tools never block the base upgrade.
  const localTranscription = probeOptionalTranscription();
  lines.push('本地视频转写（可选） ' + localTranscription.guidance);
  // Optional capability. Portrait matting probe is strictly read-only and never blocks the base upgrade.
  let portraitMatting;
  try {
    portraitMatting = probePortraitMatting({
      home: path.join(homeDir, '.dsbot-hive', 'portrait-matting'),
      modelsLockPath: path.join(absSkill, 'assets', 'portrait-matting', 'models.lock.json'),
      fsMod,
    });
  } catch {
    portraitMatting = {
      ok: true,
      optional: true,
      readOnly: true,
      status: 'not_installed',
      guidance: '可选：商业合规人像抠像（绿幕零下载 / 实景按需授权），详见分册 40。',
    };
  }
  const pmStatusZh = formatPortraitMattingStatusZh(portraitMatting.status);
  lines.push('人像抠像（可选·' + pmStatusZh + '） ' + portraitMatting.guidance);
  let doubaoSecondOpinion;
  try {
    if (missingSkillFiles.some(x => ['scripts/doubao-preference.mjs','scripts/lib/local-cli-paths.mjs'].includes(x))) throw Error();
    doubaoSecondOpinion = createRequire(import.meta.url)('./doubao-preference.mjs')
      .secondOpinion({env, home:homeDir, stateFile:resolvedStateFile});
  } catch {
    doubaoSecondOpinion = { optional:true, installed:null, enabled:false, preference:'unset',
      guidance:'可选：参考片拆解后的豆包 CLI 第二意见，开启方式见分册33。请先修复偏好脚本。' };
  }
  const installedLabel = doubaoSecondOpinion.installed === null ? '未检测' : doubaoSecondOpinion.installed ? '已装' : '未装';
  lines.push('豆包 CLI（' + installedLabel + '） ' + doubaoSecondOpinion.guidance);
  return {
    doubaoSecondOpinion,
    localTranscription,
    portraitMatting,
    ok: versionCmp===0 && !!wbHealth?.reachable && wbHealth.version===wbInstalled?.workbenchVersion && summary.guideCount===0 && summary.missing===0 && summary.misconfigured===0,
    versionMatches:versionCmp===0,completed:false,
    readOnly: true,
    auditKind: 'upgrade-audit',
    isExistingInstall,
    isLegacyInstall,
    installedSkillVersion: installedSkillVersion || null,
    currentSkillVersion,
    summary,
    checks,
    optionalRestrictedSkills,
    lines,
  };
}

function parseCliArgs(argv) {
  const opts = {
    skillDir: SKILL_ROOT,
    target: '',
    stateFile: '',
    vaultDir: '',
    privateVaultDir: '',
    playbookLocalDir: '',
    probeHealth: false,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--skill-dir') opts.skillDir = argv[++i] || opts.skillDir;
    else if (a === '--target') (opts.targets??=[]).push(argv[++i] || '');
    else if (a === '--state-file') opts.stateFile = argv[++i] || '';
    else if (a === '--vault') opts.vaultDir = argv[++i] || '';
    else if (a === '--private-vault') opts.privateVaultDir = argv[++i] || '';
    else if (a === '--playbook-dir') opts.playbookLocalDir = argv[++i] || '';
    else if (a === '--probe-health') opts.probeHealth = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
}

const HELP_TEXT = [
  '用法：',
  '  node scripts/upgrade-audit.mjs [--json] [--skill-dir <技能目录>] [--target <工作台目录>]',
  '       [--state-file <state.json 路径>] [--vault <知识库目录>] [--private-vault <私密库目录>] [--probe-health]',
  '',
  '说明：',
  '  - 100% 只读体检，绝不修改任何文件或重启服务；',
  '  - 逐项核对技能完整性、A 类技能与排除项、工作台代数、知识库骨架与绑定、官方/个人经验整合、s0–s7 真实落盘与运行态兼容性；',
  '  - 输出每项 status（ok|missing|misconfigured|needsGuide|needsMainBot）与修复命令/主 Bot 复核清单。',
].join('\n');

const isDirectCli = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
})();

if (isDirectCli) {
  (async () => {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(HELP_TEXT);
      process.exit(0);
    }
    const state=readJsonQuiet(opts.stateFile||process.env.DSBOT_HIVE_STATE_FILE||path.join(getHomeDir(),'.dsbot-hive','state.json'),fs);
    const dirs=discoverTargets({state,targets:opts.targets||[opts.target].filter(Boolean),homeDir:getHomeDir()});
    const reports=[];
    for(const target of dirs.length?dirs:['']){
      try {reports.push(await runUpgradeAudit({...opts,target,probeHealth:true}));}
      catch(err){reports.push({ok:false,lines:[err.message],target});}
    }
    const res={...reports[0],ok:false,completed:false,reports,lines:reports.flatMap(r=>r.lines)};
    process.exitCode=1;
    if (opts.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(res.lines.join('\n'));
    }
  })().catch((err) => {
    console.log(JSON.stringify({ok:false,error:err.message}));
    process.exitCode=2;
  });
}
