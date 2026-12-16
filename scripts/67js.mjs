import { spawn, execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { basename, isAbsolute, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { root, runtimeOptions, McpSession, toolData } from './lib/67js-runtime.mjs';

export function within(base, path) {
  const rel = relative(base, path);
  return rel !== '' && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\');
}

export function deliveryDirectory(output, projectRoot = root) {
  const base = resolve(projectRoot, 'deliverables');
  mkdirSync(base, { recursive: true });
  const path = resolve(projectRoot, output ?? `deliverables/67js-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 6)}`);
  if (!within(base, path)) throw new Error('67js 产物必须保存在本项目 deliverables 的新批次目录');
  if (existsSync(path)) throw new Error('批次目录已存在；请使用新目录，保留旧画面和批注');
  mkdirSync(resolve(path, '..'), { recursive: true });
  if (!within(realpathSync(base), resolve(realpathSync(resolve(path, '..')), basename(path)))) throw new Error('批次目录不能经符号链接越出 deliverables');
  mkdirSync(path);
  return path;
}

export async function directorCall(action, args, endpoint = 'http://127.0.0.1:18735') {
  const url = new URL(endpoint);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.protocol !== 'http:') throw new Error('67js 仅连接本机 Forma');
  const response = await fetch(new URL('/actions', url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, args }), signal: AbortSignal.timeout(15000) });
  const payload = await response.json();
  if (!response.ok || !payload.ok) throw new Error(payload.error ?? `Forma 动作失败：${action}`);
  return payload.data;
}

const sha256 = data => createHash('sha256').update(data).digest('hex');
function saveJson(path, value) { writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' }); }

export function inspectRenderedVideo(options, path, expected) {
  const processOptions = { encoding: 'utf8', windowsHide: true };
  const metadata = JSON.parse(execFileSync(options.ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path], processOptions));
  const stream = metadata.streams.find(item => item.codec_type === 'video');
  if (!stream || stream.codec_name !== 'h264' || stream.width !== expected.width || stream.height !== expected.height) {
    throw new Error('视频未通过 H.264 编码与尺寸检查');
  }
  let progress;
  try {
    progress = execFileSync(options.ffmpeg, [
      '-nostdin', '-v', 'error', '-xerror', '-err_detect', 'explode',
      '-nostats', '-stats_period', '3600', '-progress', 'pipe:1',
      '-i', path, '-map', '0:v:0', '-map', '0:a?', '-fps_mode', 'passthrough', '-f', 'null', '-',
    ], { ...processOptions, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    throw new Error('视频未通过完整解码：' + (error.stderr?.trim() || error.message).slice(-2000), { cause: error });
  }
  // Count frames from the completed decode, not the MP4 header or an earlier progress report.
  let frames;
  for (const line of progress.trim().split(/\r?\n/)) {
    if (line.startsWith('frame=')) frames = Number(line.slice(6).trim());
    if (line === 'progress=continue') frames = undefined;
  }
  if (!progress.trimEnd().endsWith('\nprogress=end') || !Number.isSafeInteger(frames) || frames <= 0 || frames !== Number(expected.frameCount)) {
    throw new Error(`视频未通过完整帧数检查：预期 ${expected.frameCount}，解码得到 ${frames ?? '未知'}`);
  }
  stream.nb_read_frames = String(frames);
  return metadata;
}

function saveImage(result, filename) {
  const item = result.content?.find(item => item.type === 'image' && item.mimeType === 'image/png');
  if (!item) throw new Error('67js 未返回 PNG 图像');
  const bytes = Buffer.from(item.data, 'base64');
  if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error('67js 返回的图像不是有效 PNG');
  writeFileSync(filename, bytes, { flag: 'wx' });
  return { path: filename, bytes: bytes.length, sha256: sha256(bytes) };
}

export async function loadRecipe(values, endpoint) {
  if (Boolean(values.recipe) === Boolean(values['recipe-id'])) throw new Error('必须且只能指定 --recipe 或 --recipe-id');
  if (values['recipe-id']) {
    if (!values['project-id']) throw new Error('--recipe-id 需要 --project-id');
    const projectId = Number(values['project-id']);
    const recipeId = Number(values['recipe-id']);
    if (!Number.isSafeInteger(projectId) || projectId <= 0 || !Number.isSafeInteger(recipeId) || recipeId <= 0) throw new Error('项目与配方编号必须为正整数');
    const data = await directorCall('listRecipes3d', { project_id: projectId }, endpoint);
    const item = data.recipes.find(item => item.id === recipeId);
    if (!item || !item.valid) throw new Error('配方不属于指定项目或未通过 Forma 校验');
    return { recipe: item.recipe, source: { project_id: projectId, recipe_id: recipeId, content_hash: item.content_hash } };
  }
  const path = resolve(values.recipe);
  const bytes = readFileSync(path);
  return { recipe: JSON.parse(bytes), source: { file: path, sha256: sha256(bytes) } };
}

export async function renderRecipe(values, command) {
  const endpoint = values.director ?? process.env.DIRECTOR_URL ?? 'http://127.0.0.1:18735';
  const { recipe, source } = await loadRecipe(values, endpoint);
  if (recipe.format !== '67js.scene' || recipe.schemaVersion !== 1) throw new Error('仅支持 67js.scene schemaVersion 1 配方');
  let run;
  if (values.run) {
    const runId = Number(values.run);
    if (!Number.isSafeInteger(runId) || runId <= 0) throw new Error('执行单编号必须为正整数');
    run = (await directorCall('listRuns', { run_id: runId }, endpoint)).runs[0];
    if (!run || !['claimed', 'running'].includes(run.status)) throw new Error('只能向已领取或执行中的执行单交付');
    if (!source.project_id || run.project_id !== source.project_id) throw new Error('执行单与配方必须属于同一项目；交付请使用 --recipe-id');
    const frozen = JSON.parse(run.task_pack_json);
    assertFrozenRecipe(frozen, source);
  }
  const options = runtimeOptions();
  const output = deliveryDirectory(values.output);
  const manifest = { schemaVersion: 1, engine: '67js', version: options.version, backend: options.backend, created_at: new Date().toISOString(), source, output, checks: {}, artifacts: [] };
  saveJson(resolve(output, 'source-recipe.json'), recipe);
  const session = new McpSession(options);
  const trace = run ? (await import('./lci-trace.mjs')).traceLciTool(run.id, {
    tool: '67js', version: options.version, task_type: command === 'render' ? '3d-render' : '3d-preview',
    environment: `${process.platform}-${options.backend}`, timing: 'adapter',
  }, endpoint) : undefined;
  let traced = false;
  let sessionId;
  let jobId;
  try {
    const info = await session.initialize();
    manifest.server = info.serverInfo;
    manifest.tools = session.tools.map(tool => tool.name);
    const created = toolData(await session.call('scene_create', { recipe }));
    if (created.renderSucceeded === false) throw new Error(created.renderError ?? '场景已创建但预览渲染失败');
    sessionId = created.sessionId;
    const inspection = toolData(await session.call('scene_inspect', { sessionId }));
    saveJson(resolve(output, 'inspection.json'), inspection);
    const revision = inspection.revision;
    const look = await session.call('scene_look', { sessionId, width: 960, height: 540, ...(recipe.motion ? { motionTime: 0 } : {}) });
    manifest.preview = toolData(look);
    manifest.artifacts.push(saveImage(look, resolve(output, 'preview.png')));
    const review = await session.call('scene_review', { sessionId, expectedRevision: revision, width: 384, height: 384, shots: reviewShots(recipe.camera) });
    manifest.review = toolData(review);
    manifest.artifacts.push(saveImage(review, resolve(output, 'review.png')));
    const exported = toolData(await session.call('scene_export_recipe', { sessionId }));
    saveJson(resolve(output, 'recipe.json'), exported.recipe ?? exported);
    manifest.checks.preview = true;
    manifest.checks.review = true;

    if (command === 'render') {
      const kind = values.kind ?? 'video';
      if (!['image', 'video', 'stills'].includes(kind)) throw new Error('--kind 只能为 image、video 或 stills');
      const settings = values.settings ? JSON.parse(readFileSync(resolve(values.settings), 'utf8')) : {
        kind, width: Number(values.width ?? 640), height: Number(values.height ?? 360),
        ...(kind !== 'image' ? { duration: Number(values.duration ?? 2) } : {}),
        ...(kind === 'video' ? { fps: Number(values.fps ?? 24), encoder: 'cpu' } : {}),
        ...(recipe.timeline ? { timeline: { start: 0 } } : recipe.motion ? { motion: { start: 0 } } : {}),
      };
      manifest.settings = settings;
      const submitted = toolData(await session.call('scene_render_submit', { sessionId, expectedRevision: revision, settings }));
      jobId = submitted.jobId;
      const deadline = Date.now() + 15 * 60 * 1000;
      let state;
      do {
        await new Promise(resolve => setTimeout(resolve, 5000));
        state = toolData(await session.call('scene_render_status', { jobId }));
        process.stderr.write(`67js ${state.state}: ${state.frames ?? 0}/${state.frameCount ?? '?'}\n`);
        if (Date.now() > deadline) throw new Error('67js 渲染超过15分钟，停止本次执行');
      } while (!['completed', 'failed', 'cancelled', 'interrupted'].includes(state.state));
      if (state.state !== 'completed') throw new Error(`67js 渲染失败：${JSON.stringify(state)}`);
      const result = toolData(await session.call('scene_render_result', { jobId, response_format: 'detailed' }));
      manifest.render = result;
      saveJson(resolve(output, 'render-result.json'), result);
      for (const artifact of result.artifacts ?? []) {
        const path = resolve(artifact.path);
        if (!within(realpathSync(options.jobs), realpathSync(path))) throw new Error('引擎返回的产物越出专用任务目录');
        const bytes = readFileSync(path);
        if (artifact.sha256 && sha256(bytes) !== artifact.sha256) throw new Error('引擎产物哈希不一致');
        const destination = resolve(output, basename(path));
        copyFileSync(path, destination, 1);
        manifest.artifacts.push({ path: destination, bytes: bytes.length, sha256: sha256(bytes) });
      }
      const media = manifest.artifacts.find(item => /\.(mp4|png|exr)$/i.test(item.path) && !/\/(preview|review)\.png$/.test(item.path.replaceAll('\\', '/')));
      if (!media) throw new Error('67js 渲染完成但没有可交付媒体文件');
      if (settings.kind === 'video') {
        const video = manifest.artifacts.find(item => item.path.endsWith('.mp4'));
        if (!video) throw new Error('渲染未返回MP4');
        manifest.media = inspectRenderedVideo(options, video.path, {
          frameCount: state.frameCount, width: result.metrics.width, height: result.metrics.height,
        });
        manifest.checks.videoDecoded = true;
      }
      manifest.checks.render = true;
      // 文件已复制并校验，才允许释放引擎临时产物。
      await session.call('scene_render_release', { jobId });
      jobId = undefined;
    }
    saveJson(resolve(output, 'manifest.json'), manifest);
    if (trace) {
      const traceRef = path => relative(root, path).replaceAll('\\', '/');
      await trace('success', { evidence: traceRef(resolve(output, 'manifest.json')), artifacts: manifest.artifacts.map(item => ({
        id: sha256(`${traceRef(item.path)}:${item.sha256}`).slice(0, 32), ref: traceRef(item.path), sha256: item.sha256,
      })) });
      traced = true;
    }
    if (run) {
      const latest = await loadRecipe(values, endpoint);
      if (latest.source.content_hash !== source.content_hash) throw new Error('渲染期间配方有变化；已保留产物，请按新要求复核后交付');
      const refs = manifest.artifacts.map(item => ({ label: basename(item.path), ref: relative(root, item.path).replaceAll('\\', '/') }));
      refs.push({ label: '67js 配方', ref: relative(root, resolve(output, 'recipe.json')).replaceAll('\\', '/') }, { label: '67js 执行证据', ref: relative(root, resolve(output, 'manifest.json')).replaceAll('\\', '/') });
      const delivery = await directorCall('addRunBatch', { run_id: run.id, outputs: refs, note: `67js ${options.version} / ${options.backend}，真实 MCP 预览、审核与${command === 'render' ? '渲染' : '预览'}；源配方 #${source.recipe_id}，哈希 ${source.content_hash}。技术自检不代替用户验收。` }, endpoint);
      saveJson(resolve(output, 'delivery.json'), delivery);
    }
    return { output, manifest: resolve(output, 'manifest.json'), artifacts: manifest.artifacts.map(item => item.path), media: manifest.media?.streams?.filter(item => item.codec_type === 'video').map(item => ({ codec: item.codec_name, width: item.width, height: item.height, frames: item.nb_read_frames, fps: item.r_frame_rate, duration: item.duration })) };
  } catch (error) {
    if (trace && !traced) await trace('failed', { error_code: 'adapter_failed' });
    saveJson(resolve(output, 'failure.json'), { error: error.message, stderr: session.stderr, manifest });
    throw error;
  } finally {
    if (jobId) {
      try { await session.call('scene_render_cancel', { jobId }); } catch { /* retain job evidence */ }
    }
    if (sessionId) { try { await session.call('scene_dispose', { sessionId }, 15000); } catch { /* close below also disposes */ } }
    await session.close();
  }
}

export function assertFrozenRecipe(frozen, source) {
  const references = frozen.index?.recipes3d;
  const reference = Array.isArray(references) && references.find(item => item.id === source.recipe_id);
  if (!reference?.content_hash) throw new Error('执行单冻结快照未引用此配方或缺少哈希；请按当前规划创建执行单，或不带 --run 先生成独立产物');
  if (reference.content_hash !== source.content_hash) throw new Error('配方已偏离执行单冻结快照，请按最新规划新建执行单');
}

export function reviewShots(partialCamera = {}) {
  const camera = { eye: [3, 2, 4], target: [0, 0.5, 0], ...partialCamera };
  const target = camera.target;
  const distance = Math.max(2, Math.hypot(...camera.eye.map((value, index) => value - target[index])));
  return [
    { label: 'Front', camera: { eye: [target[0], target[1] + distance * 0.25, target[2] + distance], target } },
    { label: 'Side', camera: { eye: [target[0] + distance, target[1] + distance * 0.25, target[2]], target } },
    { label: 'Top', camera: { eye: [target[0], target[1] + distance, target[2] + 0.01], target, up: [0, 0, -1] } },
  ];
}

export async function verifyManifest(filename) {
  if (!filename) throw new Error('verify 需要 --manifest 指向本机已完成的渲染证据');
  const options = runtimeOptions();
  const path = resolve(root, filename);
  if (!within(realpathSync(resolve(root, 'deliverables')), realpathSync(path))) throw new Error('验证证据必须在当前 Forma 交付目录');
  const bytes = readFileSync(path);
  const manifest = JSON.parse(bytes);
  if (manifest.version !== options.version || manifest.backend !== options.backend || !manifest.checks?.preview || !manifest.checks?.review || !manifest.checks?.render || !manifest.checks?.videoDecoded) throw new Error('证据未覆盖当前版本的预览、审核和视频解码');
  for (const artifact of manifest.artifacts ?? []) {
    if (!within(realpathSync(resolve(root, 'deliverables')), realpathSync(artifact.path)) || sha256(readFileSync(artifact.path)) !== artifact.sha256) throw new Error('验证产物不存在、超出交付目录或哈希已变化');
  }
  const video = manifest.artifacts?.find(artifact => artifact.path.endsWith('.mp4'));
  if (!video) throw new Error('缺少视频验证产物');
  execFileSync(options.ffmpeg, ['-v', 'error', '-i', video.path, '-f', 'null', '-'], { windowsHide: true });
  const session = new McpSession(options);
  try {
    const info = await session.initialize();
    if (info.serverInfo.version !== options.version || session.tools.length < 24) throw new Error('当前MCP版本或工具不匹配');
    const receipt = { schemaVersion: 1, version: options.version, backend: options.backend, verified_at: new Date().toISOString(), config_sha256: sha256(readFileSync(resolve(root, 'integrations/67js/config.json'))), manifest: relative(root, path).replaceAll('\\', '/'), manifest_sha256: sha256(bytes), ffmpeg: options.ffmpeg, ffprobe: options.ffprobe };
    const temporary = resolve(root, 'integrations/67js', `verified-${randomUUID()}.tmp`);
    saveJson(temporary, receipt);
    renameSync(temporary, resolve(root, 'integrations/67js/verified.json'));
    return receipt;
  } finally { await session.close(); }
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: Object.fromEntries(['recipe', 'recipe-id', 'project-id', 'run', 'output', 'settings', 'kind', 'width', 'height', 'fps', 'duration', 'director', 'manifest'].map(key => [key, { type: 'string' }])) });
  const command = positionals[0];
  if (positionals.length !== 1 || !['mcp', 'doctor', 'preview', 'render', 'verify'].includes(command)) throw new Error('用法：node scripts/67js.mjs doctor | mcp | verify --manifest 证据文件 | preview/render --project-id N --recipe-id N [--run N] [--kind image/video] [--output deliverables/新目录]');
  if (command === 'verify') { console.log(JSON.stringify(await verifyManifest(values.manifest), null, 2)); return; }
  if (command === 'mcp') {
    const options = runtimeOptions(root, 'mcp');
    const child = spawn(options.command, options.args, { cwd: root, stdio: 'inherit', windowsHide: true, shell: false });
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
    child.once('error', error => { console.error(error.message); process.exitCode = 1; });
    child.once('exit', code => { process.exitCode = code ?? 1; });
    return;
  }
  if (command === 'doctor') {
    const options = runtimeOptions();
    const session = new McpSession(options);
    try {
      const info = await session.initialize();
      const required = ['scene_create', 'scene_look', 'scene_review', 'scene_render_submit', 'scene_render_status', 'scene_render_result'];
      if (required.some(name => !session.tools.some(tool => tool.name === name))) throw new Error('67js 工具不完整');
      console.log(JSON.stringify({ ok: true, server: info.serverInfo, backend: options.backend, browser: options.browser, tools: session.tools.map(tool => tool.name) }, null, 2));
    } finally { await session.close(); }
    return;
  }
  console.log(JSON.stringify(await renderRecipe(values, command), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
