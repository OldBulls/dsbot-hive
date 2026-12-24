/**
 * flow/run — flow run（默认 dry-run）、approval 生命周期、账本、下载登记、崩溃恢复
 * 设计 R7 §3.6–§3.8 / §4.3 / §4.8 / §5.6
 */
import fs from 'node:fs';
import path from 'node:path';
import { sha256File, sha256Text } from './canonical.mjs';
import { FlowError } from './errors.mjs';
import { readLedger, appendLedger, hasUnsettled } from './ledger.mjs';
import { markConsumed, markInProgress, readApproval, findApprovalForPlan, writeApproval } from './approval.mjs';
import { planDigestOf } from './plan.mjs';
import { probeMedia } from './qc.mjs';
import { readSources, writeSources, findAssetByKey, assetIdFromFile, nextSeq, fileNameOf } from './sources.mjs';
import { acquireLock, isoNow, paths, projectFile, projectFlowDir, readConfig, readJson, writeJson, dateStamp, idWithDate, randomHex, addHoursIso, isExpired } from './store.mjs';
import { MODEL_OMNI, MODELS } from './pricing.mjs';

function jobKey(j) {
  return `${j.jobId}#${j.attempt ?? 1}`;
}

export function runRecordPath(home, runId) {
  return path.join(paths(home).runs, `${runId}.json`);
}

export function readRunRecord(home, runId) {
  const p = runRecordPath(home, runId);
  const r = readJson(p);
  if (!r) throw new FlowError('FLOW_RUN_NOT_FOUND', `找不到 run 记录：${runId}`);
  return r;
}

function writeRunRecord(home, rec) {
  rec.updatedAt = isoNow();
  writeJson(runRecordPath(home, rec.runId), rec);
  return rec;
}

export function newRunId(home, planId) {
  const dir = paths(home).runs;
  fs.mkdirSync(dir, { recursive: true });
  let n = 1;
  while (fs.existsSync(runRecordPath(home, `r_${planId}_${n}`))) n += 1;
  return `r_${planId}_${n}`;
}

/** 该 job 是否已点击过 Generate 且没有结果（ledger 里的 pending） */
export function pendingClickFor(ledger, job) {
  let clicked = null;
  let resolved = false;
  for (const e of ledger) {
    if (e.jobId !== job.jobId || Number(e.attempt ?? 1) !== Number(job.attempt ?? 1)) continue;
    if (e.kind === 'generate_clicked' || e.kind === 'pending') {
      clicked = e;
      resolved = false; // 失败后重新点过 → 新的点击重新进入待查状态
    } else if (['charge', 'charge_mismatch', 'failed_charged', 'no_charge_failure'].includes(e.kind)) {
      resolved = true;
    }
  }
  return clicked && !resolved ? clicked : null;
}

export function loadPlanForRun(home, project, planId) {
  const p = projectFile(home, project, 'flow-plan.json');
  const plan = readJson(p);
  if (!plan) throw new FlowError('FLOW_PLAN_MISSING', `找不到 ${p}`);
  if (planId && plan.planId !== planId) throw new FlowError('FLOW_PLAN_STALE', `planId 不匹配：文件里是 ${plan.planId}`);
  return plan;
}

/**
 * 执行一次 flow run。
 * ui 驱动（真实 ego-browser 或测试 mock）接口：
 *   readBalance() -> balance
 *   prepare({plan, job, jobDoc, project, runId}) -> {projectId, quoteText, quoteCredits, mediaBefore}
 *   clickGenerate({plan, job, jobDoc, project, runId}) -> {ok}
 *   waitMedia({plan, job, project, runId, expectedCount}) -> {count}
 *   downloadMedia({plan, job, project, runId, count, destDir}) -> [{outputIndex, path}]
 *   close()
 */
export async function runFlowRun({
  home,
  project,
  planId = null,
  approvalId = null,
  execute = false,
  resume = null,
  abandon = null,
  ui = null,
  now = null,
  log = () => {},
}) {
  const config = readConfig(home);
  const startNow = now || new Date();

  // ---------- --abandon ----------
  if (abandon) {
    const abandonNow = now || new Date();
    const rec = readRunRecord(home, abandon);
    const appr = readApproval(home, rec.approvalId);
    if (appr && appr.state === 'in_progress') {
      markConsumed(home, appr, rec.runId, abandonNow);
    }
    rec.state = 'abandoned';
    rec.finishedAt = isoNow(abandonNow);
    writeRunRecord(home, rec);
    return { ok: true, action: 'abandon', runId: abandon, approvalState: appr?.state || null };
  }

  const plan = loadPlanForRun(home, project, planId);
  const approval = approvalId
    ? readApproval(home, approvalId)
    : (resume ? readApproval(home, readRunRecord(home, resume).approvalId) : findApprovalForPlan(home, plan.planId));
  if (approvalId && !approval) throw new FlowError('FLOW_APPROVAL_NOT_FOUND', `找不到 approval：${approvalId}`);

  if (!execute && !resume) {
    // dry-run：不打开浏览器
    const jobs = plan.jobs.filter((j) => j.decision === 'ok');
    return {
      ok: true,
      action: 'dry-run',
      planId: plan.planId,
      planDigest: plan.planDigest,
      verdict: plan.verdict,
      totalEstimate: plan.totalEstimate,
      approval: approval ? { approvalId: approval.approvalId, state: approval.state, maxCredits: approval.maxCredits, spentCredits: approval.spentCredits, allowMonthly: approval.allowMonthly, expiresAt: approval.expiresAt } : null,
      jobs: jobs.map((j) => ({ jobId: j.jobId, attempt: j.attempt, estimate: j.estimate, funding: j.funding, choice: j.choice, status: j.status })),
      note: 'dry-run：未打开浏览器。加 --execute 才会真正生成。',
    };
  }

  if (!approval) throw new FlowError('FLOW_APPROVAL_REQUIRED', '没有有效 approval（先走确认卡 → flow approve）');
  if (approval.project !== plan.project) throw new FlowError('FLOW_APPROVAL_EXPIRED', `approval.project=${approval.project} 与 plan.project=${plan.project} 不符`);
  if (approval.planDigest !== plan.planDigest) throw new FlowError('FLOW_APPROVAL_EXPIRED', 'planDigest 与 approval 不一致 → 回 flow plan 重新确认');
  if (approval.snapshotId !== plan.snapshotId) throw new FlowError('FLOW_APPROVAL_EXPIRED', 'snapshotId 与 approval 不一致 → 回 flow plan 重新确认');

  if (resume) {
    if (approval.state !== 'in_progress') throw new FlowError('FLOW_APPROVAL_REQUIRED', `--resume 需要 in_progress approval（当前 ${approval.state}）`);
  } else {
    if (approval.state === 'in_progress') throw new FlowError('FLOW_APPROVAL_REQUIRED', `approval 已在 in_progress（runId=${approval.runId}）→ 用 flow run --resume ${approval.runId}`);
    if (approval.state !== 'active') throw new FlowError('FLOW_APPROVAL_EXPIRED', `approval state=${approval.state}，不能开新跑`);
    if (isExpired(approval.expiresAt, startNow)) throw new FlowError('FLOW_APPROVAL_EXPIRED', `approval 已过期（${approval.expiresAt}）`);
  }

  // prompt sha256 前置校验（改 prompt → 回 flow plan）
  const jobsDoc = JSON.parse(fs.readFileSync(projectFile(home, project, 'flow-jobs.json'), 'utf8'));
  const jobBy = new Map((jobsDoc.jobs || []).map((j) => [j.jobId, j]));
  for (const j of plan.jobs) {
    if (j.decision !== 'ok') continue;
    const jd = jobBy.get(j.jobId);
    if (!jd) throw new FlowError('FLOW_PROMPT_MISMATCH', `flow-jobs.json 找不到 ${j.jobId}`);
    if (sha256Text(jd.prompt) !== j.promptSha256) {
      throw new FlowError('FLOW_PROMPT_MISMATCH', `${j.jobId} 的 prompt 已改（sha256 不一致）→ 回 flow plan 重新确认`);
    }
  }

  // ---------- 建 run 记录 ----------
  let runRec;
  if (resume) {
    runRec = readRunRecord(home, resume);
  } else {
    const runId = newRunId(home, plan.planId);
    runRec = {
      runId, planId: plan.planId, approvalId: approval.approvalId, project,
      state: 'running', startedAt: isoNow(startNow), updatedAt: isoNow(startNow), finishedAt: null,
      jobs: {}, steps: [], error: null,
    };
    writeRunRecord(home, runRec);
  }
  const runId = runRec.runId;

  const lock = acquireLock(home, { runId, planId: plan.planId });
  try {
    if (!ui) throw new FlowError('FLOW_UNAVAILABLE', '没有 UI 驱动（真实运行需要 ego-browser）');

    const ledgerNow = readLedger(home);
    if (!resume) {
      const live = await ui.readBalance();
      const expectedMin = Number(approval.startingBalance.total) - Number(approval.spentCredits || 0);
      if (Number(live.total) < expectedMin) {
        throw new FlowError('FLOW_BALANCE_DRIFT', `开跑前 live.total=${live.total} < starting ${approval.startingBalance.total} − spent ${approval.spentCredits || 0}`);
      }
      markInProgress(home, approval, runId, startNow);
    }
    if (!approval.runId) approval.runId = runId;
    if (!approval.startedAt) approval.startedAt = isoNow(startNow);

    const step = (name, detail = {}) => {
      runRec.steps.push({ ts: isoNow(new Date()), step: name, ...detail });
      writeRunRecord(home, runRec);
    };

    for (const pj of plan.jobs) {
      if (pj.decision !== 'ok') continue;
      const key = jobKey(pj);
      if (['registered', 'downloaded', 'generated', 'qc_passed', 'qc_rejected'].includes(pj.status)) continue;

      // 幂等：已 registered 跳过
      const sources = readSources(home, project);
      if (findAssetByKey(sources, { jobId: pj.jobId, attempt: pj.attempt, outputIndex: 1 }) && pj.status === 'registered') continue;

      const remaining = Number(approval.maxCredits) - Number(approval.spentCredits || 0);
      if (remaining < Number(pj.estimate)) {
        pj.status = 'deferred';
        pj.reason = 'FLOW_CREDITS_INSUFFICIENT';
        writeJson(projectFile(home, project, 'flow-plan.json'), plan);
        step('job_deferred', { jobId: pj.jobId, remaining, estimate: pj.estimate });
        continue;
      }
      if (Number(pj.funding?.monthly || 0) > 0 && approval.allowMonthly !== true) {
        throw new FlowError('FLOW_MONTHLY_NOT_AUTHORIZED', `${pj.jobId} funding.monthly=${pj.funding.monthly} 但 approval.allowMonthly=false`);
      }

      const jd = jobBy.get(pj.jobId);
      const regPath = projectFile(home, project, 'flow-project.json');
      const reg = readJson(regPath, []) || [];
      const regEntry = reg.find((r) => r.jobId === pj.jobId && Number(r.attempt) === Number(pj.attempt));
      const evidenceDir = path.join(paths(home).evidence, runId);
      fs.mkdirSync(evidenceDir, { recursive: true });
      const ctx = { plan, job: pj, jobDoc: jd, project, runId, space: `flow-run-${runId}`, projectId: regEntry?.projectId || null, evidenceDir };
      // 命名：flow_<yyyymmdd>_<slug>_<modelToken>_<res>_<dur>s_<nn>.<ext>
      // —— 同一 run 内固定：先落 run 记录，resume 时复用，避免重复下载产生 _02
      const savedDest = Array.isArray(runRec.jobs[key]?.destPaths) ? runRec.jobs[key].destPaths : null;
      let destPaths = savedDest && savedDest.length === Number(pj.choice.count) ? savedDest : null;
      if (!destPaths) {
        const token = MODELS[pj.choice.model].token;
        const day = dateStamp(new Date());
        const base = nextSeq({ home, project, date: day, slug: jd.slug || pj.jobId, modelToken: token, resolution: pj.choice.resolution, durationS: pj.choice.durationS });
        destPaths = [];
        for (let i = 0; i < pj.choice.count; i += 1) {
          destPaths.push(path.join(projectFlowDir(home, project), fileNameOf({
            date: day, slug: jd.slug || pj.jobId, modelToken: token,
            resolution: pj.choice.resolution, durationS: pj.choice.durationS, nn: base + i,
          })));
        }
      }
      const ledger = readLedger(home);
      const pending = pendingClickFor(ledger, pj);

      if (pending) {
        // 崩溃恢复：不重新 Generate，先看该 job 的 Flow 项目媒体差集
        step('recovery_start', { jobId: pj.jobId });
        // 已登记过（上次已下载但记账失败）→ 直接复用，不重复下载
        const srcNow = readSources(home, project);
        const existing = [];
        for (let i = 1; i <= Number(pj.choice.count); i += 1) {
          const a = findAssetByKey(srcNow, { jobId: pj.jobId, attempt: pj.attempt, outputIndex: i });
          if (a) existing.push({ outputIndex: i, path: path.join(projectFlowDir(home, project), a.file), projectId: a.flowProjectId });
        }
        let rec;
        if (existing.length === Number(pj.choice.count)) {
          rec = { count: existing.length, items: existing, alreadyRegistered: true };
        } else {
          rec = await ui.recoverPending?.({ ...ctx, destPaths, expectedCount: pj.choice.count });
        }
        if (!rec || rec.count !== Number(pj.choice.count)) {
          throw new FlowError('FLOW_UI_MISMATCH', `${pj.jobId} 有 pending 点击但媒体差集无法判定（${rec ? rec.count : 'n/a'} ≠ ${pj.choice.count}）→ 交人看，不重复 Generate`);
        }
        const afterRec = await ui.readBalance();
        const estRec = Number(pj.estimate);
        const beforeRec = {
          total: Number(afterRec.total) + estRec,
          dailyRemaining: Number(afterRec.dailyRemaining) + Number(pj.funding?.daily || 0),
          monthlyRemaining: Number(afterRec.monthlyRemaining) + Number(pj.funding?.monthly || 0),
        };
        await finishDownloaded(ctx, rec.items, { balanceBefore: beforeRec });
        continue;
      }

      // 1) 准备（打开/新建项目、composer、参数、读报价）
      step('prepare', { jobId: pj.jobId });
      const prep = await ui.prepare(ctx);
      if (prep.projectId) {
        ctx.projectId = prep.projectId;
        if (!regEntry || regEntry.projectId !== prep.projectId) {
          const next = reg.filter((r) => !(r.jobId === pj.jobId && Number(r.attempt) === Number(pj.attempt)));
          next.push({ jobId: pj.jobId, attempt: pj.attempt, projectId: prep.projectId, name: prep.projectName || null, createdAt: isoNow() });
          writeJson(regPath, next);
        }
      }
      if (Number(prep.quoteCredits) !== Number(pj.estimate)) {
        throw new FlowError('FLOW_PRICE_MISMATCH', `${pj.jobId} UI 报价 ${prep.quoteCredits} ≠ 估算 ${pj.estimate}`);
      }

      // 2) 点前写账：generate_clicked + pending
      const balanceBefore = prep.balanceBefore || (await ui.readBalance());
      const clickEntry = {
        kind: 'generate_clicked', runId, planId: plan.planId, approvalId: approval.approvalId,
        jobId: pj.jobId, attempt: pj.attempt, project, cycleId: plan.cycle.cycleId,
        estimate: pj.estimate, balanceBefore: Number(balanceBefore.total),
        quoteText: prep.quoteText || null,
      };
      appendLedger(home, clickEntry);
      appendLedger(home, { ...clickEntry, kind: 'pending' });
      runRec.jobs[key] = { jobId: pj.jobId, attempt: pj.attempt, status: 'generating', startedAt: isoNow(new Date()), mediaBefore: prep.mediaBefore || null, projectId: prep.projectId || null, destPaths };
      pj.status = 'generating';
      writeJson(projectFile(home, project, 'flow-plan.json'), plan);
      step('generate_clicked', { jobId: pj.jobId });

      // 3) 点 Generate
      await ui.clickGenerate(ctx);

      // 4) 等结果（媒体差集）
      const waited = await ui.waitMedia({ ...ctx, expectedCount: pj.choice.count });
      if (waited.failed) {
        const balNow = await ui.readBalance().catch(() => null);
        const spentNow = balNow ? Number(balanceBefore.total) - Number(balNow.total) : 0;
        appendLedger(home, {
          kind: spentNow > 0 ? 'failed_charged' : 'no_charge_failure',
          runId, planId: plan.planId, approvalId: approval.approvalId, jobId: pj.jobId, attempt: pj.attempt,
          project, cycleId: plan.cycle.cycleId, estimate: pj.estimate, credits: spentNow,
          balanceBefore: Number(balanceBefore.total), balanceAfter: balNow ? Number(balNow.total) : null,
          reason: waited.reason || 'UI error',
        });
        pj.status = spentNow > 0 ? 'failed_charged' : 'failed';
        writeJson(projectFile(home, project, 'flow-plan.json'), plan);
        throw new FlowError(spentNow > 0 ? 'FLOW_CHARGE_MISMATCH' : 'FLOW_UI_MISMATCH', `${pj.jobId} 生成失败（${spentNow > 0 ? '已扣费 ' + spentNow : '未扣费'}）：${waited.reason || ''}`);
      }
      const got = Number(waited.count || 0);
      if (got !== Number(pj.choice.count)) {
        throw new FlowError('FLOW_UI_MISMATCH', `${pj.jobId} 媒体数 ${got} ≠ choice.count ${pj.choice.count} → 停，不猜`);
      }

      // 5) 下载
      const files = await ui.downloadMedia({ ...ctx, count: pj.choice.count, destPaths });
      await finishDownloaded(ctx, files, { balanceBefore });
    }

    // 整 run 结束 → approval consumed（只写一次，必须取当前结束时刻而非 run 开始时间）
    const endNow = now || new Date();
    markConsumed(home, approval, runId, endNow);
    runRec.state = 'done';
    runRec.finishedAt = isoNow(endNow);
    if (runRec.error) { runRec.lastError = { ...runRec.error, resolved: true, resolvedAt: isoNow(endNow) }; runRec.error = null; }
    const okJobs = plan.jobs.filter((j) => j.decision === 'ok');
    const doneAll = okJobs.length > 0 && okJobs.every((j) => ['registered', 'downloaded', 'generated', 'qc_passed', 'qc_rejected'].includes(j.status));
    plan.verdict = doneAll ? 'done' : 'partial';
    writeJson(projectFile(home, project, 'flow-plan.json'), plan);
    writeRunRecord(home, runRec);
    try { await ui.close?.({ space: `flow-run-${runId}` }); } catch { /* ignore */ }
    return { ok: true, action: 'run', runId, approvalId: approval.approvalId, state: 'done' };

    // ------- 下载后的登记（放在函数提升处） -------
    async function finishDownloaded(ctx, files, extra = {}) {
      const { plan: pl, job: j, jobDoc: jd } = ctx;
      const flowDir = projectFlowDir(home, project);
      const sources = readSources(home, project);
      const ledger = readLedger(home);

      const balanceBefore = extra.balanceBefore || null;
      const after = await ui.readBalance();
      const beforeTotal = balanceBefore && balanceBefore.total != null && Number.isFinite(Number(balanceBefore.total)) ? Number(balanceBefore.total) : null;
      const charged = beforeTotal != null && after && after.total != null && Number.isFinite(Number(after.total)) ? beforeTotal - Number(after.total) : null;

      const count = Number(j.choice.count);
      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        const outIndex = Number(f.outputIndex || i + 1);
        if (findAssetByKey(sources, { jobId: j.jobId, attempt: j.attempt, outputIndex: outIndex })) continue;
        const abs = path.isAbsolute(f.path) ? f.path : path.join(flowDir, f.path);
        const info = probeMedia(abs);
        const sha = sha256File(abs);
        const id = assetIdFromFile(abs);
        const totalForSplit = charged != null ? Number(charged) : Number(j.estimate);
        const perAssetCredits = Math.round((totalForSplit / Number(count)) * 100) / 100;
        const asset = {
          id,
          file: path.basename(abs),
          sha256: sha,
          bytes: info.bytes,
          source: 'google-flow',
          provider: 'Google Flow',
          flowProjectId: f.projectId || ctx.projectId || null,
          approvalId: approval.approvalId,
          jobId: j.jobId,
          attempt: j.attempt,
          retryOf: j.retryOf ?? null,
          outputIndex: outIndex,
          eventId: jd.eventId || j.jobId,
          segmentId: jd.segmentId || null,
          model: j.choice.model,
          modelToken: MODELS[j.choice.model].token,
          resolution: j.choice.resolution,
          aspect: j.choice.aspect,
          width: info.width,
          height: info.height,
          fps: info.fps,
          hasAudio: info.hasAudio,
          durationS: Math.round(info.durationS * 1000) / 1000,
          prompt: jd.prompt,
          promptSha256: j.promptSha256,
          credits: perAssetCredits,
          creditsTotal: charged != null ? Number(charged) : Number(j.estimate),
          creditsSource: charged != null ? 'ui-readout' : 'estimate',
          balanceAfter: Number(after.total),
          generatedAt: isoNow(new Date()),
          license: 'google-flow-output',
          licenseNote: 'Google Flow 生成内容，使用以 Google 服务条款为准；对外发布须按平台要求声明 AI 生成',
          aiGenerated: true,
          audio: 'muted',
          note: `${j.jobId} ${jd.slug || ''}`,
          usable: false,
          qc: { verdict: 'pending', reviewedAt: null, reviewedBy: null },
        };
        sources.assets.push(asset);
      }
      writeSources(home, project, sources);

      // charge 记账
      if (charged == null) {
        appendLedger(home, { kind: 'charge', runId, planId: plan.planId, approvalId: approval.approvalId, jobId: j.jobId, attempt: j.attempt, outputIndex: 1, project, cycleId: plan.cycle.cycleId, model: j.choice.model, resolution: j.choice.resolution, durationS: j.choice.durationS, count, credits: j.estimate, funding: j.funding, fundingSource: 'estimate', balanceBefore: null, balanceAfter: Number(after.total), dailyRemainingAfter: Number(after.dailyRemaining), monthlyRemainingAfter: Number(after.monthlyRemaining) });
      } else if (Number(charged) !== Number(j.estimate)) {
        appendLedger(home, { kind: 'charge_mismatch', runId, planId: plan.planId, approvalId: approval.approvalId, jobId: j.jobId, attempt: j.attempt, project, credits: charged, estimate: j.estimate, balanceBefore: beforeTotal, balanceAfter: Number(after.total) });
        throw new FlowError('FLOW_CHARGE_MISMATCH', `实扣 ${charged} ≠ 估算 ${j.estimate}`);
      } else {
        // run 中外部扣费校验（§3.8）：after 应等于 starting − (已花 + 本笔)
        const expectedAfter = Number(approval.startingBalance.total) - (Number(approval.spentCredits || 0) + Number(charged));
        if (Number(after.total) < expectedAfter) {
          appendLedger(home, { kind: 'charge_mismatch', runId, planId: plan.planId, approvalId: approval.approvalId, jobId: j.jobId, attempt: j.attempt, project, credits: Number(after.total) - expectedAfter, estimate: j.estimate, balanceBefore: beforeTotal, balanceAfter: Number(after.total), reason: 'FLOW_BALANCE_DRIFT: run 中余额比 expected 少' });
          throw new FlowError('FLOW_BALANCE_DRIFT', `${j.jobId} 记账后 live.total=${after.total} < expected=${expectedAfter}（可能有外部扣费）`);
        }
        const dBefore = Number(balanceBefore.dailyRemaining ?? 0);
        const dBef = Number(after.dailyRemaining ?? 0);
        const dailySpent = Math.max(0, dBefore - dBef);
        const funding = { daily: dailySpent, monthly: Math.max(0, charged - dailySpent) };
        const fundingSource = 'balance-readout';
        appendLedger(home, { kind: 'charge', runId, planId: plan.planId, approvalId: approval.approvalId, jobId: j.jobId, attempt: j.attempt, outputIndex: 1, project, cycleId: plan.cycle.cycleId, model: j.choice.model, resolution: j.choice.resolution, durationS: j.choice.durationS, count, credits: charged, funding, fundingSource, balanceBefore: beforeTotal, balanceAfter: Number(after.total), dailyRemainingAfter: dBef, monthlyRemainingAfter: Number(after.monthlyRemaining), evidence: after.evidence || null });
        approval.spentCredits = Number(approval.spentCredits || 0) + charged;
        writeApproval(home, approval);
        // 若崩溃恢复时资产已登记（credits 当时未知），补真实扣费
        for (const a of sources.assets) {
          if (a.jobId === j.jobId && Number(a.attempt) === Number(j.attempt)) {
            a.credits = Math.round((Number(charged) / Number(count)) * 100) / 100;
            a.creditsTotal = Number(charged);
            a.creditsSource = 'ui-readout';
            a.balanceAfter = Number(after.total);
            if (!a.flowProjectId && ctx.projectId) a.flowProjectId = ctx.projectId;
          }
        }
        writeSources(home, project, sources);
        runRec.jobs[jobKey(j)] = { ...(runRec.jobs[jobKey(j)] || {}), status: 'registered', charged };
        j.status = 'registered';
        writeJson(projectFile(home, project, 'flow-plan.json'), plan);
        step('charge', { jobId: j.jobId, charged, funding });
      }
    }
  } catch (e) {
    runRec.state = 'failed';
    runRec.error = { code: e.code || 'FLOW_ERROR', message: e.message };
    try {
      plan.verdict = 'failed';
      writeJson(projectFile(home, project, 'flow-plan.json'), plan);
    } catch { /* ignore */ }
    runRec.finishedAt = isoNow(new Date());
    writeRunRecord(home, runRec);
    throw e;
  } finally {
    lock.release();
  }
}
