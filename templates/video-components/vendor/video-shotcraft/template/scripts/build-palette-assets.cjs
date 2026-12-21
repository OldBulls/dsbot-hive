// Compile trusted fixture markup once. Runtime recoloring uses only validated hex tokens.
const fs=require('node:fs'),path=require('node:path');
const {render}=require('../themes/ui.cjs');
const L=require('../src/aifl/live-layout.json');
// 离线重建仅用明确指定的独立无头程序，不让自动化库自行选浏览器。
const configured=process.env.SHOTCRAFT_BROWSER || process.env.WB_CHROME_PATH || '';
function standalone(executable) {
  const name = process.platform === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell';
  if (!path.isAbsolute(executable) || path.basename(executable) !== name) return;
  if (process.platform==='win32' && !/^[a-z]:[\\/]/i.test(executable)) return;
  const file = fs.realpathSync(executable);
  if (path.basename(file)!==name || /\.app[\\/]/i.test(file) || !fs.lstatSync(executable).isFile()) return;
  for (const item of ['icudtl.dat','headless_lib_data.pak']) {
    const stat=fs.lstatSync(path.join(path.dirname(file),item),{throwIfNoEntry:false});
    if (!stat?.isFile() || !stat.size) return;
  }
  const header=Buffer.alloc(4), fd=fs.openSync(file,'r');
  try { fs.readSync(fd,header,0,4,0); } finally { fs.closeSync(fd); }
  const magic=header.toString('hex');
  const native=process.platform==='darwin' ? ['cffaedfe','cafebabe','cafebabf'].includes(magic)
    : process.platform==='win32' ? magic.startsWith('4d5a') : process.platform==='linux' && magic==='7f454c46';
  if (!native) return;
  fs.accessSync(file, fs.constants.X_OK);
  return file;
}

const executablePath=standalone(configured);
if (!executablePath) throw Error('请显式指定可信的独立无头程序。');
const {chromium}=require(process.env.SHOTCRAFT_PLAYWRIGHT || 'playwright');
(async()=>{
 const home=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'offline-palette-'));
 let browser;
 try {
  const env={HOME:home,USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home,TMPDIR:home,TMP:home,TEMP:home,
    XDG_CONFIG_HOME:home,XDG_CACHE_HOME:home,SystemRoot:process.env.SystemRoot||''};
  browser=await chromium.launch({executablePath,env,headless:true,args:['--password-store=basic','--use-mock-keychain','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server']});
  const page=await browser.newPage(); const pages={};
  for(const kind of ['projects','detail','papers','wbr','experiments']){
   await page.setContent(render('modern-light',kind,L));
   pages[kind]=await page.evaluate(()=>{
    const wrapper=document.createElement('div');
    wrapper.setAttribute('xmlns','http://www.w3.org/1999/xhtml');
    wrapper.className='palette-page';
    const style=document.querySelector('style').cloneNode(true);
    style.textContent=style.textContent.replace(/:root\{[^}]*\}/,'').replace(/\bbody\b/g,'.palette-page');
    wrapper.append(style,document.querySelector('main').cloneNode(true));
    return new XMLSerializer().serializeToString(wrapper);
   });
  }
  const clips={};
  const add=(name,kind,b,empty=false)=>{clips[name]={kind,x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.x+b.w)-Math.round(b.x),h:Math.round(b.y+b.h)-Math.round(b.y),empty}};
  add('projects-full.png','projects',{x:0,y:0,w:L.pageW,h:L.projects.pageH});
  add('projects-empty.png','projects',{x:0,y:0,w:L.pageW,h:L.projects.pageH},true);
  for(const b of [...L.projects.cards,...L.float])add(b.file,'projects',b);
  add('nav.png','projects',L.projects.header);add('card4-hires.png','projects',L.projects.cards[3]);
  for(const [name,kind,h] of [['detail-full.png','detail',L.detail.pageH],['detail-experiments.png','experiments',L.detail.expPageH],['papers-full.png','papers',L.papers.pageH],['wbr-full.png','wbr',L.wbr.pageH]])add(name,kind,{x:0,y:0,w:L.pageW,h});
  L.papers.cards.forEach((b,i)=>add(`paper${i+1}.png`,'papers',b));
  fs.writeFileSync(path.join(__dirname,'../src/themes/palette-assets.json'),JSON.stringify({pages,clips})+'\n');
  console.log(`Compiled ${Object.keys(clips).length} recolorable assets from ${Object.keys(pages).length} pages`);
 }finally{try {await browser?.close()} finally {fs.rmSync(home,{recursive:true,force:true,maxRetries:3})}}
})().catch(e=>{console.error(e);process.exitCode=1});
