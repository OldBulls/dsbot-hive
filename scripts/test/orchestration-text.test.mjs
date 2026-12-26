// 2.11.0 · P7：编排提示词单源 lint（§3.2）+ M3「小额直做」文本 + A4 dispatch.plan 回归快照。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILES = [
  'SKILL.md',
  'templates/skill-orchestrator/SKILL.md',
  'references/30-content-visual-skill-pack.md',
  'references/32-skill-collaboration-and-selection.md',
];
const routerSkill = fs.readFileSync(path.join(ROOT, 'templates/skill-orchestrator/SKILL.md'), 'utf8');
const rootSkill = fs.readFileSync(path.join(ROOT, 'SKILL.md'), 'utf8');

test('M2 单源 lint：一条链必调 / 最多 1 个复核 / 诊断不代改 各 1 次，主改唯一 0 次', () => {
  const all = FILES.map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  const count = (s) => (all.match(new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
  assert.equal(count('一条链必调'), 1);
  assert.equal(count('最多 1 个复核'), 1);
  assert.equal(count('诊断不代改'), 1);
  assert.equal(count('主改唯一'), 0);
  // 单源在 templates/skill-orchestrator/SKILL.md
  assert.equal((routerSkill.match(/一条链必调/g) || []).length, 1);
  assert.equal((routerSkill.match(/诊断不代改/g) || []).length, 1);
  assert.ok(!rootSkill.includes('一条链必调'), 'root SKILL.md must only link to 32');
  assert.ok(rootSkill.includes('references/32-skill-collaboration-and-selection.md'));
});

test('M4 SKILL.md 2628→≤2000 字节，含三档、小额直做、skill-audit 仅维护时跑', () => {
  const bytes = Buffer.byteLength(routerSkill, 'utf8');
  assert.ok(bytes <= 2000, `skill-orchestrator SKILL.md ${bytes} bytes > 2000`);
  for (const s of ['小额直做', '单文件 ≤30 行改动', '无外部写入', '无不可逆操作', '本人一轮可验', 'skill-audit 只在安装、升级、发布前跑一次', 'A 档', 'B 档', 'C 档']) {
    assert.ok(routerSkill.includes(s), `SKILL.md missing ${s}`);
  }
  assert.ok(!routerSkill.includes('没有匹配的技能。'));
});

test('M3 小额直做只写进 SKILL.md，dispatch.mjs 与 2.10.2 逐字节一致', () => {
  const p = path.join(ROOT, 'templates/skill-orchestrator/scripts/dispatch.mjs');
  const h = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  assert.equal(h, 'c2441f357123cf8d21955aa8370e56e20fb58d62796beb21f6bc54994e9f9c00');
});

test('A4 dispatch.plan 回归快照逐字段相等（四段 goal 照旧）', async () => {
  const dispatch = await import('../../templates/skill-orchestrator/scripts/dispatch.mjs');
  const out = dispatch.plan({
    caller: 'botA', context: 'c1', goal: '目标一句话', format: '产出格式', bounds: '边界禁区',
    authors: ['botA', 'botB'],
    items: [{input: '输入', env: '环境', check: '完成标准', to: 'botB', role: '执行', write: ['w1'], needs: []}],
    history: [], checked: true,
  });
  const r0 = out.results[0];
  assert.equal(r0.action, '派单');
  assert.equal(r0.key, '1f7c61211a9f8d0e4caa7b0d1e68d73518ff7d8a3012d60e238918d2eb4bd21f');
  assert.equal(r0.args.request_id, 'check-8ef5e6fe6570d69bc0f660fc-1f7c61211a9f8d0e4caa7b0d1e68d73518ff7d8a3012d60e238918d2eb4bd21f');
  assert.equal(r0.args.to, 'botB');
  const lines = r0.args.goal.split('\n');
  assert.equal(lines.length, 4);
  assert.ok(lines[0].startsWith('目标　'));
  assert.equal(lines[1], '产出格式　产出格式，分列实证、模拟、疑点和缺口');
  assert.ok(lines[2].startsWith('边界禁区　'));
  assert.ok(lines[3].startsWith('完成标准　执行 完成标准'));
  assert.equal(out.covered, false);
});

test('安装说明与禁用集合互斥，用户停用优先，授权仍需逐件核对锁表',()=>{
  const json=f=>JSON.parse(fs.readFileSync(path.join(ROOT,f),'utf8'));
  const {installation,blocked,mount}=json('templates/bot-roster.json').orchestration;
  const lock=json('SKILL.lock');
  const memo=fs.readFileSync(path.join(ROOT,'templates/team-memory-starter.md'),'utf8');
  assert.deepEqual(Object.keys(blocked),Object.keys(lock.routerBlocked));
  assert.deepEqual(Object.keys(installation).sort(),['kelip-edit','watch','yt-dlp-watch']);
  assert.match(mount,/用户停用优先/);
  assert.match(memo,/用户停用或缺锁时不安装/);
  for(const name of Object.keys(installation)){
    assert.ok(!Object.hasOwn(blocked,name));
    const rows=memo.split('\n').filter(l=>l.startsWith('- '+name+' —'));
    assert.equal(rows.length,1);
    assert.doesNotMatch(rows[0],/不可用|禁止安装/);
    if(name==='yt-dlp-watch'){
      assert.equal(lock.bundledSkills[name].files,2);
      assert.match(lock.bundledSkills[name].sha256,/^[a-f0-9]{64}$/);
      continue;
    }
    const source=lock.sources.find(s=>s.skills.some(x=>x.name===name));
    assert.ok(source && source.install.autoInstall);
    assert.match(source.pinnedCommitSha,/^[a-f0-9]{40}$/);
    assert.match(source.tarballSha256,/^[a-f0-9]{64}$/);
    assert.ok(installation[name].includes(source.pinnedCommitSha.slice(0,8)));
    if(name==='watch') assert.deepEqual(source.quarantineAllowlist['script-http-exfil'],['scripts/gemini.py','scripts/whisper.py']);
  }
});
