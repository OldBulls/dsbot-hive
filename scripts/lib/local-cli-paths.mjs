// 仅查找文件。保留 PATH 优先顺序，不执行候选命令或加载其配置代码。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export function localBins(home = os.homedir(), env = process.env) {
  const win = process.platform === 'win32';
  const dirs = (env.PATH || env.Path || '').split(path.delimiter);
  const pathCount = dirs.length;
  const add = (...parts) => { if (parts[0]) dirs.push(path.join(...parts)); };
  for (const prefix of [env.NPM_CONFIG_PREFIX,env.npm_config_prefix,path.join(home,'.npm-global')]) {
    add(prefix,win?'':'bin');
  }
  add(home,'.local','bin');
  add(home,'.grok','bin');
  add(home,'.opencode','bin');
  add(home,'.bun','bin');
  add(env.VOLTA_HOME || path.join(home,'.volta'),'bin');
  add(env.PNPM_HOME);
  if (win) {
    add(env.APPDATA || path.join(home,'AppData','Roaming'),'npm');
    add(env.NVM_SYMLINK);
    add(env.ProgramFiles,'nodejs');
  } else {
    add('/opt/homebrew/bin');
    add('/usr/local/bin');
  }
  const versions = win ? env.NVM_HOME : path.join(env.NVM_DIR || path.join(home,'.nvm'),'versions','node');
  if (versions && path.isAbsolute(versions)) {
    try {
      const entries = fs.readdirSync(versions).filter(s=>/^v?\d+\.\d+\.\d+$/.test(s));
      for (const v of entries.sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))) add(versions,v,win?'':'bin');
    } catch { /* 未安装版本管理器 */ }
  }
  return name => {
    const found = new Map();
    const names = win ? ['.exe','.cmd','.bat'].map(ext=>name+ext) : [name];
    for (const [i,dir] of dirs.entries()) {
      if (!path.isAbsolute(dir)) continue;
      for (const filename of names) {
        const file = path.join(dir,filename);
        try {
          fs.accessSync(file,fs.constants.X_OK);
          const real = fs.realpathSync(file);
          if (!found.has(real) && fs.statSync(real).isFile()) found.set(real,{file,onPath:i<pathCount});
        } catch { /* 忽略失效链接和无权读取的目录 */ }
      }
    }
    return [...found.values()];
  };
}
