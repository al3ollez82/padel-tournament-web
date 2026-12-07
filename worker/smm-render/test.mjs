// node worker/smm-render/test.mjs  -  Reel worker tests. The command builder is always tested; a real render with ffprobe
// checks (1080x1920, H.264, AAC, 30 fps, 15 to 30 s) runs when FFmpeg is installed (CI installs it).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildArgs, renderJob, wrap, SPEC } from './render.mjs';

let passed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + (e.stack || e.message)); process.exitCode = 1; } };

await test('command: every scene, the end screen and the audio go into one filter graph with the Reel spec', () => {
  const { args, total } = buildArgs({ scenes: [{ kind: 'PHOTO', file: 'a.jpg', duration: 6, motion: 'ZOOM_OUT', transition: 'FADE', textFile: 't.txt' }, { kind: 'VIDEO', file: 'b.mp4', start: 2, duration: 8 }],
    end: { seconds: 2.5, textFile: 'e.txt' }, logo: 'logo.png', music: 'm.mp3', brand: { black: '#171717' } }, 'out.mp4');
  assert.equal(total, 16.5);
  const fc = args[args.indexOf('-filter_complex') + 1];
  assert.match(fc, /zoompan=z='if\(eq\(on,0\),1\.25/); assert.match(fc, /concat=n=3:v=1:a=0/); assert.match(fc, /overlay=/); assert.match(fc, /expansion=none/);
  assert.match(fc, /afade=t=out:st=15/); assert.ok(args.includes('libx264') && args.includes('aac') && args.includes('+faststart'));
  assert.deepEqual(args.slice(args.indexOf('-ss'), args.indexOf('-ss') + 4), ['-ss', '2', '-t', '9']);
  assert.ok(args.includes('anullsrc=r=44100:cl=stereo') === false);
  const silent = buildArgs({ scenes: [{ kind: 'PHOTO', file: 'a.jpg', duration: 13 }], end: { seconds: 2 } }, 'o.mp4');
  assert.ok(silent.args.includes('anullsrc=r=44100:cl=stereo'), 'no music: a silent AAC track');
  assert.equal(wrap('one two three four five six seven', 10), 'one two\nthree four\nfive six\nseven');
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;
if (!hasFfmpeg) console.log('  --  FFmpeg not installed: the real render test is skipped');
else await test('render: photos, a video clip, text, logo and music become a Reel that passes ffprobe', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'smm-test-')), src = path.join(dir, 'src');
  spawnSync('mkdir', ['-p', src]);
  const ff = (...a) => assert.equal(spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...a]).status, 0, a.join(' '));
  ff('-f', 'lavfi', '-i', 'testsrc=s=1600x1200', '-frames:v', '1', path.join(src, 'p.jpg'));
  ff('-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=25', '-t', '3', '-pix_fmt', 'yuv420p', path.join(src, 'v.mp4'));
  ff('-f', 'lavfi', '-i', 'sine=f=440:d=4', path.join(src, 'm.m4a'));
  ff('-f', 'lavfi', '-i', 'color=c=red:s=400x200', '-frames:v', '1', path.join(src, 'l.png'));
  const io = { download: (u, f) => copyFile(path.join(src, u), f) };
  const r = await renderJob({ scenes: [{ kind: 'PHOTO', url: 'p.jpg', duration: 5, motion: 'ZOOM_IN', transition: 'FADE', text: '50% off: "quotes" & colons' },
    { kind: 'VIDEO', url: 'v.mp4', start: 1, duration: 6, transition: 'CUT' }, { kind: 'PHOTO', url: 'p.jpg', duration: 4, motion: 'PAN_RIGHT' }],
    end: { seconds: 2.5, text: 'See you on court', handle: '@JVT.PAdel.Lovers' }, logoUrl: 'l.png', musicUrl: 'm.m4a' }, dir, io);
  assert.equal(r.ok, true, r.log);
  assert.equal(r.probe.width, SPEC.width); assert.equal(r.probe.height, SPEC.height); assert.equal(r.probe.vcodec, 'h264'); assert.equal(r.probe.acodec, 'aac'); assert.equal(r.probe.fps, 30);
  assert.ok(r.probe.duration >= 17 && r.probe.duration <= 18, String(r.probe.duration));
  const short = await renderJob({ scenes: [{ kind: 'PHOTO', url: 'p.jpg', duration: 3 }], end: { seconds: 2 } }, dir, io);
  assert.equal(short.ok, false); assert.match(short.log, /length/, 'a Reel under 15 s is refused');
  await rm(dir, { recursive: true, force: true });
});
console.log(passed + ' worker tests passed');
