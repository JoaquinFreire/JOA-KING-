from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from itertools import cycle
from urllib.parse import urlparse
import os, re, uuid, mimetypes, threading

from imagedl import imagedl

ROOT = Path(__file__).resolve().parent
DOWNLOADS = ROOT / "downloads"
DOWNLOADS.mkdir(exist_ok=True)

app = FastAPI(title="JOA-KING MultiSearch", version="1.0.0")
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
app.mount("/downloads", StaticFiles(directory=DOWNLOADS), name="downloads")
pool = ThreadPoolExecutor(max_workers=4)

# General-purpose search engines. Google can require a local Chrome/DrissionPage install.
GENERAL_SOURCES = [
    "BingImageClient",
    "DuckduckgoImageClient",
    "YahooImageClient",
    "YandexImageClient",
    "SogouImageClient",
    "GoogleImageClient",
]
# Adult-oriented imageboards are opt-in and must only be used for lawful adult material.
ADULT_SOURCES = ["GelbooruImageClient", "DanbooruImageClient", "YandeImageClient"]
ADULT_BLOCKLIST = re.compile(
    r"\b(loli|lolita|shota|underage|minor|child|kid|schoolgirl|schoolboy|"
    r"young.?girl|young.?boy|prete(e|en)|teen)\b", re.I
)
# ---------------------------------------------------------------------------
# Anti-bloqueo de Google (proxy / rotación de IP)
# ---------------------------------------------------------------------------
# Proxies manuales leídos de la variable de entorno PROXY_LIST.
# Ejemplo (Windows PowerShell):
#   $env:PROXY_LIST="http://proxy1:3128,http://usuario:contraseña@proxy2:8080"
# Se rota un proxy distinto en cada búsqueda para cambiar de IP y evitar
# bloqueos/CAPTCHA de Google. Si no se define PROXY_LIST, se usa un proxy
# gratuito automático (librería freeproxy, ya incluida) solo para Google.
_MANUAL_PROXIES = [p.strip() for p in (os.environ.get("PROXY_LIST") or "").split(",") if p.strip()]
_proxy_cycle = cycle(_MANUAL_PROXIES) if _MANUAL_PROXIES else None


def _pick_proxy():
    """Devuelve {"http": ..., "https": ...} rotando la lista manual, o None."""
    if _proxy_cycle is not None:
        p = next(_proxy_cycle)
        return {"http": p, "https": p}
    return None



class SearchBody(BaseModel):
    query: str = Field(min_length=2, max_length=180)
    limit: int = Field(default=12, ge=1, le=30)
    sources: list[str] | None = None
    adult_mode: bool = False
    confirm_adult: bool = False

def plain(obj):
    if isinstance(obj, dict):
        return {str(k): plain(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [plain(x) for x in obj]
    if isinstance(obj, (str, int, float, bool)) or obj is None:
        return obj
    if hasattr(obj, "__dict__"):
        return {str(k): plain(v) for k, v in vars(obj).items() if not str(k).startswith("_")}
    if hasattr(obj, "__slots__"):
        return {k: plain(getattr(obj, k)) for k in obj.__slots__ if hasattr(obj, k)}
    return str(obj)

def find_urls(data):
    found=[]
    def walk(x, key=""):
        if isinstance(x, dict):
            for k,v in x.items(): walk(v, str(k).lower())
        elif isinstance(x, list):
            for v in x: walk(v, key)
        elif isinstance(x, str) and x.startswith(("http://","https://")):
            if any(t in key for t in ("url","image","src","download","thumb","preview","origin")):
                found.append((key,x))
    walk(data)
    # prefer direct image-like URLs, then other URL fields
    found.sort(key=lambda kv: (not any(t in kv[0] for t in ("image","original","download","src")), len(kv[1])))
    return list(dict.fromkeys(v for _,v in found))

def normalize_info(source, obj, index):
    data = plain(obj)
    urls = find_urls(data)
    image_url = urls[0] if urls else None
    if not image_url:
        return None
    title = ""
    page_url = ""
    if isinstance(data, dict):
        for k,v in data.items():
            kl=str(k).lower()
            if isinstance(v,str) and any(t in kl for t in ("title","name","keyword")):
                title=v; break
        for k,v in data.items():
            kl=str(k).lower()
            if isinstance(v,str) and v.startswith("http") and any(t in kl for t in ("page","source","refer","origin")):
                page_url=v; break
    return {
        "id": f"{source}-{index}-{uuid.uuid4().hex[:6]}",
        "source": source,
        "title": title or f"{source} result {index+1}",
        "image": image_url,
        "page": page_url or image_url,
        "raw": data
    }

def do_search(query, sources, limit):
    # Anti-bloqueo: elegir un proxy manual para esta búsqueda (rota entre los configurados).
    # Se aplica SOLO a GoogleImageClient para no romper Bing/DuckDuckGo/Yahoo/Yandex.
    proxy = _pick_proxy()
    request_overrides = {
        "GoogleImageClient": {"proxies": proxy}
    } if proxy else {}
    # auto_set_proxies desactivado para TODOS los clientes: evita el error
    # "Missing dependencies for SOCKS support" y fallos de freeproxy en otros motores.
    client = imagedl.ImageClient(
        image_sources=sources,
        init_image_clients_cfg={
            s: {
                "work_dir": str(DOWNLOADS / "_cache" / s),
                "auto_set_proxies": False,
            }
            for s in sources
        },
        clients_threadings={s: 2 for s in sources},
        requests_overrides=request_overrides,
    )
    # pyimagedl's search() returns {source_name: [ImageInfo, ...]}
    return client.search(keyword=query, search_limits_per_source=limit)

@app.get("/")
def home():
    return FileResponse(ROOT / "static" / "index.html")

@app.get("/api/health")
def health():
    return {"ok": True, "engine": "pyimagedl", "general_sources": GENERAL_SOURCES, "adult_sources_available": ADULT_SOURCES}

@app.post("/api/search")
def search(body: SearchBody):
    query=body.query.strip()
    if body.adult_mode:
        if not body.confirm_adult:
            raise HTTPException(400, "Confirma que eres mayor de 18 años para activar las fuentes adultas.")
        if ADULT_BLOCKLIST.search(query):
            raise HTTPException(400, "La búsqueda contiene términos no permitidos.")
        sources = [s for s in (body.sources or ADULT_SOURCES) if s in ADULT_SOURCES]
        if not sources:
            sources = ADULT_SOURCES
    else:
        sources = [s for s in (body.sources or GENERAL_SOURCES) if s in GENERAL_SOURCES]
        if not sources:
            sources = GENERAL_SOURCES

    try:
        result = do_search(query, sources, body.limit)
        items=[]
        for source, rows in result.items():
            for i, row in enumerate(rows):
                item=normalize_info(source, row, i)
                if item: items.append(item)
        # de-duplicate by image URL
        seen=set(); unique=[]
        for item in items:
            if item["image"] not in seen:
                seen.add(item["image"]); unique.append(item)
        return {"query": query, "count": len(unique), "sources": sources, "results": unique[:100]}
    except Exception as e:
        raise HTTPException(502, f"Falló la búsqueda: {type(e).__name__}: {e}")

class DownloadBody(BaseModel):
    url: str

@app.post("/api/download")
def download(body: DownloadBody):
    from urllib.request import Request, urlopen
    from urllib.error import URLError
    url=body.url.strip()
    parsed=urlparse(url)
    if parsed.scheme not in ("http","https") or not parsed.hostname:
        raise HTTPException(400, "URL no válida.")
    # Block local/private destinations to avoid SSRF from the download endpoint.
    host=parsed.hostname.lower()
    if host in ("localhost","127.0.0.1","0.0.0.0","::1") or host.endswith(".local"):
        raise HTTPException(400, "Destino local no permitido.")
    try:
        req=Request(url, headers={"User-Agent":"Mozilla/5.0 JOA-KING-MultiSearch/1.0"})
        with urlopen(req, timeout=20) as response:
            content_type=response.headers.get_content_type()
            if not content_type.startswith("image/"):
                raise HTTPException(415, "La URL no devolvió una imagen.")
            data=response.read(15*1024*1024+1)
            if len(data)>15*1024*1024:
                raise HTTPException(413, "Imagen superior a 15 MB.")
        ext=mimetypes.guess_extension(content_type) or ".img"
        if ext==".jpe": ext=".jpg"
        name=f"{uuid.uuid4().hex}{ext}"
        (DOWNLOADS/name).write_bytes(data)
        return {"ok":True,"filename":name,"url":f"/downloads/{name}"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(502, f"No se pudo descargar: {e}")
