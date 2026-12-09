import yts from 'yt-search';
import fetch from 'node-fetch';
import sharp from 'sharp';
import axios from 'axios';
import crypto from 'crypto';
import NodeID3 from 'node-id3';
import Lyrics from 'song-lyrics-api';
import lyric from '@green-code/music-track-data';
import { getBuffer } from '#serialize';
import { upload } from '../../lib/uploadImage.ts';
import { getBotType, checkFreeLimit, msToTime } from '../../lib/botUtils.ts';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  TWO_GB,
  needsSplitting,
  splitFileTo7z,
  cleanupFiles,
  formatGB,
  splitInstructionsText,
} from '../../lib/fileSplitter.ts';

const LIMIT_MB    = 100;
const ANABOT_KEY  = 'freeApikey';

const lyricsClient = new Lyrics();

const LYRICS_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
};

async function downloadToBuffer(url: string): Promise<Buffer> {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 60000,
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  const buf = Buffer.from(res.data);
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    throw new Error(`Descarga inválida o vacía desde ${url}`);
  }
  return buf;
}

async function tryLrclib(query: string): Promise<string> {
  const res = await axios.get(
    `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`,
    { headers: LYRICS_HEADERS, timeout: 10000 }
  );
  const results = res.data;
  if (!results?.length || !results[0].plainLyrics) throw new Error('lrclib: sin letra');
  return results[0].plainLyrics;
}

async function tryLyricsOvh(query: string): Promise<string> {
  const parts  = query.trim().split(/\s+/);
  const mid    = Math.ceil(parts.length / 2);
  const artist = parts.slice(0, mid).join(' ');
  const title  = parts.slice(mid).join(' ') || artist;
  const res    = await axios.get(
    `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`,
    { headers: LYRICS_HEADERS, timeout: 10000 }
  );
  if (!res.data?.lyrics) throw new Error('lyrics.ovh: sin letra');
  return res.data.lyrics.trim();
}

async function tryLyricsV2(query: string): Promise<string> {
  const info = await lyric.getTracks(query);
  if (!info?.length) throw new Error('lyricsv2: sin tracks');
  const { title, artist } = info[0];
  const ly = await lyricsClient.getLyrics(`${title} ${artist}`);
  if (!ly?.length || !ly[0].lyrics?.lyrics) throw new Error('lyricsv2: sin letra');
  return ly[0].lyrics.lyrics;
}

function raceLyrics(query: string): Promise<string | null> {
  return new Promise((resolve) => {
    let resolved   = false;
    let errorCount = 0;
    const scrapers = [tryLrclib, tryLyricsOvh, tryLyricsV2];
    const total    = scrapers.length;

    const done = (lyrics: string) => {
      if (!resolved) { resolved = true; resolve(lyrics); }
    };
    const fail = () => {
      errorCount++;
      if (errorCount === total && !resolved) resolve(null);
    };

    for (const scraper of scrapers) {
      scraper(query).then(done).catch(fail);
    }
  });
}

async function stellarYtmp3(url: string): Promise<{ dl: string; title?: string }> {
  const res = await fetch(
    `${api.url}/dl/ytmp3?url=${encodeURIComponent(url)}&key=${api.key}`
  ).then(r => r.json() as any);
  if (!res?.status || !res.data?.dl) throw new Error('stellarYtmp3: sin URL');
  return { dl: res.data.dl, title: res.data.title };
}

async function stellarYtmp4(url: string): Promise<{ dl: string; title?: string }> {
  const res = await fetch(
    `${api.url}/dl/ytmp4?url=${encodeURIComponent(url)}&quality=auto&key=${api.key}`
  ).then(r => r.json() as any);
  if (!res?.status || !res.data?.dl) throw new Error('stellarYtmp4: sin URL');
  return { dl: res.data.dl, title: res.data.title };
}

const playaudio = {
  static: Object.freeze({
    baseUrl: 'https://cnv.cx',
    headers: {
      'accept-encoding': 'gzip, deflate, br, zstd',
      origin:            'https://frame.y2meta-uk.com',
      'user-agent':      'Mozilla/5.0',
    },
  }),

  resolvePayload(link: string, f = '128k') {
    if (!['128k', '320k'].includes(f)) throw new Error('⚠ Formato inválido');
    return { link, format: 'mp3', audioBitrate: f.replace('k', ''), filenameStyle: 'pretty' };
  },

  async getKey(): Promise<{ key: string }> {
    const r = await fetch(this.static.baseUrl + '/v2/sanity/key', { headers: this.static.headers });
    return r.json() as any;
  },

  async convert(u: string, f: string) {
    const { key } = await this.getKey();
    const payload = this.resolvePayload(u, f);
    const r = await fetch(this.static.baseUrl + '/v2/converter', {
      method:  'post',
      headers: { ...this.static.headers, key },
      body:    new URLSearchParams(payload as any),
    });
    return r.json() as any;
  },

  async download(u: string, f = '128k'): Promise<{ dl: string; title?: string }> {
    const { url, filename } = await this.convert(u, f);
    if (!url || !/^https?:\/\//.test(url)) throw new Error(`✎ URL inválida: ${url}`);
    const buffer = await fetch(url).then(r => r.arrayBuffer()).then(b => Buffer.from(b));
    const dl     = await upload(buffer, 'audio/mp3');
    return { dl, title: filename };
  },
};

async function stellarYtmp3v2(url: string): Promise<{ dl: string; title?: string }> {
  const res = await fetch(
    `${api.url}/dl/ytmp3v2?url=${encodeURIComponent(url)}&key=${api.key}`,
    {
      headers: {
        'Content-Type': 'application/json',
      },
    }
  ).then(r => r.json() as any);

  if (!res?.status || !res.data?.dl) {
    throw new Error('stellarYtmp3v2: sin URL');
  }

  return {
    dl: res.data.dl,
    title: res.data.title,
  };
}

async function stellarYtmp4v2(url: string): Promise<{ dl: string; title?: string }> {
  const res = await fetch(
    `${api.url}/dl/ytmp4v2?url=${encodeURIComponent(url)}&key=${api.key}`,
    {
      headers: {
        'Content-Type': 'application/json',
      },
    }
  ).then(r => r.json() as any);

  if (!res?.status || !res.data?.dl) {
    throw new Error('stellarYtmp4v2: sin URL');
  }

  return {
    dl: res.data.dl,
    title: res.data.title,
  };
}

const SNOWPING_URL = 'https://api.snowping.cfd/api/downloader/youtube';
const SNOWPING_VIDEO_QUALITY = '720';

async function snowpingDownload(url: string, format: string): Promise<{ dl: string; title?: string }> {
  const res = await axios.get(SNOWPING_URL, {
    params: { url, format },
    timeout: 80000,
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  const data = res.data;
  if (data?.status !== 200 || !data?.result?.download?.url) {
    throw new Error(`snowping ${format}: sin URL`);
  }
  return { dl: data.result.download.url, title: data.result.video?.title };
}

const DELIRIUS_URL = 'https://api.delirius.online/download';
const DELIRIUS_VIDEO_QUALITY = '360p';

async function deliriusDownload(url: string, isAudio: boolean): Promise<{ dl: string; title?: string }> {
  const res = await axios.get(`${DELIRIUS_URL}/${isAudio ? 'ytmp3' : 'ytmp4'}`, {
    params: isAudio ? { url } : { url, format: DELIRIUS_VIDEO_QUALITY },
    timeout: 80000,
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  const data = res.data;
  if (!data?.status || !data?.data?.download) throw new Error('delirius: sin URL');
  return { dl: data.data.download, title: data.data.title };
}

const THERESAV_URL = 'https://api.theresav.eu/api/download';
const THERESAV_KEY = 'W8kZO';
const THERESAV_VIDEO_RESOLUTION = '720';

async function theresavDownload(url: string, isAudio: boolean): Promise<{ dl: string; title?: string }> {
  const res = await axios.get(`${THERESAV_URL}/${isAudio ? 'ytmp3' : 'ytmp4'}`, {
    params: isAudio ? { url } : { url, resolution: THERESAV_VIDEO_RESOLUTION },
    timeout: 80000,
    headers: { 'x-apikey': THERESAV_KEY },
  });
  const data = res.data;
  if (!data?.status || !data?.download_url) throw new Error('theresav: sin URL');
  return { dl: data.download_url, title: data.title };
}

const ANABOT_BASE = 'https://anabot.my.id/api/download';

async function anabotPoll(taskId: string, { interval = 2000, maxWait = 45000 } = {}): Promise<any> {
  const start = Date.now();
  while (Date.now() - start < maxWait) {
    const res = await fetch(
      `${ANABOT_BASE}/status?id=${encodeURIComponent(taskId)}`
    ).then(r => r.json() as any);

    if (res?.status === 'completed') {
      if (!res?.success || !res?.data?.success) throw new Error('anabot: tarea completada sin éxito');
      return res.data;
    }
    if (res?.status === 'failed' || res?.status === 'error') {
      throw new Error('anabot: la tarea falló');
    }
    await new Promise(r => setTimeout(r, interval));
  }
  throw new Error('anabot: timeout esperando resultado');
}

async function anabotStart(endpoint: string, params: Record<string, string>): Promise<string> {
  const qs = new URLSearchParams({ ...params, apikey: ANABOT_KEY }).toString();
  const res = await fetch(`${ANABOT_BASE}/${endpoint}?${qs}`).then(r => r.json() as any);
  const taskId = res?.data?.taskId;
  if (!res?.success || !taskId) throw new Error(`anabot ${endpoint}: no se pudo iniciar la tarea`);
  return taskId;
}

async function anabotYtmp3(url: string): Promise<{ dl: string; title?: string }> {
  const taskId = await anabotStart('ytmp3', { url });
  const data   = await anabotPoll(taskId);
  if (!data?.urls) throw new Error('anabotYtmp3: sin URL final');
  return { dl: data.urls, title: data.metadata?.title };
}

async function anabotYtmp4(url: string): Promise<{ dl: string; title?: string }> {
  const taskId = await anabotStart('ytmp4', { url, quality: '480' });
  const data   = await anabotPoll(taskId);
  if (!data?.urls) throw new Error('anabotYtmp4: sin URL final');
  return { dl: data.urls, title: data.metadata?.title };
}

async function anabotPlaymusic(query: string): Promise<{ dl: string; title?: string }> {
  const taskId = await anabotStart('playmusic', { query });
  const data   = await anabotPoll(taskId);
  if (!data?.urls) throw new Error('anabotPlaymusic: sin URL final');
  return { dl: data.urls, title: data.metadata?.title };
}

const isYTUrl = (u: string) =>
  /^(https?:\/\/)?(www\.)?(youtube\.com\/(watch\?v=|shorts\/|live\/)|youtu\.be\/).+$/i.test(u);

type ApiDef = {
  name: string;
  custom?:   boolean;
  url?:      (u: string) => string;
  validate?: (res: any)  => boolean;
  parse?:    (res: any)  => { dl: string; title?: string };
  run?:      (u: string) => Promise<{ dl: string; title?: string }>;
};

const buildApis = (isAudio: boolean, originalQuery: string): ApiDef[] => {

  const anabotAudioByUrl: ApiDef = {
    name: 'anabotAudioByUrl',
    custom: true,
    run: (u) => anabotYtmp3(u),
  };

  const anabotAudioByQuery: ApiDef = {
    name: 'anabotAudioByQuery',
    custom: true,
    run: (_u) => anabotPlaymusic(originalQuery),
  };

  const stellarAudioV2: ApiDef = {
    name: 'stellarAudioV2',
    custom: true,
    run: (u) => stellarYtmp3v2(u),
  };

  const stellarAudioByUrl: ApiDef = {
    name: 'stellarAudioByUrl',
    custom: true,
    run: (u) => stellarYtmp3(u),
  };

  const anabotVideo: ApiDef = {
    name: 'anabotVideo',
    custom: true,
    run: (u) => anabotYtmp4(u),
  };

  const stellarVideoV2: ApiDef = {
    name: 'stellarVideoV2',
    custom: true,
    run: (u) => stellarYtmp4v2(u),
  };

  const stellarVideoByUrl: ApiDef = {
    name: 'stellarVideoByUrl',
    custom: true,
    run: (u) => stellarYtmp4(u),
  };

  const snowpingAudio: ApiDef = {
    name: 'snowpingAudio',
    custom: true,
    run: (u) => snowpingDownload(u, 'mp3'),
  };

  const snowpingVideo: ApiDef = {
    name: 'snowpingVideo',
    custom: true,
    run: (u) => snowpingDownload(u, SNOWPING_VIDEO_QUALITY),
  };

  const deliriusApi: ApiDef = {
    name: isAudio ? 'deliriusAudio' : 'deliriusVideo',
    custom: true,
    run: (u) => deliriusDownload(u, isAudio),
  };

  return isAudio
    ? [snowpingAudio, deliriusApi, anabotAudioByUrl, anabotAudioByQuery, stellarAudioV2, stellarAudioByUrl]
    : [snowpingVideo, deliriusApi, anabotVideo, stellarVideoV2, stellarVideoByUrl];
};
function isValidUrl(v: any): v is string {
  return typeof v === 'string' && /^https?:\/\//i.test(v);
}

const MIN_AUDIO_BYTES = 10 * 1024;
const BAD_TYPES = /text\/|json|html|xml/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type RaceResult = { dl: string; title?: string; buffer?: Buffer; size: number | null; apiName: string };
type Validated = { buffer?: Buffer; size: number | null };

async function validateFinalUrl(dl: string, isAudio: boolean): Promise<Validated> {
  let lastErr: any;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (isAudio) {
        const res = await axios.get(dl, {
          responseType: 'arraybuffer',
          timeout: 45000,
          headers: { 'User-Agent': 'Mozilla/5.0' },
          validateStatus: (st) => st >= 200 && st < 300,
        });
        const type = String(res.headers['content-type'] || '');
        if (BAD_TYPES.test(type)) throw new Error(`content-type inválido: ${type}`);
        const buf = Buffer.from(res.data);
        if (buf.length < MIN_AUDIO_BYTES) throw new Error(`archivo muy pequeño (${buf.length} bytes)`);
        return { buffer: buf, size: buf.length };
      }

      const res = await axios.get(dl, {
        responseType: 'stream',
        timeout: 20000,
        headers: { 'User-Agent': 'Mozilla/5.0', Range: 'bytes=0-1023' },
        validateStatus: (st) => st === 200 || st === 206,
      });
      const type = String(res.headers['content-type'] || '');
      if (BAD_TYPES.test(type)) {
        res.data.destroy();
        throw new Error(`content-type inválido: ${type}`);
      }
      let size: number | null = null;
      const range = String(res.headers['content-range'] || '');
      const total = range.match(/\/(\d+)$/);
      if (total) size = Number(total[1]);
      else if (res.status === 200 && res.headers['content-length']) size = Number(res.headers['content-length']);
      if (!Number.isFinite(size) || (size as number) <= 0) size = null;

      await new Promise<void>((resolve, reject) => {
        const guard = setTimeout(() => { res.data.destroy(); reject(new Error('sin datos (timeout)')); }, 15000);
        res.data.once('data', () => { clearTimeout(guard); res.data.destroy(); resolve(); });
        res.data.once('error', (e: any) => { clearTimeout(guard); reject(e); });
        res.data.once('end', () => { clearTimeout(guard); reject(new Error('respuesta vacía')); });
      });
      return { size };
    } catch (e: any) {
      lastErr = e;
      const status = e?.response?.status;
      const retryable = status === 404 || status === 425 || (status >= 500 && status < 600);
      if (!retryable || attempt === 2) break;
      await sleep(1500);
    }
  }
  throw lastErr;
}

async function raceApis(url: string, apis: ApiDef[], isAudio: boolean, timeout = 90_000): Promise<RaceResult> {
  const errors: string[] = [];

  const tasks = apis.map(async (api): Promise<RaceResult> => {
    try {
      const result = await api.run!(url);
      if (!isValidUrl(result?.dl)) throw new Error('URL inválida o vacía');
      const { buffer, size } = await validateFinalUrl(result.dl, isAudio);
      return { ...result, buffer, size, apiName: api.name };
    } catch (e: any) {
      const status = e?.response?.status ? ` (HTTP ${e.response.status})` : '';
      errors.push(`${api.name}: ${e.message}${status}`);
      console.error(`[play] ${api.name} descartada → ${e.message}${status}`);
      throw e;
    }
  });

  let timer: NodeJS.Timeout | undefined;
  const timeoutP = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Timeout')), timeout);
  });

  try {
    const winner = await Promise.race([Promise.any(tasks), timeoutP]);
    console.log(`[play] Ganó: ${winner.apiName}`);
    return winner;
  } catch (e: any) {
    console.error('[play] Resumen de fallos:', errors.join(' | ') || e.message);
    throw new Error(e?.message === 'Timeout' ? 'Timeout' : 'Todas las APIs fallaron');
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const buildFallbackApis = (isAudio: boolean): ApiDef[] => [
  {
    name: isAudio ? 'theresavAudio' : 'theresavVideo',
    custom: true,
    run: (u) => theresavDownload(u, isAudio),
  },
];

async function fetchWithRetry(url: string, apis: ApiDef[], isAudio: boolean) {
  try {
    return await raceApis(url, apis, isAudio);
  } catch {
    try {
      return await raceApis(url, apis, isAudio);
    } catch {
      console.log('[play] Todas las APIs principales fallaron → usando respaldo theresav');
      return await raceApis(url, buildFallbackApis(isAudio), isAudio);
    }
  }
}

async function downloadToDisk(url: string, destPath: string): Promise<void> {
  const res = await axios.get(url, {
    responseType: 'stream',
    timeout: 0,
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(destPath);
    res.data.on('error', reject);
    out.on('error', reject);
    out.on('finish', () => resolve());
    res.data.pipe(out);
  });
}

async function sendSplitParts(sock: any, m: any, dl: string, finalTitle: string, ext: string) {
  const tmpPath = path.join(os.tmpdir(), `play_${Date.now()}_${finalTitle}.${ext}`);
  let parts: string[] = [];
  try {
    await sock.sendMessage(m.chat, {
      text: `📦 El archivo supera el límite de 2GB — descargándolo y dividiéndolo en partes, un momento...`,
    }, { quoted: m });

    await downloadToDisk(dl, tmpPath);
    parts = await splitFileTo7z(tmpPath);

    for (let i = 0; i < parts.length; i++) {
      await sock.sendMessage(
        m.chat,
        {
          document: fs.readFileSync(parts[i]),
          fileName: path.basename(parts[i]),
          mimetype: 'application/x-7z-compressed',
        },
        { quoted: m }
      );
    }

    await sock.sendMessage(m.chat, { text: splitInstructionsText(parts.length) }, { quoted: m });
  } finally {
    try { fs.unlinkSync(tmpPath) } catch {}
    if (parts.length) cleanupFiles(parts);
  }
}

async function getRemoteFileSize(url: string): Promise<number | null> {
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      headers: {
        'User-Agent': 'Mozilla/5.0',
      },
    });

    const length = res.headers.get('content-length');

    if (!length) return null;

    const size = Number(length);

    if (!Number.isFinite(size) || size <= 0) {
      return null;
    }

    return size;
  } catch {
    return null;
  }
}

export default {
  command: ['play', 'mp3', 'playaudio', 'ytmp3', 'ytaudio', 'play2', 'play2doc', 'mp4doc', 'mp4', 'playvideo', 'ytmp4', 'ytvideo'],
  category: 'downloader',

  run: async ({ sock, m, text, command }: any) => {
    const query = (typeof text === 'string' ? text : '').trim();
    if (!query) return m.reply('✎ Ingresa el nombre de la canción o una URL de YouTube.');

    const { botId, isSubBotFree } = (await getBotType(sock, m));

    if (isSubBotFree) {
      const { allowed, remaining } = (await checkFreeLimit({
        key:      'playYt',
        botId,
        userId:   m.sender,
        limit:    5,
        cooldown: 20 * 60 * 60 * 1000,
        scope:    'user',
      }));

      if (!allowed) {
        await sock.sendMessage(m.chat, {
          text: `✘ Has alcanzado el límite de *5 usos*. Espera *${msToTime(remaining)}* para volver a usarlo.`,
        }, { quoted: m });
        return;
      }
    }

    m.react('🕒');
    let failed = false;

    const isAudio = ['play', 'mp3', 'playaudio', 'ytmp3', 'ytaudio'].includes(command);
    const forceDocument = ['play2doc', 'mp4doc' ].includes(command);

    try {
      const esURL = isYTUrl(query);
      let url: string;
      let videoInfo: any;

      if (esURL) {
        const idMatch = query.match(/[a-zA-Z0-9_-]{11}/);
        videoInfo     = idMatch ? (await yts({ videoId: idMatch[0] })) : null;
        url           = query;
      } else {
        const search = await yts(query);
        videoInfo    = search.videos?.[0] || search.all?.[0];
        if (!videoInfo) {
          failed = true;
          return m.reply('✎ No se encontraron resultados.');
        }
        url = videoInfo.url;
      }

      const title  = videoInfo?.title  || 'Descarga';
      const canal  = videoInfo?.author?.name || videoInfo?.author || 'Desconocido';
      const dur    = videoInfo?.timestamp || videoInfo?.duration?.toString() || 'Desconocido';
      const vistas = (videoInfo?.views || 0).toLocaleString();
      const ago    = videoInfo?.ago    || '';
      const thumb  = videoInfo?.image  || videoInfo?.thumbnail;

      let thumbBuffer: Buffer | null = null;
      if (thumb) {
        try {
          thumbBuffer = await getBuffer(thumb);
          thumbBuffer = await sharp(thumbBuffer).resize(320, 180).jpeg().toBuffer();
        } catch {}
      }

      const caption =
        `*𖹭.╭╭ִ╼ׅ࣪ﮩ٨ـﮩ𝗒𝗈𝗎𝗍𝗎𝗏𝖾-𝗉꯭𝗅꯭𝖺꯭𝗒ﮩ٨ـﮩׅ╾࣪╮╮.𖹭*\n` +
        `> ♡ *Título:* ${title || 'Desconocido'}\n` +
        `*°.⎯⃘̶⎯̸⎯ܴ⎯̶᳞͇ࠝ⎯⃘̶⎯̸⎯ܴ⎯̶᳞͇ࠝ⎯⃘̶⎯̸.°*\n` +
        `> ♡ Canal › ${canal}\n` +
        `*°.⎯⃘̶⎯̸⎯ܴ⎯̶᳞͇ࠝ⎯⃘̶⎯̸⎯ܴ⎯̶᳞͇ࠝ⎯⃘̶⎯̸.°*\n` +
        `> ♡ Duración › ${dur}\n` +
        `*°.⎯⃘̶⎯̸⎯ܴ⎯̶᳞͇ࠝ⎯⃘̶⎯̸⎯ܴ⎯̶᳞͇ࠝ⎯⃘̶⎯̸.°*\n` +
        `> ♡ Vistas › ${vistas}\n` +
        `*°.⎯⃘̶⎯̸⎯ܴ⎯̶᳞͇ࠝ⎯⃘̶⎯̸⎯ܴ⎯̶᳞͇ࠝ⎯⃘̶⎯̸.°*\n` +
        `> ♡ *Publicado:* ${ago || 'Desconocido'}\n` +
        `*°.⎯⃘̶⎯̸⎯ܴ⎯̶᳞͇ࠝ⎯⃘̶⎯̸⎯ܴ⎯̶᳞͇ࠝ⎯⃘̶⎯̸.°*\n` +
        `> ♡ Enlace › ${url}\n` +
        `*⏝ּׅ︣︢ۛ۫۫۫۫۫۫ۜ⏝ּׅ︣︢ۛ۫۫۫۫۫۫ۜ⏝ּׅ︣︢ۛ۫۫۫۫۫۫ۜ⏝ּׅ︣︢ۛ۫۫۫۫۫۫ۜ⏝ּׅ︢︣ۛ۫۫۫۫۫۫ۜ⏝ּׅ︢︣ۛ۫۫۫۫۫۫ۜ⏝ּׅ︢︣ۛ۫۫۫۫۫۫ۜ⏝ּׅ︢︣ۛ۫۫۫۫۫۫ۜ⏝ּׅ︢︣ׄۛ۫۫۫۫۫۫ۜ*`;

      await sock.sendMessage(
        m.chat,
        thumbBuffer ? { image: thumbBuffer, caption } : { text: caption },
        { quoted: m }
      );
      const apis = buildApis(isAudio, query);
      const { dl, title: dlTitle, buffer: prefetched, size: knownSize } = await fetchWithRetry(url, apis, isAudio);
      const finalTitle = dlTitle || title;

      const sizeForSplitCheck = knownSize;
      if (sizeForSplitCheck !== null && needsSplitting(sizeForSplitCheck, TWO_GB)) {
        await sendSplitParts(sock, m, dl, finalTitle, isAudio ? 'mp3' : 'mp4');
        return;
      }

      if (isAudio) {
        const lyricsPromise = raceLyrics(`${finalTitle} ${canal}`);

        let audioBuffer: Buffer = prefetched ?? await downloadToBuffer(dl);

        try {
          let coverBuffer: Buffer | null = null;

          if (thumb) {
            try {
              const imgRaw = await getBuffer(thumb);
              coverBuffer  = imgRaw;
              thumbBuffer  = await sharp(imgRaw).resize(320, 180).jpeg({ quality: 80 }).toBuffer();
            } catch {}
          }

          const lyrics = await lyricsPromise;

          const tags: any = {
            title:  finalTitle || title,
            artist: canal,
            album:  'YouTube',
            year:   new Date().getFullYear().toString(),
            comment: {
              language: 'spa',
              text:     `Descargado por Diamond Bot\nURL: ${url}`,
            },
            unsynchronisedLyrics: {
              language: 'spa',
              text: lyrics ?? `${finalTitle || title}\n\nPowered by Diamond (◣_◢)凸`,
            },
          };

          if (coverBuffer) {
            tags.image = {
              mime:        'image/jpeg',
              type:        { id: 3, name: 'front cover' },
              description: 'Portada',
              imageBuffer: coverBuffer,
            };
          }

          const tagged = NodeID3.update(tags, audioBuffer);
          if (tagged) audioBuffer = tagged;
         } catch (e: any) {
    console.error('[play] Fallo al etiquetar (NodeID3):', e?.stack || e);
  }

if (command === 'playaudio') {
  await sock.sendMessage(
    m.chat,
    {
      audio:    audioBuffer,
      mimetype: 'audio/mpeg',
      ptt:      false,
    },
    { quoted: m }
  );
} else {
  await sock.sendMessage(
    m.chat,
    {
      document:      audioBuffer,
      mimetype:      'audio/mpeg',
      fileName:      `${finalTitle || title}.mp3`,
      jpegThumbnail: thumbBuffer ?? undefined,
    },
    { quoted: m }
  );
}
} else {
  if (forceDocument) {

    await sock.sendMessage(
      m.chat,
      {
        document: {
          url: dl,
        },
        fileName: `${finalTitle}.mp4`,
        mimetype: 'video/mp4',
      },
      { quoted: m }
    );

    return;
  }

  const fileSize = knownSize;

  const sizeMB = fileSize !== null
    ? fileSize / (1024 * 1024)
    : null;

  console.log(
    `[play] Tamaño remoto: ${
      sizeMB === null
        ? 'desconocido'
        : `${sizeMB.toFixed(2)} MB`
    }`
  );

  if (sizeMB !== null && sizeMB > LIMIT_MB) {

    console.log(
      `[play] ${sizeMB.toFixed(2)} MB > ${LIMIT_MB} MB → DOCUMENTO`
    );

    await sock.sendMessage(
      m.chat,
      {
        document: {
          url: dl,
        },
        fileName: `${finalTitle}.mp4`,
        mimetype: 'video/mp4',
      },
      { quoted: m }
    );

    return;
  }

  if (sizeMB === null) {

    console.log(
      '[play] No se pudo determinar el tamaño → DOCUMENTO'
    );

    await sock.sendMessage(
      m.chat,
      {
        document: {
          url: dl,
        },
        fileName: `${finalTitle}.mp4`,
        mimetype: 'video/mp4',
      },
      { quoted: m }
    );

    return;
  }

  await sock.sendMessage(
    m.chat,
    {
      video: {
        url: dl,
      },
      fileName: `${finalTitle}.mp4`,
      mimetype: 'video/mp4',
      jpegThumbnail: thumbBuffer ?? undefined,
    },
    { quoted: m }
  );
}

        } catch (error: unknown) {
  const message = error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : JSON.stringify(error) ?? String(error);

  console.error('[play] Error completo:', error);
  failed = true;

  await m.reply(
    `✘ No se pudo descargar. Intenta de nuevo más tarde.\n_${message}_`
  );
} finally {
  await m.react(failed ? '✖️' : '👍');
}
  },
};