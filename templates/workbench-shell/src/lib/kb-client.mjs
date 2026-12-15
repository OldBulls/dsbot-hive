import { HttpKbAdapter } from '../adapters/kb/http.mjs';

/**
 * 兼容旧引用名的 HTTP 知识库客户端门面，底层实现已迁至 src/adapters/kb/http.mjs。
 */
export class KbClient extends HttpKbAdapter {}
