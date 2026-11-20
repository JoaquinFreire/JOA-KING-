package bot

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/proto"
	"idkbot/internal/config"
)

func nuevoEventoRichDePrueba(id string, raw, mensaje *waE2E.Message) *events.Message {
	return &events.Message{
		Info: types.MessageInfo{
			MessageSource: types.MessageSource{
				Chat: types.JID{User: "120363000000000000", Server: types.GroupServer},
			},
			ID: types.MessageID(id),
		},
		RawMessage: raw,
		Message:    mensaje,
	}
}

func TestRichHTMLIgnoraMensajesEnviadosPorElBotYCapturaEntrantes(t *testing.T) {
	root := t.TempDir()
	estado, err := obtenerXRichGlobal(root)
	if err != nil {
		t.Fatal(err)
	}
	if err := estado.establecerActivo(true); err != nil {
		t.Fatal(err)
	}

	b := &Bot{
		Tenant:    configTenantRich("principal", root),
		xrich:     estado,
		recientes: make(map[types.MessageID]time.Time),
	}
	chat := types.JID{User: "120363000000000000", Server: types.GroupServer}

	// Los Rich enviados por la propia cuenta del bot deben ignorarse, aunque
	// WhatsApp los entregue como eco y contengan HTML válido.
	propio := nuevoEventoRichDePrueba("rich-propio-001", nil, richDePrueba("<div>HTML propio</div>"))
	propio.Info.Chat = chat
	propio.Info.IsFromMe = true
	b.recordarEnvio(chat, propio.Info.ID)
	b.xrichAuto(propio)

	archivos, err := listarArchivosRichHTML(b.dirRichHTML())
	if err != nil {
		t.Fatal(err)
	}
	if len(archivos) != 0 {
		t.Fatalf("no debe guardar HTML enviado por el propio bot; se guardaron %d", len(archivos))
	}

	// Un mensaje entrante con el mismo tipo de contenido sí debe capturarse
	// directamente, sin responder ni citar el mensaje original.
	entrante := nuevoEventoRichDePrueba("rich-entrante-002", &waE2E.Message{Conversation: proto.String("envoltorio")}, richDePrueba("<div>HTML recibido</div>"))
	entrante.Info.Chat = chat
	b.xrichAuto(entrante)
	archivos, err = listarArchivosRichHTML(b.dirRichHTML())
	if err != nil {
		t.Fatal(err)
	}
	if len(archivos) != 1 {
		t.Fatalf("se esperaba capturar 1 HTML entrante y ninguno propio; se guardaron %d", len(archivos))
	}
	guardado, err := os.ReadFile(filepath.Join(b.dirRichHTML(), archivos[0]))
	if err != nil {
		t.Fatal(err)
	}
	if string(guardado) != "<div>HTML recibido</div>" {
		t.Fatalf("HTML guardado distinto: %q", guardado)
	}
}

func TestRichHTMLInspeccionaRawYMessageYDeduplicaEntreSubbots(t *testing.T) {
	root := t.TempDir()
	estado, err := obtenerXRichGlobal(root)
	if err != nil {
		t.Fatal(err)
	}
	if err := estado.establecerActivo(true); err != nil {
		t.Fatal(err)
	}
	html := "<main>respuesta rich en RawMessage</main>"
	raw := richDePrueba(html)
	mensaje := richDePrueba(html)
	evt := nuevoEventoRichDePrueba("mismo-id-whatsapp", raw, mensaje)

	principal := &Bot{Tenant: configTenantRich("principal", root), xrich: estado}
	subbot := &Bot{Tenant: configTenantRich("subbot-2", root), xrich: estado}
	principal.xrichAuto(evt)
	subbot.xrichAuto(evt)

	archivos, err := listarArchivosRichHTML(principal.dirRichHTML())
	if err != nil {
		t.Fatal(err)
	}
	if len(archivos) != 1 {
		t.Fatalf("el mismo evento recibido por dos subbots debe guardarse una vez; hay %d archivos", len(archivos))
	}
}

func TestRichHTMLEstadoGlobalPersistenteYApagado(t *testing.T) {
	root := t.TempDir()
	estado, err := obtenerXRichGlobal(root)
	if err != nil {
		t.Fatal(err)
	}
	if err := estado.establecerActivo(true); err != nil {
		t.Fatal(err)
	}
	contenido, err := os.ReadFile(estado.archivoEstado)
	if err != nil {
		t.Fatal(err)
	}
	var persistido xrichEstadoPersistido
	if err := json.Unmarshal(contenido, &persistido); err != nil {
		t.Fatal(err)
	}
	if !persistido.Activo {
		t.Fatal(".xrich on debe persistir activo=true")
	}

	b := &Bot{Tenant: configTenantRich("principal", root), xrich: estado}
	evt := nuevoEventoRichDePrueba("no-debe-guardarse", nil, richDePrueba("<section>no</section>"))
	if err := estado.establecerActivo(false); err != nil {
		t.Fatal(err)
	}
	b.xrichAuto(evt)
	archivos, err := listarArchivosRichHTML(b.dirRichHTML())
	if err != nil {
		t.Fatal(err)
	}
	if len(archivos) != 0 {
		t.Fatalf("con .xrich off no debe guardarse nada; se encontraron %d", len(archivos))
	}
}

func TestXRichComandoDocumentadoEnMenuYHelp(t *testing.T) {
	b := botConRegistroPrueba()
	if b.Registro.Buscar("richhtml") != nil {
		t.Fatal(".richhtml no debe seguir registrado; el nombre definitivo es .xrich")
	}
	cmd := b.Registro.Buscar("xrich")
	if cmd == nil {
		t.Fatal(".xrich no está registrado")
	}
	if cmd.Acceso != AccesoDueno || cmd.SoloGrupo || cmd.Oculto {
		t.Fatalf(".xrich debe ser global, visible y solo del dueño: acceso=%q soloGrupo=%v oculto=%v", cmd.Acceso, cmd.SoloGrupo, cmd.Oculto)
	}
	c := &Context{Bot: b, EsDueno: true}
	ficha := b.textoComando(c, b.Registro.porID[cmd.Seccion], cmd)
	if !strings.Contains(ficha, ".xrich on|off|estado") {
		t.Fatalf("la ficha no documenta el uso: %s", ficha)
	}
	for nombre, texto := range map[string]string{
		"ayuda del dueño": b.textoSeccion(c, b.Registro.porID["dueno"]),
		"catálogo":        b.textoCatalogo(c),
	} {
		if !strings.Contains(texto, ".xrich") {
			t.Errorf(".xrich no aparece en %s", nombre)
		}
	}
	htmlMenu, _, _, err := b.htmlMenuRich(c)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(htmlMenu, ".xrich") {
		t.Error(".xrich no aparece en el menú Rich")
	}
}

func TestXRichDecodificadorAceptaHTMLDirectoYFragmentosPequenos(t *testing.T) {
	for _, html := range []string{"<div>x</div>", "<!doctype html><html></html>"} {
		var extraidos []string
		decodificarUnificado([]byte(html), &extraidos)
		if len(extraidos) != 1 || extraidos[0] != html {
			t.Errorf("no extrajo HTML directo %q: %#v", html, extraidos)
		}
	}
}

func configTenantRich(id, dir string) config.Tenant {
	return config.Tenant{ID: id, DataDir: dir}
}

func TestXRichNombreArchivoSaleDelTituloEnHead(t *testing.T) {
	root := t.TempDir()
	estado, err := obtenerXRichGlobal(root)
	if err != nil {
		t.Fatal(err)
	}
	b := &Bot{xrich: estado}
	html := `<!doctype html><html><head><title> Súper Tetris &amp; Demo: Edición / 2 </title></head><body><main>juego</main></body></html>`

	arch, err := b.xrichGuardarHTMLExtraidos([]string{html}, "evento-abc123")
	if err != nil {
		t.Fatal(err)
	}
	if len(arch.HTML) != 1 {
		t.Fatalf("se esperaba 1 archivo guardado, hay %d", len(arch.HTML))
	}
	nombre := filepath.Base(arch.HTML[0])
	hash := hashHTML([]byte(html))
	esperado := "Súper-Tetris-Demo-Edición-2-" + hash[:16] + ".html"
	if nombre != esperado {
		t.Fatalf("nombre inesperado: %q; se esperaba %q", nombre, esperado)
	}
	guardado, err := os.ReadFile(arch.HTML[0])
	if err != nil {
		t.Fatal(err)
	}
	if string(guardado) != html {
		t.Fatal("el contenido del HTML debe conservarse sin modificaciones")
	}
}

func TestXRichNombreArchivoUsaRespaldoSiFaltaTitle(t *testing.T) {
	root := t.TempDir()
	estado, err := obtenerXRichGlobal(root)
	if err != nil {
		t.Fatal(err)
	}
	b := &Bot{xrich: estado}
	html := `<!doctype html><html><head><meta charset="utf-8"></head><body>sin título</body></html>`
	arch, err := b.xrichGuardarHTMLExtraidos([]string{html}, "evento-fallback")
	if err != nil {
		t.Fatal(err)
	}
	if len(arch.HTML) != 1 {
		t.Fatalf("se esperaba 1 archivo guardado, hay %d", len(arch.HTML))
	}
	hash := hashHTML([]byte(html))
	if nombre := filepath.Base(arch.HTML[0]); nombre != "rich-"+hash[:16]+".html" {
		t.Fatalf("el nombre de respaldo es inesperado: %q", nombre)
	}
}

func TestXRichIgnoraHTMLIdenticosAunqueSeanEventosDistintos(t *testing.T) {
	root := t.TempDir()
	estado, err := obtenerXRichGlobal(root)
	if err != nil {
		t.Fatal(err)
	}
	b := &Bot{xrich: estado}
	html := `<html><head><title>Mismo juego</title></head><body>contenido</body></html>`
	primero, err := b.xrichGuardarHTMLExtraidos([]string{html}, "evento-uno")
	if err != nil {
		t.Fatal(err)
	}
	if len(primero.HTML) != 1 || primero.Duplicados != 0 {
		t.Fatalf("primera captura inesperada: %+v", primero)
	}
	segundo, err := b.xrichGuardarHTMLExtraidos([]string{html}, "evento-dos")
	if err != nil {
		t.Fatal(err)
	}
	if len(segundo.HTML) != 0 || segundo.Duplicados != 1 || !segundo.Rich {
		t.Fatalf("el duplicado debe ignorarse y reportarse internamente: %+v", segundo)
	}
	archivos, err := listarArchivosRichHTML(b.dirRichHTML())
	if err != nil {
		t.Fatal(err)
	}
	if len(archivos) != 1 {
		t.Fatalf("se esperaba un solo archivo HTML, hay %d: %v", len(archivos), archivos)
	}
}

func TestXRichMismoTituloPeroHTMLDistintoSeGuardaSeparado(t *testing.T) {
	root := t.TempDir()
	estado, err := obtenerXRichGlobal(root)
	if err != nil {
		t.Fatal(err)
	}
	b := &Bot{xrich: estado}
	htmlA := `<html><head><title>Mismo juego</title></head><body>A</body></html>`
	htmlB := `<html><head><title>Mismo juego</title></head><body>B</body></html>`
	a, err := b.xrichGuardarHTMLExtraidos([]string{htmlA}, "evento-a")
	if err != nil {
		t.Fatal(err)
	}
	bb, err := b.xrichGuardarHTMLExtraidos([]string{htmlB}, "evento-b")
	if err != nil {
		t.Fatal(err)
	}
	if len(a.HTML) != 1 || len(bb.HTML) != 1 {
		t.Fatalf("HTML distintos con el mismo título deben conservarse ambos: a=%+v b=%+v", a, bb)
	}
	if filepath.Base(a.HTML[0]) == filepath.Base(bb.HTML[0]) {
		t.Fatal("el hash del contenido debe distinguir los HTML diferentes")
	}
}

func TestXRichDetectaDuplicadosGuardadosAntesDeActualizar(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "rich-html")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	html := `<html><head><title>Legacy</title></head><body>ya guardado</body></html>`
	if err := os.WriteFile(filepath.Join(dir, "Legacy-evento-viejo-01.html"), []byte(html), 0o600); err != nil {
		t.Fatal(err)
	}
	estado, err := obtenerXRichGlobal(root)
	if err != nil {
		t.Fatal(err)
	}
	b := &Bot{xrich: estado}
	arch, err := b.xrichGuardarHTMLExtraidos([]string{html}, "evento-nuevo")
	if err != nil {
		t.Fatal(err)
	}
	if len(arch.HTML) != 0 || arch.Duplicados != 1 {
		t.Fatalf("se debía reconocer el HTML heredado como duplicado: %+v", arch)
	}
	archivos, err := listarArchivosRichHTML(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(archivos) != 1 {
		t.Fatalf("no se debe agregar una segunda copia: %v", archivos)
	}
}

func TestXRichDeduplicaHTMLRepetidoDentroDelMismoEvento(t *testing.T) {
	root := t.TempDir()
	estado, err := obtenerXRichGlobal(root)
	if err != nil {
		t.Fatal(err)
	}
	b := &Bot{xrich: estado}
	html := `<html><head><title>Duplicado interno</title></head><body>x</body></html>`
	arch, err := b.xrichGuardarHTMLExtraidos([]string{html, html, html}, "evento-multiple")
	if err != nil {
		t.Fatal(err)
	}
	if len(arch.HTML) != 1 || arch.Duplicados != 2 {
		t.Fatalf("se esperaba guardar una copia y omitir dos: %+v", arch)
	}
}

func TestXRichConcurrenteNoGuardaDosCopias(t *testing.T) {
	root := t.TempDir()
	estado, err := obtenerXRichGlobal(root)
	if err != nil {
		t.Fatal(err)
	}
	b := &Bot{xrich: estado}
	html := `<html><head><title>Concurrente</title></head><body>mismo contenido</body></html>`

	const llamadas = 12
	var wg sync.WaitGroup
	var mu sync.Mutex
	var guardadas, duplicadas int
	errores := make(chan error, llamadas)
	for i := 0; i < llamadas; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			arch, err := b.xrichGuardarHTMLExtraidos([]string{html}, fmt.Sprintf("evento-%d", i))
			if err != nil {
				errores <- err
				return
			}
			mu.Lock()
			guardadas += len(arch.HTML)
			duplicadas += arch.Duplicados
			mu.Unlock()
		}(i)
	}
	wg.Wait()
	close(errores)
	for err := range errores {
		t.Errorf("guardar en paralelo: %v", err)
	}
	if guardadas != 1 || duplicadas != llamadas-1 {
		t.Fatalf("se esperaba 1 archivo y %d duplicados; guardadas=%d duplicadas=%d", llamadas-1, guardadas, duplicadas)
	}
	archivos, err := listarArchivosRichHTML(b.dirRichHTML())
	if err != nil {
		t.Fatal(err)
	}
	if len(archivos) != 1 {
		t.Fatalf("la carpeta debe contener una sola copia, contiene %d: %v", len(archivos), archivos)
	}
}
