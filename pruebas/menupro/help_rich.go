package bot

import (
	"bytes"
	"embed"
	"fmt"
	htmltemplate "html/template"
	"strconv"
	"strings"
)

const (
	nombreMenuRich = "✦ IDKBOT · Centro de ayuda"
	tituloMenuRich = "✦ IDKBOT · CENTRO DE AYUDA ✦"
)

const avisoCompatibilidadMenu = "⚠️ Si estás en WhatsApp Web o usas iPhone, utiliza `.menu -n`, `.help -n` o `.h -n`, ya que los mensajes animados no están disponibles en esas plataformas."

type menuRichData struct {
	TotalSecciones int
	TotalComandos  int
	Secciones      []menuRichSeccion
}
type menuRichSeccion struct {
	Indice   int    // posición de la página (1 = primera sección; 0 es la portada)
	Num      string // Indice con dos cifras, para mostrarlo ("01")
	Clase    string // acceso de la sección ("", "a", "m", "d"; ver claseAccesoMenu)
	Grupo    string // encabezado del índice; solo en la primera sección de cada grupo
	ID       string
	PrevID   string
	NextID   string
	Primera  bool
	Emoji    string
	Titulo   string
	Resumen  string
	Clave    string
	Comandos []menuRichComando
}
type menuRichComando struct {
	Nombre      string
	UsoTexto    string
	Descripcion string
	Alias       string // alias separados por espacio, para la ficha
	Clase       string
	Grupo       bool
}

func idPestanaMenu(i int) string { return "t" + strconv.Itoa(i) }

func claseAccesoMenu(a Acceso) string {
	switch a {
	case AccesoAdministrador:
		return "a"
	case AccesoModerador:
		return "m"
	case AccesoDueno:
		return "d"
	}
	return ""
}

// grupoMenu da el encabezado con el que el índice agrupa las secciones, igual
// que el menú de texto (PARA TODOS / ADMINISTRADORES / SOLO DUEÑO).
func grupoMenu(a Acceso) string {
	switch a {
	case AccesoDueno:
		return "SOLO DUEÑO"
	case AccesoModerador, AccesoAdministrador:
		return "ADMINISTRADORES"
	}
	return "PARA TODOS"
}

//go:embed assets/menu_rich.html
var menuRichFS embed.FS

var plantillaAyudaRich = htmltemplate.Must(htmltemplate.ParseFS(menuRichFS, "assets/menu_rich.html"))

func (b *Bot) htmlMenuRich(c *Context) (string, int, int, error) {
	visibles := b.visibles(c)
	data := menuRichData{TotalSecciones: len(visibles)}
	total := len(visibles)
	ultimoGrupo := ""
	for i, s := range visibles {
		sec := menuRichSeccion{
			Indice:  i + 1,
			Num:     fmt.Sprintf("%02d", i+1),
			Clase:   claseAccesoMenu(s.Acceso),
			ID:      idPestanaMenu(i),
			PrevID:  idPestanaMenu((i + total - 1) % total),
			NextID:  idPestanaMenu((i + 1) % total),
			Primera: i == 0,
			Emoji:   s.Emoji, Titulo: s.Titulo, Resumen: s.Resumen,
		}
		if g := grupoMenu(s.Acceso); g != ultimoGrupo {
			sec.Grupo, ultimoGrupo = g, g
		}
		if len(s.Claves) > 0 {
			sec.Clave = s.Claves[0]
		}
		for _, cmd := range comandosOrdenados(s.Comandos) {
			uso := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(cmd.UsoTexto()), cmd.Nombre))
			sec.Comandos = append(sec.Comandos, menuRichComando{Nombre: cmd.Nombre, UsoTexto: uso, Descripcion: strings.TrimSpace(cmd.Descripcion), Alias: strings.Join(cmd.Alias, " "), Clase: claseAccesoMenu(cmd.Acceso), Grupo: cmd.SoloGrupo})
			data.TotalComandos++
		}
		data.Secciones = append(data.Secciones, sec)
	}
	var out bytes.Buffer
	if err := plantillaAyudaRich.Execute(&out, data); err != nil {
		return "", 0, 0, err
	}
	return out.String(), data.TotalSecciones, data.TotalComandos, nil
}

// enviarMenuRich manda el menú con el mismo formato que los juegos rich
// (payloadJuegoHoja): el mensaje solo muestra un texto y el html vive en
// embedded_screens -> FOAIDNixelButtonSheets, que WhatsApp abre como hoja a
// pantalla completa. Devuelve el error para que enviarMenuInteractivo caiga
// al menú de texto si el envío falla.
var enviarMenuRich = func(b *Bot, c *Context) error {
	if b.Wa == nil {
		return c.DecirTema("⚠️ WhatsApp no está conectado.", "error")
	}
	fragment, _, _, err := b.htmlMenuRich(c)
	if err != nil {
		return err
	}
	id, err := idRespuestaRich()
	if err != nil {
		return err
	}
	payload, err := payloadJuegoHoja(id, nombreMenuRich, tituloMenuRich, fragment)
	if err != nil {
		return err
	}
	return b.enviarRichPayloadErr(c, nombreMenuRich, tituloMenuRich, payload)
}
