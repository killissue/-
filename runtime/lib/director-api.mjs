import { isAbsolute, relative } from 'node:path';
import { controlAuthHeaders } from './control-auth.mjs';

export function within(base, path) {
  const rel = relative(base, path);
  return rel !== '' && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\');
}

export async function directorCall(action, args, endpoint = 'http://127.0.0.1:18735') {
  const url = new URL(endpoint);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.protocol !== 'http:') throw new Error('此脚本仅连接本机 Forma');
  const response = await fetch(new URL('/actions', url), { method: 'POST', headers: await controlAuthHeaders(url, { 'Content-Type': 'application/json' }), body: JSON.stringify({ action, args }), signal: AbortSignal.timeout(15000) });
  const payload = await response.json();
  if (!response.ok || !payload.ok) throw new Error(payload.error ?? `Forma 动作失败：${action}`);
  return payload.data;
}
