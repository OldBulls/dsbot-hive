#!/usr/bin/env node
/**
 * skill-orchestrator / skill-audit.mjs
 * 零依赖本机 Skill 全量体检与新技能上线硬门禁脚本。
 *
 * 每次新增或更新 Skill 后必须运行：
 *   node <技能目录>/templates/skill-orchestrator/scripts/skill-audit.mjs
 *
 * 4 道硬门禁（任一失败则退出码 1，杜绝漏挂载、漏编排、漏软链、调用链错乱）：
 *   1. frontmatterCheck : ~/.agents/skills/<name>/SKILL.md 存在且含 name + description
 *   2. cliSymlinkCheck  : 已存在的本机 CLI（claude / codex / dsh / opencode）均正确软链指向源目录
 *   3. orchestrationMap : 每个已装 Skill 均已编排进 DEFAULT_CHAINS + SKILL.md，或显式登记为独立/元技能
 *   4. routerSmokeTest  : 对核心编排链实跑 skill-router.mjs，验证 A 档命中与预期调用顺序
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ORCH_ROOT = path.resolve(__dirname, '..');
const ROUTER_PATH = path.join(ORCH_ROOT, 'scripts', 'skill-router.mjs');
const ORCH_MD_PATH = path.join(ORCH_ROOT, 'SKILL.md');
const HOME = os.homedir();
import {roots,routerStatus} from '../../../scripts/lib/bundled-router.mjs'
const SKILLS_ROOT=roots(HOME)[0].skillsDir
const BASE=path.resolve(ORCH_ROOT,'../..')

// 显式豁免进业务组合链的元技能 / 独立工具 / 非技能目录（新装业务技能禁止随意往里加）
const NON_CHAIN_SKILLS = new Set([
  'skill-orchestrator', // 路由器自身
  'dsbot-hive',  // 底座安装/升级元向导，独立触发
  'synced',             // 内部同步状态目录（非 Skill）
]);

const CLI_TARGETS=roots(HOME).slice(1)
// 每条核心链的代表性实测语料（验证 A 档命中 + 关键首步 Skill 召回）
const SMOKE_CASES = [
  {
    name: '网页工作台美化',
    prompt: '帮我重新设计一个数据看板工作台界面，现在太丑了',
    expectChain: '网页 / 工作台 / H5 布局与视觉美化',
    expectSkills: ['finesse-brief', 'finesse-ui'],
    later: {'finesse-ui':'界面结构已定，进行视觉设计'},
  },
  {
    name: '外部视频链接提取与入库',
    prompt: '帮我提取这个B站链接的字幕整理进知识库',
    expectChain: '外部视频链接提取 / 字幕音频抽取 / 竞品视频拉片',
    expectSkills: ['yt-dlp-watch', 'watch'],
  },
  {
    name: '自媒体链接取音频与本地转写',
    prompt: '抖音分享链接提取音频，用 large-v3 做本地转写',
    expectChain: '外部视频链接提取 / 字幕音频抽取 / 竞品视频拉片',
    expectSkills: ['dsbot-hive', 'yt-dlp-watch'],
  },
  {
    name: '口播视频导演卡词链',
    prompt: '帮我像小Lin说那样剪一条真人口播视频，出剪辑计划和分镜',
    expectChain: '真人口播 / 有旁白讲解与产品演示',
    expectSkills: ['kelip-edit'],
  },
  {
    name: '视频导演编排与关键帧门禁',
    prompt: '把这条参考片拆解后做一个导演板，先看真实关键帧，审一下组件选型和视频模板',
    expectChain: '视频导演编排 / 参考片拆解复刻',
    expectSkills: ['director-cut-studio'],
  },
  {
    name: 'Obsidian 知识库与网页剪藏',
    prompt: '把这个网页剪藏转成 Obsidian 笔记加双链',
    expectChain: 'Obsidian 知识库与网页剪藏',
    expectSkills: ['defuddle', 'knap'],
  },
  {
    name: '软件逆向分析',
    prompt: '帮我逆向分析这个 Electron 客户端的安装包',
    expectChain: '软件逆向 / 安装包与二进制分析',
    expectSkills: ['reverse-engineer-anything'],
  },
];

function parseFrontmatter(content) {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
    if (kv) meta[kv[1].trim()] = kv[2].trim().replace(/^["']|["']$/g, '');
  }
  return meta;
}

function listInstalledSkillDirs() {
  if (!fs.existsSync(SKILLS_ROOT)) return [];
  return fs
    .readdirSync(SKILLS_ROOT, { withFileTypes: true })
    .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();
}

function extractRouterChainSkills(routerSrc) {
  const inChains = new Set();
  const re = /skills\s*:\s*\[([^\]]+)\]/g;
  let m;
  while ((m = re.exec(routerSrc)) !== null) {
    const strRe = /['"]([^'"]+)['"]/g;
    let sm;
    while ((sm = strRe.exec(m[1])) !== null) {
      inChains.add(sm[1]);
    }
  }
  return inChains;
}

function routerJson(...args){
  return JSON.parse(execFileSync(process.execPath,[ROUTER_PATH,...args],{
    encoding:'utf8',timeout:10000,stdio:['ignore','pipe','pipe']
  }))
}

function auditRoute(tc){
  const steps=[]
  let chainMatched=false
  for(const [i,name] of tc.expectSkills.entries()){
    const step={name,selected:false,loaded:false}
    steps.push(step)
    try{
      const prompt=i===0?tc.prompt:tc.later?.[name]||'调用 '+name
      const result=routerJson('--json',prompt)
      const {tier,recommended,matched_chains,missing,issues}=result
      if(![recommended,matched_chains,missing,issues].every(Array.isArray))throw Error()
      if(!i)chainMatched=tier==='A'&&matched_chains.some(c=>c.label.startsWith(tc.expectChain)&&c.skills.includes(name))
      const reason=issues.find(x=>x.name===name)?.reason
      if(recommended.some(x=>tc.expectSkills.slice(i+1).includes(x.name))){
        step.reason='提前推荐后续技能'
      }else if(missing.includes(name)||reason){
        step.reason=reason||'当前步骤缺项'
      }else if(tier!=='A'||recommended.length!==1||recommended[0].name!==name||!recommended[0].loadId){
        step.reason='未单独推荐当步技能'
      }else if(i===0&&!chainMatched){
        step.reason='首步路由不符'
      }else{
        const selected=recommended[0]
        step.selected=true
        const item=routerJson('--load',selected.loadId)
        step.loaded=item.name===name&&item.loadId===selected.loadId&&item.path===selected.path&&
          item.scope===selected.scope&&['global','hive','bundled'].includes(item.scope)&&
          typeof item.body==='string'&&item.body.trim().length>0
        if(!step.loaded)step.reason='加载身份或正文不符'
      }
    }catch{
      step.reason=step.selected?'选中后加载失败':'路由查询失败'
    }
  }
  const missingExpectedSkills=steps.filter(s=>!s.loaded).map(s=>s.name)
  return {name:tc.name,ok:chainMatched&&!missingExpectedSkills.length,chainMatched,missingExpectedSkills,steps}
}

function main() {
  if(process.argv.includes('--fix-links'))throw Error('只读审计，不自动建链')

  const dirs = listInstalledSkillDirs();
  const routerSrc = fs.readFileSync(ROUTER_PATH, 'utf8');
  const refs=path.join(ORCH_ROOT,'references')
  const orchMd = [ORCH_MD_PATH,...fs.readdirSync(refs).filter(n=>n.endsWith('.md')).map(n=>path.join(refs,n))].map(f=>fs.readFileSync(f,'utf8')).join('\n')
  const chainSkills = extractRouterChainSkills(routerSrc);

  // Gate 1: Frontmatter check
  const missingSkillMd = [];
  const invalidFrontmatter = [];
  const realSkills = [];
  for (const name of dirs) {
    if (name === 'synced') continue;
    const mdPath = path.join(SKILLS_ROOT, name, 'SKILL.md');
    if (!fs.existsSync(mdPath)) {
      missingSkillMd.push(name);
      continue;
    }
    const meta = parseFrontmatter(fs.readFileSync(mdPath, 'utf8'));
    if (!meta || !meta.name || !meta.description) {
      invalidFrontmatter.push(name);
      continue;
    }
    realSkills.push(name);
  }
  const gate1Ok = missingSkillMd.length === 0 && invalidFrontmatter.length === 0;

  // Gate 2: CLI symlink parity
  const missingLinks = [];
  const brokenLinks = [];
  const fixedLinks = [];
  const activeClis = [];
  for (const t of CLI_TARGETS) {
    if (!fs.existsSync(t.rootDir)) continue;
    activeClis.push(t.cli);

    for (const sk of realSkills) {
      const linkPath = path.join(t.skillsDir, sk);
      const expectedTarget = path.resolve(SKILLS_ROOT, sk);
      const expectedReal = fs.existsSync(expectedTarget) ? fs.realpathSync(expectedTarget) : expectedTarget;
      try {
        const lstat = fs.lstatSync(linkPath);
        if (!lstat.isSymbolicLink()) brokenLinks.push({cli:t.cli,skill:sk,expected:expectedTarget});
        else {
          const actual = path.resolve(path.dirname(linkPath), fs.readlinkSync(linkPath));
          if (!fs.existsSync(actual)) {
            brokenLinks.push({ cli: t.cli, skill: sk, actual, expected: expectedTarget });
          } else {
            const actualReal = fs.realpathSync(actual);
            if (actualReal !== expectedReal) {
              brokenLinks.push({ cli: t.cli, skill: sk, actual: actualReal, expected: expectedReal });
            }
          }
        }
      } catch {
        missingLinks.push({ cli:t.cli,skill:sk });
      }
    }
  }
  const gate2Ok = missingLinks.length === 0 && brokenLinks.length === 0;

  // Gate 3: Orchestration coverage
  const orphanSkills = [];
  const missingFromOrchMd = [];
  for (const sk of realSkills) {
    if (NON_CHAIN_SKILLS.has(sk)) continue;
    if (!chainSkills.has(sk)) {
      orphanSkills.push(sk);
    }
    if (!orchMd.includes(`\`${sk}\``)) {
      missingFromOrchMd.push(sk);
    }
  }
  const gate3Ok = orphanSkills.length === 0 && missingFromOrchMd.length === 0;

  // Gate 4: Router smoke tests
  const smokeResults = SMOKE_CASES.map(tc=>auditRoute(tc));
  const gate4Ok = smokeResults.every((r) => r.ok);

  const report = {
    ok: gate1Ok && gate2Ok && gate3Ok && gate4Ok,
    evidence:routerStatus(BASE,HOME),
    skillsRoot: SKILLS_ROOT,
    totalSkills: realSkills.length,
    activeClis,
    gates: {
      frontmatterCheck: { ok: gate1Ok, missingSkillMd, invalidFrontmatter },
      cliSymlinkCheck: { ok: gate2Ok, missingLinks, brokenLinks, ...(fixedLinks.length ? { fixedLinks } : {}) },
      orchestrationMap: {
        ok: gate3Ok,
        nonChainWhitelist: [...NON_CHAIN_SKILLS],
        orphanSkills,
        missingFromOrchMd,
      },
      routerSmokeTest: { ok: gate4Ok, results: smokeResults },
    },
  };

  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}

main();
