import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, createReadStream, createWriteStream } from "node:fs";
import { mkdir, readdir, stat, rm } from "node:fs/promises";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { Ytdl, Quality, chooseFormat } from "@distube/ytdl-core";

const execFileAsync = promisify(execFile);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const DOWNLOAD_DIR = path.join(ROOT, "downloads");
const LOCAL_YTDLP = path.join(ROOT, "bin", process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp");
const PORT = Number(process.env.YT_SCRAPER_PORT || 3035);
const HOST = process.env.YT_SCRAPER_HOST || "127.0.0.1";

await mkdir(DOWNLOAD_DIR, { recursive: true });
await mkdir(path.join(ROOT, "bin"), { recursive: true });

const yt = new Ytdl({ lang: "es", country: "AR" });
const jobs = new Map();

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

function getThumbnail(video) {
  const thumbnails = Array.isArray(video.thumbnails) ? video.thumbnails : [];
  if (!thumbnails.length) return "";
  const best = [...thumbnails].sort((a, b) => (b.width || 0) - (a.width || 0))[0];
  return best?.url || "";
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

function humanError(error) {
  const message = String(error?.message || error || "Error desconocido");
  if (error?.code === "ENOENT" || /not recognized|not found/i.test(message)) {
    return "No se encontró yt-dlp. Ejecuta setup-ytdlp.ps1 (Windows) o setup-ytdlp.sh (Linux/macOS).";
  }
  if (/RATE_LIMITED|429/i.test(message)) {
    return "YouTube limitó temporalmente las solicitudes. Espera unos minutos y vuelve a intentarlo.";
  }
  if (/NO_FORMAT/i.test(message)) {
    return "Ese método no encontró un formato compatible para este vídeo. Prueba el otro descargador.";
  }
  return message.slice(0, 900);
}

async function downloadWithNode(job, videoId, requestedTitle) {
  const info = await yt.getInfo(videoId);
  const title = info.videoDetails?.title || requestedTitle || "youtube-download";
  job.title = title;

  const options = job.kind === "audio"
    ? {
        quality: Quality.HighestAudio,
        filter: [{ hasAudio: true, hasVideo: false }]
      }
    : {
        quality: Quality.Highest,
        filter: [
          { hasAudio: true, hasVideo: true, container: "mp4" },
          { hasAudio: true, hasVideo: true }
        ]
      };

  const format = chooseFormat(info.formats, options);
  const extension = job.kind === "audio"
    ? (format.container === "mp4" ? "m4a" : (format.container || "webm"))
    : (format.container || "mp4");

  const fileName = `${safeName(title)}-${videoId}-${Date.now()}.${extension}`;
  const filePath = path.join(DOWNLOAD_DIR, fileName);
  job.formatLabel = [format.qualityLabel, format.container].filter(Boolean).join(" · ") || extension.toUpperCase();

  const stream = yt.download(info, {
    format,
    onProgress: ({ downloaded, total }) => updateProgress(job, downloaded, total)
  });

  try {
    await pipeline(stream, createWriteStream(filePath));
  } catch (error) {
    await rm(filePath, { force: true }).catch(() => {});
    throw error;
  }

  return filePath;
}

async function downloadWithYtDlp(job, videoId, requestedTitle) {
  const command = ytdlpCommand();
  const prefix = `${safeName(requestedTitle)}-${videoId}-${Date.now()}`;
  const outputTemplate = path.join(DOWNLOAD_DIR, `${prefix}.%(ext)s`);
  const formatSelector = job.kind === "audio"
    ? "bestaudio/best"
    : "best[ext=mp4]/best";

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
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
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

        if (percentMatch) {
          job.percent = Math.min(99.9, Number(percentMatch[1]));
        }
        if (totalMatch) {
          job.totalBytes = Number(totalMatch[1]) * unitMultiplier(totalMatch[2]);
          if (job.percent != null) {
            job.downloadedBytes = job.totalBytes * (job.percent / 100);
          }
        }
        if (speedMatch) {
          job.speedBps = parseYtDlpSpeed(speedMatch[1]);
        }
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
  if (!candidates.length) {
    throw new Error("yt-dlp terminó, pero no encontré el archivo descargado.");
  }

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
      : await downloadWithNode(job, videoId, requestedTitle);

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
  try {
    const { stdout } = await execFileAsync(ytdlpCommand(), ["--version"], {
      windowsHide: true,
      timeout: 5000
    });
    return { available: true, version: stdout.trim(), local: existsSync(LOCAL_YTDLP) };
  } catch {
    return { available: false, version: null, local: false };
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
      nodeDownloader: true,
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
      const videos = await yt.search(query, { limit: 12 });
      const items = videos.map((video) => ({
        id: video.id,
        url: video.url || `https://www.youtube.com/watch?v=${video.id}`,
        title: video.title || "Sin título",
        channel: video.author?.name || "Canal desconocido",
        duration: video.lengthSeconds ?? null,
        views: video.viewCount ?? null,
        thumbnail: getThumbnail(video),
        isLive: Boolean(video.isLive)
      }));
      sendJson(res, 200, { ok: true, items, searchMs: Date.now() - started });
    } catch (error) {
      sendJson(res, 502, { error: humanError(error) });
    }
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/download") {
    try {
      const body = await readJson(req);
      const videoId = String(body.id || "").trim();
      const engine = body.engine === "ytdlp" ? "ytdlp" : "node";
      const kind = body.kind === "video" ? "video" : "audio";
      const title = String(body.title || "youtube-download").slice(0, 200);

      if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
        sendJson(res, 400, { error: "ID de vídeo de YouTube no válido." });
        return;
      }

      if (engine === "ytdlp" && !(await getYtDlpStatus()).available) {
        sendJson(res, 503, {
          error: "yt-dlp no está instalado. Ejecuta setup-ytdlp.ps1 o setup-ytdlp.sh."
        });
        return;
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
  console.log(`Abre: http://${HOST}:${PORT}`);
  console.log(`Descargas: ${DOWNLOAD_DIR}`);
  console.log("Servidor local: no está expuesto a la red.");
  console.log("");
});
