#!/usr/bin/env node
// 2.11.0 技能编排 10 项真实任务效率基线（B1–B10）。
// 每条路由重复 7 次取中位；正确性断言 expected_tier / expected_chain / first_skill（switch 后 name）。
// 用法：
//   node scripts/test/orchestration-bench.mjs [--json] [--baseline <before.json>] [--write-baseline <file>]
// 改前/改后基线文件不入库，只作审计留档。
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SKILL_DIR = path.join(ROOT, 'templates', 'skill-orchestrator');
const ROUTER = path.join(SKILL_DIR, 'scripts', 'skill-router.mjs');
const FIXTURE = path.join(HERE, 'fixtures', 'orchestration-bench.json');
const RUNS = 7;

function median(xs) {
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

function routeOnce(prompt) {
  const started = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [ROUTER, '--json', prompt], {
    cwd: SKILL_DIR,
    encoding: 'utf8',
    timeout: 60000,
  });
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  if (r.status !== 0) throw new Error(`router exit ${r.status}: ${(r.stderr || '').slice(0, 300)}`);
  let res;
  try {
    res = JSON.parse(r.stdout);
  } catch (e) {
    throw new Error(`router output is not JSON: ${String(r.stdout).slice(0, 200)}`);
  }
  return {ms, res};
}

function chainIds(res) {
  return (res.matched_chains || []).map((c) => c.id);
}

// 正确性：tier、chain（按序）、first_skill（= matched_chains[0].skills[0]，A 档为 switch 后 name）。
function correctness(task, res) {
  const errs = [];
  if (res.tier !== task.expected_tier) errs.push(`tier ${res.tier} != ${task.expected_tier}`);
  const ids = chainIds(res);
  if (task.expected_tier === 'A') {
    if (ids.length !== 1 || ids[0] !== task.expected_chain) errs.push(`chains ${JSON.stringify(ids)} != [${task.expected_chain}]`);
  } else if (task.expected_tier === 'B') {
    if (!ids.includes(task.expected_chain)) errs.push(`chains ${JSON.stringify(ids)} missing ${task.expected_chain}`);
    if (!(ids.length >= 1 && ids.length <= 3) && !((res.recommended || []).length <= 3)) errs.push('B candidates over limit');
    if (ids.length === 0 && (res.recommended || []).length === 0) errs.push('B with empty matched_chains and recommended');
  }
  const first = res.matched_chains?.[0]?.skills?.[0] ?? null;
  if (!task.first_skill_reference_only && first !== task.first_skill) errs.push(`first_skill ${first} != ${task.first_skill}`);
  return errs;
}

function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const bi = args.indexOf('--baseline');
  const beforeFile = bi >= 0 ? args[bi + 1] : null;
  const wi = args.indexOf('--write-baseline');
  const writeFile = wi >= 0 ? args[wi + 1] : null;
  const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  const before = beforeFile ? JSON.parse(fs.readFileSync(beforeFile, 'utf8')) : null;

  const rows = [];
  let ok = true;
  for (const task of fixture.tasks) {
    const samples = [];
    let last = null;
    for (let i = 0; i < RUNS; i++) {
      const {ms, res} = routeOnce(task.prompt);
      samples.push(ms);
      last = res;
    }
    const med = median(samples);
    const errs = correctness(task, last);
    let budget = null;
    let over = false;
    if (before) {
      const b = before.tasks?.[task.id]?.median_ms;
      if (typeof b === 'number') {
        budget = b < 20 ? b + 5 : b * 1.15;
        over = med > budget;
        if (over) errs.push(`median ${med.toFixed(1)}ms > budget ${budget.toFixed(1)}ms (before ${b}ms)`);
      }
    }
    if (errs.length) ok = false;
    rows.push({
      id: task.id,
      tier: last.tier,
      chains: chainIds(last),
      first_skill: last.matched_chains?.[0]?.skills?.[0] ?? null,
      median_ms: Math.round(med * 10) / 10,
      samples_ms: samples.map((x) => Math.round(x * 10) / 10),
      budget_ms: budget === null ? null : Math.round(budget * 10) / 10,
      over_budget: over,
      errors: errs,
    });
  }

  const out = {schema: 1, version: fixture.version, runs: RUNS, ok, tasks: Object.fromEntries(rows.map((r) => [r.id, r]))};
  if (writeFile) fs.writeFileSync(writeFile, JSON.stringify(out, null, 2) + '\n');

  if (asJson) {
    console.log(JSON.stringify(out, null, 2));
  } else {
    for (const r of rows) {
      console.log(`${r.id} tier=${r.tier} chain=${r.chains.join(',')} first=${r.first_skill} median=${r.median_ms}ms` + (r.errors.length ? ' ERR ' + r.errors.join('; ') : ''));
    }
    console.log(ok ? 'BENCH_OK' : 'BENCH_FAIL');
  }
  if (!ok) process.exit(1);
}

main();
