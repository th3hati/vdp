import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TEST_INPUT = path.join(__dirname, 'test_media_input.mkv');
const TEST_OLD_OUT = path.join(__dirname, 'test_old_bug.mp4');
const TEST_FIX_OUT = path.join(__dirname, 'test_fixed.mp4');
const TEST_SEEK_OUT = path.join(__dirname, 'test_seek_fixed.mp4');
const TEST_TRANS_OUT = path.join(__dirname, 'test_transcode_fixed.mp4');
const TEST_TRANS_SEEK_OUT = path.join(__dirname, 'test_transcode_seek_fixed.mp4');

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { encoding: 'utf-8', ...opts });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed with code ${res.status}: ${res.stderr}`);
  }
  return res.stdout;
}

function probePackets(filePath, streamType) {
  const out = run('ffprobe', [
    '-v', 'error',
    '-show_packets',
    '-select_streams', streamType,
    '-show_entries', 'packet=pts_time,dts_time,duration_time',
    '-of', 'csv=p=0',
    filePath
  ]);
  const lines = out.trim().split(/\r?\n/).filter(Boolean);
  return lines.map((l) => {
    const parts = l.split(',');
    return {
      pts: parseFloat(parts[0]) || 0,
      dts: parseFloat(parts[1]) || 0,
      dur: parseFloat(parts[2]) || 0
    };
  });
}

console.log('--- 1. Generating test media file with H.264 (25fps, GOP=25, 1s keyframes) + AAC audio (5 seconds) ---');
run('ffmpeg', [
  '-y',
  '-f', 'lavfi', '-i', 'testsrc=duration=5:size=320x240:rate=25',
  '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=5',
  '-c:v', 'libx264', '-g', '25', '-keyint_min', '25', '-sc_threshold', '0',
  '-c:a', 'aac',
  TEST_INPUT
]);

const inputVideoPackets = probePackets(TEST_INPUT, 'v');
const inputAudioPackets = probePackets(TEST_INPUT, 'a');
console.log(`Input generated: ${inputVideoPackets.length} video packets (expected 125), ${inputAudioPackets.length} audio packets`);

console.log('\n--- 2. Reproducing BUG with OLD flags (-fflags +nobuffer+genpts) ---');
run('ffmpeg', [
  '-y',
  '-fflags', '+nobuffer+genpts',
  '-i', TEST_INPUT,
  '-map', '0:v:0', '-map', '0:a:0',
  '-sn', '-dn', '-map_chapters', '-1',
  '-c:v', 'copy',
  '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k',
  '-af', 'aresample=async=1',
  '-avoid_negative_ts', 'make_zero',
  '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
  '-flush_packets', '1',
  '-f', 'mp4',
  TEST_OLD_OUT
]);

const oldVideoPackets = probePackets(TEST_OLD_OUT, 'v');
const oldAudioPackets = probePackets(TEST_OLD_OUT, 'a');
console.log(`Old bug video packets count: ${oldVideoPackets.length} (LOST ${inputVideoPackets.length - oldVideoPackets.length} frames!)`);
console.log(`Old bug first video packet: PTS=${oldVideoPackets[0]?.pts.toFixed(3)}, DTS=${oldVideoPackets[0]?.dts.toFixed(3)}`);
console.log(`Old bug second video packet: PTS=${oldVideoPackets[1]?.pts.toFixed(3)}, DTS=${oldVideoPackets[1]?.dts.toFixed(3)}`);
console.log(`Old bug first audio packet: PTS=${oldAudioPackets[0]?.pts.toFixed(3)}, DTS=${oldAudioPackets[0]?.dts.toFixed(3)}`);

const oldPktGap = (oldVideoPackets[1]?.pts || 0) - (oldVideoPackets[0]?.pts || 0);
console.log(`Old bug gap between video packet 0 and packet 1: ${oldPktGap.toFixed(3)}s (~1.0s gap confirming bug!)`);
if (oldVideoPackets.length >= inputVideoPackets.length || oldPktGap < 0.5) {
  throw new Error('Expected bug to reproduce, but it did not!');
}

console.log('\n--- 3. Testing FIXED flags (-fflags +genpts without nobuffer) ---');
run('ffmpeg', [
  '-y',
  '-fflags', '+genpts',
  '-i', TEST_INPUT,
  '-map', '0:v:0', '-map', '0:a:0',
  '-sn', '-dn', '-map_chapters', '-1',
  '-c:v', 'copy',
  '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k',
  '-af', 'aresample=async=1',
  '-avoid_negative_ts', 'make_zero',
  '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
  '-flush_packets', '1',
  '-f', 'mp4',
  TEST_FIX_OUT
]);

const fixVideoPackets = probePackets(TEST_FIX_OUT, 'v');
const fixAudioPackets = probePackets(TEST_FIX_OUT, 'a');
console.log(`Fixed video packets count: ${fixVideoPackets.length} (expected 125, lost 0 frames)`);
console.log(`Fixed first video packet: PTS=${fixVideoPackets[0]?.pts.toFixed(3)}, DTS=${fixVideoPackets[0]?.dts.toFixed(3)}`);
console.log(`Fixed second video packet: PTS=${fixVideoPackets[1]?.pts.toFixed(3)}, DTS=${fixVideoPackets[1]?.dts.toFixed(3)}`);
console.log(`Fixed first audio packet: PTS=${fixAudioPackets[0]?.pts.toFixed(3)}, DTS=${fixAudioPackets[0]?.dts.toFixed(3)}`);

const fixPktGap = (fixVideoPackets[1]?.pts || 0) - (fixVideoPackets[0]?.pts || 0);
console.log(`Fixed gap between video packet 0 and packet 1: ${fixPktGap.toFixed(3)}s`);

if (fixVideoPackets.length !== inputVideoPackets.length) {
  throw new Error(`Video frame loss detected: got ${fixVideoPackets.length}, expected ${inputVideoPackets.length}`);
}

const initialAvDiff = Math.abs((fixVideoPackets[0]?.pts || 0) - (fixAudioPackets[0]?.pts || 0));
console.log(`Initial A/V PTS difference: ${(initialAvDiff * 1000).toFixed(1)}ms`);
if (initialAvDiff > 0.1) {
  throw new Error(`Initial A/V difference too large: ${initialAvDiff}s`);
}

console.log('\n--- 4. Testing Remux SEEK at non-keyframe with -noaccurate_seek ---');
run('ffmpeg', [
  '-y',
  '-noaccurate_seek',
  '-ss', '2.5',
  '-fflags', '+genpts',
  '-i', TEST_INPUT,
  '-map', '0:v:0', '-map', '0:a:0',
  '-sn', '-dn', '-map_chapters', '-1',
  '-c:v', 'copy',
  '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k',
  '-af', 'aresample=async=1',
  '-avoid_negative_ts', 'make_zero',
  '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
  '-flush_packets', '1',
  '-f', 'mp4',
  TEST_SEEK_OUT
]);

const seekVideoPackets = probePackets(TEST_SEEK_OUT, 'v');
const seekAudioPackets = probePackets(TEST_SEEK_OUT, 'a');
console.log(`Seek video packets count: ${seekVideoPackets.length}`);
console.log(`Seek first video packet: PTS=${seekVideoPackets[0]?.pts.toFixed(3)}, DTS=${seekVideoPackets[0]?.dts.toFixed(3)}`);
console.log(`Seek second video packet: PTS=${seekVideoPackets[1]?.pts.toFixed(3)}, DTS=${seekVideoPackets[1]?.dts.toFixed(3)}`);
console.log(`Seek first audio packet: PTS=${seekAudioPackets[0]?.pts.toFixed(3)}, DTS=${seekAudioPackets[0]?.dts.toFixed(3)}`);
console.log(`Seek second audio packet: PTS=${seekAudioPackets[1]?.pts.toFixed(3)}, DTS=${seekAudioPackets[1]?.dts.toFixed(3)}`);

const seekVideoGap = (seekVideoPackets[1]?.pts || 0) - (seekVideoPackets[0]?.pts || 0);
const seekAudioGap = (seekAudioPackets[1]?.pts || 0) - (seekAudioPackets[0]?.pts || 0);
console.log(`Seek video packet gap: ${seekVideoGap.toFixed(3)}s, audio packet gap: ${seekAudioGap.toFixed(3)}s`);

if (seekAudioGap > 0.1) {
  throw new Error(`Audio has a gap after seek: ${seekAudioGap}s`);
}

console.log('\n--- 5. Testing Transcoded Video (HEVC / libx264) without seek ---');
run('ffmpeg', [
  '-y',
  '-fflags', '+genpts',
  '-i', TEST_INPUT,
  '-map', '0:v:0', '-map', '0:a:0',
  '-sn', '-dn', '-map_chapters', '-1',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k',
  '-af', 'aresample=async=1',
  '-avoid_negative_ts', 'make_zero',
  '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
  '-flush_packets', '1',
  '-f', 'mp4',
  TEST_TRANS_OUT
]);

const transVideoPackets = probePackets(TEST_TRANS_OUT, 'v');
const transAudioPackets = probePackets(TEST_TRANS_OUT, 'a');
console.log(`Transcode video packets: ${transVideoPackets.length} (expected 125, lost 0 frames)`);
console.log(`Transcode first video PTS=${transVideoPackets[0]?.pts.toFixed(3)}, audio PTS=${transAudioPackets[0]?.pts.toFixed(3)}`);
if (transVideoPackets.length !== inputVideoPackets.length) {
  throw new Error(`Transcode frame loss: got ${transVideoPackets.length}, expected ${inputVideoPackets.length}`);
}

console.log('\n--- 6. Testing Transcoded Video (HEVC / libx264) WITH SEEK (accurate seek, no -noaccurate_seek) ---');
run('ffmpeg', [
  '-y',
  '-ss', '2.5',
  '-fflags', '+genpts',
  '-i', TEST_INPUT,
  '-map', '0:v:0', '-map', '0:a:0',
  '-sn', '-dn', '-map_chapters', '-1',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k',
  '-af', 'aresample=async=1',
  '-avoid_negative_ts', 'make_zero',
  '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
  '-flush_packets', '1',
  '-f', 'mp4',
  TEST_TRANS_SEEK_OUT
]);

const transSeekVideoPackets = probePackets(TEST_TRANS_SEEK_OUT, 'v');
const transSeekAudioPackets = probePackets(TEST_TRANS_SEEK_OUT, 'a');
console.log(`Transcode seek first video PTS=${transSeekVideoPackets[0]?.pts.toFixed(3)}, second video PTS=${transSeekVideoPackets[1]?.pts.toFixed(3)}`);
console.log(`Transcode seek first audio PTS=${transSeekAudioPackets[0]?.pts.toFixed(3)}, second audio PTS=${transSeekAudioPackets[1]?.pts.toFixed(3)}`);
const transSeekVideoGap = (transSeekVideoPackets[1]?.pts || 0) - (transSeekVideoPackets[0]?.pts || 0);
console.log(`Transcode seek video gap between packet 0 and 1: ${transSeekVideoGap.toFixed(3)}s`);
if (transSeekVideoGap > 0.2) {
  throw new Error(`Transcode seek has video gap: ${transSeekVideoGap}s (must not exceed 0.2s)`);
}

console.log('\n--- 7. Testing Multi-track Container Language Track Selection ---');
const TEST_MULTI_INPUT = path.join(__dirname, 'test_multi_track.mkv');
const TEST_MULTI_OUT = path.join(__dirname, 'test_multi_track_out.mp4');

// Create container with Track 0: English (500Hz), Track 1: Russian (1000Hz)
run('ffmpeg', [
  '-y',
  '-f', 'lavfi', '-i', 'testsrc=duration=3:size=320x240:rate=25',
  '-f', 'lavfi', '-i', 'sine=frequency=500:duration=3',
  '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=3',
  '-map', '0:v', '-map', '1:a', '-map', '2:a',
  '-metadata:s:a:0', 'language=eng', '-metadata:s:a:0', 'title=English',
  '-metadata:s:a:1', 'language=rus', '-metadata:s:a:1', 'title=Russian',
  '-c:v', 'libx264', '-c:a', 'aac',
  TEST_MULTI_INPUT
]);

// Map track 1 (Russian)
run('ffmpeg', [
  '-y',
  '-fflags', '+genpts',
  '-i', TEST_MULTI_INPUT,
  '-map', '0:v:0', '-map', '0:a:1?',
  '-c:v', 'copy',
  '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k',
  '-af', 'aresample=async=1',
  '-avoid_negative_ts', 'make_zero',
  '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
  '-flush_packets', '1',
  '-f', 'mp4',
  TEST_MULTI_OUT
]);

const multiVideoPackets = probePackets(TEST_MULTI_OUT, 'v');
const multiAudioPackets = probePackets(TEST_MULTI_OUT, 'a');
console.log(`Multi-track video count: ${multiVideoPackets.length}, audio count: ${multiAudioPackets.length}`);
const multiDiff = Math.abs((multiVideoPackets[0]?.pts || 0) - (multiAudioPackets[0]?.pts || 0));
console.log(`Multi-track initial A/V PTS difference: ${(multiDiff * 1000).toFixed(1)}ms`);
if (multiDiff > 0.1) {
  throw new Error(`Multi-track A/V difference too large: ${multiDiff}s`);
}

console.log('\n--- 8. Testing Unprobed Container with HEVC (No x265 in title) ---');
const TEST_HEVC_NO_NAME = path.join(__dirname, 'test_unlabeled_video.mkv');
const TEST_HEVC_OUT = path.join(__dirname, 'test_hevc_transcode.mp4');

// Create HEVC video in MKV without any 'hevc'/'x265' in filename
run('ffmpeg', [
  '-y',
  '-f', 'lavfi', '-i', 'testsrc=duration=3:size=320x240:rate=25',
  '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=3',
  '-c:v', 'libx265', '-tag:v', 'hvc1',
  '-c:a', 'aac',
  TEST_HEVC_NO_NAME
]);

// Probe should detect hevc, routing to libx264 transcode
const probeProc = run('ffprobe', [
  '-v', 'quiet',
  '-print_format', 'json',
  '-show_streams',
  TEST_HEVC_NO_NAME
]);
const probed = JSON.parse(probeProc);
const probedVideoCodec = probed.streams.find((s) => s.codec_type === 'video')?.codec_name;
console.log(`Unlabeled container probed video codec: ${probedVideoCodec}`);
if (probedVideoCodec !== 'hevc') {
  throw new Error(`Expected codec hevc, got ${probedVideoCodec}`);
}

// Transcode to libx264
run('ffmpeg', [
  '-y',
  '-fflags', '+genpts',
  '-i', TEST_HEVC_NO_NAME,
  '-map', '0:v:0', '-map', '0:a:0?',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k',
  '-af', 'aresample=async=1',
  '-avoid_negative_ts', 'make_zero',
  '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
  '-flush_packets', '1',
  '-f', 'mp4',
  TEST_HEVC_OUT
]);

const hevcVideoPackets = probePackets(TEST_HEVC_OUT, 'v');
const hevcAudioPackets = probePackets(TEST_HEVC_OUT, 'a');
console.log(`HEVC transcode video packets: ${hevcVideoPackets.length} (expected 75, lost 0)`);
const hevcDiff = Math.abs((hevcVideoPackets[0]?.pts || 0) - (hevcAudioPackets[0]?.pts || 0));
console.log(`HEVC transcode initial A/V PTS difference: ${(hevcDiff * 1000).toFixed(1)}ms`);
if (hevcVideoPackets.length !== 75 || hevcDiff > 0.1) {
  throw new Error(`HEVC transcode failed validation: len=${hevcVideoPackets.length}, diff=${hevcDiff}`);
}

console.log('\n--- 9. Testing Seek-to-zero Cycle (Seeking back to 0.0s) ---');
const TEST_SEEK_ZERO_OUT = path.join(__dirname, 'test_seek_zero.mp4');

// Remux at startSec = 0
run('ffmpeg', [
  '-y',
  '-fflags', '+genpts',
  '-i', TEST_INPUT,
  '-map', '0:v:0', '-map', '0:a:0',
  '-sn', '-dn', '-map_chapters', '-1',
  '-c:v', 'copy',
  '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k',
  '-af', 'aresample=async=1',
  '-avoid_negative_ts', 'make_zero',
  '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
  '-flush_packets', '1',
  '-f', 'mp4',
  TEST_SEEK_ZERO_OUT
]);

const zeroVideoPackets = probePackets(TEST_SEEK_ZERO_OUT, 'v');
const zeroAudioPackets = probePackets(TEST_SEEK_ZERO_OUT, 'a');
console.log(`Seek-to-zero video packets: ${zeroVideoPackets.length}, audio packets: ${zeroAudioPackets.length}`);
const zeroDiff = Math.abs((zeroVideoPackets[0]?.pts || 0) - (zeroAudioPackets[0]?.pts || 0));
console.log(`Seek-to-zero initial A/V PTS difference: ${(zeroDiff * 1000).toFixed(1)}ms`);
if (zeroVideoPackets.length !== inputVideoPackets.length || zeroDiff > 0.1) {
  throw new Error(`Seek-to-zero failed: len=${zeroVideoPackets.length}, diff=${zeroDiff}`);
}

console.log('\n--- 10. Testing MPEG-4 Part 2 (XviD / AVI) Detection & Transcode ---');
const TEST_AVI_INPUT = path.join(__dirname, 'test_xvid.avi');
const TEST_AVI_OUT = path.join(__dirname, 'test_xvid_transcode.mp4');

run('ffmpeg', [
  '-y',
  '-f', 'lavfi', '-i', 'testsrc=duration=3:size=320x240:rate=25',
  '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=3',
  '-c:v', 'mpeg4',
  '-c:a', 'aac',
  TEST_AVI_INPUT
]);

const aviProbe = JSON.parse(run('ffprobe', [
  '-v', 'quiet',
  '-print_format', 'json',
  '-show_streams',
  TEST_AVI_INPUT
]));
const aviCodec = aviProbe.streams.find((s) => s.codec_type === 'video')?.codec_name;
console.log(`AVI container probed video codec: ${aviCodec}`);
if (aviCodec !== 'mpeg4') {
  throw new Error(`Expected mpeg4, got ${aviCodec}`);
}

const aviNeedsTranscode = aviCodec !== 'h264' && aviCodec !== 'avc1';
if (!aviNeedsTranscode) {
  throw new Error('MPEG-4 should require transcode, but evaluated to false!');
}

run('ffmpeg', [
  '-y',
  '-fflags', '+genpts',
  '-i', TEST_AVI_INPUT,
  '-map', '0:v:0', '-map', '0:a:0?',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k',
  '-af', 'aresample=async=1:first_pts=0',
  '-avoid_negative_ts', 'make_zero',
  '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
  '-flush_packets', '1',
  '-f', 'mp4',
  TEST_AVI_OUT
]);

const aviVideoPackets = probePackets(TEST_AVI_OUT, 'v');
const aviAudioPackets = probePackets(TEST_AVI_OUT, 'a');
console.log(`MPEG-4 transcode video packets: ${aviVideoPackets.length} (expected 75, lost 0)`);
const aviDiff = Math.abs((aviVideoPackets[0]?.pts || 0) - (aviAudioPackets[0]?.pts || 0));
console.log(`MPEG-4 transcode initial A/V PTS difference: ${(aviDiff * 1000).toFixed(1)}ms`);
if (aviVideoPackets.length !== 75 || aviDiff > 0.1) {
  throw new Error(`MPEG-4 transcode validation failed: len=${aviVideoPackets.length}, diff=${aviDiff}`);
}

console.log('\n--- 11. Testing FFmpeg Stderr Header Regex with Stream IDs & Language Brackets ---');
const sampleStderr = `
Input #0, mpegts, from 'http://127.0.0.1:8090/stream/movie.ts':
  Duration: 01:45:30.00, start: 1.400000, bitrate: 12500 kb/s
  Program 1 
  Stream #0:0[0x1011](eng): Video: hevc (Main 10) ([36][0][0][0] / 0x0024), yuv420p10le(tv), 3840x2160, 23.98 fps
  Stream #0:1[0x1012](rus): Audio: ac3 ([129][0][0][0] / 0x0081), 48000 Hz, 5.1(side), fltp, 640 kb/s
    Metadata:
      title           : Dubbing
  Stream #0:2[0x1013](eng): Subtitle: subrip
Output #0, mp4, to 'pipe:1':
`;

const vidMatch = sampleStderr.split(/Output #0/i)[0].match(/Stream #0:\d+[^:]*:\s*Video:\s*([a-zA-Z0-9_]+)/i);
const parsedCodec = vidMatch ? vidMatch[1].toLowerCase() : 'h264';
console.log(`Parsed video codec from stream ID header: ${parsedCodec}`);
if (parsedCodec !== 'hevc') {
  throw new Error(`Expected parsed video codec hevc, got ${parsedCodec}`);
}

const audioMatch = sampleStderr.match(/Stream #0:\d+([^:]*):\s*Audio:\s*([a-zA-Z0-9_]+)(.*)/i);
const langMatch = audioMatch ? audioMatch[1].match(/\(([a-zA-Z]{2,3})\)/i) : null;
const parsedLang = langMatch ? langMatch[1].toLowerCase() : '';
const parsedAudioCodec = audioMatch ? audioMatch[2].toLowerCase() : '';
console.log(`Parsed audio codec: ${parsedAudioCodec}, lang: ${parsedLang}`);
if (parsedAudioCodec !== 'ac3' || parsedLang !== 'rus') {
  throw new Error(`Expected audio ac3/rus, got ${parsedAudioCodec}/${parsedLang}`);
}

console.log('\n--- 12. Testing AC3 5.1 Audio Downmix & first_pts=0 Anchoring ---');
const TEST_AC3_INPUT = path.join(__dirname, 'test_ac3_51.mkv');
const TEST_AC3_OUT = path.join(__dirname, 'test_ac3_51_out.mp4');

run('ffmpeg', [
  '-y',
  '-f', 'lavfi', '-i', 'testsrc=duration=3:size=320x240:rate=25',
  '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=3',
  '-filter_complex', '[1:a]pan=5.1|c0=c0|c1=c0|c2=c0|c3=0.5*c0|c4=0.7*c0|c5=0.7*c0[a]',
  '-map', '0:v', '-map', '[a]',
  '-c:v', 'libx264', '-c:a', 'ac3',
  TEST_AC3_INPUT
]);

run('ffmpeg', [
  '-y',
  '-fflags', '+genpts',
  '-i', TEST_AC3_INPUT,
  '-map', '0:v:0', '-map', '0:a:0?',
  '-c:v', 'copy',
  '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k',
  '-af', 'aresample=async=1:first_pts=0',
  '-avoid_negative_ts', 'make_zero',
  '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
  '-flush_packets', '1',
  '-f', 'mp4',
  TEST_AC3_OUT
]);

const ac3VideoPackets = probePackets(TEST_AC3_OUT, 'v');
const ac3AudioPackets = probePackets(TEST_AC3_OUT, 'a');
console.log(`AC3 5.1 downmix video packets: ${ac3VideoPackets.length}, audio packets: ${ac3AudioPackets.length}`);
console.log(`AC3 first audio PTS: ${ac3AudioPackets[0]?.pts.toFixed(3)}, first video PTS: ${ac3VideoPackets[0]?.pts.toFixed(3)}`);
const ac3Diff = Math.abs((ac3VideoPackets[0]?.pts || 0) - (ac3AudioPackets[0]?.pts || 0));
console.log(`AC3 initial A/V PTS difference: ${(ac3Diff * 1000).toFixed(1)}ms`);
if (ac3Diff > 0.1 || ac3AudioPackets[0]?.pts !== 0) {
  throw new Error(`AC3 downmix sync failed: diff=${ac3Diff}, audioPTS0=${ac3AudioPackets[0]?.pts}`);
}

console.log('\n--- 13. Testing B-frame Remux Seek Audio Continuity (no :first_pts=0 gap) ---');
const TEST_BFRAME_INPUT = path.join(__dirname, 'test_bframe_seek.mkv');
const TEST_BFRAME_OUT = path.join(__dirname, 'test_bframe_seek_out.mp4');
run('ffmpeg', [
  '-y',
  '-f', 'lavfi', '-i', 'testsrc=duration=6:size=320x240:rate=25',
  '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=6',
  '-c:v', 'libx264', '-bf', '3', '-g', '50',
  '-c:a', 'aac',
  TEST_BFRAME_INPUT
]);
run('ffmpeg', [
  '-y',
  '-noaccurate_seek',
  '-ss', '2.97',
  '-fflags', '+genpts',
  '-i', TEST_BFRAME_INPUT,
  '-map', '0:v:0', '-map', '0:a:0',
  '-c:v', 'copy',
  '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '192k',
  '-af', 'aresample=async=1',
  '-avoid_negative_ts', 'make_zero',
  '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
  '-flush_packets', '1',
  '-f', 'mp4',
  TEST_BFRAME_OUT
]);
const bAudioPackets = probePackets(TEST_BFRAME_OUT, 'a');
const bAudioGap = (bAudioPackets[1]?.pts || 0) - (bAudioPackets[0]?.pts || 0);
console.log(`B-frame seek audio packet 0->1 gap: ${bAudioGap.toFixed(3)}s`);
if (bAudioGap > 0.1) {
  throw new Error(`B-frame seek produced audio gap: ${bAudioGap}s`);
}

console.log('\n--- 14. Testing 10-bit pixFmt detection & TorBox 0-based file selection ---');
const {
  getTranscodeProfile,
  parseFfmpegStderrHeader,
  parseTargetHeight,
  selectFileFromStats,
  transcodeVideoArgs,
} = await import('./torrentStreamer.js');
const hdr10 = parseFfmpegStderrHeader(sampleStderr);
console.log(`Parsed 10-bit header: codec=${hdr10?.videoCodec}, pixFmt=${hdr10?.pixFmt}, profile=${hdr10?.videoProfile}`);
if (hdr10?.pixFmt !== 'yuv420p10le' || hdr10?.videoProfile !== 'main 10') {
  throw new Error(`Expected pixFmt=yuv420p10le and profile=main 10, got ${JSON.stringify(hdr10)}`);
}
const pickedTbFile = selectFileFromStats(
  [
    { id: 0, path: 'Season 1/Show.S01E01.mkv', length: 5000, zeroBasedId: true },
    { id: 1, path: 'Season 1/Show.S01E02.mkv', length: 5000, zeroBasedId: true },
  ],
  0,
  1,
  1
);
if (pickedTbFile?.id !== 0) {
  throw new Error(`Expected TorBox 0-based file id=0, got ${pickedTbFile?.id}`);
}

console.log('\n--- 15. Testing forced quality downscale profiles (144p / 240p / 360p / 480p / 720p) ---');
if (
  parseTargetHeight('144') !== 144 ||
  parseTargetHeight('240') !== 240 ||
  parseTargetHeight('360') !== 360 ||
  parseTargetHeight('480') !== 480 ||
  parseTargetHeight('720') !== 720
) {
  throw new Error('Expected valid target heights 144, 240, 360, 480, 720 to parse accurately');
}
if (parseTargetHeight('1080') !== null || parseTargetHeight('abc') !== null || parseTargetHeight(null) !== null) {
  throw new Error('Expected unsupported or empty maxHeight values to return null');
}
const args144 = transcodeVideoArgs(144);
if (!args144.includes("scale=-2:'min(144,ih)':flags=fast_bilinear,format=yuv420p") || !args144.includes('200k') || getTranscodeProfile(144).audioBitrate !== '64k') {
  throw new Error(`Unexpected 144p transcode args: ${JSON.stringify(args144)}`);
}
const args240 = transcodeVideoArgs(240);
if (!args240.includes("scale=-2:'min(240,ih)':flags=fast_bilinear,format=yuv420p") || !args240.includes('350k') || getTranscodeProfile(240).audioBitrate !== '64k') {
  throw new Error(`Unexpected 240p transcode args: ${JSON.stringify(args240)}`);
}
const args360 = transcodeVideoArgs(360);
if (!args360.includes("scale=-2:'min(360,ih)':flags=fast_bilinear,format=yuv420p") || !args360.includes('600k') || getTranscodeProfile(360).audioBitrate !== '96k') {
  throw new Error(`Unexpected 360p transcode args: ${JSON.stringify(args360)}`);
}
const args480 = transcodeVideoArgs(480);
if (!args480.includes("scale=-2:'min(480,ih)':flags=fast_bilinear,format=yuv420p") || !args480.includes('1100k') || getTranscodeProfile(480).audioBitrate !== '128k') {
  throw new Error(`Unexpected 480p transcode args: ${JSON.stringify(args480)}`);
}
const args720 = transcodeVideoArgs(720);
if (!args720.includes("scale=-2:'min(720,ih)':flags=fast_bilinear,format=yuv420p") || !args720.includes('2500k') || getTranscodeProfile(720).audioBitrate !== '192k') {
  throw new Error(`Unexpected 720p transcode args: ${JSON.stringify(args720)}`);
}
const argsDefault = transcodeVideoArgs(null);
if (!argsDefault.includes("scale=-2:'min(480,ih)':flags=fast_bilinear,format=yuv420p") || !argsDefault.includes('1100k') || argsDefault.includes('zerolatency')) {
  throw new Error(`Unexpected default transcode args: ${JSON.stringify(argsDefault)}`);
}

console.log('\n--- 16. Testing BoundedCache.size, HLS sweep, and imageProxy in-flight dedup ---');
const { createBoundedCache } = await import('./torboxClient.js');
const { sweepAbandonedHlsSessions } = await import('./hlsManager.js');
const { fetchFastestImage } = await import('./imageProxy.js');

const cache = createBoundedCache(2);
cache.set('k1', 'v1');
cache.set('k2', 'v2');
if (cache.size !== 2) {
  throw new Error(`Expected BoundedCache.size === 2, got ${cache.size}`);
}
cache.set('k3', 'v3');
if (cache.size !== 2 || cache.get('k1') !== undefined || cache.get('k3') !== 'v3') {
  throw new Error(`Unexpected BoundedCache LRU eviction behavior: size=${cache.size}`);
}

const sweptEmpty = sweepAbandonedHlsSessions(Date.now());
if (sweptEmpty !== 0) {
  throw new Error(`Expected 0 swept sessions on idle manager, got ${sweptEmpty}`);
}

const origFetch = globalThis.fetch;
let fetchCallCount = 0;
const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 1)]);
globalThis.fetch = async () => {
  fetchCallCount += 1;
  await new Promise((r) => setTimeout(r, 15));
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'image/png' },
    arrayBuffer: async () => fakePng,
  };
};
try {
  const dedupResults = await Promise.all(
    Array.from({ length: 5 }, () => fetchFastestImage(342, '/qa-dedup-test.png'))
  );
  if (dedupResults.length !== 5 || dedupResults.some((r) => !r.buffer || r.contentType !== 'image/png')) {
    throw new Error('Expected all 5 deduped image proxy callers to receive identical valid PNG result');
  }
  if (fetchCallCount > 3) {
    throw new Error(`Expected single mirror race (<= 3 fetch calls) for 5 concurrent requests, got ${fetchCallCount}`);
  }
} finally {
  globalThis.fetch = origFetch;
}

console.log('\n--- 17. Testing HLS event+temp_file + fMP4 HEVC passthrough (cwd isolation) + clientCaps ---');
const {
  buildSharedPlaylistRequestKey,
  handleHlsRequest,
  rewritePlaylist,
  selectSegmentsToPrune,
} = await import('./hlsManager.js');
const { isVideoBrowserCompatible, parseClientCaps } = await import('./mediaProbe.js');

const capsHevc10 = parseClientCaps('hevc,hi10');
if (!capsHevc10.hevc || !capsHevc10.hi10 || capsHevc10.av1) {
  throw new Error(`Unexpected parseClientCaps output: ${JSON.stringify(capsHevc10)}`);
}
const hevcProbe = { videoCodec: 'hevc', pixFmt: 'yuv420p10le', videoProfile: 'main 10' };
if (isVideoBrowserCompatible(hevcProbe, 'Anime.mkv', '.mkv', {})) {
  throw new Error('Expected HEVC 10-bit to require transcode without clientCaps');
}
if (!isVideoBrowserCompatible(hevcProbe, 'Anime.mkv', '.mkv', capsHevc10)) {
  throw new Error('Expected HEVC 10-bit to be compatible when clientCaps has hevc+hi10');
}

const osTmp = (await import('node:os')).default;
const hlsBenchDir = fs.mkdtempSync(path.join(osTmp.tmpdir(), 'vdp-hls-sync-'));
const hlsTsDir = path.join(hlsBenchDir, 'ts');
const hlsFmp4Dir = path.join(hlsBenchDir, 'fmp4');
fs.mkdirSync(hlsTsDir, { recursive: true });
fs.mkdirSync(hlsFmp4Dir, { recursive: true });

try {
  // 17a: Event HLS with 4s segments + temp_file atomic publishing
  const tsPlaylist = path.join(hlsTsDir, 'index.m3u8');
  run('ffmpeg', [
    '-y',
    '-i', TEST_INPUT,
    '-c:v', 'copy',
    '-c:a', 'copy',
    '-f', 'hls',
    '-hls_time', '4',
    '-hls_list_size', '0',
    '-hls_playlist_type', 'event',
    '-hls_segment_type', 'mpegts',
    '-hls_flags', 'independent_segments+temp_file',
    '-hls_segment_filename', 'seg_%05d.ts',
    'index.m3u8',
  ], { cwd: hlsTsDir });
  const tsRaw = fs.readFileSync(tsPlaylist, 'utf8');
  const tsDurs = [...tsRaw.matchAll(/#EXTINF:([\d.]+),/g)].map((m) => parseFloat(m[1]));
  if (!tsRaw.includes('#EXT-X-PLAYLIST-TYPE:EVENT') || !fs.existsSync(path.join(hlsTsDir, 'seg_00000.ts')) || tsDurs.length < 2 || tsDurs[0] < 3.0) {
    throw new Error(`Expected EVENT HLS 4s seg_00000.ts, got durs=${JSON.stringify(tsDurs)}`);
  }

  // 17b: fMP4 HLS remux on HEVC input with -tag:v hvc1 + cwd isolation for init.mp4 + rewritePlaylist
  const fmp4Playlist = path.join(hlsFmp4Dir, 'index.m3u8');
  run('ffmpeg', [
    '-y',
    '-i', TEST_HEVC_NO_NAME,
    '-c:v', 'copy',
    '-tag:v', 'hvc1',
    '-c:a', 'aac',
    '-f', 'hls',
    '-hls_time', '4',
    '-hls_list_size', '0',
    '-hls_playlist_type', 'event',
    '-hls_segment_type', 'fmp4',
    '-hls_fmp4_init_filename', 'init.mp4',
    '-hls_flags', 'independent_segments+temp_file',
    '-hls_segment_filename', 'seg_%05d.m4s',
    'index.m3u8',
  ], { cwd: hlsFmp4Dir });
  if (fs.existsSync(path.resolve('init.mp4'))) {
    throw new Error('FFmpeg leaked init.mp4 into process CWD instead of sessionDir');
  }
  if (!fs.existsSync(path.join(hlsFmp4Dir, 'init.mp4')) || !fs.existsSync(path.join(hlsFmp4Dir, 'seg_00000.m4s'))) {
    throw new Error('Expected fMP4 HLS init.mp4 and seg_00000.m4s inside sessionDir');
  }
  const rewritten = rewritePlaylist(fs.readFileSync(fmp4Playlist, 'utf8'), '0123456789abcdef');
  if (!rewritten.includes('URI="/api/torrent/hls/seg/0123456789abcdef/init.mp4"') || !rewritten.includes('/api/torrent/hls/seg/0123456789abcdef/seg_00000.m4s')) {
    throw new Error(`Unexpected fMP4 rewritePlaylist output:\n${rewritten}`);
  }
} finally {
  try { fs.rmSync(hlsBenchDir, { recursive: true, force: true }); } catch {}
}

console.log('\n--- 18. Testing shared Watch Together HLS session (2 concurrent viewers, 1 FFmpeg slot) ---');
{
  const urlA = new URL('http://localhost/api/torrent/hls/playlist.m3u8?infoHash=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&lang=ru&vid=hosttab');
  const urlB = new URL('http://localhost/api/torrent/hls/playlist.m3u8?vid=guesttab&lang=ru&infoHash=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  if (buildSharedPlaylistRequestKey(urlA) !== buildSharedPlaylistRequestKey(urlB)) {
    throw new Error('Expected buildSharedPlaylistRequestKey to ignore vid and param order');
  }

  const createMockRes = () => {
    const headers = {};
    let body = '';
    return {
      statusCode: 200,
      headersSent: false,
      setHeader(k, v) { headers[k.toLowerCase()] = v; },
      end(chunk) {
        this.headersSent = true;
        if (chunk) body += String(chunk);
      },
      getBody() { return body; },
    };
  };

  let activeSlots = 0;
  let acquireCalls = 0;
  const testDeps = {
    resolveMediaSource: async () => ({
      streamUrl: TEST_INPUT,
      baseName: 'test_media_input.mkv',
      ext: '.mkv',
      stats: null,
      targetFile: null,
      torrentId: null,
      apiKey: null,
    }),
    probeCache: new Map(),
    setProbeCacheEntry: () => {},
    probeStreamInfo: async () => ({
      videoCodec: 'h264',
      pixFmt: 'yuv420p',
      videoProfile: 'high',
      audioStreams: [{ audioIndex: 0, codec: 'aac', channels: 2, lang: 'rus', title: 'RUS' }],
    }),
    isVideoBrowserCompatible: () => true,
    parseClientCaps: () => ({}),
    buildMediaKey: () => 'test:shared:hls',
    selectAudioTrack: () => ({ audioIdx: 0, external: null }),
    ffmpegNetInputFlags: [],
    transcodeVideoArgs: () => [],
    parseTargetHeight: () => null,
    getTranscodeProfile: () => ({ audioBitrate: '128k' }),
    findExternalAudioFilesForEpisode: () => [],
    torboxRequestDownloadUrl: async () => TEST_INPUT,
    acquireFfmpegSlot: (_ip, _isTranscode, _killFn) => {
      acquireCalls += 1;
      if (activeSlots >= 1) {
        return { ok: false, reason: 'Too many concurrent streams, please try again shortly' };
      }
      activeSlots += 1;
      let released = false;
      return {
        ok: true,
        release() {
          if (released) return;
          released = true;
          activeSlots -= 1;
        },
      };
    },
    getClientIp: (req) => req.ip || '127.0.0.1',
    parseFfmpegStderrHeader: () => null,
    notifyFfmpegHeaderWaiters: () => {},
    ffmpegHeaderWaiters: new Map(),
  };

  try {
    const reqHost = { method: 'GET', ip: '10.0.0.1' };
    const reqGuest = { method: 'GET', ip: '10.0.0.2' };
    const resHost = createMockRes();
    const resGuest = createMockRes();

    await Promise.all([
      handleHlsRequest(reqHost, resHost, urlA, testDeps),
      handleHlsRequest(reqGuest, resGuest, urlB, testDeps),
    ]);

    if (resHost.statusCode !== 200 || resGuest.statusCode !== 200) {
      throw new Error(`Expected both viewers 200 OK, got host=${resHost.statusCode} (${resHost.getBody()}), guest=${resGuest.statusCode} (${resGuest.getBody()})`);
    }
    if (acquireCalls !== 1) {
      throw new Error(`Expected exactly 1 FFmpeg slot acquisition for 2 concurrent viewers, got ${acquireCalls}`);
    }
    const segMatchHost = resHost.getBody().match(/\/api\/torrent\/hls\/seg\/([a-f0-9]{16})\/seg_/);
    const segMatchGuest = resGuest.getBody().match(/\/api\/torrent\/hls\/seg\/([a-f0-9]{16})\/seg_/);
    if (!segMatchHost || !segMatchGuest || segMatchHost[1] !== segMatchGuest[1]) {
      throw new Error(`Expected both viewers to share identical HLS sessionId, got host=${segMatchHost?.[1]} guest=${segMatchGuest?.[1]}`);
    }

    // Rejoin / late join after startup should also reuse the same session without spawning FFmpeg
    const reqRejoin = { method: 'GET', ip: '10.0.0.3' };
    const resRejoin = createMockRes();
    const urlRejoin = new URL('http://localhost/api/torrent/hls/playlist.m3u8?infoHash=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&lang=ru&vid=rejoin');
    await handleHlsRequest(reqRejoin, resRejoin, urlRejoin, testDeps);
    if (resRejoin.statusCode !== 200 || acquireCalls !== 1) {
      throw new Error(`Expected late joiner to reuse existing HLS session (status=${resRejoin.statusCode}, acquireCalls=${acquireCalls})`);
    }
  } finally {
    sweepAbandonedHlsSessions(Date.now() + 60 * 60 * 1000);
  }
}

console.log('\n--- 19. Testing HLS segment pruning safety around active playback ---');
{
  const segFiles = Array.from({ length: 300 }, (_, i) => `seg_${String(i).padStart(5, '0')}.ts`);
  if (selectSegmentsToPrune(segFiles, -1, 240, 30).length !== 0) {
    throw new Error('Expected no pruning before any segment has been requested');
  }
  if (selectSegmentsToPrune(segFiles.slice(0, 240), 200, 240, 30).length !== 0) {
    throw new Error('Expected no pruning when segment count does not exceed maxRetained');
  }
  // Viewer at seg 100 with 300 files generated ahead: overflow is 60 (seg 0..59), all < 100 - 30 = 70
  const prunedEarly = selectSegmentsToPrune(segFiles, 100, 240, 30);
  if (prunedEarly.length !== 60 || prunedEarly[0] !== 'seg_00000.ts' || prunedEarly[59] !== 'seg_00059.ts') {
    throw new Error(`Expected seg_00000..seg_00059 to prune when viewer is at 100, got len=${prunedEarly.length}`);
  }
  // Viewer still at seg 40 with 300 files generated ahead: must NOT prune seg 10..59 (inside back-buffer or ahead)
  const prunedSlowViewer = selectSegmentsToPrune(segFiles, 40, 240, 30);
  if (prunedSlowViewer.length !== 10 || prunedSlowViewer[0] !== 'seg_00000.ts' || prunedSlowViewer[9] !== 'seg_00009.ts') {
    throw new Error(`Expected only seg_00000..seg_00009 to prune when viewer is at 40, got ${JSON.stringify(prunedSlowViewer)}`);
  }
  // Viewer at seg 20: 20 - 30 = -10, so nothing is behind back-buffer -> 0 pruned
  if (selectSegmentsToPrune(segFiles, 20, 240, 30).length !== 0) {
    throw new Error('Expected 0 pruned segments when viewer is within back-buffer of seg 0');
  }
}

// Clean up
for (const f of [
  TEST_INPUT,
  TEST_OLD_OUT,
  TEST_FIX_OUT,
  TEST_SEEK_OUT,
  TEST_TRANS_OUT,
  TEST_TRANS_SEEK_OUT,
  TEST_MULTI_INPUT,
  TEST_MULTI_OUT,
  TEST_HEVC_NO_NAME,
  TEST_HEVC_OUT,
  TEST_SEEK_ZERO_OUT,
  TEST_AVI_INPUT,
  TEST_AVI_OUT,
  TEST_AC3_INPUT,
  TEST_AC3_OUT,
  TEST_BFRAME_INPUT,
  TEST_BFRAME_OUT,
]) {
  try { fs.unlinkSync(f); } catch {}
}

console.log('\n>>> ALL 15 SYNC, CODEC, TORBOX AND SEEK VERIFICATION TESTS PASSED SUCCESSFULLY! <<<');
