#!/usr/bin/env node
/**
 * dsbot-hive: 发版前 CI 脱敏扫描脚本
 * 硬阻断：个人隐私词、本机绝对用户名路径、真实公网 IPv4、私域域名/链接、明文密钥模式。
 * 精确白名单仅放行公开作者署名（剔除该精确子串后再跑黑名单）；容忍 .ps1 的 UTF-8 BOM；输出 skippedNonTextFiles 列表供核查。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

const TEXT_EXTS = new Set([
  '.md', '.txt', '.json', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.sql',
  '.html', '.css', '.svg', '.xml', '.tmpl', '.plist', '.service', '.webmanifest',
  '.sh', '.ps1', '.yml', '.yaml', '.toml', '.env', '.gitignore',
]);

function b64(s) {
  return Buffer.from(s, 'base64').toString('utf8');
}

// 唯一允许的公开作者署名 + 面向共学会员的公开产品指引词精确白名单（编码存储避免字面量残留）
const PUBLIC_ALLOWLIST = [
  b64('5b6u5L+h5YWs5LyX5Y+377ya56iL6Ie755qEQUnnrJTorrA='),
  b64('WFBBTl9NQ1BfVE9LRU4='),
  b64('eHBhbl9tY3Bf'),
  b64('WFBBTiDkuKrkurrkuK3lv4M='),
  b64('WFBBTuS4quS6uuS4reW/gw=='),
  b64('WFBBTiBNQ1A='),
  b64('WFBBTk1DUA=='),
  b64('eHBhbi1tY3A='),
  b64('WFBBTiDkvJrlkZg='),
  b64('WFBBTuS8muWRmA=='),
  b64('WFBBTiDnvZHnm5g='),
  b64('WFBBTue9keebmA=='),
  b64('5ZCN56ew77yaeHBhbg=='),
  b64('czQteHBhbg=='),
  b64('bmV0d29yazogeyB4cGFu'),
];

const FORBIDDEN_LITERALS = [
  // personal-name 已移除：作者选择公开署名，真名仅出现在公众号名「程臻的AI笔记」中
  { id: 'local-user', text: b64('emFpaHVpbG91') },
  { id: 'private-kb', text: b64('Q2hlbmdaaGVuS0I=') },
  { id: 'private-pms', text: b64('Q2hlbmdaaGVuUE1T') },
  { id: 'nas-brand-zh', text: b64('5oeS54yr') },
  { id: 'nas-brand-en', text: b64('bGF6eWNhdA==') },
  { id: 'private-brand-1', text: b64('WFBBTg=='), wordBoundary: true },
  { id: 'private-repo-1', text: b64('cGFuX2h1Yg==') },
  { id: 'private-repo-2', text: b64('cGFuLWh1Yg==') },
  // 内部系统代码标识：库表前缀、包名、接口路由、升级脚本路径，防止内部调研稿被带出
  { id: 'internal-db-prefix-1', text: b64('Yl9wYW5f') },
  { id: 'internal-db-prefix-2', text: b64('Yl9mZWlzaHVf') },
  { id: 'internal-java-pkg', text: b64('cGx1cy5ydW95aQ==') },
  { id: 'internal-sql-dir', text: b64('c2NyaXB0L3NxbC91cGdyYWRlLw==') },
  { id: 'private-domain-1', text: b64('bm92YXBpLmNj') },
  { id: 'private-domain-2', text: b64('Y2hlbmd6aGVuLnZpcA==') },
  { id: 'private-domain-3', text: b64('eHBhbi5vbmU=') },
  { id: 'private-feishu', text: b64('Y2hlbmd6aGVuLWFpLmZlaXNodS5jbg==') },
  // 批 1 增补：私有服务名前缀、内网知识库/工作台专属地址、实例个人目录名（均 base64 编码）
  { id: 'private-service-prefix', text: b64('Y29tLmNoZW5nemhlbi4=') },
  { id: 'private-kb-dir', text: b64('Y2hlbmd6aGVuLWti') },
  { id: 'private-wb-dir-1', text: b64('eHBhbi13b3JrYmVuY2g=') },
  { id: 'private-wb-dir-2', text: b64('eHBhbl93b3JrYmVuY2g=') },
  { id: 'private-asset-dir', text: b64('WFBBTuWPmOeOsOWinumVvw==') },
  { id: 'private-kb-endpoint', text: b64('MTI3LjAuMC4xOjg3OTAvYXBpL3Yx') },
  { id: 'private-wb-endpoint', text: b64('MTI3LjAuMC4xOjg3OTE=') },
];

const SAFE_USER_PLACEHOLDERS = new Set([
  'user', 'username', 'yourname', 'your_name', 'your-name', 'alice', 'bob', 'demo', 'example', 'student', 'tunnel',
]);

// 仅放行 macOS 规范推荐的无空格共享工作目录 ai-team-<uid|数字>，绝不放行任意其它子路径
const SAFE_SHARED_WORKDIR_RE = new RegExp(
  ['/Users', '/Shared/ai-team-'].join('') + '(?:\\d+|<uid>|\\\\d\\+|\\$\\{uidNum\\})',
  'g'
);

const ABS_USER_PATH_RE = /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)([A-Za-z0-9._-]{2,32})(?=[/\\\s"'`]|$)/g;
const IPV4_RE = /\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g;
const PRODUCT_VERSION_PREFIX_RE = /(?:Chrome|Chromium|Firefox|Safari|ArkWeb|Edg|Opera|WebKit|HuaweiBrowser|Version)\/$/i;

function isPrivateOrDocIpv4(a, b, c, d) {
  if ([a, b, c, d].some((n) => n < 0 || n > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0 && c === 2) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return false;
}

const SECRET_PATTERNS = [
  { id: 'openai-style-key', regex: new RegExp(['s', 'k-'].join('') + '[A-Za-z0-9]{20,}') },
  { id: 'github-pat', regex: new RegExp(['gh', 'p_'].join('') + '[A-Za-z0-9]{20,}') },
  { id: 'aws-access-key', regex: new RegExp(['AK', 'IA'].join('') + '[0-9A-Z]{16}') },
  { id: 'private-key-pem', regex: new RegExp('-----' + ['BEG', 'IN'].join('') + ' (?:RSA |EC |OPENSSH )?' + ['PRIV', 'ATE KEY'].join('') + '-----') },
];

function isTextFile(filePath) {
  const base = path.basename(filePath);
  if (
    base === 'SKILL.lock' ||
    base === '.gitignore' ||
    base === '.gitkeep' ||
    base === 'LICENSE' ||
    base === 'NOTICE' ||
    base.startsWith('LICENSE-')
  ) return true;
  return TEXT_EXTS.has(path.extname(base).toLowerCase());
}

function stripAllowedPublicAttribution(line) {
  let out = line;
  for (const allowed of PUBLIC_ALLOWLIST) {
    const escaped = allowed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'gi'), '');
  }
  return out;
}

function scanRepo(rootDir) {
  const findings = [];
  const skippedNonTextFiles = [];
  let filesScanned = 0;

  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === '.git' || ent.name === 'node_modules' || ent.name === 'dist' || ent.name === '.DS_Store') continue;
      const full = path.join(dir, ent.name);
      const rel = path.relative(rootDir, full);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        if (!isTextFile(full)) {
          skippedNonTextFiles.push(rel);
          continue;
        }
        const rawBuf = fs.readFileSync(full);
        if (rawBuf.includes(0)) {
          skippedNonTextFiles.push(rel);
          continue;
        }
        filesScanned++;
        let content = rawBuf.toString('utf8');
        // 允许 .ps1 UTF-8 with BOM，读前剥离首字符 BOM
        if (content.charCodeAt(0) === 0xFEFF) {
          content = content.slice(1);
        }
        const lines = content.split(/\r?\n/);

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const stripped = stripAllowedPublicAttribution(line);
          const lower = stripped.toLowerCase();

          for (const item of FORBIDDEN_LITERALS) {
            if (item.wordBoundary) {
              const escaped = item.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              if (new RegExp(`(?<![A-Za-z])${escaped}(?![A-Za-z])`, 'i').test(stripped)) {
                findings.push({ file: rel, line: i + 1, rule: item.id, detail: 'matched forbidden literal' });
              }
            } else if (lower.includes(item.text.toLowerCase())) {
              findings.push({ file: rel, line: i + 1, rule: item.id, detail: 'matched forbidden literal' });
            }
          }

          ABS_USER_PATH_RE.lastIndex = 0;
          const pathScanLine = stripped.replace(SAFE_SHARED_WORKDIR_RE, '/Users/demo/ai-team');
          let m;
          while ((m = ABS_USER_PATH_RE.exec(pathScanLine)) !== null) {
            const uname = m[1].toLowerCase();
            if (!SAFE_USER_PLACEHOLDERS.has(uname)) {
              findings.push({ file: rel, line: i + 1, rule: 'abs-user-path', detail: 'username segment detected' });
            }
          }

          IPV4_RE.lastIndex = 0;
          while ((m = IPV4_RE.exec(stripped)) !== null) {
            const beforeChar = m.index > 0 ? stripped[m.index - 1] : '';
            const afterChar = stripped[m.index + m[0].length] || '';
            // 排除 SVG 路径连续小数坐标（如 .002.016.01.02.07 或含前导零 5.243.002.03）与浏览器 UA 版本号（如 Chrome/126.0.0.0）
            if (beforeChar === '.' || afterChar === '.') continue;
            if (/^0\d/.test(m[1]) || /^0\d/.test(m[2]) || /^0\d/.test(m[3]) || /^0\d/.test(m[4])) continue;
            const prefixWindow = stripped.slice(Math.max(0, m.index - 24), m.index);
            if (PRODUCT_VERSION_PREFIX_RE.test(prefixWindow)) continue;
            const [a, b, c, d] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
            if (!isPrivateOrDocIpv4(a, b, c, d)) {
              findings.push({ file: rel, line: i + 1, rule: 'public-ipv4', detail: 'non-RFC1918 IPv4 detected' });
            }
          }

          for (const sp of SECRET_PATTERNS) {
            if (sp.regex.test(stripped)) {
              findings.push({ file: rel, line: i + 1, rule: sp.id, detail: 'plaintext secret pattern detected' });
            }
          }
        }
      }
    }
  }

  walk(rootDir);
  return {
    rootDir: path.basename(rootDir),
    filesScanned,
    skippedNonTextFiles,
    hitCount: findings.length,
    findings,
  };
}

const args = process.argv.slice(2);
let rootDir = DEFAULT_ROOT;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--root') rootDir = path.resolve(args[++i] || DEFAULT_ROOT);
}

const result = scanRepo(rootDir);
console.log(JSON.stringify(result, null, 2));
if (result.hitCount > 0) {
  process.exit(1);
}
