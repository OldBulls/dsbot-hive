// 工作台测试执行前先校验渲染链，防止旧母版忽略配置后自行拉起桌面浏览器。
import fs from 'node:fs';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';

const adapter='src/adapters/media/headless-chrome.mjs';
const coverTest='test/m115-w369-cover-cli.test.mjs';
const pins = Object.freeze({
  "bin/wb.mjs": "4e303bcdc29fa077b156062024500863aced4890e3af96c56156c9fedd8c68e3",
  "src/adapters/media/headless-chrome.mjs": "3c0cd562d97af7afdb8d54d0735706ed7ef938a46b00b901bce6070eb9344217",
  "src/lib/cover-engine.mjs": "c1e0b00dc1c1b951d6619fa19b0a90f7c726dabe545c598a570f67a4f1dfb38b",
  "test/m115-w369-cover-cli.test.mjs": "09dca7a77b885ba7527d0ca2cda2daf628c5fa82e615c30f9e5fb13170e606ef"
});

export function checkRenderChain(root, required=false) {
  if (!required && ![adapter,coverTest,'src/lib/cover-engine.mjs'].some(rel=>
    fs.lstatSync(path.join(root,rel),{throwIfNoEntry:false}))) return;
  if (!pins[adapter] || !pins[coverTest]) throw Error('独立渲染母版尚未锁定，禁止执行旧版自测或发行。');
  for (const [rel,expected] of Object.entries(pins)) {
    let file=root;
    for (const segment of rel.split('/')) {
      file=path.join(file,segment);
      const st=fs.lstatSync(file,{throwIfNoEntry:false});
      if (!st || st.isSymbolicLink()) throw Error('独立渲染链缺失或为链接：'+rel);
    }
    if (!fs.statSync(file).isFile() || createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==expected)
      throw Error('独立渲染链与发行清单不符：'+rel);
  }
}

const bundledRoot = path.resolve(import.meta.dirname, '../../templates/workbench-shell');
const load = createRequire(import.meta.url);

export function shellPath(env=process.env, root=bundledRoot) {
  const file=env.WB_CHROME_PATH?.trim();
  const name=process.platform==='win32'?'chrome-headless-shell.exe':'chrome-headless-shell';
  if (!file || !path.isAbsolute(file) || path.basename(file)!==name ||
      !fs.lstatSync(file,{throwIfNoEntry:false})?.isFile())
    throw Error('请通过 WB_CHROME_PATH 明确指定可信独立无头程序的绝对路径。');
  const real=fs.realpathSync(file);
  if (path.basename(real)!==name || /\.app[\\/]/i.test(real) ||
      (process.platform==='win32' && !/^[a-z]:[\\/]/i.test(real)))
    throw Error('请使用本地独立无头程序。');
  // 先锁定四件套，再加载仅依赖内置模块的体检逻辑。显式路径失败不得发现其他候选。
  checkRenderChain(root,true);
  const {detectChromeBinary} = load(path.resolve(root,adapter));
  const result = detectChromeBinary({explicitPath:file,env:{}});
  if (result.found !== true || result.path !== fs.realpathSync.native(file))
    throw Error('独立无头程序或配套资源未通过结构检查。');
  return result.path;
}

// 测试策略只由调用入口设置，不继承父进程的真实渲染开关或其他浏览器路径。
export function testEnv(home,env=process.env,root=bundledRoot) {
  const base={HOME:home,USERPROFILE:home,DSH_HOME:path.join(home,'.dsh'),
    PATH:path.dirname(process.execPath),SystemRoot:env.SystemRoot||'',
    TMPDIR:home,TEMP:home,TMP:home,APPDATA:home,LOCALAPPDATA:home,
    XDG_CONFIG_HOME:home,XDG_CACHE_HOME:home,CI:'1'};
  if(process.platform==='win32'){
    base.SystemRoot=env.SystemRoot||process.env.SystemRoot||'';
    for(const k of ['windir','SystemDrive','ComSpec','PATHEXT']) if(process.env[k]!==undefined) base[k]=process.env[k];
  }
  if (env.WB_CHROME_PATH?.trim()) base.WB_CHROME_PATH=shellPath(env,root);
  return base;
}

// 专项中的十个规格和两次命令行出图均通过后，才会产生唯一的完成标记。
export function verifyRenderResult(result) {
  const lines=(result.stdout||'').split(/\r?\n/);
  const count=lines.filter(s=>/^ok \d+ - /.test(s)).length;
  const required=['WB_REAL_RENDER_OK 12/12', '# tests '+count, '# pass '+count,
    '# fail 0','# skipped 0','# cancelled 0','# todo 0'];
  if (result.error || result.signal || result.status!==0 || count<17 ||
      !required.every(item=>lines.filter(s=>s===item).length===1)) {
    throw Error('发行独立渲染专项未通过，需完成全部测试及 12 张实图核验。');
  }
  return {ok:true,tests:count,rendered:12,skipped:0};
}

// 发布入口每次重新执行，不读取缓存回执或外部成功标志。
export function requireReleaseRender(root) {
  const file=shellPath(process.env,root);
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'hive-real-render-'));
  try {
    const env=testEnv(home,{SystemRoot:process.env.SystemRoot,WB_CHROME_PATH:file},root);
    const doctor=spawnSync(process.execPath,['bin/wb.mjs','cover','doctor'],{
      cwd:root,env,encoding:'utf8',timeout:30000,killSignal:'SIGKILL',windowsHide:true,
    });
    const report=JSON.parse(doctor.stdout || '{}');
    if (doctor.error || doctor.signal || doctor.status!==0 || report.ok!==true ||
        report.chrome?.found!==true || report.chrome.path!==file || report.chrome.checkedCount!==1)
      throw Error('发行体检未确认唯一指定的独立无头程序。');
    const result=spawnSync(process.execPath,['--test-reporter=tap',coverTest,'--real-render'],{
      cwd:root,env,
      encoding:'utf8',timeout:240000,killSignal:'SIGKILL',windowsHide:true,
    });
    return verifyRenderResult(result);
  } finally {
    fs.rmSync(home,{recursive:true,force:true,maxRetries:3});
  }
}
