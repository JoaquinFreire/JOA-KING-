const $ = (selector) => document.querySelector(selector);

const searchForm = $("#searchForm");
const searchInput = $("#searchInput");
const searchButton = $("#searchButton");
const searchHint = $("#searchHint");
const resultsSection = $("#resultsSection");
const resultsEl = $("#results");
const resultCount = $("#resultCount");
const selectedSection = $("#selectedSection");
const selectedVideoEl = $("#selectedVideo");
const youtubeLink = $("#youtubeLink");
const progressSection = $("#progressSection");
const progressTitle = $("#progressTitle");
const progressPercent = $("#progressPercent");
const progressBar = $("#progressBar");
const progressStatus = $("#progressStatus");
const progressSpeed = $("#progressSpeed");
const downloadResultSection = $("#downloadResultSection");
const downloadResult = $("#downloadResult");
const comparisonSection = $("#comparisonSection");
const comparisonResults = $("#comparisonResults");
const downloadNodeButton = $("#downloadNode");
const downloadYtdlpButton = $("#downloadYtdlp");
const compareButton = $("#compareButton");

let selectedVideo = null;
let selectedKind = "audio";
let busy = false;
let ytdlpAvailable = false;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function duration(seconds) {
  if (seconds == null) return "En directo / duración no disponible";
  const value = Math.max(0, Number(seconds));
  const h = Math.floor(value / 3600);
  const m = Math.floor((value % 3600) / 60);
  const s = Math.floor(value % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

function compactNumber(value) {
  if (value == null) return "";
  return new Intl.NumberFormat("es", { notation: "compact", maximumFractionDigits: 1 }).format(value) + " visualizaciones";
}

function sizeText(bytes) {
  if (!bytes) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function timeText(ms) {
  const seconds = Math.max(0, ms / 1000);
  return seconds < 60 ? `${seconds.toFixed(2)} s` : `${Math.floor(seconds / 60)} min ${(seconds % 60).toFixed(1)} s`;
}

function speedText(value) {
  if (!value) return "Calculando...";
  return `${(value / (1024 * 1024)).toFixed(2)} MB/s`;
}

async function loadStatus() {
  const dot = $("#statusDot");
  const text = $("#statusText");
  try {
    const response = await fetch("/api/status");
    const data = await response.json();
    ytdlpAvailable = Boolean(data.ytdlp?.available);
    if (ytdlpAvailable) {
      dot.className = "status-dot ok";
      text.textContent = `Scraper + Node ${data.node} · yt-dlp ${data.ytdlp.version}`;
      searchHint.textContent = "Búsqueda por scraper. Descarga con Node.js o con yt-dlp; puedes comparar ambos sobre el mismo vídeo.";
    } else {
      dot.className = "status-dot bad";
      text.textContent = "Scraper disponible · yt-dlp con error";
      const reason = data.ytdlp?.fileExists === false
        ? `No se encontró: ${data.ytdlp?.expectedPath || "bin/yt-dlp.exe"}`
        : `No se pudo ejecutar: ${data.ytdlp?.error || "error sin detalle"}`;
      searchHint.textContent = `El scraper funciona. El motor yt-dlp no está listo. ${reason} Ejecuta setup-ytdlp.ps1.`;
    }
  } catch {
    dot.className = "status-dot bad";
    text.textContent = "No se pudo comprobar el servidor";
  }
  updateButtons();
}

function updateButtons() {
  downloadNodeButton.disabled = busy || !selectedVideo;
  downloadYtdlpButton.disabled = busy || !selectedVideo || !ytdlpAvailable;
  compareButton.disabled = busy || !selectedVideo || !ytdlpAvailable;
  searchButton.disabled = busy;
  searchInput.disabled = busy;
}

function setBusy(value) {
  busy = value;
  updateButtons();
}

function renderResults(items) {
  resultsEl.innerHTML = items.map((video) => `
    <article class="video-card">
      <div class="thumb-wrap">
        ${video.thumbnail ? `<img src="${escapeHtml(video.thumbnail)}" alt="" loading="lazy">` : ""}
        <span class="duration">${escapeHtml(video.isLive ? "EN DIRECTO" : duration(video.duration))}</span>
      </div>
      <div class="video-copy">
        <div class="video-title">${escapeHtml(video.title)}</div>
        <div class="video-channel">${escapeHtml(video.channel)}</div>
        <div class="video-meta">${escapeHtml(compactNumber(video.views))}</div>
        <button class="select-button" type="button" data-select="${escapeHtml(video.id)}">Seleccionar este vídeo</button>
      </div>
    </article>
  `).join("");

  resultsEl.querySelectorAll("[data-select]").forEach((button) => {
    button.addEventListener("click", () => {
      const video = items.find((item) => item.id === button.dataset.select);
      selectVideo(video);
    });
  });
}

function selectVideo(video) {
  selectedVideo = video;
  selectedVideoEl.innerHTML = `
    ${video.thumbnail ? `<img src="${escapeHtml(video.thumbnail)}" alt="">` : ""}
    <div>
      <strong>${escapeHtml(video.title)}</strong>
      <span>${escapeHtml(video.channel)} · ${escapeHtml(duration(video.duration))}</span>
    </div>
  `;
  youtubeLink.href = video.url;
  selectedSection.classList.remove("hidden");
  downloadResultSection.classList.add("hidden");
  comparisonSection.classList.add("hidden");
  updateButtons();
  selectedSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

searchForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = searchInput.value.trim();
  if (query.length < 2 || busy) return;

  setBusy(true);
  searchButton.textContent = "Buscando...";
  searchHint.textContent = "Consultando YouTube...";
  selectedSection.classList.add("hidden");
  downloadResultSection.classList.add("hidden");
  comparisonSection.classList.add("hidden");
  resultsSection.classList.remove("hidden");
  resultsEl.innerHTML = `<div class="muted">Buscando resultados...</div>`;

  try {
    const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "No se pudo completar la búsqueda.");

    renderResults(data.items || []);
    resultCount.textContent = `${data.items.length} resultados · ${(data.searchMs / 1000).toFixed(2)} s`;
    searchHint.textContent = data.items.length
      ? "Búsqueda realizada por scraper. Selecciona un resultado y elige descarga Node.js o yt-dlp."
      : "No encontré resultados. Prueba con otro título o artista.";
  } catch (error) {
    resultsEl.innerHTML = `<div class="error-box">${escapeHtml(error.message)}</div>`;
    resultCount.textContent = "";
    searchHint.textContent = "La búsqueda no pudo completarse.";
  } finally {
    searchButton.textContent = "Buscar";
    setBusy(false);
  }
});

document.querySelectorAll("[data-kind]").forEach((button) => {
  button.addEventListener("click", () => {
    selectedKind = button.dataset.kind;
    document.querySelectorAll("[data-kind]").forEach((item) => item.classList.toggle("active", item === button));
  });
});

function showProgress(engine, job) {
  progressSection.classList.remove("hidden");
  progressTitle.textContent = `${engine === "node" ? "Node.js" : "yt-dlp"} · ${job.kind === "audio" ? "Audio" : "Vídeo"}`;
  const percent = job.percent;
  if (percent == null) {
    progressPercent.textContent = "…";
    progressBar.classList.add("indeterminate");
  } else {
    progressPercent.textContent = `${Math.round(percent)}%`;
    progressBar.classList.remove("indeterminate");
    progressBar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  }
  progressStatus.textContent = `${sizeText(job.downloadedBytes)} descargados${job.totalBytes ? ` de ${sizeText(job.totalBytes)}` : ""}`;
  progressSpeed.textContent = speedText(job.speedBps);
}

async function watchJob(jobId, engine) {
  return new Promise((resolve, reject) => {
    const source = new EventSource(`/api/jobs/${jobId}/events`);
    source.onmessage = (event) => {
      const job = JSON.parse(event.data);
      showProgress(engine, job);
      if (job.status === "done") {
        source.close();
        resolve(job);
      } else if (job.status === "error") {
        source.close();
        reject(new Error(job.error || "La descarga falló."));
      }
    };
    source.onerror = () => {
      source.close();
      reject(new Error("Se perdió la conexión con el progreso de la descarga."));
    };
  });
}

async function startDownload(engine) {
  const response = await fetch("/api/download", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: selectedVideo.id,
      title: selectedVideo.title,
      engine,
      kind: selectedKind
    })
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "No se pudo iniciar la descarga.");
  return watchJob(data.jobId, engine);
}

function renderSingleResult(job) {
  downloadResultSection.classList.remove("hidden");
  downloadResult.innerHTML = `
    <div class="result-card">
      <div>
        <strong>${escapeHtml(job.fileName)}</strong>
        <span>${escapeHtml(job.engine === "node" ? "Node.js" : "yt-dlp")} · ${escapeHtml(job.formatLabel || "Formato original")} · ${sizeText(job.sizeBytes)} · ${timeText(job.elapsedMs)} · ${speedText(job.avgMBps * 1024 * 1024)}</span>
      </div>
      <a class="file-link" href="${escapeHtml(job.fileUrl)}">Descargar archivo ↓</a>
    </div>
  `;
}

async function singleDownload(engine) {
  if (!selectedVideo || busy) return;
  setBusy(true);
  downloadResultSection.classList.add("hidden");
  comparisonSection.classList.add("hidden");
  progressBar.style.width = "0%";
  progressBar.classList.remove("indeterminate");
  progressSection.classList.remove("hidden");

  try {
    const job = await startDownload(engine);
    renderSingleResult(job);
  } catch (error) {
    downloadResultSection.classList.remove("hidden");
    downloadResult.innerHTML = `<div class="error-box">${escapeHtml(error.message)}</div>`;
  } finally {
    setBusy(false);
  }
}

downloadNodeButton.addEventListener("click", () => singleDownload("node"));
downloadYtdlpButton.addEventListener("click", () => singleDownload("ytdlp"));

compareButton.addEventListener("click", async () => {
  if (!selectedVideo || busy || !ytdlpAvailable) return;
  setBusy(true);
  downloadResultSection.classList.add("hidden");
  comparisonSection.classList.add("hidden");
  progressSection.classList.remove("hidden");
  progressBar.style.width = "0%";
  progressBar.classList.remove("indeterminate");

  const results = [];
  try {
    progressStatus.textContent = "Prueba 1 de 2: Node.js";
    results.push(await startDownload("node"));
    progressStatus.textContent = "Prueba 2 de 2: yt-dlp";
    results.push(await startDownload("ytdlp"));
    renderComparison(results);
  } catch (error) {
    downloadResultSection.classList.remove("hidden");
    downloadResult.innerHTML = `<div class="error-box">${escapeHtml(error.message)}<br>La comparación se detuvo. Si la primera descarga terminó, su archivo sigue guardado.</div>`;
  } finally {
    setBusy(false);
  }
});

function renderComparison(results) {
  comparisonSection.classList.remove("hidden");
  const fastest = [...results].sort((a, b) => (b.avgMBps || 0) - (a.avgMBps || 0))[0];
  comparisonResults.innerHTML = `
    <table class="comparison-table">
      <thead><tr><th>Método</th><th>Tiempo total</th><th>Tamaño</th><th>Velocidad media</th><th>Archivo</th></tr></thead>
      <tbody>
        ${results.map((job) => `
          <tr>
            <td>${escapeHtml(job.engine === "node" ? "Node.js" : "yt-dlp")}${job.id === fastest.id ? ' <span class="winner">· Más rápido</span>' : ""}</td>
            <td>${timeText(job.elapsedMs)}</td>
            <td>${sizeText(job.sizeBytes)}</td>
            <td>${speedText((job.avgMBps || 0) * 1024 * 1024)}</td>
            <td><a class="text-link" href="${escapeHtml(job.fileUrl)}">Guardar</a></td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;
  comparisonSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

loadStatus();
