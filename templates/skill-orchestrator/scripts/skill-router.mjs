#!/usr/bin/env node
// 先判当前动作。只有模糊检索或主动盘点读取说明头，正文由 --load 单独读取。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {roots,dependency,blocked} from '../../../scripts/lib/bundled-router.mjs'
import visualStage from './visual-stage.mjs'
const HOME=os.homedir()
const BASE=fileURLToPath(new URL('../../../',import.meta.url))
const EMBED=['skill-orchestrator','zh-draft-polish','yt-dlp-watch','visual-inspiration']
const STAGE_CHAINS=[{id:'visual-stage',skills:['visual-inspiration']}]
function allowed(scope,name,index={}){
  if(scope==='bundled')return EMBED.includes(name)
  return scope==='global' && /^[a-z0-9][a-z0-9._-]*$/i.test(name) &&
    dependency(BASE,HOME,name,process.env,index)==='回执匹配，运行依赖待核'
}

// 高频跨项目组合链（顺序即执行优先级）
const DEFAULT_CHAINS = [
  {
    id: 'web-ui-workbench',
    label: '网页 / 工作台 / H5 布局与视觉美化',
    skills: ['finesse-brief', 'finesse-ui'],
    strong: ['网页', '页面', '工作台', '管理后台', '控制台', '看板', '仪表盘', '落地页', '官网', '界面设计', '排版', '后台'],
    keywords: [
      '网页', '页面', '工作台', '后台', '管理后台', '控制台', '看板', '仪表盘', '驾驶舱', '落地页', '官网',
      'h5', 'ui', 'ux', 'css', '前端界面', '界面设计', '视觉设计', '页面美化', '布局优化', '不好看', '太丑', '重设计',
      '重新设计', '视觉升级', '排版', '配色', '苹果风', 'dashboard', 'workbench', 'landing', 'redesign', 'finesse',
    ],
  },
  {
    id: 'software-engineering',
    label: '软件工程改造 / 排障 / 架构重构',
    skills: ['engineering-discipline'],
    strong: ['改错', '修正错字', '同版补漏', '发版复验', '重构', '排障', '修bug', '接口联调', '架构设计', '施工图', '开发文档'],
    keywords: [
      '改错', '修正错字', '同版补漏', '发版复验', '重构', '排障', '修bug', '修复', '跨文件', '接口联调', '全栈', '架构设计', '开发文档', '施工图',
      'refactor', 'debug', 'bug', 'spec', 'architecture',
    ],
  },
  {
    id: 'project-docs-notes',
    label: '项目文档整理 / 长文分册治理',
    skills: ['better-notes'],
    strong: ['整理文档', '文档治理', '项目文档', '文档分册', '拆分长文', '项目总览', '交接文档', 'better-notes', '整理开发文档'],
    keywords: [
      '整理文档', '整理开发文档', '文档治理', '项目文档', '建目录', '文档分册', '笔记怎么放', '拆分长文', '项目总览', '交接文档', 'better-notes',
    ],
  },
  {
    id: 'obsidian-kb',
    label: 'Obsidian 知识库与网页剪藏',
    skills: ['defuddle', 'knap', 'obsidian-cli', 'obsidian-markdown', 'obsidian-bases', 'json-canvas'],
    strong: ['obsidian', 'vault', '知识库', '剪藏', '双链', 'callout', 'canvas', '思维导图', 'defuddle', 'knap', '网页提取'],
    keywords: [
      'obsidian', 'vault', '知识库', '剪藏', '网页提取', '双链', 'callout', 'canvas', '思维导图', '.base',
      'defuddle', 'knap', 'wikilink',
    ],
  },
  {
    id: 'copy-polish-risk',
    label: '中文成稿打磨 / 去 AI 味 / 发布前排雷',
    skills: ['zh-draft-polish'],
    strong: ['去ai味', 'ai味', '改稿', '润色', '敏感词', '排雷', '违规', '限流', '公众号排版', '软文'],
    keywords: [
      '去ai味', 'ai味', '改稿', '润色', '敏感词', '排雷', '违规', '限流', '公众号排版', '公众号html',
      '小红书文案', '软文', '卖课文案', '标题开头',
    ],
  },
  {
    id: 'visual-posters',
    label: '封面 / 文章配图 / 小红书套图 / 信息图',
    skills: ['dbs-title-cover-intro', 'baoyu-cover-image', 'baoyu-article-illustrator', 'baoyu-xhs-images', 'baoyu-infographic'],
    strong: ['封面', '配图', '文章插图', '正文插图', '海报', '小红书图', '小红书轮播图', '套图', '信息图', '卡片图'],
    keywords: [
      '封面', '配图', '文章插图', '正文插图', '海报', '小红书图', '小红书轮播图', '套图', '信息图', '卡片图', '视觉图', '生图', 'cover', 'infographic',
    ],
  },
  {
    id: 'video-director-studio',
    label: '视频导演编排 / 参考片拆解复刻 / 导演板与关键帧门禁 / 视频模板沉淀',
    skills: ['director-cut-studio', 'kelip-edit', 'dbs-script-flow', 'video-shotcraft', 'remotion', 'hyperframes', 'sound-effects', 'earshot'],
    strong: ['导演板', '关键帧', '组件选型', '视频模板', '镜头模板', '视频编排', '参考片拆解', '参考视频复刻', '视频门禁', '音画门禁'],
    keywords: [
      '导演板', '关键帧', '组件选型', '视频模板', '镜头模板', '视频编排', '视听审美', '视频审美',
      '模板提纯', '参考片拆解', '参考视频复刻', '复刻视频', '视频门禁', '音画门禁', '抽帧审看', 'director-cut-studio', 'manim', '数学动画',
    ],
  },
  {
    id: 'video-talking-head-kelip',
    label: '真人口播 / 有旁白讲解与产品演示（kelip-edit 导演卡词链）',
    skills: ['director-cut-studio', 'kelip-edit', 'dbs-script-flow', 'remotion', 'hyperframes', 'video-shotcraft', 'sound-effects', 'earshot', 'watch'],
    strong: ['真人口播', '口播剪辑', '剪辑计划', '分镜', '小lin说', '何同学', '影视飓风', '卡词', '节奏太平', 'kelip-edit', '口播', '剪辑', '配音'],
    keywords: [
      '真人口播', '口播剪辑', '剪辑计划', '分镜', '小lin说', '何同学', '影视飓风', '卡词', '什么时候剪',
      '节奏太平', 'kelip-edit', 'kelip', '录播', '带旁白', '配画面', 'ai配音视频', '口播动效',
      '口播', '剪辑', '配音',
    ],
  },
  {
    id: 'video-bgm-promo',
    label: '纯 BGM 无旁白产品宣传片（鼓点快剪镜头卡）',
    skills: ['director-cut-studio', 'video-shotcraft', 'remotion', 'hyperframes', 'sound-effects', 'sfxmint', 'earshot'],
    strong: ['无旁白', '纯音乐宣传片', '纯bgm', '产品宣传片', '镜头卡', 'ink press', '鼓点同步', 'video-shotcraft', 'bgm'],
    keywords: [
      '无旁白', '纯音乐宣传片', '纯bgm', '产品宣传片', '镜头卡', 'ink press', '鼓点同步', 'video-shotcraft',
      'bgm',
    ],
  },
  {
    id: 'video-link-extract',
    label: '外部视频链接提取 / 字幕音频抽取 / 竞品视频拉片',
    skills: ['dsbot-hive', 'yt-dlp-watch', 'watch', 'knap', 'obsidian-markdown'],
    strong: ['yt-dlp', 'ytdlp', '下载视频', '抽字幕', '提取字幕', '视频字幕', '抽音频', '视频转文字', '逐字稿', '拉片', '字幕', '视频号链接'],
    keywords: [
      'yt-dlp', 'ytdlp', '下载视频', '抽字幕', '提取字幕', '视频字幕', '抽音频', '视频转文字', '逐字稿',
      '拉片', '拆解视频', '看这个视频', '竞品视频', 'youtube', '油管', 'b站链接', '视频链接', '播客提取', 'watch',
      '抖音链接', '小红书链接', '快手链接', '微博视频', '视频号链接', '公众号视频', '分享链接', '提取音频',
      '本地转写', '视频转写', '音频转文字', 'large-v3', 'fetch-ego-media', 'local-transcribe',
      '字幕', '视频号',
    ],
  },
  {
    id: 'video-audio-pipeline',
    label: '通用短视频 / 编程视频与音画验真',
    skills: ['director-cut-studio', 'kelip-edit', 'dbs-script-flow', 'remotion', 'hyperframes', 'video-shotcraft', 'sound-effects', 'earshot', 'watch'],
    strong: ['短视频', '视频成片', '音效', '响度', 'lufs', 'remotion', 'hyperframes', 'earshot', '抖音视频', 'b站视频'],
    keywords: [
      '短视频', '口播', '剪辑', '视频成片', '字幕', '配音', '音效', 'bgm', '响度', 'lufs', 'remotion',
      'hyperframes', 'earshot', '视频号', '抖音视频', 'b站视频',
    ],
  },
  {
    id: 'browser-gui-automation',
    label: '网页自动化 / 后台草稿预填 / 桌面 GUI',
    skills: ['ego-browser', 'cua-driver'],
    strong: ['预填草稿', '草稿箱', '创作者后台', '浏览器操作', '扫码登录', '桌面应用', '点按钮', 'ego-browser', 'cua-driver', '打开网页'],
    keywords: [
      '预填草稿', '草稿箱', '创作者后台', '打开网页', '浏览器操作', '扫码登录', '桌面应用', '点按钮',
      'ego-browser', 'cua-driver',
    ],
  },
  {
    id: 'build-resource-governor',
    label: '多会话重构建资源治理',
    skills: ['session-resource-governor'],
    strong: ['构建锁', '构建槽位', '并发度', '负载太高', '内存不足', '机器扛不住', 'mvn-slot', 'build-slot'],
    keywords: [
      '构建锁', '构建槽位', '并发度', '负载太高', '内存不足', '机器扛不住', 'mvn-slot', 'build-slot',
    ],
  },
  {
    id: 'reverse-engineering',
    label: '软件逆向 / 安装包与二进制分析',
    skills: ['reverse-engineer-anything'],
    strong: ['逆向', '反编译', '解包', '固件', '安装包分析', '二进制分析', 'electron解包', 'decompile', 'reverse engineer'],
    keywords: [
      '逆向', '反编译', '解包', '固件', '安装包分析', '二进制分析', 'electron解包', 'decompile', 'reverse engineer',
    ],
  },
];

const RECOVERY_PATTERNS = [
  'continued from a previous conversation',
  'ran out of context',
  'conversation compacted',
  'session is being continued',
];

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchKeyword(lowerText, rawKw) {
  const lw = rawKw.toLowerCase().trim();
  if (!lw) return false;
  // 短纯英文/数字词（≤4 字符）做词边界匹配，避免 api 命中 rapid、ui 命中 build
  if (/^[a-z0-9._-]+$/.test(lw) && lw.length <= 4) {
    return new RegExp(`(^|[^a-z0-9])${escapeRe(lw)}([^a-z0-9]|$)`).test(lowerText);
  }
  return lowerText.includes(lw);
}

function parseFrontmatter(content) {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const block = m[1];
  const out = {};
  const lines = block.split(/\r?\n/);
  let currentKey = null;
  for (const line of lines) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv) {
      currentKey = kv[1];
      let val = kv[2].trim();
      if ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"'))) {
        val = val.slice(1, -1);
      }
      out[currentKey] = val;
    } else if (currentKey && /^\s+/.test(line)) {
      out[currentKey] = `${out[currentKey] || ''} ${line.trim()}`.trim();
    }
  }
  return out;
}

function rootsOf(){
  return [{dir:path.join(BASE,'templates'),scope:'bundled'},{dir:roots(HOME)[0].skillsDir,scope:'global'}]
}
// 仅检索阶段允许跳过不可用的来源。明确 loadId 仍须打开指定来源，失败不回落。
function available(read){
  try{return read()}catch(e){
    if(!['ENOENT','ENOTDIR','ELOOP','EPERM','EACCES','ESTALE'].includes(e.code))throw e
  }
}
function readable(file){
  return available(()=>{
    if(!fs.statSync(file,{throwIfNoEntry:false})?.isFile())return false
    fs.accessSync(file,fs.constants.R_OK)
    return true
  })
}
// 每层先看目录名，再看声明名。指定名称时在首个命中层停止。
function discoverSkills(cwd,wanted,headers=new Map(),limit=Infinity) {
  const claimed=new Set(), found=[], visited=new Set()
  for(const {dir,scope} of rootsOf(cwd)){
    if(wanted&&!allowed(scope,wanted))continue
    if(!available(()=>{
      if(!fs.statSync(dir,{throwIfNoEntry:false})?.isDirectory())return false
      fs.accessSync(dir,fs.constants.R_OK|fs.constants.X_OK)
      return true
    }))continue
    const fileOf=d=>path.join(dir,d,'SKILL.md')
    const entry=(d,name=d)=>({name,scope,path:fileOf(d),loadId:scope+':'+encodeURIComponent(d)})
    if(wanted && readable(fileOf(wanted)))
      return [entry(wanted)]
    if(wanted)continue
    const entries=available(()=>fs.readdirSync(dir))
    if(!entries)continue
    const names=[]
    for(const d of entries.sort()){
      if(visited.size+names.length>=limit)break
      if(d!=='skill-orchestrator'&&!d.startsWith('.')&&d!=='synced'&&allowed(scope,d)&&readable(fileOf(d)))names.push(d)
    }
    const directories=new Set(names)
    for(const d of names){
      const file=fileOf(d)
      const real=available(()=>fs.realpathSync(file))
      if(!real||visited.has(real))continue
      const fm=headers.get(real)??available(()=>metadata(file))
      if(!fm)continue
      headers.set(real,fm)
      visited.add(real)
      const name=fm.name?.trim()||d
      if(name!==d||name==='skill-orchestrator'||claimed.has(name)||(name!==d&&directories.has(name)))continue
      const item=entry(d,name)
      item.loadId+=':'+encodeURIComponent(name)
      item.description=(fm.description||'').replace(/\s+/g,' ').trim()
      if(wanted===name)return [item]
      claimed.add(name)
      found.push(item)
    }
    for(const d of names)claimed.add(d)
  }
  return wanted?[]:found
}

function tokenizeQuery(query) {
  const lower = query.toLowerCase();
  const tokens = new Set();
  // 英文/数字词
  for (const m of lower.matchAll(/[a-z0-9][a-z0-9._-]{1,}/g)) {
    tokens.add(m[0]);
  }
  // 中文 2-4 字片段
  for (const seg of query.match(/[\u4e00-\u9fa5]{2,}/g) || []) {
    if (seg.length <= 4) {
      tokens.add(seg);
    } else {
      for (let len = 2; len <= 4; len++) {
        for (let i = 0; i <= seg.length - len; i++) {
          tokens.add(seg.slice(i, i + len));
        }
      }
    }
  }
  return Array.from(tokens);
}

// 明确功能直接查目录。模糊查询只读头部，遇到结束行立即停，不读正文。
function metadata(file) {
  const fd=fs.openSync(file,'r')
  try {
    const buf=Buffer.alloc(4096)
    let start=0
    for(let i=0;i<buf.length;i++){
      if(!fs.readSync(fd,buf,i,1,null))return parseFrontmatter(buf.toString('utf8',0,i))
      if(i<3 && buf[i]!==45)return {}
      if(buf[i]!==10)continue
      const line=buf.toString('utf8',start,i).trimEnd()
      if(!start && line!=='---')return {}
      if(start && line==='---')return parseFrontmatter(buf.toString('utf8',0,i+1))
      start=i+1
    }
    return {}
  } finally {fs.closeSync(fd)}
}
function locate(cwd,name,headers) {
  if(name==='dsbot-hive')return {name,scope:'hive',loadId:'hive:dsbot-hive',path:path.join(BASE,'SKILL.md')}
  if(!/^[a-z0-9][a-z0-9._-]*$/i.test(name))return
  return discoverSkills(cwd,name,headers)[0]
}
function loadSelected(cwd,name,seen){
  let item
  if(name==='hive:dsbot-hive')item=locate(cwd,'dsbot-hive')
  else if(name.includes(':')){
    const [scope,encoded,label]=name.split(':')
    const root=rootsOf(cwd).find(r=>r.scope===scope)
    const dir=decodeURIComponent(encoded)
    if(!root || !dir || dir.startsWith('.') || path.basename(dir)!==dir || /[\\/]/.test(dir))throw Error('无效加载标识')
    item={name:label?decodeURIComponent(label):dir,scope,loadId:name,path:path.join(root.dir,dir,'SKILL.md')}
  }else{
    item=locate(cwd,name)
  }
  const proof={}
  if(!item||(item.scope!=='hive'&&(item.name!==path.basename(path.dirname(item.path))||!allowed(item.scope,item.name,proof))))throw Error(blocked(BASE,item?.name||name.split(':')[1]||name)||'指定技能未通过核对')
  if(fs.realpathSync(item.path)!==item.path||!fs.lstatSync(item.path).isFile())throw Error('来源异常')
  const fd=fs.openSync(item.path,'r')
  try {
    const stamp=()=>{
      const s=fs.fstatSync(fd,{bigint:true})
      return [encodeURIComponent(item.path),s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].join(':')
    }
    const rel=path.relative(BASE,item.path).split(path.sep).join('/')
    const expected=proof.hash??JSON.parse(fs.readFileSync(path.join(BASE,'scripts/upgrade-inventory.json'),'utf8')).files[rel]
    if(!expected)throw Error('缺少入口证明')
    const before=stamp()
    const revision=createHash('sha256').update(JSON.stringify([before,expected,proof.identity])).digest('hex')
    if(seen===revision)return {...item,revision,reused:true}
    const bytes=fs.readFileSync(fd)
    if(createHash('sha256').update(bytes).digest('hex')!==expected)throw Error('选中说明变动')
    const body=bytes.toString('utf8')
    if(stamp()!==before)throw Error('读取时文件发生变化')
    const declared=parseFrontmatter(body).name||path.basename(path.dirname(item.path))
    if(declared!==item.name)throw Error('声明名称已变，请重新定位')
    return {...item,name:declared,revision,body}
  }finally{fs.closeSync(fd)}
}
// 先拆并列动作，再剔除独立的寒暄、报告和追问。未能确认是汇报的分句保留。
function currentAction(query){
  const status=/(?:进度(?!条)|进展|状态|情况|卡点|阻塞)/
  const report=/^(?:(?:完成|结束|做完)后)?(?:汇报|报告|播报|通报|同步|反馈|说说|讲讲|说|讲|告诉我|介绍|总结|查看|查|问|了解)(?:一下|下)?/
  const nominal=/^(?:请问\s*)?(?:当前|目前|现在|最新|今天)?\s*(?:工作台|后台|管理后台|首页|网页|界面|看板|项目|任务|知识库|发版|发布|安装|升级|服务|插件|团队)(?:设计|修复|复验|验收|部署|迁移|构建)?(?:的)?\s*(?:当前|最新)?$/
  const hasProgress=/(?:有无|有没有|有(?:什么|哪些)?新?的?)(?:进展|进度)(?:了)?[吗么]?$/
  const changeVerb=/(?:变化|变动|更新|改变|推进|完成|修改|调整|刷新|变更)/
  const analyze=p=>{
    const text=p.replace(/[？?]+$/,'').replace(/^(?:(?:麻烦你?|劳驾|请问|请你|请|帮我|帮忙|能否|可否|能不能|可以|给我|向我|跟我|先|再|只需|只要|只|简单(?!问候)|简短|简要|大概|详细|快速|简洁|扼要|大致|稍微|地|用一句话|一下)\s*)+/,'')
      .replace(/(?:谢谢你?|多谢|感谢你?|辛苦了|可以吗|好吗|好么|麻烦了|辛苦你了|[吧呢呀啊啦哦哈嘛哟~～.\s])+$/,'')
    const transfer=/^同步.+(?:到|至|写入).+/.test(text)
    const subject=transfer?text:text.replace(report,'')
    const reporting=subject!==text
    return {p,text,subject,reporting}
  }
  const keep=({p,text,subject,reporting})=>{
    if(!text||/^(?:简单问候|你们?好|您好|嗨|哈[喽啰罗]|早安?|(?:早上|上午|中午|下午|晚上)好|晚安|在吗|好的?|收到|明白了?|ok|hi|hello)$/.test(text))return false
    if(/^(?:今天|明天|后天|现在)?的?天气(?:怎么样|如何|好吗|怎样)?$/.test(text))return false
    if(/^(?:什么是|解释一下).{1,40}$/.test(text)||/(?:是什么|是什么意思|有什么区别|怎么理解|什么意思)$/.test(text)||
       /^(?:请问|请解释|说说|介绍一下|能否解释).*(?:区别|原理|作用)$/.test(p))return false
    if(/(?:调用|加载|指定|使用|\$)\s*[a-z]/.test(text))return true
    // 先辨认汇报谓语或已发生事实的问法。修复、复验等词也可能只是所问项目的名称。
    if(!subject)return false
    const question=/(?:到哪(?:一?步|儿|里)?了?|怎么样了?|如何了?|怎样了?|完成了[没吗]?|做完了[没吗]?|是否完成|还(?:要|需|有|需要)?(?:多久|多长时间|多少时间)|还(?:差|剩|有)多少|卡在哪(?:里|儿)?了?|何时(?:完成|结束)|什么时候(?:完成|结束)|哪一?步了?)$/
    if(question.test(subject))return false
    if(status.test(subject)){
      if(reporting||hasProgress.test(subject))return false
      if(/(?:发我|给我|让我|能否|可以|能).*(?:看|听|汇报|说|讲)(?:看|听|一下|下)?[吗么]?$/.test(subject))return false
      const head=p.slice(0,p.search(status)).trim()
      if(!subject.slice(subject.search(status)).replace(status,'').trim()&&(!head||nominal.test(head)))return false
    }
    return true
  }
  // 保留软连接词，直到同一硬句中所有主题和谓语的范围都已确定。
  const split=sentence=>{
    const words=sentence.includes('再')?new Intl.Segmenter('zh',{granularity:'word'}).segment(sentence):null
    const parts=[]
    let offset=0,link=''
    for(const m of sentence.matchAll(/[，,]+|然后|接着|同时|顺便|以及|并且|(?<![归合兼吞])并(?!发(?!版|布|送|起)|行|合(?!并))|后?再/g)){
      if(m[0].endsWith('再')){
        if(/(?:不要|禁止|不必|无需|不用|不能|别|勿|莫)\s*$/.test(sentence.slice(offset,m.index)))continue
        const at=m.index+m[0].length-1,w=words.containing(at)
        if(w.index!==at||!['再','再做'].includes(w.segment))continue
      }
      const p=sentence.slice(offset,m.index).trim()
      if(p){parts.push({link,...analyze(p)});link=''}
      link+=m[0]
      offset=m.index+m[0].length
    }
    const last=sentence.slice(offset).trim()
    if(last)parts.push({link,...analyze(last)})
    return parts
  }
  const front=/是否|是不是|有没有|有无|会不会/
  const end=/(?:[？?吗么]|了没|了没有|吧)$/
  const named=/(?:调用|加载|指定|使用|\$)\s*[a-z]/
  const lead=/^(?:烦请)?(?:核对|确认|核实|检查|看看|看一下|瞧瞧)(?:一下)?/
  const modifiers=/^(?:不是|是否|是不是|有没有|有无|会不会|已经|曾经|后来|之前|最近|昨天|今天|明天|尚未|真的|也|还|先|已|曾|未|不|没|有|无|会|再|新|的|过|后|了|\s)+/
  const verb=new RegExp('^(?:'+changeVerb.source+'|同步)')
  // 去向只在本片内匹配。新主题、独立操作及未识别的补语不能借用前面的问法。
  const fact=raw=>{
    const body=raw.replace(/[吗么吧？?]+$/,'').replace(/了没(?:有)?$/,'了').replace(modifiers,'')
    if(!body)return '修饰'
    if(hasProgress.test(raw.replace(/[？?]+$/,'')))return '事实'
    if(!verb.test(body))return ''
    const rest=body.replace(verb,'').replace(modifiers,'')
    return !rest||/^(?:到|至|写入).+/.test(rest)?'事实':''
  }
  // 限定语后仍须是原有主题。宽松谓语只在同一范围以明确过去问尾收束时生效。
  const qualified=new RegExp('^(?:[这那]一?[\\u4e00-\\u9fff]?|该|本)'+nominal.source.slice(1))
  const past=/(?:了吗|了没|了没有|过吗|了么)[？?]*$/
  const changeAnywhere=new RegExp(changeVerb.source+'|同步')
  const independent=/(?:请|帮我|麻烦|劳驾|诊断|排查|修复|执行|不要|禁止|不必|无需|别再|请勿)/
  const tentative=raw=>!status.test(raw)&&!independent.test(raw)&&changeAnywhere.test(raw)
  const clauses=[]
  for(const sentence of query.toLowerCase().split(/[。；;！!\n]+|(?<=[？?])/)){
    const parts=split(sentence),ranges=[]
    for(let i=0;i<parts.length;i++){
      const first=parts[i],base=first.subject.replace(lead,'')
      const pos=base.search(status),head=base.slice(0,pos).trim()
      const tail=pos<0?'':base.slice(pos).replace(status,'').replace(/^(?:和|与|及)(?:风险|阻塞点)/,'')
      const candidate=qualified.test(head)
      const topic=pos>=0&&(!head||nominal.test(head)||candidate||(head.includes('的')&&nominal.test(head.split('的').at(-1))&&!/^(?:修复|修改|排查|诊断|更新)/.test(head)))&&!named.test(first.p)
      const kind=topic&&fact(tail)
      let seen=kind==='事实',last=i
      let pending=!kind
      if(topic&&(kind||tentative(tail)||(past.test(first.p)&&!independent.test(tail)))){
        if(pending&&past.test(first.p))seen=true
        for(let j=i+1;j<parts.length;j++){
          const prev=parts[j-1],next=parts[j]
          if(end.test(prev.p)||named.test(next.p)||/^(?:请|帮|麻烦|劳驾|把|将|能帮|能否|可否|可以)/.test(next.p))break
          const k=fact(next.p)
          if(!k&&!tentative(next.p))break
          if(!k)pending=true
          if(pending&&!past.test(next.p))continue
          if(pending||k==='事实')seen=true
          last=j
        }
      }
      const raw=parts.slice(i,last+1).map((x,j)=>(j?x.link:'')+x.p).join('')
      // 限定主题只提供候选。原句中的请求确认语不能代替事实依据。
      const ask=candidate
        ? past.test(raw)||(!/(?:吧|好吗|好么|可以吗)[？?]*$/.test(raw)&&(first.p.startsWith('请问')||front.test(raw)))
        : first.p.startsWith('请问')||front.test(raw)||end.test(parts[last].p)
      const request=/^(?:请(?!问)|帮我|帮忙|麻烦|劳驾|把|将|能帮|能否|可否|能不能|可以)/.test(first.p)&&
        !first.reporting&&!lead.test(first.subject)&&!front.test(tail)
      const drop=seen&&ask&&!request
      if(!drop&&first.reporting&&last>i){
        for(const item of parts.slice(i,last+1))ranges.push({first:item,raw:item.p,drop:false})
      }else ranges.push({first,raw,drop})
      i=last
    }
    for(const {first,raw,drop} of ranges){
      if(!drop&&keep(raw===first.p?first:analyze(raw)))clauses.push(raw)
    }
  }
  return clauses.join('，')
}
function buildVisualSpans(text){
  const spans=[]
  let offset=0
  for(const m of text.matchAll(/[，,；;。]+/g)){
    const seg=text.slice(offset,m.index).trim()
    if(seg){
      const start=text.indexOf(seg,offset)
      spans.push({requestId:'req-route',text:seg,start,end:start+seg.length})
    }
    offset=m.index+m[0].length
  }
  const tail=text.slice(offset).trim()
  if(tail){
    const start=text.indexOf(tail,offset)
    spans.push({requestId:'req-route',text:tail,start,end:start+tail.length})
  }
  return spans
}
function evaluateVisualRoute(rawQuery,q){
  const stripTitles=s=>s
    .replace(/(?:，|,)?\s*标题(?:是|为|叫|中?含)\s*(?:《[^》]*》|“[^”]*”|"[^"]*")/g,'')
    .replace(/^[，,；;。\s]+|[，,；;。\s]+$/g,'')
  const toolDenyRe=/^(?:请|麻烦|先)?(?:跳过|禁用|停用|不用|不要用|别用|取消)\s*(?:视觉灵感|visual-inspiration)$/i
  const baseText=stripTitles(q)
  if(/^(?:仅|只)(?:审|核|看|查)视觉灵感$/.test(baseText))return {decision:'c'}
  const rawSpans=buildVisualSpans(baseText)
  if(!rawSpans.length)return {decision:'fallback',effectiveQ:baseText,toolDenied:false}
  const denied=[]
  const activeSpans=[]
  for(const sp of rawSpans){
    if(toolDenyRe.test(sp.text)){
      if(!denied.includes('visual-inspiration'))denied.push('visual-inspiration')
    }else{
      activeSpans.push(sp)
    }
  }
  if(!activeSpans.length)return {decision:'c'}
  // 使用原始大小写片段给 visual-stage 做评估，保留英文/混合大小写信息；若原句经 currentAction 过滤则用 baseText 片段
  const rawClean=stripTitles(rawQuery)
  const rawOrigSpans=buildVisualSpans(rawClean).filter(sp=>!toolDenyRe.test(sp.text))
  const evalSpans=rawOrigSpans.length===activeSpans.length?rawOrigSpans:activeSpans
  const envelope={
    requestId:'req-route',
    activeSpans:evalSpans,
    objectConstraints:[],
    toolPolicy:{denied,protected:[],waived:[],onlyTools:null},
    issues:[],
  }
  const stage=visualStage.evaluate(envelope)
  if(!stage.skipped)return {decision:'stage',stage}
  if(stage.skipKind==='prerequisite')return {decision:'c'}
  const hasVisualSeekCue=/(?:找出|搜罗|寻觅|选取|查找|搜集|收集|寻找|搜寻|搜索|检索|查询|查阅|挑选|筛选|寻求|找|搜|参考|灵感|示例|范例|商用图|视觉灵感|visual-inspiration)/i
  const spanDecisions=evalSpans.map(sp=>visualStage.evaluate({
    requestId:'req-route',
    activeSpans:[sp],
    objectConstraints:[],
    toolPolicy:{denied:[],protected:[],waived:[],onlyTools:null},
    issues:[],
  }))
  const hasExplicitDenySpan=spanDecisions.some(d=>d.skipKind==='action')
  if(stage.skipKind==='ambiguous'){
    if(!hasExplicitDenySpan){
      if(hasVisualSeekCue.test(baseText))return {decision:'c'}
      return {decision:'fallback',effectiveQ:baseText,toolDenied:false}
    }
  }
  if(stage.skipKind==='action'||denied.length||hasExplicitDenySpan){
    const kept=[]
    for(let i=0;i<activeSpans.length;i++){
      if(spanDecisions[i].skipKind==='action'||!spanDecisions[i].skipped)continue
      if(hasVisualSeekCue.test(activeSpans[i].text)&&spanDecisions[i].skipKind==='ambiguous')return {decision:'c'}
      kept.push(activeSpans[i].text)
    }
    const qRemain=kept.join('，').trim()
    if(!qRemain)return {decision:'c'}
    return {decision:'fallback',effectiveQ:qRemain,toolDenied:true}
  }
  return {decision:'fallback',effectiveQ:baseText,toolDenied:false}
}
function routePrompt(query,cwd){
  const q=currentAction(query)
  const reply=(tier,recommended=[],matched_chains=[],missing=[])=>({tier,cwd,matched_chains,recommended,missing,issues:missing.map(name=>({name,reason:blocked(BASE,name)||dependency(BASE,HOME,name,process.env,{})})),all_skills:[]})
  if(!q||/知乎/.test(q))return reply('C')
  const headers=new Map()
  const direct=(name,chain,item=locate(cwd,name,headers))=>
    reply('A',item?[item]:[],chain?[{id:chain.id,label:chain.label,skills:[name]}]:[],item?[]:[name])
  for(const m of q.matchAll(/(?:\$|(?<![禁停不别])(?:使用|用)|调用|指定|加载|^)[\s`]*([a-z0-9][a-z0-9._-]*)/g)){
    const item=locate(cwd,m[1],headers)
    if(item||blocked(BASE,m[1]))return direct(m[1],null,item)
    if(/^(?:\$|调用|指定|加载)/.test(m[0]))return reply('A',[],[],[m[1]])
  }
  // W1797 回归修复：恢复 2.10.2 的「整理…文档」专项路由，优先于长词优先，
  // 覆盖插字自然说法（整理一下文档 / 目录治理 / 分册整理），避免 A→C 漏路由。
  if(/整理.{0,8}文档|目录治理|文档分册|分册整理|拆分长文|新建项目文档/.test(q))return direct('better-notes',DEFAULT_CHAINS[2])
  // W2197 视觉参考阶段路由：信封预提取 → visual-stage.evaluate → 剩余原任务回落
  const vr=evaluateVisualRoute(query,q)
  if(vr.decision==='c')return reply('C')
  if(vr.decision==='stage'){
    const lead=vr.stage.orderedSkills[0]
    const item=locate(cwd,lead,headers)
    return reply('A',item?[item]:[],[{id:vr.stage.stageId,label:vr.stage.label,skills:vr.stage.orderedSkills}],item?[]:[lead])
  }
  const qEff=vr.effectiveQ
  if(!qEff)return reply('C')
  const strongHits=[]
  for(const c of DEFAULT_CHAINS){
    let best=0
    for(const k of c.strong||[]) if(matchKeyword(qEff,k)&&k.length>best)best=k.length
    if(best)strongHits.push({chain:c,len:best})
  }
  if(strongHits.length){
    const longest=Math.max(...strongHits.map(x=>x.len))
    const top=strongHits.filter(x=>x.len===longest)
    if(top.length>1)return reply('B',[],top.slice(0,3).map(x=>({id:x.chain.id,label:x.chain.label,skills:[x.chain.skills[0]]})))
    const chain=top[0].chain
    let name=chain.skills[0]
    switch(chain.id){
      case 'web-ui-workbench':if(!/新建|从零|先.*结构/.test(qEff)&&/视觉阶段|视觉设计|视觉升级|配色|美化|结构已定/.test(qEff))name='finesse-ui';break
      case 'visual-posters':
        if(/信息图/.test(qEff))name='baoyu-infographic'
        else if(/正文插图|文章插图/.test(qEff))name='baoyu-article-illustrator'
        else if(/套图|轮播图/.test(qEff))name='baoyu-xhs-images'
        else if(/生成封面|绘制封面/.test(qEff))name='baoyu-cover-image'
        break
      case 'copy-polish-risk':name=/敏感词|排雷|违规|限流/.test(qEff)?'dbs-content-risk-check':/公众号排版|公众号html/.test(qEff)?'dbs-wechat-html':/去ai味/.test(qEff)?'zh-draft-polish':/改稿|润色/.test(qEff)?'zh-draft-polish':name;break
      case 'video-link-extract':if(/b站链接|youtube|油管|yt-dlp/.test(qEff))name='yt-dlp-watch';break
      case 'video-talking-head-kelip':name=/分镜|剪辑计划|卡词|kelip/.test(qEff)?'kelip-edit':'dbs-script-flow';break
      case 'video-bgm-promo':name='video-shotcraft';break
      case 'video-audio-pipeline':if(/响度|lufs/.test(qEff))name='earshot';else if(/音效/.test(qEff))name='sound-effects';break
      case 'browser-gui-automation':if(/桌面应用/.test(qEff))name='cua-driver';break
      case 'obsidian-kb':if(/画布|canvas/.test(qEff))name='json-canvas';else if(!/剪藏|网页提取/.test(qEff))name='knap';break
    }
    return direct(name,chain)
  }
  if(vr.toolDenied&&/(?:产品页|首屏)/.test(qEff))return direct('finesse-brief',DEFAULT_CHAINS[0])
  const matches=DEFAULT_CHAINS.filter(c=>c.keywords.some(k=>matchKeyword(qEff,k)))
  if(matches.length)return reply('B',[],matches.slice(0,3).map(c=>({id:c.id,label:c.label,skills:[c.skills[0]]})))
  const tokens=tokenizeQuery(qEff)
  const candidates=discoverSkills(cwd,undefined,headers,5).filter(s=>s.name!=='better-notes'&&s.name!=='visual-inspiration').map(s=>{
    const hay=(s.name+' '+s.description).toLowerCase()
    return {...s,score:tokens.filter(t=>matchKeyword(hay,t)).length}
  }).filter(s=>s.score>=2).sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).slice(0,3)
  return reply(candidates.length?'B':'C',candidates)
}
function formatHookText(r){
  if(r.tier==='C')return ''
  if(r.missing.length)return r.issues.map(x=>x.name+' '+x.reason).join('、')
  if(r.tier==='B'&&r.matched_chains.length)
    return ['可选的技能链（选一条后按 --load <首技能> 加载）：',
      ...r.matched_chains.map(c=>`${c.id} ${c.label} → ${c.skills[0]}`),
      '只加载当前选定项及必要依赖。'].join('\n')
  if(!r.recommended.length)return ''
  return [r.matched_chains[0]?.label||'当前候选',
    ...r.recommended.map(s=>s.name+' '+s.loadId+' '+s.path),
    '只加载当前选定项及必要依赖。'].join('\n')
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--delegate') {
    return import('./dispatch.mjs').then(({plan}) => console.log(JSON.stringify(plan(JSON.parse(fs.readFileSync(0,'utf8'))))));
  }
  const isClaudeHook = args.includes('--claude-hook');
  const isJson = args.includes('--json');

  let cwd = process.cwd();
  const cwdIdx = args.indexOf('--cwd');
  if (cwdIdx !== -1 && args[cwdIdx + 1]) {
    cwd = path.resolve(args[cwdIdx + 1]);
  }

  if(!isClaudeHook && args.includes('--load')){
    const idx=args.indexOf('--seen')
    console.log(JSON.stringify(loadSelected(cwd,args[args.indexOf('--load')+1],idx<0?undefined:args[idx+1])))
    return
  }
  if (isClaudeHook) {
    let raw = '';
    try {
      raw = fs.readFileSync(0, 'utf8');
    } catch {
      process.exit(0);
    }
    let payload = {};
    try {
      payload = JSON.parse(raw);
    } catch {
      process.exit(0);
    }
    const prompt = String(payload.prompt || '').trim();
    if (!prompt) process.exit(0);
    if (RECOVERY_PATTERNS.some((p) => prompt.toLowerCase().includes(p))) process.exit(0);
    if (/^\/[^/\s]+$/.test(prompt.split(/\s/)[0]) || /<command-name>/.test(prompt)) process.exit(0);
    const res = routePrompt(prompt, payload.cwd || cwd, 8);
    const text = formatHookText(res);
    if (text) console.log(text);
    process.exit(0);
  }

  const queryParts = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--cwd') {
      i++;
      continue;
    }
    if (args[i] === '--json' || args[i] === '--list') continue;
    queryParts.push(args[i]);
  }

  if (args.includes('--list') && !queryParts.length) {
    const skills = discoverSkills(cwd);
    if (isJson) {
      console.log(JSON.stringify(skills, null, 2));
    } else {
      console.log(`Discovered ${skills.length} skills (cwd=${cwd}):`);
      for (const s of skills) {
        console.log(`- ${s.name} [${s.scope}] -> ${s.path}`);
      }
    }
    process.exit(0);
  }

  const query = queryParts.join(' ').trim();
  if (!query) {
    console.error('Usage: node skill-router.mjs [--cwd <dir>] [--json] [--list] [--claude-hook] "<task description>"');
    process.exit(2);
  }

  const res = routePrompt(query, cwd, 8);
  if (isJson) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    const text = formatHookText(res);
    console.log(text || `直接回答`);
  }
}

main();
