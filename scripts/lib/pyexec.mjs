import { spawnSync } from 'node:child_process';
let cached = null;
export function pythonExe() {
  if (cached !== null) return cached;
  const cand = [process.env.DSBOT_HIVE_PYTHON, ...(process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'])].filter(Boolean);
  for (const c of cand) {
    const r = spawnSync(c, ['-c', 'import sys'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    if (r.status === 0) { cached = { ok: true, exe: c }; return cached; }
  }
  cached = { ok: false, reason: 'PYTHON_MISSING' };
  return cached;
}
export function runPythonJson(args, { timeout = 5000 } = {}) {
  const p = pythonExe();
  if (!p.ok) return { ok: false, reason: p.reason };
  const r = spawnSync(p.exe, ['-I', '-X', 'utf8', ...args], { encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 });
  let data = null;
  try { data = JSON.parse(String(r.stdout || '')); } catch {}
  if (r.error) return { ok: false, reason: r.error.message || String(r.error), data };
  if (r.status !== 0) {
    // CLI 以非零退出报告「明确判红」时仍带完整 JSON（如 ACL 不合格的 paths[]）；
    // 只有拿不到 JSON 才视为探测不可用（null + warning），不能把 false 伪装成 null。
    return { ok: false, data, status: r.status,
      reason: data?.reason || `exit ${r.status}: ${String(r.stderr || '').slice(0, 300)}` };
  }
  if (!data || typeof data !== 'object') return { ok: false, reason: 'JSON_PARSE_FAILED' };
  return { ok: true, data };
}
