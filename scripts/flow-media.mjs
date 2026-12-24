#!/usr/bin/env node
/**
 * Google Flow 按需素材 CLI（设计 R7 §5.7）
 *
 *   flow-media probe [--json]                     # 纯只读探测（不启动浏览器、不写文件、未开通不阻断）
 *   flow-media doctor [--json]
 *   flow jobs build --project P
 *   flow plan --project P [--json]
 *   flow preflight --project P --plan ID
 *   flow approve --project P --plan ID --max-credits N --by user [--allow-monthly] [--ttl 24]
 *   flow run --project P --plan ID [--approval ID] [--execute] [--resume RUN] [--abandon RUN]
 *   flow retry --project P --asset ID [--reason TEXT]
 *   flow qc --project P [--asset ID] [--crop auto|f01:x,y,w,h[:3|4]] [--crops-checked N] [--verdict pass|reject|borderline] [--reviewed-by X] [--notes TEXT]
 *   flow status --project P
 *   flow ledger [--month YYYY-MM] [--cycle CYCLE_ID] [--json]
 *   flow cycle set-budget N
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlowError, EXIT } from './lib/flow/errors.mjs';
import {
  paths, resolveFlowHome, readConfig, ensureFlowHome, readJson, writeJson,
  isoNow, makeCycle, readJson as rj, projectFile, projectFlowDir, assertProjectName,
} from './lib/flow/store.mjs';
import { readLedger, summarizeLedger, monthlySpentForCycle } from './lib/flow/ledger.mjs';
import { buildJobs, retryJob } from './lib/flow/jobs.mjs';
import { ensureCycle, runFlowPlan } from './lib/flow/plan.mjs';
import { applyPreflight } from './lib/flow/preflight.mjs';
import { createApproval, findApprovalForPlan, listApprovals, readApproval } from './lib/flow/approval.mjs';
import { runFlowRun } from './lib/flow/run.mjs';
import { runQc } from './lib/flow/qc.mjs';
import { readSources } from './lib/flow/sources.mjs';
import { createUiDriver, probeFlowEnvironment } from './lib/flow/ui.mjs';
import { MODEL_OMNI, MODELS, modelLabel } from './lib/flow/pricing.mjs';

function parseArgs(argv) {
  const flags = {};
  const pos = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) flags[key] = true;
      else { flags[key] = next; i += 1; }
    } else pos.push(a);
  }
  return { flags, pos };
}

function out(obj, asJson) {
  if (asJson) console.log(JSON.stringify(obj, null, 2));
  else console.log(typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2));
}

function needProject(flags) {
  if (!flags.project) throw new FlowError('FLOW_ARGS', '需要 --project <项目目录名>');
  assertProjectName(flags.project);
  return flags.project;
}

function ensureUi(home, config, flags) {
  if (flags['mock-ui']) throw new FlowError('FLOW_ARGS', '--mock-ui 只在测试里通过函数注入，不在 CLI 暴露');
  return createUiDriver({ home, config });
}

async function cmdDoctor(home, flags) {
  const config = readConfig(home);
  const ui = createUiDriver({ home, config });
  const doc = await ui.doctor();
  ensureFlowHome(home);
  writeJson(paths(home).capabilities, {
    capturedAt: doc.capturedAt,
    loggedIn: doc.loggedIn,
    planTier: doc.planTier,
    models: doc.models,
    dailyRemaining: doc.dailyRemaining,
    monthlyRemaining: doc.monthlyRemaining,
    settings: doc.settings,
    probe: readJson(paths(home).capabilities)?.probe || null,
  });
  writeJson(paths(home).balance, {
    capturedAt: doc.capturedAt,
    total: doc.total,
    dailyRemaining: doc.dailyRemaining,
    monthlyRemaining: doc.monthlyRemaining,
    monthlyResetAt: doc.monthlyResetAt,
    planTier: doc.planTier,
    evidence: null,
  });
  const cycle = ensureCycle(home, readJson(paths(home).balance), config);
  const b = readJson(paths(home).balance);
  b.cycleId = cycle.cycleId;
  writeJson(paths(home).balance, b);
  out({
    ok: true, action: 'doctor', loggedIn: doc.loggedIn, planTier: doc.planTier, models: doc.models,
    total: doc.total, dailyRemaining: doc.dailyRemaining, monthlyRemaining: doc.monthlyRemaining,
    monthlyResetAt: doc.monthlyResetAt, settings: doc.settings, cycle,
  }, Boolean(flags.json));
  return EXIT.OK;
}

async function cmdPreflight(home, flags) {
  const project = needProject(flags);
  const config = readConfig(home);
  const planPath = projectFile(home, project, 'flow-plan.json');
  let plan = readJson(planPath);
  if (!plan) throw new FlowError('FLOW_PLAN_MISSING', `找不到 ${planPath}`);
  if (flags.plan && plan.planId !== flags.plan) throw new FlowError('FLOW_PLAN_STALE', `planId 不匹配：${plan.planId}`);

  const ui = createUiDriver({ home, config });
  const cycle = readJson(paths(home).cycle) || ensureCycle(home, readJson(paths(home).balance), config);
  const ledger = readLedger(home);
  const monthlySpent = monthlySpentForCycle(ledger, cycle.cycleId);
  const approval = findApprovalForPlan(home, plan.planId);
  const smokeOnly = plan.smokeOnly === true || (config.gates?.firstRunSmokeOnly === true && !ledger.some((e) => e.kind === 'charge' && Number(e.credits) > 0));

  let res = null;
  let live = null;
  // 最多两轮：① 读旧 plan 的报价 + live 余额 → applyPreflight；② 若 choice/estimate 变了，用同一 live 余额重读新 plan 的报价再核一次
  for (let round = 0; round < 2; round += 1) {
    live = await ui.readBalance();
    const q = await ui.preflightQuotes({ plan });
    const models = q.models || [];
    const wantLabel = modelLabel(config.defaults.model);
    if (models.length && !models.includes(wantLabel)) {
      throw new FlowError('FLOW_MODEL_UNAVAILABLE', `config.defaults.model=${config.defaults.model}（${wantLabel}）不在 UI 模型列表：${models.join(' / ')}`);
    }
    const uiReadout = {
      capturedAt: live.capturedAt,
      items: (q.items || []).map((it) => ({
        jobId: it.jobId,
        text: it.text,
        credits: it.credits,
        matchesEstimate: Number(it.credits) === Number((plan.jobs.find((j) => j.jobId === it.jobId) || {}).estimate),
      })),
    };
    const before = plan.planDigest;
    res = applyPreflight({ plan, live, uiReadout, config, cycle, monthlySpent, hasPending: ledgerHasUnsettled(ledger), approval, smokeOnly });
    if (res.error) break;
    plan = res.plan;
    if (plan.planDigest === before) break;
    if (approval && (approval.state === 'active' || approval.state === 'in_progress')) break;
  }
  writeJson(planPath, res.plan);

  const b = readJson(paths(home).balance) || {};
  writeJson(paths(home).balance, { ...b, ...live, cycleId: cycle.cycleId });

  if (res.error) {
    if (res.error === 'FLOW_PRICE_MISMATCH') {
      writeJson(paths(home).pricingObserved, {
        capturedAt: isoNow(), planId: res.plan.planId, uiReadout: res.plan.uiReadout, estimates: res.plan.jobs.map((j) => ({ jobId: j.jobId, estimate: j.estimate, choice: j.choice })),
      });
    }
    throw new FlowError(res.error, res.message || res.error);
  }
  out({ ok: true, action: 'preflight', planId: res.plan.planId, planDigest: res.plan.planDigest, verdict: res.plan.verdict, totalEstimate: res.plan.totalEstimate, warnings: res.warnings || [] }, Boolean(flags.json));
  return EXIT.OK;
}

function ledgerHasUnsettled(ledger) {
  // 与 ledger.hasUnsettled 同逻辑（避免多 import 混淆）
  const open = new Map();
  for (const e of ledger) {
    const k = `${e.jobId || ''}#${e.attempt ?? ''}`;
    if (e.kind === 'pending' || e.kind === 'generate_clicked') open.set(k, e);
    else if (['charge', 'charge_mismatch', 'failed_charged', 'no_charge_failure'].includes(e.kind)) open.delete(k);
  }
  return open.size > 0;
}

function cmdApprove(home, flags) {
  const project = needProject(flags);
  const config = readConfig(home);
  const plan = readJson(projectFile(home, project, 'flow-plan.json'));
  if (!plan) throw new FlowError('FLOW_PLAN_MISSING', '找不到 flow-plan.json');
  if (flags.plan && plan.planId !== flags.plan) throw new FlowError('FLOW_PLAN_STALE', `planId 不匹配：${plan.planId}`);
  const approval = createApproval({
    home, plan, maxCredits: Number(flags['max-credits']), by: flags.by || 'user',
    allowMonthly: Boolean(flags['allow-monthly']), ttlHours: flags.ttl ? Number(flags.ttl) : null, config,
  });
  out(approval, true);
  return EXIT.OK;
}

async function cmdRun(home, flags) {
  const project = needProject(flags);
  const config = readConfig(home);
  const execute = Boolean(flags.execute);
  const ui = execute || flags.resume ? createUiDriver({ home, config }) : null;
  const res = await runFlowRun({
    home, project, planId: flags.plan || null, approvalId: flags.approval || null,
    execute, resume: flags.resume || null, abandon: flags.abandon || null, ui,
  });
  out(res, true);
  return EXIT.OK;
}

function cmdStatus(home, flags) {
  const project = needProject(flags);
  const plan = readJson(projectFile(home, project, 'flow-plan.json'));
  const ledger = readLedger(home);
  const sources = readSources(home, project);
  const approval = plan
    ? (findApprovalForPlan(home, plan.planId)
      || listApprovals(home).filter((a) => a.planId === plan.planId).sort((a, b) => String(b.approvedAt).localeCompare(String(a.approvedAt)))[0]
      || null)
    : null;
  const spent = ledger.filter((e) => e.project === project && e.kind === 'charge').reduce((s, e) => s + Number(e.credits || 0), 0);
  const rows = (plan?.jobs || []).map((j) => ({
    jobId: j.jobId, attempt: j.attempt, status: j.status, decision: j.decision,
    estimate: j.estimate, funding: j.funding, choice: j.choice,
    downgrades: j.downgrades, reason: j.reason,
  }));
  const doneStatuses = ['registered', 'downloaded', 'generated', 'qc_passed', 'qc_rejected'];
  const okJobs = (plan?.jobs || []).filter((j) => j.decision === 'ok');
  const runtimeVerdict = !plan
    ? null
    : okJobs.length === 0
      ? plan.verdict
      : okJobs.every((j) => doneStatuses.includes(j.status))
        ? 'done'
        : (plan.jobs || []).some((j) => j.status === 'deferred')
          ? 'partial'
          : plan.verdict;
  out({
    project,
    planId: plan?.planId || null,
    planDigest: plan?.planDigest || null,
    verdict: plan?.verdict || null,
    runtimeVerdict,
    totalEstimate: plan?.totalEstimate ?? null,
    approval: approval ? { approvalId: approval.approvalId, state: approval.state, maxCredits: approval.maxCredits, spentCredits: approval.spentCredits, allowMonthly: approval.allowMonthly, expiresAt: approval.expiresAt } : null,
    spentCredits: spent,
    assets: (sources.assets || []).map((a) => ({ id: a.id, outputIndex: a.outputIndex, attempt: a.attempt, usable: a.usable, qc: a.qc?.verdict || null, credits: a.credits })),
    jobs: rows,
  }, true);
  return EXIT.OK;
}

function cmdLedger(home, flags) {
  const entries = readLedger(home);
  const s = summarizeLedger(entries, { month: flags.month || null, cycleId: flags.cycle || null });
  out(s, true);
  return EXIT.OK;
}

function cmdCycle(home, pos, flags) {
  if (pos[1] !== 'set-budget') throw new FlowError('FLOW_ARGS', '用法：flow cycle set-budget <N>');
  const n = Number(pos[2]);
  if (!Number.isFinite(n) || n < 0) throw new FlowError('FLOW_ARGS', 'N 必须是非负整数');
  const cycle = readJson(paths(home).cycle);
  if (!cycle) throw new FlowError('FLOW_ARGS', '还没有 cycle.json → 先跑 flow doctor');
  cycle.monthlyBudgetCredits = Math.round(n);
  writeJson(paths(home).cycle, cycle);
  out({ ok: true, cycle }, true);
  return EXIT.OK;
}

function help() {
  return [
    'Google Flow 按需素材 CLI（设计 R7）',
    '  flow-media probe [--json]  (纯只读，不开浏览器、不写文件)',
    '  flow-media doctor [--json]',
    '  flow jobs build --project P',
    '  flow plan --project P [--json]',
    '  flow preflight --project P --plan ID',
    '  flow approve --project P --plan ID --max-credits N --by user [--allow-monthly] [--ttl 24]',
    '  flow run --project P --plan ID [--approval ID] [--execute] [--resume RUN] [--abandon RUN]',
    '  flow retry --project P --asset ID [--reason TEXT]',
    '  flow qc --project P [--asset ID] [--crop auto|f01:x,y,w,h[:3|4]] [--crops-checked N] [--verdict pass|reject|borderline] [--reviewed-by X] [--notes TEXT]',
    '  flow status --project P',
    '  flow ledger [--month YYYY-MM] [--cycle CYCLE_ID] [--json]',
    '  flow cycle set-budget N',
  ].join('\n');
}

export async function main(argv = process.argv.slice(2)) {
  const { flags, pos } = parseArgs(argv);
  const home = resolveFlowHome(flags.home || null);
  const [cmd, sub] = pos;
  try {
    if (!cmd || flags.help) { console.log(help()); return EXIT.OK; }
    if (cmd === 'probe') { out(probeFlowEnvironment(home), true); return EXIT.OK; }
    ensureFlowHome(home);
    if (cmd === 'doctor') return await cmdDoctor(home, flags);
    if (cmd === 'jobs' && sub === 'build') {
      const project = needProject(flags);
      const doc = buildJobs({ home, project });
      const ok = doc.jobs.filter((j) => j.eligible).length;
      out({ ok: true, action: 'jobs build', project, total: doc.jobs.length, eligible: ok, ineligible: doc.jobs.length - ok, jobs: doc.jobs.map((j) => ({ jobId: j.jobId, slug: j.slug, eligible: j.eligible, reason: j.ineligibleReason })) }, Boolean(flags.json));
      return EXIT.OK;
    }
    if (cmd === 'plan') {
      const project = needProject(flags);
      const plan = runFlowPlan({ home, project, smoke: Boolean(flags.smoke) });
      out(plan, true);
      return EXIT.OK;
    }
    if (cmd === 'preflight') return await cmdPreflight(home, flags);
    if (cmd === 'approve') return cmdApprove(home, flags);
    if (cmd === 'run') return await cmdRun(home, flags);
    if (cmd === 'retry') {
      const project = needProject(flags);
      const config = readConfig(home);
      const r = retryJob({ home, project, assetId: flags.asset, reason: flags.reason || '', maxAttempts: Number(config.budget.maxAttemptsPerJob ?? 2) });
      out({ ok: true, created: r.created, job: r.job }, true);
      return EXIT.OK;
    }
    if (cmd === 'qc') {
      const project = needProject(flags);
      const r = runQc({
        home,
        project,
        assetId: flags.asset || null,
        verdict: flags.verdict || null,
        reviewedBy: flags['reviewed-by'] || null,
        notes: flags.notes || '',
        crop: flags.crop || null,
        cropsChecked: flags['crops-checked'] !== undefined ? Number(flags['crops-checked']) : null,
      });
      out({ ok: true, action: 'qc', results: r }, true);
      return flags.verdict === 'reject' ? EXIT.QC_REJECTED : EXIT.OK;
    }
    if (cmd === 'status') return cmdStatus(home, flags);
    if (cmd === 'ledger') return cmdLedger(home, flags);
    if (cmd === 'cycle') return cmdCycle(home, pos, flags);
    throw new FlowError('FLOW_ARGS', `未知命令：${cmd} ${sub || ''}`.trim());
  } catch (e) {
    const code = e instanceof FlowError ? e.code : (e.code || 'FLOW_ERROR');
    const exitCode = e instanceof FlowError ? e.exitCode : 1;
    console.error(JSON.stringify({ ok: false, code, message: e.message, details: e.details || undefined }, null, 2));
    return exitCode;
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().then((code) => process.exit(code));
}
