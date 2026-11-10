
(() => {
  // ==========================================
  // CONFIGURACIÓN
  // ==========================================

  const LIMITE = Infinity; // Infinity = todos
  const SELECTOR_FILAS = "tbody tr";

  // ==========================================
  // DETECTAR SERIE
  // ==========================================

  const parametros = new URLSearchParams(location.search);
  const series = parametros.get("series[]");

  const nombreSerie = series || "mudae_personajes";

  function nombreArchivo(texto) {
    return texto
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "");
  }

  const archivo = nombreArchivo(nombreSerie) + ".json";

  // ==========================================
  // FUNCIONES AUXILIARES
  // ==========================================

  function normalizar(texto) {
    return texto
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  // ==========================================
  // EXTRAER PERSONAJES
  // ==========================================

  const filas = [
    ...document.querySelectorAll(SELECTOR_FILAS)
  ].filter(fila =>
    fila.querySelector("a[href^='/character/']")
  ).slice(0, LIMITE);

  const personajes = [];
  const vistos = new Set();
  const duplicados = [];

  for (const fila of filas) {
    const enlace = fila.querySelector(
      "a[href^='/character/']"
    );

    if (!enlace) continue;

    const nombre = (
      enlace.getAttribute("title") ||
      enlace.textContent
    ).trim();

    if (!nombre) continue;

    const clave = normalizar(nombre);

    if (vistos.has(clave)) {
      duplicados.push(nombre);
      continue;
    }

    vistos.add(clave);

    personajes.push({
      nombre,
      serie: nombreSerie
    });
  }

  // ==========================================
  // MOSTRAR RESULTADOS
  // ==========================================

  console.log("==================================");
  console.log("EXTRACCIÓN DE MUDAE");
  console.log("==================================");

  console.log("Serie:", nombreSerie);
  console.log("Filas encontradas:", filas.length);
  console.log("Personajes extraídos:", personajes.length);
  console.log("Duplicados:", duplicados.length);

  console.table(personajes);
  console.log("Duplicados omitidos:", duplicados);

  // ==========================================
  // GUARDAR EN VARIABLES GLOBALES
  // ==========================================

  window.mudaeJSON = personajes;
  window.mudaeDuplicados = duplicados;

  // ==========================================
  // DESCARGAR JSON
  // ==========================================

  const contenido = JSON.stringify(
    personajes,
    null,
    2
  );

  const blob = new Blob(
    [contenido],
    { type: "application/json;charset=utf-8" }
  );

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = archivo;

  document.body.appendChild(a);
  a.click();
  a.remove();

  setTimeout(() => URL.revokeObjectURL(url), 60000);

  console.log("==================================");
  console.log("JSON DESCARGADO:", archivo);
  console.log("==================================");
})();
