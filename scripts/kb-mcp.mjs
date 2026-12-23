#!/usr/bin/env node
// 2.14.0 · 知识库 MCP（stdio JSON-RPC 2.0；仅 public 工具 kb_search / kb_get_doc；默认零 private）。
import fs from 'node:fs';
import readline from 'node:readline';
import {searchIndex, getDoc} from './lib/kb-index.mjs';
import {assertVault} from './lib/kb-path.mjs';

const TOOLS = [
  {name: 'kb_search', description: '全文检索本地知识库（FTS5；有向量时 hybrid）', inputSchema: {type: 'object', properties: {query: {type: 'string'}, limit: {type: 'number'}}, required: ['query']}},
  {name: 'kb_get_doc', description: '按 doc_id 或 vault 相对路径取文档全文', inputSchema: {type: 'object', properties: {id: {type: 'string'}}, required: ['id']}},
];

export function mcpHandle(req, ctx) {
  const {id, method, params} = req || {};
  if (method === 'initialize') return {jsonrpc: '2.0', id, result: {protocolVersion: '2024-11-05', capabilities: {tools: {}}, serverInfo: {name: 'dsbot-hive-kb', version: '2.14.0'}}};
  if (method === 'notifications/initialized' || id === undefined) return null;
  if (method === 'tools/list') return {jsonrpc: '2.0', id, result: {tools: TOOLS}};
  if (method === 'tools/call') {
    const a = params && params.arguments || {};
    try {
      if (params.name === 'kb_search') {
        const r = searchIndex({stateDir: ctx.stateDir, query: a.query ?? '', limit: a.limit ?? 10});
        return {jsonrpc: '2.0', id, result: {content: [{type: 'text', text: JSON.stringify({items: r.hits, total: r.total, mode: r.mode})}], isError: false}};
      }
      if (params.name === 'kb_get_doc') {
        const d = getDoc(ctx.stateDir, a.id, {vault: ctx.vault, state: ctx.state});
        return {jsonrpc: '2.0', id, result: {content: [{type: 'text', text: JSON.stringify({doc_id: d.doc_id, title: d.title, rel_path: d.rel_path, body_markdown: d.body_markdown})}], isError: false}};
      }
      return {jsonrpc: '2.0', id, error: {code: -32602, message: 'unknown tool'}};
    } catch (e) {
      return {jsonrpc: '2.0', id, result: {content: [{type: 'text', text: String(e.message || e)}], isError: true}};
    }
  }
  return {jsonrpc: '2.0', id, error: {code: -32601, message: 'method not found'}};
}

export function runKbMcp({stateDir, vault, state = null}) {
  return new Promise((resolve) => {
    try { assertVault(vault, state); } catch (e) { process.stderr.write('kb-mcp: ' + String(e.message || e) + '\n'); process.exit(1); }
    const ctx = {stateDir, vault, state};
    const rl = readline.createInterface({input: process.stdin, crlfDelay: Infinity});
    rl.on('line', (line) => {
      if (!line.trim()) return;
      let req; try { req = JSON.parse(line); } catch { return; }
      const resp = mcpHandle(req, ctx);
      if (resp) process.stdout.write(JSON.stringify(resp) + '\n');
    });
    rl.on('close', () => resolve());
  });
}

const isMain = process.argv[1] && process.argv[1].endsWith('kb-mcp.mjs');
if (isMain) {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
  const fsx = fs; let st = null;
  try { st = JSON.parse(fsx.readFileSync(process.env.HOME + '/.dsbot-hive/state.json', 'utf8')); } catch {}
  const stateDir = opt('--state', (process.env.HOME || '') + '/.dsbot-hive/kb');
  const vault = opt('--vault', st && st.vaultPath || '');
  runKbMcp({stateDir, vault, state: st});
}
