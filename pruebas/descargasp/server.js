
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, stat, rm } from "node:fs/promises";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";
import { Innertube, Platform } from "youtubei.js/web";
import yts from "yt-search";

Platform.shim.eval = async (data) => {
  return new Function(data.output)();
};

const execFileAsync = promisify(execFile);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const DOWNLOAD_DIR = path.join(ROOT, "downloads");
const LOCAL_YTDLP = path.join(ROOT, "bin", process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
const PORT = Number(process.env.YT_SCRAPER_PORT || 3035);
const HOST = process.env.YT_SCRAPER_HOST || "127.0.0.1";

await mkdir(DOWNLOAD_DIR, { recursive: true });
await mkdir(path.join(ROOT, "bin"), { recursive: true });

const jobs = new Map();
let innertubePromise = null;

function getInnertube() {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      lang: "es",
      location: "AR",
      retrieve_player: true,
      enable_session_cache: true
    });
  }
  return innertubePromise;
}

function ytdlpCommand() {
  if (process.env.YT_DLP_PATH) return process.env.YT_DLP_PATH;
  if (existsSync(LOCAL_YTDLP)) return LOCAL_YTDLP;
  return process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk.toString("utf8");
    if (raw.length > 100_000) throw new Error("La solicitud es demasiado grande.");
  }
  return raw ? JSON.parse(raw) : {};
}

function safeName(value) {
  return String(value || "youtube-download")
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 85) || "youtube-download";
}

function publicJob(job) {
  return {
    id: job.id,
    engine: job.engine,
    kind: job.kind,
    title: job.title,
    status: job.status,
    percent: job.percent,
    downloadedBytes: job.downloadedBytes,
    totalBytes: job.totalBytes,
    speedBps: job.speedBps,
    elapsedMs: job.elapsedMs,
    sizeBytes: job.sizeBytes,
    avgMBps: job.avgMBps,
    formatLabel: job.formatLabel,
    fileName: job.fileName,
    fileUrl: job.fileUrl,
    error: job.error
  };
}

function updateProgress(job, downloaded, total = 0, speedBps = 0) {
  job.downloadedBytes = Number(downloaded) || 0;
  job.totalBytes = Number(total) || 0;
  job.percent = job.totalBytes > 0
    ? Math.min(99.9, (job.downloadedBytes / job.totalBytes) * 100)
    : null;

  const elapsedSeconds = Math.max(0.25, (Date.now() - job.startedAt) / 1000);
  job.speedBps = Number(speedBps) || job.downloadedBytes / elapsedSeconds;
  job.elapsedMs = Date.now() - job.startedAt;
}

function unitMultiplier(unit) {
  return ({
    "b": 1,
    "kib": 1024,
    "mib": 1024 ** 2,
    "gib": 1024 ** 3,
    "kb": 1000,
    "mb": 1000 ** 2,
    "gb": 1000 ** 3
  })[String(unit || "").toLowerCase()] || 1;
}

function parseYtDlpSpeed(value) {
  if (!value) return 0;
  const match = value.match(/([\d.]+)\s*(B|KiB|MiB|GiB|KB|MB|GB)\/s/i);
  if (!match) return 0;
  return Number(match[1]) * unitMultiplier(match[2]);
}

function humanError(error) {
  const message = String(error?.message || error || "Error desconocido");
  if (error?.code === "ENOENT" || /not recognized|not found/i.test(message)) {
    return `No se pudo ejecutar yt-dlp. Ruta comprobada: ${LOCAL_YTDLP}. Ejecuta setup-ytdlp.ps1 y verifica que el archivo exista.`;
  }
  if (/RATE_LIMITED|429/i.test(message)) {
    return "YouTube limitó temporalmente las solicitudes. Espera unos minutos y vuelve a intentarlo.";
  }
  if (/NO_FORMAT/i.test(message)) {
    return "El motor Node.js no encontró un formato compatible para este vídeo. Prueba yt-dlp.";
  }
  return message.slice(0, 900);
}

function getThumbnail(video) {
  if (video.thumbnail) return video.thumbnail;
  const thumbnails = Array.isArray(video.thumbnails) ? video.thumbnails : [];
  if (thumbnails.length) {
    const best = [...thumbnails].sort((a, b) => (b.width || 0) - (a.width || 0)).at(0);
    if (best?.url) return best.url;
  }
  return video.videoId ? `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg` : "";
}

// Método A: búsqueda por scraping con yt-search.
async function searchWithScraper(query) {
  const result = await yts(query);
  const videos = Array.isArray(result.videos) ? result.videos : [];

  return videos.slice(0, 12).map((video) => {
    const id = video.videoId || (() => {
      const match = String(video.url || "").match(/[?&]v=([A-Za-z0-9_-]{11})/);
      return match?.[1] || "";
    })();

    return {
      id,
      url: video.url || `https://www.youtube.com/watch?v=${id}`,
      title: video.title || "Sin título",
      channel: video.author?.name || video.author || "Canal desconocido",
      duration: Number.isFinite(video.seconds) ? video.seconds : null,
      views: Number.isFinite(video.views) ? video.views : null,
      thumbnail: getThumbnail({ ...video, videoId: id }),
      isLive: Boolean(video.live)
    };
  }).filter((video) => /^[A-Za-z0-9_-]{11}$/.test(video.id));
}

// Método A: descarga Node.js mediante YouTube.js (InnerTube).
// Prueba varios clientes porque YouTube no siempre ofrece los mismos formatos a todos.
async function downloadWithScraper(job, videoId, requestedTitle) {
  const innertube = await getInnertube();
  const requestedType = job.kind === "audio" ? "audio" : "video+audio";
  const clients = ["ANDROID", "IOS", "TV", "WEB_EMBEDDED", "WEB"];

  let selectedInfo = null;
  let selectedFormat = null;
  let selectedClient = null;
  let lastError = null;

  for (const client of clients) {
    try {
      const info = await innertube.getInfo(videoId, { client });
      const format = info.chooseFormat({
        type: requestedType,
        quality: "best",
        format: "any"
      });

      if (format?.itag) {
        selectedInfo = info;
        selectedFormat = format;
        selectedClient = client;
        break;
      }
    } catch (error) {
      lastError = error;
    }
  }

  if (!selectedInfo || !selectedFormat) {
    const detail = lastError?.message ? ` Último error: ${lastError.message}` : "";
    throw new Error(
      `YouTube.js no encontró un formato ${job.kind === "audio" ? "de solo audio" : "de vídeo con audio"} tras probar ${clients.join(", ")}.${detail}`
    );
  }

  const title = selectedInfo.basic_info?.title || requestedTitle || "youtube-download";
  job.title = title;

  const mimeType = String(selectedFormat.mime_type || "").toLowerCase();
  let extension;

  if (mimeType.includes("webm")) extension = "webm";
  else if (mimeType.includes("mp4")) extension = job.kind === "audio" ? "m4a" : "mp4";
  else if (mimeType.includes("ogg")) extension = "ogg";
  else extension = job.kind === "audio" ? "m4a" : "mp4";

  const fileName = `${safeName(title)}-${videoId}-${Date.now()}.${extension}`;
  const filePath = path.join(DOWNLOAD_DIR, fileName);
  const totalBytes = Number(selectedFormat.content_length) || 0;

  job.formatLabel = [
    selectedFormat.quality_label || selectedFormat.audio_quality || "Mejor disponible",
    mimeType || extension.toUpperCase(),
    `itag ${selectedFormat.itag}`,
    selectedClient
  ].filter(Boolean).join(" · ");

  const webStream = await selectedInfo.download({
    itag: selectedFormat.itag,
    type: requestedType,
    quality: "best",
    format: "any"
  });

  let downloadedBytes = 0;
  const meter = new Transform({
    transform(chunk, encoding, callback) {
      downloadedBytes += chunk.length;
      updateProgress(job, downloadedBytes, totalBytes);
      callback(null, chunk);
    }
  });

  try {
    await pipeline(
      Readable.fromWeb(webStream),
      meter,
      createWriteStream(filePath)
    );
  } catch (error) {
    await rm(filePath, { force: true }).catch(() => {});
    throw error;
  }

  return filePath;
}

// Método B: descarga directa mediante el ejecutable yt-dlp.
async function downloadWithYtDlp(job, videoId, requestedTitle) {
  const command = ytdlpCommand();
  const prefix = `${safeName(requestedTitle)}-${videoId}-${Date.now()}`;
  const outputTemplate = path.join(DOWNLOAD_DIR, `${prefix}.%(ext)s`);
  const formatSelector = job.kind === "audio"
    ? "bestaudio/best"
    : "best[ext=mp4][acodec!=none]/best[acodec!=none]/best";

  const args = [
    "--no-warnings",
    "--no-playlist",
    "--newline",
    "--progress",
    "--js-runtimes", "node",
    "--remote-components", "ejs:npm",
    "-f", formatSelector,
    "-o", outputTemplate,
    `https://www.youtube.com/watch?v=${videoId}`
  ];

  job.formatLabel = job.kind === "audio"
    ? "Mejor pista de audio disponible"
    : "Mejor vídeo con audio disponible";

  await new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: ROOT, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    let pending = "";
    let stderrTail = "";

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stderrTail = (stderrTail + text).slice(-5000);
      pending += text;

      const lines = pending.split(/\r\n|\n|\r/);
      pending = lines.pop() || "";

      for (const line of lines) {
        const percentMatch = line.match(/\[download\]\s+([\d.]+)%/);
        const speedMatch = line.match(/\bat\s+([\d.]+\s*(?:B|KiB|MiB|GiB|KB|MB|GB)\/s)/i);
        const totalMatch = line.match(/\bof\s+~?\s*([\d.]+)\s*(B|KiB|MiB|GiB|KB|MB|GB)/i);

        if (percentMatch) job.percent = Math.min(99.9, Number(percentMatch[1]));
        if (totalMatch) {
          job.totalBytes = Number(totalMatch[1]) * unitMultiplier(totalMatch[2]);
          if (job.percent != null) job.downloadedBytes = job.totalBytes * (job.percent / 100);
        }
        if (speedMatch) job.speedBps = parseYtDlpSpeed(speedMatch[1]);
        job.elapsedMs = Date.now() - job.startedAt;
      }
    });

    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderrTail.trim() || `yt-dlp terminó con código ${code}.`));
    });
  });

  const candidates = (await readdir(DOWNLOAD_DIR))
    .filter((name) => name.startsWith(prefix) && !name.endsWith(".part"));
  if (!candidates.length) throw new Error("yt-dlp terminó, pero no encontré el archivo descargado.");

  const fileName = candidates.sort().at(-1);
  const filePath = path.join(DOWNLOAD_DIR, fileName);
  job.formatLabel = path.extname(fileName).replace(".", "").toUpperCase();
  return filePath;
}

async function runDownload(job, videoId, requestedTitle) {
  job.status = "running";
  job.startedAt = Date.now();

  try {
    const filePath = job.engine === "ytdlp"
      ? await downloadWithYtDlp(job, videoId, requestedTitle)
      : await downloadWithScraper(job, videoId, requestedTitle);

    const fileStats = await stat(filePath);
    job.fileName = path.basename(filePath);
    job.fileUrl = `/api/files/${encodeURIComponent(job.fileName)}`;
    job.sizeBytes = fileStats.size;
    job.elapsedMs = Date.now() - job.startedAt;
    job.avgMBps = job.elapsedMs > 0
      ? (fileStats.size / (1024 * 1024)) / (job.elapsedMs / 1000)
      : 0;
    job.downloadedBytes = fileStats.size;
    job.totalBytes = fileStats.size;
    job.percent = 100;
    job.status = "done";
    job.finishedAt = Date.now();
  } catch (error) {
    job.status = "error";
    job.error = humanError(error);
    job.elapsedMs = Date.now() - job.startedAt;
  }
}

async function getYtDlpStatus() {
  const command = ytdlpCommand();
  const isPath = path.isAbsolute(command) || command.includes("/") || command.includes("\\");
  const fileExists = isPath ? existsSync(command) : null;

  try {
    const { stdout } = await execFileAsync(command, ["--version"], {
      cwd: ROOT,
      windowsHide: true,
      timeout: 10000
    });
    return {
      available: true,
      version: stdout.trim(),
      path: command,
      fileExists: fileExists ?? "PATH"
    };
  } catch (error) {
    return {
      available: false,
      version: null,
      path: command,
      expectedPath: LOCAL_YTDLP,
      fileExists,
      errorCode: error.code || null,
      error: String(error.message || error).slice(0, 500)
    };
  }
}

async function serveStatic(pathname, res) {
  const relative = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
  const filePath = path.resolve(PUBLIC_DIR, relative);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
    sendJson(res, 403, { error: "Ruta no permitida." });
    return;
  }

  const mime = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml"
  }[path.extname(filePath)] || "application/octet-stream";

  try {
    const fileStats = await stat(filePath);
    if (!fileStats.isFile()) throw new Error("Not a file");
    res.writeHead(200, { "Content-Type": mime, "Content-Length": fileStats.size });
    createReadStream(filePath).pipe(res);
  } catch {
    sendJson(res, 404, { error: "No encontrado." });
  }
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);

  if (req.method === "GET" && url.pathname === "/api/status") {
    const ytdlp = await getYtDlpStatus();
    sendJson(res, 200, {
      ok: true,
      node: process.version,
      scraper: "yt-search",
      nodeDownloader: "youtubei.js",
      ytdlp,
      downloadsFolder: "pruebas/descargasp/downloads"
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/search") {
    const query = (url.searchParams.get("q") || "").trim();
    if (query.length < 2) {
      sendJson(res, 400, { error: "Escribe al menos dos caracteres." });
      return;
    }

    try {
      const started = Date.now();
      const items = await searchWithScraper(query);
      sendJson(res, 200, { ok: true, items, searchMs: Date.now() - started, engine: "scraper" });
    } catch (error) {
      sendJson(res, 502, { error: `El scraper no pudo buscar en YouTube: ${humanError(error)}` });
    }
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/download") {
    try {
      const body = await readJson(req);
      const videoId = String(body.id || "").trim();
      const engine = body.engine === "ytdlp" ? "ytdlp" : "scraper";
      const kind = body.kind === "video" ? "video" : "audio";
      const title = String(body.title || "youtube-download").slice(0, 200);

      if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
        sendJson(res, 400, { error: "ID de vídeo de YouTube no válido." });
        return;
      }

      if (engine === "ytdlp") {
        const status = await getYtDlpStatus();
        if (!status.available) {
          const detail = status.fileExists === false
            ? `No existe el ejecutable en ${status.expectedPath}.`
            : `El ejecutable no pudo iniciarse (${status.errorCode || "error"}): ${status.error || "sin detalle"}`;
          sendJson(res, 503, { error: `yt-dlp no está disponible. ${detail} Ejecuta setup-ytdlp.ps1.` });
          return;
        }
      }

      const jobId = randomUUID();
      const job = {
        id: jobId,
        engine,
        kind,
        title,
        status: "queued",
        percent: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        speedBps: 0,
        elapsedMs: 0,
        sizeBytes: 0,
        avgMBps: 0,
        formatLabel: "",
        fileName: null,
        fileUrl: null,
        error: null
      };
      jobs.set(jobId, job);

      if (jobs.size > 80) {
        for (const [key, value] of jobs) {
          if (value.status === "done" || value.status === "error") {
            jobs.delete(key);
            if (jobs.size <= 60) break;
          }
        }
      }

      sendJson(res, 202, { ok: true, jobId });
      void runDownload(job, videoId, title);
    } catch (error) {
      sendJson(res, 400, { error: humanError(error) });
    }
    return;
  }

  if (req.method === "GET" && url.pathname.startsWith("/api/jobs/") && url.pathname.endsWith("/events")) {
    const jobId = url.pathname.split("/")[3];
    const job = jobs.get(jobId);
    if (!job) {
      sendJson(res, 404, { error: "Trabajo no encontrado." });
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no"
    });

    let timer = null;
    const send = () => {
      if (res.writableEnded) return;
      res.write(`data: ${JSON.stringify(publicJob(job))}\n\n`);
      if (job.status === "done" || job.status === "error") {
        if (timer) clearInterval(timer);
        res.end();
      }
    };

    send();
    if (!res.writableEnded) timer = setInterval(send, 450);
    req.on("close", () => {
      if (timer) clearInterval(timer);
    });
    return;
  }

  if (req.method === "GET" && url.pathname.startsWith("/api/files/")) {
    const fileName = decodeURIComponent(url.pathname.slice("/api/files/".length));
    if (!fileName || path.basename(fileName) !== fileName) {
      sendJson(res, 400, { error: "Nombre de archivo no válido." });
      return;
    }

    const filePath = path.join(DOWNLOAD_DIR, fileName);
    try {
      const fileStats = await stat(filePath);
      if (!fileStats.isFile()) throw new Error("Not a file");
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Length": fileStats.size,
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`
      });
      createReadStream(filePath).pipe(res);
    } catch {
      sendJson(res, 404, { error: "Archivo no encontrado." });
    }
    return;
  }

  if (req.method === "GET") {
    await serveStatic(url.pathname, res);
    return;
  }

  sendJson(res, 405, { error: "Método no permitido." });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((error) => {
    if (!res.headersSent) sendJson(res, 500, { error: humanError(error) });
    else res.end();
  });
});

server.listen(PORT, HOST, () => {
  console.log("");
  console.log("YouTube Search + Downloader");
  console.log(`Node: ${process.version}`);
  console.log(`Scraper: yt-search`);
  console.log(`Abre: http://${HOST}:${PORT}`);
  console.log(`Descargas: ${DOWNLOAD_DIR}`);
  console.log("Servidor local: no está expuesto a la red.");
  console.log("");
});
