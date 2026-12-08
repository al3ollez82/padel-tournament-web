// Social Media Manager Reel render worker (26bj-1, phase 5). Node 20+ and FFmpeg; no npm packages.
// Supabase edge functions cannot run FFmpeg, so this small program runs somewhere else (a container that scales to zero,
// e.g. an Azure Container Apps Job or a Google Cloud Run Job, or the GitHub Actions workflow .github/workflows/smm-render.yml).
//
// It only talks to the "smm" edge function, with its own secret (SMM_WORKER_SECRET). It never holds a database key,
// a storage key or an Instagram token: the function hands it signed links to download the chosen photos, videos, music
// and logo, and two one-time signed links to upload the finished MP4 and its cover JPEG.
//
//   SMM_URL=https://<project>.supabase.co/functions/v1/smm SMM_WORKER_SECRET=... node worker/smm-render/render.mjs
//   options: --once (one job, then stop: the default)  --loop (keep polling, for a long-running host)  --max N (jobs per run)
//   env: SMM_FONT (a .ttf font; default DejaVu Sans Bold), SMM_FFMPEG / SMM_FFPROBE (binaries), SMM_TMP (work folder)
//
// Output, always: 1080x1920 (9:16), H.264 + AAC, 30 fps, 15 to 30 seconds, MP4 with faststart, plus a cover JPEG.

import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const SPEC = { width: 1080, height: 1920, fps: 30, minSeconds: 15, maxSeconds: 30 };
const FONT = process.env.SMM_FONT || '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const FFMPEG = process.env.SMM_FFMPEG || 'ffmpeg', FFPROBE = process.env.SMM_FFPROBE || 'ffprobe';
const hex = (c, d) => (/^#[0-9a-fA-F]{6}$/.test(c || '') ? '0x' + c.slice(1) : d);
const n2 = (x) => Number(x).toFixed(3).replace(/\.?0+$/, '') || '0';

/**
 * Builds the FFmpeg command for a job. Pure: no files are touched, so it is tested without FFmpeg.
 * job.scenes: [{ kind: 'PHOTO' | 'VIDEO', file, start, duration, motion, transition, textFile }]
 * job.end: { seconds, textFile, handleFile }, job.logo: file or '', job.music: file or '', job.brand: { black, yellow, white }.
 */
export function buildArgs(job, out) {
  const W = SPEC.width, H = SPEC.height, R = SPEC.fps, args = ['-y', '-hide_banner', '-loglevel', 'error'], f = [], labels = [];
  const black = hex(job.brand && job.brand.black, '0x171717'), yellow = hex(job.brand && job.brand.yellow, '0xF5C928'), white = hex(job.brand && job.brand.white, '0xFFFFFF');
  const text = (file, y, size, color) => `drawtext=fontfile='${FONT}':textfile='${file}':fontsize=${size}:fontcolor=${color}:x=(w-text_w)/2:y=${y}:expansion=none:box=1:boxcolor=${black}@0.65:boxborderw=24:line_spacing=10`;
  let idx = 0;
  job.scenes.forEach((s, i) => {
    const d = Number(s.duration), frames = Math.round(d * R);
    if (s.kind === 'VIDEO') args.push('-ss', n2(s.start || 0), '-t', n2(d + 1), '-i', s.file);
    else args.push('-i', s.file);
    const chain = [];
    if (s.kind === 'VIDEO') {
      chain.push(`scale=${W}:${H}:force_original_aspect_ratio=increase`, `crop=${W}:${H}`, 'setsar=1', `fps=${R}`, `tpad=stop_mode=clone:stop_duration=${n2(d)}`);
    } else {
      // A still photo: scaled up first so the slow zoom or pan stays sharp, then zoompan makes the frames.
      const Z = { ZOOM_IN: "min(zoom+0.0012,1.25)", ZOOM_OUT: "if(eq(on,0),1.25,max(zoom-0.0012,1))", PAN_LEFT: '1.2', PAN_RIGHT: '1.2', NONE: '1' }[s.motion] || "min(zoom+0.0012,1.25)";
      const X = s.motion === 'PAN_LEFT' ? `(iw-iw/zoom)*(1-on/${frames})` : s.motion === 'PAN_RIGHT' ? `(iw-iw/zoom)*on/${frames}` : 'iw/2-(iw/zoom/2)';
      chain.push(`scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase`, `crop=${W * 2}:${H * 2}`, 'setsar=1', `zoompan=z='${Z}':x='${X}':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=${R}`);
    }
    chain.push(`trim=duration=${n2(d)}`, 'setpts=PTS-STARTPTS', 'format=yuv420p');
    if (s.textFile) chain.push(text(s.textFile, 'h-text_h-260', 64, white));
    if (s.transition === 'FADE') { chain.push(`fade=t=in:st=0:d=0.35`); chain.push(`fade=t=out:st=${n2(Math.max(0, d - 0.35))}:d=0.35`); }
    f.push(`[${idx}:v]${chain.join(',')}[v${i}]`); labels.push(`[v${i}]`); idx++;
  });
  // End screen: JVT black, logo, closing line and the account handle.
  const E = Number(job.end.seconds) || 2.5;
  args.push('-f', 'lavfi', '-t', n2(E), '-i', `color=c=${black}:s=${W}x${H}:r=${R}`);
  const endIn = idx++;
  let endChain = `[${endIn}:v]format=yuv420p`;
  if (job.logo) {
    args.push('-loop', '1', '-t', n2(E), '-i', job.logo);
    const logoIn = idx++;
    f.push(`[${logoIn}:v]scale=620:-1,format=rgba[logo]`);
    f.push(`${endChain}[endbg]`);
    endChain = `[endbg][logo]overlay=(W-w)/2:(H-h)/2-220:shortest=1,format=yuv420p`;
  }
  if (job.end.textFile) endChain += ',' + text(job.end.textFile, 'h/2+260', 70, yellow);
  if (job.end.handleFile) endChain += ',' + text(job.end.handleFile, 'h/2+420', 52, white);
  endChain += `,fade=t=in:st=0:d=0.4,trim=duration=${n2(E)},setpts=PTS-STARTPTS`;
  f.push(endChain + '[vend]'); labels.push('[vend]');
  f.push(`${labels.join('')}concat=n=${labels.length}:v=1:a=0,fps=${R},format=yuv420p[v]`);
  const total = job.scenes.reduce((a, s) => a + Number(s.duration), 0) + E;
  if (job.music) {
    args.push('-stream_loop', '-1', '-i', job.music);
    f.push(`[${idx}:a]atrim=0:${n2(total)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.5,afade=t=out:st=${n2(Math.max(0, total - 1.5))}:d=1.5,aformat=sample_rates=44100:channel_layouts=stereo[a]`);
  } else {
    args.push('-f', 'lavfi', '-t', n2(total), '-i', 'anullsrc=r=44100:cl=stereo');      // no licensed music chosen: a silent AAC track (Instagram expects audio)
    f.push(`[${idx}:a]atrim=0:${n2(total)},asetpts=PTS-STARTPTS[a]`);
  }
  idx++;
  args.push('-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', String(R), '-g', String(R * 2),
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2', '-t', n2(total), '-movflags', '+faststart', out);
  return { args, total };
}

function run(bin, args) {
  return new Promise((resolve) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; if (err.length > 20000) err = err.slice(-20000); });
    p.on('error', (e) => resolve({ code: -1, out, err: String(e && e.message) }));
    p.on('close', (code) => resolve({ code, out, err }));
  });
}

/** Checks the finished file with ffprobe against the Reel spec. Returns { ok, problems, width, height, duration, fps, vcodec, acodec }. */
export async function probe(file) {
  const r = await run(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate:format=duration', '-of', 'json', file]);
  if (r.code !== 0) return { ok: false, problems: ['ffprobe failed: ' + r.err.slice(0, 300)] };
  const j = JSON.parse(r.out || '{}'), v = (j.streams || []).find((s) => s.codec_type === 'video') || {}, a = (j.streams || []).find((s) => s.codec_type === 'audio') || {};
  const [fn, fd] = String(v.r_frame_rate || '0/1').split('/').map(Number), fps = fd ? fn / fd : 0, duration = Number((j.format || {}).duration) || 0;
  const problems = [];
  if (v.width !== SPEC.width || v.height !== SPEC.height) problems.push(`size ${v.width}x${v.height}`);
  if (v.codec_name !== 'h264') problems.push('video codec ' + v.codec_name);
  if (a.codec_name !== 'aac') problems.push('audio codec ' + a.codec_name);
  if (Math.abs(fps - SPEC.fps) > 0.01) problems.push('frame rate ' + fps);
  if (duration < SPEC.minSeconds - 0.2 || duration > SPEC.maxSeconds + 0.2) problems.push('length ' + duration.toFixed(1) + ' s');
  return { ok: !problems.length, problems, width: v.width, height: v.height, duration, fps, vcodec: v.codec_name, acodec: a.codec_name };
}

async function download(url, file) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Download failed (${r.status}).`);
  await writeFile(file, Buffer.from(await r.arrayBuffer()));
}
async function upload(url, file, type) {
  const r = await fetch(url, { method: 'PUT', headers: { 'Content-Type': type, 'x-upsert': 'true' }, body: await readFile(file) });
  if (!r.ok) throw new Error(`Upload failed (${r.status}).`);
}

/**
 * Renders one job as the smm function describes it (worker/claim) into dir. Downloads with the given fetch-based helpers.
 * Returns { ok, log, out, cover, probe }.
 */
export async function renderJob(job, dir, io = { download, upload }, progress = async () => {}) {
  await progress('DOWNLOADING', `${job.scenes.length} scenes`);
  const local = { scenes: [], end: { seconds: job.end && job.end.seconds }, logo: '', music: '', brand: job.brand || {} };
  for (const [i, s] of job.scenes.entries()) {
    const file = path.join(dir, `scene${i}` + (s.kind === 'VIDEO' ? '.mp4' : '.img'));
    await io.download(s.url, file);
    let textFile = '';
    if (s.text) { textFile = path.join(dir, `text${i}.txt`); await writeFile(textFile, wrap(s.text, 26)); }
    local.scenes.push({ kind: s.kind, file, start: s.start || 0, duration: s.duration, motion: s.motion, transition: s.transition, textFile });
  }
  if (job.logoUrl) { local.logo = path.join(dir, 'logo.img'); await io.download(job.logoUrl, local.logo); }
  if (job.musicUrl) { local.music = path.join(dir, 'music.audio'); await io.download(job.musicUrl, local.music); }
  if (job.end && job.end.text) { local.end.textFile = path.join(dir, 'end.txt'); await writeFile(local.end.textFile, wrap(job.end.text, 24)); }
  if (job.end && job.end.handle) { local.end.handleFile = path.join(dir, 'handle.txt'); await writeFile(local.end.handleFile, job.end.handle); }
  const out = path.join(dir, 'reel.mp4'), cover = path.join(dir, 'cover.jpg');
  const { args, total } = buildArgs(local, out);
  await progress('RENDERING', `${total.toFixed(1)} s`);
  const r = await run(FFMPEG, args);
  if (r.code !== 0) return { ok: false, log: 'FFmpeg failed:\n' + r.err.slice(-4000) };
  const p = await probe(out);
  if (!p.ok) return { ok: false, log: 'The Reel does not meet the spec: ' + p.problems.join(', '), probe: p };
  const c = await run(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-ss', '1', '-i', out, '-frames:v', '1', '-q:v', '3', cover]);
  if (c.code !== 0) return { ok: false, log: 'Cover failed:\n' + c.err.slice(-2000) };
  return { ok: true, log: `Rendered ${p.width}x${p.height}, ${p.duration.toFixed(1)} s, ${p.vcodec}/${p.acodec}, ${p.fps} fps.`, out, cover, probe: p };
}

/** Breaks a caption line into short lines so it fits the 1080 px width. */
export function wrap(t, max) {
  const words = String(t || '').replace(/\s+/g, ' ').trim().split(' '), lines = [];
  let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
  if (cur) lines.push(cur);
  return lines.slice(0, 4).join('\n');
}

async function callSmm(body) {
  let r;
  try { r = await fetch(process.env.SMM_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ workerSecret: process.env.SMM_WORKER_SECRET }, body)) }); }
  catch (e) { throw new Error(`smm ${body.action}: cannot reach SMM_URL (${(e && e.message) || e}). It must be https://<project>.supabase.co/functions/v1/smm`); }
  const j = await r.json().catch(() => ({}));
  // v26bq: say which setting is wrong, so the GitHub Actions log explains a failed run
  if (r.status === 401) throw new Error(`smm ${body.action}: HTTP 401 ${j.error || ''} The SMM_WORKER_SECRET given to the worker is not the smm function's SMM_WORKER_SECRET (or the function has none).`);
  if (r.status === 404 && !j.error) throw new Error(`smm ${body.action}: HTTP 404. SMM_URL does not point at the smm function (https://<project>.supabase.co/functions/v1/smm), or the function is not deployed.`);
  if (!r.ok && r.status !== 204) throw new Error(`smm ${body.action}: HTTP ${r.status} ${j.error || ''}`);
  return j;
}
/** v26bq: tells the function what the worker is doing; false when the job was stopped or timed out (the worker then gives up on it). */
async function report(jobId, stage, note) {
  try { const r = await callSmm({ action: 'worker/progress', jobId, stage, note }); return r.running !== false; } catch (e) { console.log(`${jobId}: progress not sent (${e.message})`); return true; }
}

/** Claims and renders up to max jobs. Returns the number done. */
export async function work({ max = 1, loop = false } = {}) {
  let done = 0;
  for (;;) {
    const c = await callSmm({ action: 'worker/claim', worker: process.env.HOSTNAME || 'worker' });
    if (!c.job) { if (loop) { await new Promise((r) => setTimeout(r, 15000)); continue; } break; }
    const job = c.job, dir = await mkdtemp(path.join(process.env.SMM_TMP || tmpdir(), 'reel-'));
    let res, stopped = false;
    console.log(`${job.id}: claimed (${job.scenes.length} scenes)`);
    const progress = async (stage, note) => { console.log(`${job.id}: ${stage} ${note || ''}`); if (!(await report(job.id, stage, note))) { stopped = true; throw new Error('Stopped in the app.'); } };
    try {
      res = await renderJob(job, dir, { download, upload }, progress);
      if (res.ok) { await progress('UPLOADING', ''); await upload(job.upload.videoUrl, res.out, 'video/mp4'); await upload(job.upload.coverUrl, res.cover, 'image/jpeg'); }
    } catch (e) { res = { ok: false, log: String((e && e.message) || e) }; }
    const size = res.ok ? (await stat(res.out)).size : 0;
    if (!stopped) {
      try { await callSmm({ action: 'worker/finish', jobId: job.id, ok: !!res.ok, log: res.log, duration: res.probe ? res.probe.duration : 0, bytes: size }); }
      catch (e) { console.error(`${job.id}: could not report the result: ${e.message}`); }
    }
    await rm(dir, { recursive: true, force: true });
    console.log(`${job.id}: ${stopped ? 'STOPPED' : res.ok ? 'DONE' : 'FAILED'} ${String(res.log || '').split('\n')[0]}`);
    done++;
    if (!loop && done >= max) break;
  }
  return done;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!process.env.SMM_URL || !process.env.SMM_WORKER_SECRET) { console.error('Set SMM_URL and SMM_WORKER_SECRET.'); process.exit(2); }
  const a = process.argv.slice(2), mi = a.indexOf('--max');
  work({ loop: a.includes('--loop'), max: mi >= 0 ? Number(a[mi + 1]) || 1 : (a.includes('--once') ? 1 : 10) })
    .then((n) => { console.log(n ? `${n} job(s) handled.` : 'No Reel waiting.'); })
    .catch((e) => { console.error(e.message || e); process.exit(1); });
}
