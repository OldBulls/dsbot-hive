/**
 * flow/ledger — 唯一账本 _flow/ledger.jsonl（append-only，设计 R7 §3.7 / §5.6 / §7 A8）
 * kind 闭合枚举：generate_clicked | pending | charge | charge_mismatch | failed_charged | no_charge_failure | adjustment
 */
import fs from 'node:fs';
import { appendLine, isoNow, paths } from './store.mjs';

export const LEDGER_KINDS = [
  'generate_clicked',
  'pending',
  'charge',
  'charge_mismatch',
  'failed_charged',
  'no_charge_failure',
  'adjustment',
];

export function readLedger(home) {
  const p = paths(home).ledger;
  if (!fs.existsSync(p)) return [];
  const out = [];
  const lines = fs.readFileSync(p, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      throw new Error(`ledger.jsonl 第 ${i + 1} 行不是合法 JSON`);
    }
  }
  return out;
}

export function appendLedger(home, entry) {
  if (!entry || !LEDGER_KINDS.includes(entry.kind)) {
    throw new Error(`ledger kind 非法：${entry && entry.kind}`);
  }
  const rec = { ts: entry.ts || isoNow(), ...entry };
  appendLine(paths(home).ledger, JSON.stringify(rec));
  return rec;
}

/** 当前 cycle 的月额已花（唯一真源 = ledger，设计 §3.4 / A29） */
export function monthlySpentForCycle(entries, cycleId) {
  let sum = 0;
  for (const e of entries) {
    if (e.kind === 'charge' && e.cycleId === cycleId) sum += Number(e.funding?.monthly || 0);
  }
  return sum;
}

export function monthlySpentAll(entries, cycleId) {
  return monthlySpentForCycle(entries, cycleId);
}

/** 是否有未对账的 pending / failed_charged（M6） */
export function hasUnsettled(entries) {
  const open = new Map();
  for (const e of entries) {
    const key = `${e.jobId || ''}#${e.attempt ?? ''}`;
    if (e.kind === 'pending' || e.kind === 'generate_clicked') {
      open.set(key, e);
    } else if (e.kind === 'charge' || e.kind === 'charge_mismatch' || e.kind === 'failed_charged' || e.kind === 'no_charge_failure') {
      open.delete(key);
    }
  }
  return open.size > 0;
}

export function hasAnyCharge(entries) {
  return entries.some((e) => e.kind === 'charge' && Number(e.credits) > 0);
}

export function totalSpent(entries) {
  return entries.filter((e) => e.kind === 'charge').reduce((s, e) => s + Number(e.credits || 0), 0);
}

/**
 * 汇总（§5.7 flow ledger）：--month YYYY-MM（自然月，按 ts）或 --cycle <cycleId>
 */
export function summarizeLedger(entries, { month = null, cycleId = null } = {}) {
  const rows = entries.filter((e) => {
    if (month && !String(e.ts || '').startsWith(month)) return false;
    if (cycleId && e.cycleId !== cycleId) return false;
    return true;
  });
  const charges = rows.filter((e) => e.kind === 'charge');
  const byProject = {};
  const byModel = {};
  const byKind = {};
  for (const e of rows) byKind[e.kind] = (byKind[e.kind] || 0) + 1;
  let total = 0;
  for (const c of charges) {
    total += Number(c.credits || 0);
    const p = c.project || '(unknown)';
    byProject[p] = (byProject[p] || 0) + Number(c.credits || 0);
    const m = c.model || '(unknown)';
    byModel[m] = (byModel[m] || 0) + Number(c.credits || 0);
  }
  return {
    filter: { month, cycleId },
    entries: rows.length,
    charges: charges.length,
    totalCredits: total,
    monthlyCredits: charges.reduce((s, c) => s + Number(c.funding?.monthly || 0), 0),
    dailyCredits: charges.reduce((s, c) => s + Number(c.funding?.daily || 0), 0),
    byProject,
    byModel,
    byKind,
  };
}
