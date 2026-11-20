package bot

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode"

	xhtml "golang.org/x/net/html"
)

// Captura global de HTML rich. Todos los bots del mismo DataRoot comparten
// este estado y el directorio rich-html, independientemente del grupo o tenant.
const maxRichHTMLBytes = 8 << 20 // 8 MiB por documento; evita llenar el disco con payloads anómalos.

type xrichEstado struct {
	activo atomic.Bool

	capturaMu     sync.RWMutex // .off espera a que termine toda captura que ya empezó.
	mu            sync.Mutex
	vistos        map[string]struct{}
	total         int
	ultimo        xrichArchivos
	hashesHTML    map[string]struct{} // SHA-256 de HTML ya guardados, incluidos los de versiones anteriores.
	dirHTML       string
	archivoEstado string
}

type xrichEstadoPersistido struct {
	Activo      bool      `json:"activo"`
	Actualizado time.Time `json:"actualizado"`
}

var xrichGlobales = struct {
	sync.Mutex
	porRuta map[string]*xrichEstado
}{porRuta: make(map[string]*xrichEstado)}

// obtenerXRichGlobal devuelve la misma instancia para todos los tenants que
// comparten DataRoot. El estado se persiste, así que sobrevive a reinicios.
func obtenerXRichGlobal(dataRoot string) (*xrichEstado, error) {
	if strings.TrimSpace(dataRoot) == "" {
		return nil, fmt.Errorf("DataRoot global vacío")
	}
	root, err := filepath.Abs(dataRoot)
	if err != nil {
		return nil, err
	}
	dir := filepath.Join(root, "rich-html")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	clave := filepath.Clean(dir)

	xrichGlobales.Lock()
	defer xrichGlobales.Unlock()
	if existente := xrichGlobales.porRuta[clave]; existente != nil {
		return existente, nil
	}

	e := &xrichEstado{
		vistos:        make(map[string]struct{}),
		hashesHTML:    cargarHashesRichHTML(dir),
		dirHTML:       dir,
		archivoEstado: filepath.Join(dir, ".estado.json"),
	}
	datos, err := os.ReadFile(e.archivoEstado)
	if err == nil {
		var guardado xrichEstadoPersistido
		if err := json.Unmarshal(datos, &guardado); err != nil {
			return nil, fmt.Errorf("leer estado global de rich HTML: %w", err)
		}
		e.activo.Store(guardado.Activo)
	} else if !os.IsNotExist(err) {
		return nil, fmt.Errorf("leer estado global de rich HTML: %w", err)
	}
	xrichGlobales.porRuta[clave] = e
	return e, nil
}

func (e *xrichEstado) iniciarCaptura(clave string) bool {
	if e == nil || clave == "" {
		return false
	}
	// Mantiene el read-lock durante toda la escritura. .xrich off toma el
	// write-lock, espera a estas capturas y luego cambia el estado a false.
	e.capturaMu.RLock()
	if !e.activo.Load() {
		e.capturaMu.RUnlock()
		return false
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.vistos == nil {
		e.vistos = make(map[string]struct{})
	}
	if _, ok := e.vistos[clave]; ok {
		e.capturaMu.RUnlock()
		return false
	}
	if len(e.vistos) >= 5000 {
		e.vistos = make(map[string]struct{})
	}
	e.vistos[clave] = struct{}{}
	return true
}

func (e *xrichEstado) terminarCaptura(clave string, guardada bool) {
	if e == nil {
		return
	}
	e.mu.Lock()
	if !guardada {
		delete(e.vistos, clave) // permite reintentar si hubo un fallo de escritura.
	}
	e.mu.Unlock()
	e.capturaMu.RUnlock()
}

func (e *xrichEstado) registrar(a xrichArchivos) {
	e.mu.Lock()
	e.total++
	e.ultimo = a
	e.mu.Unlock()
}

func (e *xrichEstado) resumen() (int, xrichArchivos) {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.total, e.ultimo
}

func (e *xrichEstado) establecerActivo(activo bool) error {
	if e == nil {
		return fmt.Errorf("estado global rich no inicializado")
	}
	// El bloqueo exclusivo espera cualquier captura activa y evita que se
	// inicie otra entre el cambio persistido y la respuesta al usuario.
	e.capturaMu.Lock()
	defer e.capturaMu.Unlock()
	e.mu.Lock()
	defer e.mu.Unlock()
	if err := os.MkdirAll(e.dirHTML, 0o700); err != nil {
		return err
	}
	datos, err := json.MarshalIndent(xrichEstadoPersistido{Activo: activo, Actualizado: time.Now()}, "", "  ")
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(e.dirHTML, ".estado-*.tmp")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	ok := false
	defer func() {
		_ = tmp.Close()
		if !ok {
			_ = os.Remove(tmpName)
		}
	}()
	if err := tmp.Chmod(0o600); err != nil {
		return err
	}
	if _, err := tmp.Write(datos); err != nil {
		return err
	}
	if err := tmp.Sync(); err != nil {
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpName, e.archivoEstado); err != nil {
		return err
	}
	ok = true
	e.activo.Store(activo)
	return nil
}

func (b *Bot) dirRichHTML() string {
	if b != nil && b.xrich != nil && b.xrich.dirHTML != "" {
		return b.xrich.dirHTML
	}
	root := ""
	if b != nil && b.Cfg != nil {
		root = b.Cfg.DataRoot
	}
	if strings.TrimSpace(root) == "" && b != nil {
		root = b.Tenant.DataDir
	}
	return filepath.Join(root, "rich-html")
}

func (b *Bot) registrarXRich() {
	b.Registro.Add(&Comando{
		Nombre:  ".xrich",
		Seccion: "dueno", Acceso: AccesoDueno,
		Uso:         ".xrich on|off|estado",
		Descripcion: "Activa o desactiva en todos los bots el guardado del HTML de mensajes interactivos recibidos, incluso en grupos con el bot pausado.",
		Handler:     b.comandoXRichGlobal,
	})
}

func (b *Bot) comandoXRichGlobal(c *Context) error {
	if c == nil || c.Bot == nil || c.Bot.xrich == nil {
		return fmt.Errorf("el almacén global de rich HTML no está inicializado")
	}
	e := c.Bot.xrich
	switch strings.ToLower(strings.TrimSpace(c.Argumentos())) {
	case "on", "activar", "si", "sí":
		if e.activo.Load() {
			return c.DecirTema("ℹ️ La extracción global de HTML Rich ya está activada.\n> Carpeta: `"+b.dirRichHTML()+"`", "menu")
		}
		if err := e.establecerActivo(true); err != nil {
			return c.DecirTema("❌ No pude activar la extracción global: "+ResumenError(err), "error")
		}
		return c.DecirTema("✅ *Extracción global de HTML Rich activada.*\nGuardaré únicamente HTML Rich recibidos de otras personas por cualquiera de los subbots; los mensajes de tus propios bots se ignoran. El nombre sale del título en `<head>` y se acompaña de un hash del contenido. Los HTML idénticos se guardan una sola vez, aunque lleguen desde otros grupos o subbots. La extracción no envía mensajes ni reacciones.\nCarpeta: `"+b.dirRichHTML()+"`\n> Usa *.xrich off* para detenerla.", "menu")
	case "off", "desactivar", "no":
		if !e.activo.Load() {
			return c.DecirTema("ℹ️ La extracción global de HTML Rich ya está desactivada.", "menu")
		}
		if err := e.establecerActivo(false); err != nil {
			return c.DecirTema("❌ No pude desactivar la extracción global: "+ResumenError(err), "error")
		}
		return c.DecirTema("🛑 *Extracción global de HTML Rich desactivada.* No se guardarán nuevos mensajes.", "menu")
	case "estado", "status", "":
		archivos, err := listarArchivosRichHTML(b.dirRichHTML())
		if err != nil {
			return c.DecirTema("❌ No pude consultar la carpeta de HTML: "+ResumenError(err), "error")
		}
		estado := "desactivada"
		if e.activo.Load() {
			estado = "ACTIVADA"
		}
		texto := fmt.Sprintf("🧩 *Extracción global de HTML Rich:* %s\n> Archivos HTML guardados: %d\n> Carpeta compartida: `%s`", estado, len(archivos), b.dirRichHTML())
		if len(archivos) > 0 {
			texto += "\n> Último archivo: `" + archivos[len(archivos)-1] + "`"
		}
		return c.DecirTema(texto, "menu")
	default:
		return c.AvisoUso(".xrich on|off|estado", "El interruptor es global: afecta a todos los grupos y subbots.")
	}
}

func listarArchivosRichHTML(dir string) ([]string, error) {
	entradas, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	tipo := make([]struct {
		nombre string
		fecha  time.Time
	}, 0, len(entradas))
	for _, entrada := range entradas {
		if entrada.IsDir() || !strings.HasSuffix(strings.ToLower(entrada.Name()), ".html") {
			continue
		}
		info, err := entrada.Info()
		if err != nil {
			return nil, err
		}
		tipo = append(tipo, struct {
			nombre string
			fecha  time.Time
		}{entrada.Name(), info.ModTime()})
	}
	sort.Slice(tipo, func(i, j int) bool { return tipo[i].fecha.Before(tipo[j].fecha) })
	out := make([]string, 0, len(tipo))
	for _, archivo := range tipo {
		out = append(out, archivo.nombre)
	}
	return out, nil
}

// nombreArchivoDesdeTituloHTML usa el texto de <title> dentro de <head> como
// nombre legible. Si no existe, usa "rich". El hash del HTML, no el ID del
// evento, distingue documentos diferentes y hace que los duplicados compartan ruta.
func nombreArchivoDesdeTituloHTML(contenido string) string {
	doc, err := xhtml.Parse(strings.NewReader(contenido))
	if err != nil {
		return "rich"
	}

	var head *xhtml.Node
	var buscarHead func(*xhtml.Node)
	buscarHead = func(n *xhtml.Node) {
		if n == nil || head != nil {
			return
		}
		if n.Type == xhtml.ElementNode && n.Data == "head" {
			head = n
			return
		}
		for hijo := n.FirstChild; hijo != nil; hijo = hijo.NextSibling {
			buscarHead(hijo)
		}
	}
	buscarHead(doc)
	if head == nil {
		return "rich"
	}

	var titulo strings.Builder
	var buscarTitulo func(*xhtml.Node) bool
	buscarTitulo = func(n *xhtml.Node) bool {
		if n == nil {
			return false
		}
		if n.Type == xhtml.ElementNode && n.Data == "title" {
			var textoNodo func(*xhtml.Node)
			textoNodo = func(actual *xhtml.Node) {
				if actual.Type == xhtml.TextNode {
					titulo.WriteString(actual.Data)
				}
				for hijo := actual.FirstChild; hijo != nil; hijo = hijo.NextSibling {
					textoNodo(hijo)
				}
			}
			textoNodo(n)
			return true
		}
		for hijo := n.FirstChild; hijo != nil; hijo = hijo.NextSibling {
			if buscarTitulo(hijo) {
				return true
			}
		}
		return false
	}
	if !buscarTitulo(head) {
		return "rich"
	}
	texto := strings.Join(strings.Fields(titulo.String()), " ")
	if texto == "" {
		return "rich"
	}

	var seguro strings.Builder
	separador := false
	runas := 0
	for _, r := range texto {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			if separador && seguro.Len() > 0 {
				seguro.WriteByte('-')
			}
			seguro.WriteRune(r)
			runas++
			separador = false
		} else {
			separador = true
		}
		if runas >= 64 {
			break
		}
	}
	resultado := strings.Trim(seguro.String(), "-_.")
	if resultado == "" {
		return "rich"
	}
	return resultado
}

// cargarHashesRichHTML indexa una sola vez los HTML existentes. Así también
// evita volver a guardar duplicados creados por versiones anteriores, cuyos
// nombres todavía incluían el ID del evento.
func cargarHashesRichHTML(dir string) map[string]struct{} {
	vistos := make(map[string]struct{})
	entradas, err := os.ReadDir(dir)
	if err != nil {
		return vistos
	}
	for _, entrada := range entradas {
		if entrada.IsDir() || !strings.EqualFold(filepath.Ext(entrada.Name()), ".html") {
			continue
		}
		info, err := entrada.Info()
		if err != nil || info.Size() < 0 || info.Size() > maxRichHTMLBytes {
			continue
		}
		contenido, err := os.ReadFile(filepath.Join(dir, entrada.Name()))
		if err != nil {
			continue
		}
		vistos[hashHTML(contenido)] = struct{}{}
	}
	return vistos
}

func hashHTML(contenido []byte) string {
	suma := sha256.Sum256(contenido)
	return hex.EncodeToString(suma[:])
}

// crearHTMLUnico publica el archivo mediante un hard link atómico. Si otro
// subbot/proceso ya publicó exactamente el mismo contenido, lo reconoce como
// duplicado. El sufijo corto es legible; el hash completo cubre una colisión
// extraordinaria del prefijo corto sin sobrescribir ningún archivo.
func crearHTMLUnico(dir, titulo string, contenido []byte, hash string) (ruta string, nuevo bool, duplicado bool, err error) {
	tmp, err := os.CreateTemp(dir, ".xrich-*.tmp")
	if err != nil {
		return "", false, false, err
	}
	tmpName := tmp.Name()
	defer func() {
		_ = tmp.Close()
		_ = os.Remove(tmpName)
	}()
	if err := tmp.Chmod(0o600); err != nil {
		return "", false, false, err
	}
	if _, err := tmp.Write(contenido); err != nil {
		return "", false, false, err
	}
	if err := tmp.Sync(); err != nil {
		return "", false, false, err
	}
	if err := tmp.Close(); err != nil {
		return "", false, false, err
	}

	candidatos := []string{hash[:16], hash}
	for _, sufijo := range candidatos {
		nombre := fmt.Sprintf("%s-%s.html", titulo, sufijo)
		destino := filepath.Join(dir, nombre)
		err := os.Link(tmpName, destino)
		if err == nil {
			return destino, true, false, nil
		}
		if !os.IsExist(err) {
			return "", false, false, err
		}
		existente, readErr := os.ReadFile(destino)
		if readErr != nil {
			return "", false, false, readErr
		}
		if bytes.Equal(existente, contenido) {
			return destino, false, true, nil
		}
	}
	return "", false, false, fmt.Errorf("colisión SHA-256 al guardar HTML %q", titulo)
}

// xrichGuardarHTMLExtraidos escribe únicamente los fragmentos HTML ya
// decodificados por el mismo extractor que utiliza .xrich. Los documentos
// idénticos se ignoran globalmente, aunque lleguen en mensajes/eventos distintos.
func (b *Bot) xrichGuardarHTMLExtraidos(htmls []string, etiqueta string) (xrichArchivos, error) {
	var arch xrichArchivos
	if b == nil || b.xrich == nil {
		return arch, fmt.Errorf("estado global rich no inicializado")
	}
	if len(htmls) == 0 {
		return arch, nil
	}
	if err := os.MkdirAll(b.dirRichHTML(), 0o700); err != nil {
		return arch, err
	}
	const maxHTMLTotal = 24 << 20 // máximo agregado por mensaje.
	const maxDocumentos = 20
	var total int
	for i, contenido := range htmls {
		if i >= maxDocumentos {
			break
		}
		if strings.TrimSpace(contenido) == "" || len(contenido) > maxRichHTMLBytes {
			continue
		}
		if total+len(contenido) > maxHTMLTotal {
			break
		}
		bytesHTML := []byte(contenido)
		hash := hashHTML(bytesHTML)

		// Consulta rápida en memoria para duplicados ya vistos, incluyendo los
		// que existían antes de arrancar el proceso. El lock solo protege el mapa;
		// la publicación final sigue siendo atómica entre procesos.
		b.xrich.mu.Lock()
		_, visto := b.xrich.hashesHTML[hash]
		b.xrich.mu.Unlock()
		if visto {
			arch.Duplicados++
			total += len(contenido)
			continue
		}

		titulo := nombreArchivoDesdeTituloHTML(contenido)
		ruta, nuevo, duplicado, err := crearHTMLUnico(b.dirRichHTML(), titulo, bytesHTML, hash)
		if err != nil {
			// Conserva los HTML anteriores que ya se publicaron correctamente.
			// En un reintento se reconocerán por hash y solo se intentarán los que
			// faltaron; borrar aquí generaría una carrera con otros subbots.
			return arch, err
		}
		b.xrich.mu.Lock()
		if b.xrich.hashesHTML == nil {
			b.xrich.hashesHTML = make(map[string]struct{})
		}
		b.xrich.hashesHTML[hash] = struct{}{}
		b.xrich.mu.Unlock()
		if duplicado {
			arch.Duplicados++
		} else if nuevo {
			arch.HTML = append(arch.HTML, ruta)
		}
		total += len(contenido)
	}
	arch.Rich = len(arch.HTML) > 0 || arch.Duplicados > 0
	return arch, nil
}
