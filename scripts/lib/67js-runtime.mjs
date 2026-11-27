import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { constants, setPriority } from 'node:os';
import { randomUUID } from 'node:crypto';

export const root = fileURLToPath(new URL('../..', import.meta.url));

export function runtimeOptions(projectRoot = root, mode = 'cli', dataDirectory = resolve(projectRoot, 'data')) {
  const directory = resolve(projectRoot, 'integrations/67js');
  const config = JSON.parse(readFileSync(resolve(directory, 'config.json'), 'utf8'));
  if (config.schemaVersion !== 1 || config.packageVersion !== '0.19.0' || !['cpu', 'gpu'].includes(config.backend) || !Number.isInteger(config.memory) || config.memory < 32 || config.memory > 384) throw new Error('67js 运行配置无效');
  const require = createRequire(resolve(directory, 'package.json'));
  const version = JSON.parse(readFileSync(resolve(directory, 'node_modules/67js/package.json'), 'utf8')).version;
  if (version !== config.packageVersion) throw new Error(`67js 版本不匹配：需要 ${config.packageVersion}，实际 ${version}`);
  const executable = resolve(directory, 'node_modules/67js/bin/67js-mcp.mjs');
  const ffmpeg = require('ffmpeg-static');
  const ffprobe = require('ffprobe-static').path;
  for (const path of [config.browser, executable, ffmpeg, ffprobe]) if (!existsSync(path)) throw new Error(`67js 依赖不存在：${path}`);
  // 67js holds an exclusive store.lock until its MCP process exits. Every
  // launch gets an independent store, including simultaneous Codex sessions.
  const jobs = resolve(dataDirectory, '67js/jobs', `${mode === 'mcp' ? 'mcp' : mode === 'studio' ? 'studio' : 'cli'}-${randomUUID()}`);
  const assets = resolve(projectRoot, 'data/67js/assets');
  const audio = resolve(projectRoot, 'data/67js/audio');
  for (const path of [jobs, assets, audio]) mkdirSync(path, { recursive: true });
  return { version, backend: config.backend, browser: config.browser, ffmpeg, ffprobe, jobs, assets, audio,
    command: process.execPath,
    args: [executable, '--backend', config.backend, '--memory', String(config.memory), '--browser', config.browser, '--jobs', jobs, '--assets', assets, '--audio', audio, '--ffmpeg', ffmpeg],
  };
}

export class McpSession {
  constructor(options) {
    this.nextId = 1;
    this.pending = new Map();
    this.stderr = '';
    this.child = spawn(options.command, options.args, { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false });
    try { setPriority(this.child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* the server also sets its priority */ }
    this.child.stderr.on('data', chunk => { this.stderr = (this.stderr + chunk).slice(-131072); });
    this.lines = createInterface({ input: this.child.stdout });
    this.lines.on('line', line => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      const waiting = this.pending.get(message.id);
      if (!waiting || message.method) return;
      this.pending.delete(message.id);
      clearTimeout(waiting.timer);
      if (message.error) waiting.reject(new Error(message.error.message));
      else waiting.resolve(message.result);
    });
    const rejectPending = error => {
      for (const waiting of this.pending.values()) { clearTimeout(waiting.timer); waiting.reject(error); }
      this.pending.clear();
    };
    this.child.on('error', rejectPending);
    this.child.on('exit', code => rejectPending(new Error(`67js MCP 已退出（${code}）：${this.stderr.slice(-2000)}`)));
  }

  request(method, params, timeout = 120000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`67js 调用超时：${method}`)); }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n', error => {
        if (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
      });
    });
  }

  async initialize(timeout = 120000) {
    this.info = await this.request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'director-desk-67js', version: '1.0.0' } }, timeout);
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    this.tools = (await this.request('tools/list', {}, timeout)).tools;
    return this.info;
  }

  async call(name, args = {}, timeout) {
    if (!this.tools?.some(tool => tool.name === name)) throw new Error(`67js 未提供工具：${name}`);
    // 0.19.0 exports automatic fog as null, but its MCP create schema only
    // accepts a number. Omitting the field restores the same automatic fog.
    if (name === 'scene_create' && args.recipe?.environment?.fogDensity === null) {
      const { fogDensity, ...environment } = args.recipe.environment;
      args = { ...args, recipe: { ...args.recipe, environment } };
    }
    const result = await this.request('tools/call', { name, arguments: args }, timeout);
    if (result.isError) throw new Error(`${name}：${result.content?.filter(item => item.type === 'text').map(item => item.text).join('\n')}`);
    return result;
  }

  async close() {
    if (!this.child.pid) { this.lines.close(); return; }
    if (this.child.exitCode !== null || this.child.signalCode !== null) return;
    const exited = new Promise(resolve => this.child.once('exit', resolve));
    this.child.stdin.end();
    const timeout = setTimeout(() => this.child.kill(), 10000);
    await exited;
    clearTimeout(timeout);
    this.lines.close();
  }
}

export function toolData(result) {
  if (result.structuredContent) return result.structuredContent;
  for (const item of result.content ?? []) {
    if (item.type === 'text') { try { return JSON.parse(item.text); } catch { /* try another content block */ } }
  }
  throw new Error('67js 未返回可解析的结构化结果');
}
