#!/usr/bin/env node
/**
 * flow/errors — Google Flow 按需素材 错误码与退出码（设计 R7 附录 B）
 * 所有错误码统一用 FlowError 抛出，CLI 顶层转成 { ok:false, code, message } 并 exit。
 */
export const EXIT = {
  OK: 0,
  GATE_FAIL: 1,
  BAD_INPUT: 2,
  INSUFFICIENT: 3,
  UNAVAILABLE: 4,
  PRICE_MISMATCH: 5,
  UI_MISMATCH: 6,
  OVER_BUDGET: 7,
  BUSY: 8,
  QC_REJECTED: 9,
  BALANCE_DRIFT: 10,
};

/** 错误码 → 退出码（附录 B 逐条） */
export const EXIT_BY_CODE = {
  FLOW_LOGIN_REQUIRED: 4,
  FLOW_UNAVAILABLE: 4,
  FLOW_MODEL_UNAVAILABLE: 6,
  FLOW_CREDITS_INSUFFICIENT: 3,
  FLOW_MONTHLY_NOT_AUTHORIZED: 2,
  FLOW_MONTHLY_BUDGET_EXHAUSTED: 7,
  FLOW_APPROVAL_REQUIRED: 2,
  FLOW_APPROVAL_EXPIRED: 2,
  FLOW_PRICE_MISMATCH: 5,
  FLOW_BALANCE_UNREADABLE: 5,
  FLOW_UI_MISMATCH: 6,
  FLOW_CHARGE_MISMATCH: 5,
  FLOW_BUSY: 8,
  FLOW_QC_REJECTED: 9,
  FLOW_PROMPT_MISSING: 2,
  FLOW_SHOT_NOT_ELIGIBLE: 2,
  FLOW_NEEDCLASS_MISSING: 2,
  FLOW_SEARCH_EVIDENCE_MISSING: 2,
  FLOW_DURATION_OUT_OF_RANGE: 2,
  FLOW_BALANCE_DRIFT: 10,
  FLOW_BALANCE_STALE: 4,
  FLOW_APPROVAL_OVER_CAP: 2,
  FLOW_PROMPT_MISMATCH: 2,
  FLOW_FIRST_RUN_SMOKE_ONLY: 2,
  FLOW_SLUG_INVALID: 2,
  FLOW_COUNT_OUT_OF_RANGE: 2,
  FLOW_PRIORITY_INVALID: 2,
  FLOW_ATTEMPT_INVALID: 2,
  FLOW_PLAN_MISSING: 2,
  FLOW_PLAN_STALE: 2,
  FLOW_RUN_NOT_FOUND: 2,
  FLOW_APPROVAL_NOT_FOUND: 2,
  FLOW_NO_PENDING_JOB: 2,
  FLOW_ATTEMPTS_EXHAUSTED: 2,
  FLOW_ASSET_NOT_FOUND: 2,
  FLOW_QC_INCOMPLETE: 2,
  FLOW_REDACT_FAILED: 6,
  FLOW_ARGS: 2,
};

export class FlowError extends Error {
  constructor(code, message = '', details = null) {
    super(message || code);
    this.name = 'FlowError';
    this.code = code;
    this.details = details;
    this.exitCode = EXIT_BY_CODE[code] ?? EXIT.BAD_INPUT;
  }
}

export function exitCodeFor(code) {
  return EXIT_BY_CODE[code] ?? EXIT.BAD_INPUT;
}

/** 错误码 → 人话（自检表 / 报告用） */
export const CODE_MEANING = {
  FLOW_LOGIN_REQUIRED: '未登录 / 登录过期（请本人在 ego-browser 登录）',
  FLOW_UNAVAILABLE: '无权限 / 地区 / 年龄限制 / 无 ego-browser',
  FLOW_MODEL_UNAVAILABLE: 'config 的模型不在 UI 列表',
  FLOW_CREDITS_INSUFFICIENT: '降到最低档仍不够 → flow_deferred',
  FLOW_MONTHLY_NOT_AUTHORIZED: '要用月额但未授权',
  FLOW_MONTHLY_BUDGET_EXHAUSTED: '月额预算到顶',
  FLOW_APPROVAL_REQUIRED: '没有有效 approval',
  FLOW_APPROVAL_EXPIRED: 'approval 过期 / digest 不符',
  FLOW_PRICE_MISMATCH: 'UI 报价 ≠ 估算',
  FLOW_BALANCE_UNREADABLE: '余额读不出',
  FLOW_UI_MISMATCH: 'UI 文案 / 元素对不上',
  FLOW_CHARGE_MISMATCH: '实扣 ≠ 估算',
  FLOW_BUSY: '有活锁',
  FLOW_QC_REJECTED: '质检不过',
  FLOW_PROMPT_MISSING: '事件缺 asset.flow.prompt',
  FLOW_SHOT_NOT_ELIGIBLE: '命中硬禁用清单',
  FLOW_NEEDCLASS_MISSING: 'asset.flow.needClass 缺失',
  FLOW_SEARCH_EVIDENCE_MISSING: 'asset.search 空 / 缺',
  FLOW_DURATION_OUT_OF_RANGE: 'durationS 不在 [minDurationS,15]',
  FLOW_BALANCE_DRIFT: '余额比 expected 少（外部扣费）',
  FLOW_BALANCE_STALE: 'balance.json 过期（>30min）',
  FLOW_APPROVAL_OVER_CAP: 'approval.maxCredits 超上限',
  FLOW_PROMPT_MISMATCH: 'flow-jobs prompt 的 sha256 ≠ plan.promptSha256',
  FLOW_MONTHLY_80PCT: '月额累计 ≥ 80% 的警告',
  FLOW_REDACT_FAILED: '证据截图脱敏失败（已删除原图，禁止保留未脱敏截图）',
};
