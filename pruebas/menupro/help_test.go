//go:build idkbot_example

// Estas pruebas requieren el proyecto Go de IDKBOT y no forman parte del bot JOA-KING.
package bot

import (
	"encoding/json"
	"strings"
	"testing"

	"idkbot/internal/config"
)

func TestTextoSeccionExplicaUsoDescripcionAliasYAcceso(t *testing.T) {
	r := NuevoRegistro()
	r.Add(&Comando{
		Nombre: ".demo", Alias: []string{"ejemplo"}, Seccion: "general",
		Uso: ".demo <texto>", Descripcion: "Procesa el texto que escribas y responde con el resultado.",
		Acceso: AccesoPublico, SoloGrupo: true, Handler: func(*Context) error { return nil },
	})
	b := &Bot{Registro: r, Tenant: config.Tenant{Principal: true}}
	c := &Context{Bot: b, EsDueno: true}
	texto := b.textoSeccion(c, r.porID["general"])
	for _, esperado := range []string{
		".demo", "Uso: `.demo <texto>`", "Qué hace:",
		".ejemplo", "Acceso: Cualquier miembro", "solo dentro de grupos",
	} {
		if !strings.Contains(texto, esperado) {
			t.Fatalf("la ayuda de categoría no incluye %q:\n%s", esperado, texto)
		}
	}
}

func TestTextoBienvenidaSubbotExplicaPrimerosPasos(t *testing.T) {
	enlace := "https://whatsapp.com/channel/0029VbEjemplo"
	texto := textoBienvenidaSubbot("+573001112233", enlace)
	for _, esperado := range []string{
		"Bienvenido a IDKBOT", "subbot", "+573001112233", ".habilitar",
		".habilitar 30 días", ".menu", ".help .comando", ".face",
		".hadmins on", ".ping", ".vence", "Disfruta ser bot",
		"ÚNETE AL CANAL", enlace,
	} {
		if !strings.Contains(texto, esperado) {
			t.Fatalf("la bienvenida no incluye %q:\n%s", esperado, texto)
		}
	}
	if len([]rune(texto)) > maxCaracteresCaption {
		t.Fatalf("la bienvenida debe caber en el pie de foto de WhatsApp (%d caracteres)", maxCaracteresCaption)
	}
}

func TestTextoBienvenidaSubbotSinEnlaceMantieneInvitacion(t *testing.T) {
	texto := textoBienvenidaSubbot("573001112233", "")
	if !strings.Contains(texto, "ÚNETE AL CANAL") {
		t.Fatalf("la bienvenida debe invitar al canal aunque no haya URL:\n%s", texto)
	}
	if strings.Contains(texto, "https://whatsapp.com/channel/") {
		t.Fatalf("sin enlace resuelto no debe inventarse una URL:\n%s", texto)
	}
}

func TestMenuExplicaComoNavegarYConsultar(t *testing.T) {
	r := NuevoRegistro()
	r.Add(&Comando{Nombre: ".menu", Seccion: "general", Uso: ".menu [categoría]", Descripcion: "Abre el índice de ayuda.", Handler: func(*Context) error { return nil }})
	b := &Bot{Registro: r, Tenant: config.Tenant{Principal: true}}
	c := &Context{Bot: b, EsDueno: true}
	texto := b.textoMenu(c)
	for _, esperado := range []string{"CENTRO DE AYUDA", ".help multimedia", ".help .play", ".menu", "responder a su mensaje"} {
		if !strings.Contains(texto, esperado) {
			t.Fatalf("el índice de ayuda no incluye %q:\n%s", esperado, texto)
		}
	}
}

func TestHandlersIncluyeEventoDeConexion(t *testing.T) {
	b := &Bot{}
	if b.Handlers().Conectado == nil {
		t.Fatal("el handler de WhatsApp debe registrar el callback de conexión")
	}
}

func TestExtraerFlagMenuTexto(t *testing.T) {
	casos := []struct {
		entrada   string
		filtro    string
		soloTexto bool
	}{
		{entrada: "-n", filtro: "", soloTexto: true},
		{entrada: "multimedia -n", filtro: "multimedia", soloTexto: true},
		{entrada: "-n .play", filtro: ".play", soloTexto: true},
		{entrada: "multimedia", filtro: "multimedia", soloTexto: false},
	}
	for _, caso := range casos {
		filtro, soloTexto := extraerFlagMenuTexto(caso.entrada)
		if filtro != caso.filtro || soloTexto != caso.soloTexto {
			t.Errorf("extraerFlagMenuTexto(%q) = (%q, %v), esperado (%q, %v)", caso.entrada, filtro, soloTexto, caso.filtro, caso.soloTexto)
		}
	}
}

func TestHTMLMenuRichIncluyeComandosVisibles(t *testing.T) {
	r := NuevoRegistro()
	r.Add(&Comando{Nombre: ".demo-rich", Seccion: "general", Uso: ".demo-rich <texto>", Descripcion: "Comando de prueba.", Handler: func(*Context) error { return nil }})
	b := &Bot{Registro: r}
	c := &Context{Bot: b}
	html, secciones, comandos, err := b.htmlMenuRich(c)
	if err != nil {
		t.Fatalf("htmlMenuRich devolvió error: %v", err)
	}
	if secciones == 0 || comandos != 1 {
		t.Fatalf("conteo inesperado: secciones=%d comandos=%d", secciones, comandos)
	}
	if !strings.Contains(html, ".demo-rich") || !strings.Contains(html, ".help general") {
		t.Fatalf("el HTML no contiene el comando o el enlace de su categoría:\n%s", html)
	}
}

// El menú rich usa el mismo formato de hoja a pantalla completa que los juegos.
func TestMenuRichSaleEnHojaPantallaCompleta(t *testing.T) {
	b := botConRegistroPrueba()
	c := &Context{Bot: b, EsDueno: true}
	fragment, _, _, err := b.htmlMenuRich(c)
	if err != nil {
		t.Fatal(err)
	}
	datos, err := payloadJuegoHoja("id-prueba", nombreMenuRich, tituloMenuRich, fragment)
	if err != nil || !json.Valid(datos) {
		t.Fatalf("json inválido: %v", err)
	}
	var raiz struct {
		EmbeddedScreens []struct {
			Content []struct {
				Typename string `json:"__typename"`
				Tabs     []struct {
					Sections []struct {
						ViewModel struct {
							Primitive struct {
								Payload string `json:"payload"`
							} `json:"primitive"`
						} `json:"view_model"`
					} `json:"sections"`
				} `json:"tabs"`
			} `json:"content"`
		} `json:"embedded_screens"`
	}
	if err := json.Unmarshal(datos, &raiz); err != nil {
		t.Fatal(err)
	}
	if len(raiz.EmbeddedScreens) != 1 || raiz.EmbeddedScreens[0].Content[0].Typename != "FOAIDNixelButtonSheets" {
		t.Fatalf("el menú debe ir en FOAIDNixelButtonSheets: %s", datos)
	}
	cuerpo := raiz.EmbeddedScreens[0].Content[0].Tabs[0].Sections[0].ViewModel.Primitive.Payload
	if !strings.HasPrefix(cuerpo, "<meta name=\"viewport\"") || strings.Contains(strings.ToLower(cuerpo), "<body") {
		t.Errorf("el html del menú debe empezar por el viewport y no llevar <body>")
	}
	if !strings.Contains(cuerpo, "100dvh") || !strings.Contains(cuerpo, ".help juegos") {
		t.Errorf("el menú no parece ocupar pantalla completa o le faltan secciones")
	}
	// Portada con índice agrupado, navegación y nada que cargar de internet.
	for _, esperado := range []string{"目次", `data-go="1"`, "PARA TODOS", "SOLO DUEÑO", `class="nav"`} {
		if !strings.Contains(cuerpo, esperado) {
			t.Errorf("el menú rich no incluye %q", esperado)
		}
	}
	for _, prohibido := range []string{"http://", "https://", "@import"} {
		if strings.Contains(cuerpo, prohibido) {
			t.Errorf("el menú rich no debe cargar recursos externos (%q)", prohibido)
		}
	}
}

// Todos los juegos (rich y clásicos) deben salir en la ayuda y el catálogo.
func TestJuegosRichDocumentadosEnLaAyuda(t *testing.T) {
	b := botConRegistroPrueba()
	c := &Context{Bot: b, EsDueno: true}
	catalogo := b.textoCatalogo(c)
	seccion := b.textoSeccion(c, b.Registro.porID["juegos_rich"])
	nombres := []string{".snake", ".flappy", ".torres", ".bomberman", ".mario"}
	for _, j := range juegosRichExtra {
		nombres = append(nombres, j.Nombre)
	}
	for _, n := range nombres {
		if !strings.Contains(seccion, n) || !strings.Contains(catalogo, n) {
			t.Errorf("%s no está en la sección de juegos interactivos o en el catálogo", n)
		}
	}
}
