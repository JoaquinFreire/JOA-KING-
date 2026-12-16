import {promises} from 'fs';
import {join} from 'path';
import {spawn} from 'child_process';
import {randomUUID} from 'crypto';
import {tmpdir} from 'os';

function ffmpeg(buffer, args = [], ext = '', ext2 = '') {
  return new Promise(async (resolve, reject) => {
    try {
      const tmpDir = join(tmpdir(), 'joaking-converter');
      await promises.mkdir(tmpDir, { recursive: true });
      const tmp = join(tmpDir, `${Date.now()}-${randomUUID()}.${ext}`);
      const out = tmp + '.' + ext2;
      await promises.writeFile(tmp, buffer);
      // On this Windows setup a zero-byte extensionless `ffmpeg` entry appears
      // earlier on PATH than the real ffmpeg.exe, so target the executable.
      const childProcess = spawn(process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg', [
        '-y',
        '-i', tmp,
        ...args,
        out,
      ]);
      let stderr = '';
      childProcess.stderr?.on('data', chunk => {
        stderr = `${stderr}${chunk}`.slice(-6000);
      });
      childProcess
          .on('error', async (error) => {
            await Promise.all([tmp, out].map(file => promises.unlink(file).catch(() => {})));
            reject(error);
          })
          .on('close', async (code) => {
            try {
              await promises.unlink(tmp).catch(() => {});
              if (code !== 0) {
                await promises.unlink(out).catch(() => {});
                return reject(new Error(`FFmpeg terminó con código ${code}${stderr.trim() ? `: ${stderr.trim()}` : ''}`));
              }
              resolve({
                data: await promises.readFile(out),
                filename: out,
                delete() {
                  return promises.unlink(out);
                },
              });
            } catch (e) {
              reject(e);
            }
          });
    } catch (e) {
      reject(e);
    }
  });
}

function toPTT(buffer, ext, durationSeconds, audioOptions = {}) {
  const bitrate = audioOptions.bitrate || '128k';
  return ffmpeg(buffer, [
    '-vn',
    ...(Number(durationSeconds) > 0 ? ['-t', String(Number(durationSeconds))] : []),
    ...(Number(audioOptions.channels) > 0 ? ['-ac', String(Number(audioOptions.channels))] : []),
    ...(Number(audioOptions.sampleRate) > 0 ? ['-ar', String(Number(audioOptions.sampleRate))] : []),
    ...(audioOptions.application ? ['-application', String(audioOptions.application)] : []),
    ...(audioOptions.filter ? ['-af', String(audioOptions.filter)] : []),
    '-c:a', 'libopus',
    '-b:a', bitrate,
    '-vbr', 'on',
  ], ext, 'ogg');
}

function toAudio(buffer, ext) {
  return ffmpeg(buffer, [
    '-vn',
    '-c:a', 'libopus',
    '-b:a', '128k',
    '-vbr', 'on',
    '-compression_level', '10',
  ], ext, 'opus');
}

function toVideo(buffer, ext) {
  return ffmpeg(buffer, [
    '-map', '0:v:0',
    '-map', '0:a?',
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-c:v', 'libx264',
    '-profile:v', 'baseline',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-ab', '128k',
    '-ar', '44100',
    '-crf', '32',
    '-preset', 'slow',
    '-movflags', '+faststart',
  ], ext, 'mp4');
}

export {
  toAudio,
  toPTT,
  toVideo,
  ffmpeg,
};
