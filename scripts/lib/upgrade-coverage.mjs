import { verifyRouter } from './bundled-router.mjs';
import { verifyVisual } from './bundled-visual.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { NAME, verifyPolish } from './bundled-polish.mjs';
import { loadManifest } from '../upgrade-workbench.mjs';

const YTDLP_NAME = 'yt-dlp-watch';
const YTDLP_SHA = '19df4fe3fb9eb298fa369d7595537f3b8445e9399af47d453d1fbad897ac9a8e';
export function verifyYtDlpWatch(root) {
  const dir = path.join(root, 'templates', YTDLP_NAME);
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'SKILL.lock'), 'utf8')).bundledSkills?.[YTDLP_NAME];
  const statOf = p => fs.lstatSync(p, { throwIfNoEntry: false });
  if (lock?.sha256 !== YTDLP_SHA || lock.files !== 2 || !statOf(dir)?.isDirectory() ||
      !statOf(path.dirname(dir))?.isDirectory()) throw Error('随包 yt-dlp-watch 或锁表不完整');
  const files = [];
  function walk(base, prefix) {
    for (const name of fs.readdirSync(base)) {
      const file = path.join(base, name);
      const info = fs.lstatSync(file);
      if (info.isDirectory()) walk(file, prefix + name + '/');
      else if (info.isFile()) files.push(prefix + name);
      else throw Error('随包 yt-dlp-watch 含非常规文件');
    }
  }
  walk(dir, '');
  if (files.length !== 2) throw Error('随包 yt-dlp-watch 指纹不匹配');
  const lines = files.sort().map(rel => sha(fs.readFileSync(path.join(dir, rel))) + '  ' + rel + '\n');
  if (sha(lines.join('')) !== YTDLP_SHA) throw Error('随包 yt-dlp-watch 指纹不匹配');
  return { dir: fs.realpathSync(dir), sha256: YTDLP_SHA, files };
}

export const sha = data => createHash('sha256').update(data).digest('hex');
export const canonical = data => JSON.stringify(data, (_, v) =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])) : v);
export const digest = data => sha(canonical(data));
export const read = file => JSON.parse(fs.readFileSync(file,'utf8'));
export const inventoryPath = 'scripts/upgrade-inventory.json';
export const checks = ['localBaseline','skillIntegrity','classASkills','zhDraftPolish','skillOrchestrator','workbench','knowledgeBase','playbookIntegration','stateStages','runtimeAndCompat','mainBotVerification','videoFlywheelSync'];
export function ensure(condition, message) { if (!condition) throw new Error(message); }
export function regular(root, rel) {
  ensure(typeof rel === 'string' && !/[\\:\0]/.test(rel), '非法文件名');
  let file = root;
  for (const part of rel.split('/')) {
    ensure(part && !/[. ]$/.test(part) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part), '路径不安全：'+rel);
    file = path.join(file,part);
    const stat = fs.lstatSync(file,{throwIfNoEntry:false});
    ensure(!stat?.isSymbolicLink(), '不跟随链接：'+rel);
  }
  const st = fs.lstatSync(file,{throwIfNoEntry:false});
  ensure(!st || st.isFile(), '应为普通文件：'+rel);
  return file;
}
export function hashAt(root,rel) {
  const f = regular(root,rel);
  return fs.lstatSync(f,{throwIfNoEntry:false}) ? sha(fs.readFileSync(f)) : null;
}
export function core(root, source = true) {
  const file = regular(root,'core-manifest.json');
  if (!source && !fs.existsSync(file)) return null;
  const manifest = loadManifest(root);
  const raw = read(file);
  ensure(manifest.files.length && (raw.fileCount === undefined || raw.fileCount === manifest.files.length), '清单数量异常');
  const seen = new Set();
  for (const {path:rel,sha256} of manifest.files) {
    ensure(/^(?:src\/(?!(?:private|routes|modules)\/)|public\/(?!pages\/)|test\/|rules\/|bin\/wb\.mjs$)/.test(rel), '非通用层：'+rel);
    const key = rel.normalize('NFC').toLowerCase();
    ensure(!seen.has(key),'重复路径：'+rel);
    seen.add(key);
    const actual = hashAt(root,rel);
    if (source) ensure(actual === sha256,'发布文件缺损：'+rel);
  }
  return manifest;
}
export function catalog(root) {
  const versions = read(path.join(root,'versions.manifest.json'));
  const lock = read(path.join(root,'SKILL.lock'));
  const roster = read(path.join(root,'templates/bot-roster.json'));
  // 随包技能需要内容指纹与独立体检，不能套用第三方的安装回执。
  ensure(Object.keys(lock.bundledSkills || {}).length===4 && Object.hasOwn(lock.bundledSkills,NAME) && Object.hasOwn(lock.bundledSkills,'yt-dlp-watch') && Object.hasOwn(lock.bundledSkills,'visual-inspiration'),
    '随包技能未登记或缺失');
  verifyPolish(root); verifyRouter(root); verifyYtDlpWatch(root); verifyVisual(root);
  const rows = [];
  function add(id, method, optional=false, action='按分册核实并补齐后再检查') {
    rows.push({id,method,optional,action});
  }
  for(const id of checks) add('audit/'+id,id);
  for(const [id,c] of Object.entries(versions.components)) add('runtime/'+id,'external',id==='obsidianCli'||!!c.optional,'查本机版本和可用性');
  for(const [id,c] of Object.entries(versions.opsTooling)) {
    for(const file of [c.script,...(c.dependencies||[])]) ensure(hashAt(root,file),'缺少工具：'+file);
    add('tool/'+id,'external',!!c.optional,'按需单独授权');
  }
  for(const id of Object.keys(versions.templateVersions)) add('template/'+id,'package');
  for(const src of lock.sources) for(const s of src.skills)
    add('skill/'+src.id+'/'+s.name,'skill',s.group!=='core-required' || s.excluded===true || s.autoInstall===false,'按许可单独确认安装');
  for(const tier of roster.tiers) for(const b of tier.bots) add('role/'+b.id,'role',tier.id!=='core','主助手逐个核对已有角色，禁止重复创建');
  ensure(new Set(rows.map(r=>r.id)).size===rows.length,'重复能力');
  return rows;
}
export function coverageKeys(files, rows) {
  const groups = {};
  for(const f of files) {
    if(f===inventoryPath || f.startsWith('templates/workbench-shell/')) continue;
    const group = f.split('/').slice(0,f.startsWith('templates/')?2:1).join('/');
    (groups[group]??=[]).push(f);
  }
  return {...Object.fromEntries(Object.entries(groups).map(([key,v])=>[key,digest(v.sort())])),abilities:digest(rows)};
}
// 独立摘要随投影入口携带。仅对该行本身去重，避免自引用。
const seal=/^\/\/ hive-inventory:([a-f0-9]{64})\n/m;
function fingerprint(root,f) {
  if(f==='scripts/update.mjs') return sha(fs.readFileSync(regular(root,f),'utf8').replace(seal,''));
  if(f==='templates/workbench-shell/core-manifest.json'){
    const {generatedAt,...rest}=read(regular(root,f));
    return digest(rest);
  }
  return hashAt(root,f);
}
export function generateInventory(root, pins) {
  const rows=catalog(root);
  const files=fs.readdirSync(root,{recursive:true}).map(s=>s.split(path.sep).join('/'))
    .filter(f=>f!==inventoryPath && !fs.lstatSync(path.join(root,f)).isDirectory()).sort();
  const keys=coverageKeys(files,rows);
  const changed=[...new Set([...Object.keys(keys),...Object.keys(pins)])].filter(k=>keys[k]!==pins[k]);
  ensure(!changed.length,'新增或变动能力未审核：'+changed.join(','));
  const wb=core(path.join(root,'templates/workbench-shell'));
  const wbFiles=new Set(wb.files.map(f=>f.path));
  for(const f of files.filter(f=>f.startsWith('templates/workbench-shell/'))) {
    const rel=f.slice('templates/workbench-shell/'.length);
    ensure(wbFiles.has(rel)||['scripts/build-manifest.mjs','scripts/build-demo.mjs','package.json','README.md','core-manifest.json','bin/wb.mjs','.workbench/modules/example-module.json'].includes(rel)||/^(src\/(routes|modules)|public\/pages)\//.test(rel),'工作台未覆盖：'+rel);
  }
  const inventory={schema:1,rows,files:Object.fromEntries(files.map(f=>[f,fingerprint(root,f)]))};
  return writeInventory(root,inventory);
}
function writeInventory(root,inventory) {
  const entry=regular(root,'scripts/update.mjs');
  const source=fs.readFileSync(entry,'utf8').replace(seal,'');
  const pos=source.startsWith('#!')?source.indexOf('\n')+1:0;
  fs.writeFileSync(entry,source.slice(0,pos)+'// hive-inventory:'+digest(inventory)+'\n'+source.slice(pos));
  fs.writeFileSync(path.join(root,inventoryPath),JSON.stringify(inventory,null,2)+'\n');
  return inventory;
}
// 公开本体生成后才知道索引指向的提交。只更新这一个文件的摘要，绝不重新收录工作树。
export function prepareIndexUpdate(root) {
  const inv=verifyInventory(root);
  const index='docs/plugin-index/index.json';
  ensure(inv.files[index] && hashAt(root,index),'发行清单缺少插件索引');
  return () => {
    const hash=hashAt(root,index);
    ensure(hash,'未生成插件索引');
    if(hash!==inv.files[index]) {
      inv.files[index]=hash;
      writeInventory(root,inv);
    }
    return verifyInventory(root);
  };
}
export function verifyInventory(root) {
  const inv=read(regular(root,inventoryPath));
  ensure(fs.readFileSync(regular(root,'scripts/update.mjs'),'utf8').match(seal)?.[1]===digest(inv),'发行清单与入口摘要不符');
  ensure(inv.schema===1 && digest(inv.rows)===digest(catalog(root)),'能力目录与发行清单不符');
  for(const key of ['SKILL.md','SKILL.lock','versions.manifest.json','scripts/update.mjs','templates/workbench-shell/core-manifest.json'])
    ensure(inv.files[key],'发行清单缺少 '+key);
  const bundled=read(path.join(root,'package.json')).files;
  for(const [file,sum] of Object.entries(inv.files)) {
    const repoOnly=file==='.gitattributes'||file.startsWith('docs/plugin-index/');
    if(repoOnly && Array.isArray(bundled) && !fs.existsSync(regular(root,file))) continue;
    ensure(sum && fingerprint(root,file)===sum,'发行文件缺失或变化：'+file);
  }
  return inv;
}
