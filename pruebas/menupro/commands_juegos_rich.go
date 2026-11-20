package bot

import (
	"crypto/rand"
	"embed"
	"encoding/hex"
	"encoding/json"
	"regexp"
	"strings"

	"go.mau.fi/whatsmeow/proto/waAICommon"
	"go.mau.fi/whatsmeow/proto/waAICommonDeprecated"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"google.golang.org/protobuf/proto"
)

//go:embed assets/snake.html assets/flappy.html assets/bomberman.html assets/torres.html assets/tetris.html assets/mario.html
//go:embed assets/ajedrez.html assets/astajump.html assets/colorrush.html assets/dino.html assets/gato.html assets/kartrush.html
//go:embed assets/memorama.html assets/minigolf.html assets/neondodge.html assets/nave.html assets/pou.html assets/vibora.html
//go:embed assets/salvapantallas.html
var juegosRichFS embed.FS

// registrarJuegosRich registra los juegos que se juegan dentro del mensaje.
// Todos salen en hoja a pantalla casi completa (enviarJuegoRichHoja) y van en la
// categoría "juegos_rich" del menú (JUEGOS INTERACTIVOS). Para agregar otro:
// poner su html en assets/, sumarlo al go:embed de arriba y registrar un
// comando aquí con Seccion: "juegos_rich". (.tetris se registra aparte, en commands_tetris.go.)
func (b *Bot) registrarJuegosRich() {
	b.Registro.Add(&Comando{
		Nombre: ".snake", Alias: []string{"serpiente", "culebrita"}, Seccion: "juegos_rich", Acceso: AccesoPublico,
		Uso:         ".snake",
		Descripcion: "Abre el juego de la serpiente en WhatsApp.",
		Handler: func(c *Context) error {
			return b.enviarJuegoRichHoja(c, "assets/snake.html", "🐍 Snake", "🐍 SNAKE")
		},
	})
	b.Registro.Add(&Comando{
		Nombre: ".flappy", Alias: []string{"flappybird", "flappy-bird"}, Seccion: "juegos_rich", Acceso: AccesoPublico,
		Uso:         ".flappy",
		Descripcion: "Abre Flappy Bird en WhatsApp.",
		Handler: func(c *Context) error {
			return b.enviarJuegoRichHoja(c, "assets/flappy.html", "🐤 Flappy Bird", "🐤 FLAPPY BIRD")
		},
	})
	b.Registro.Add(&Comando{
		Nombre: ".torres", Alias: []string{"td", "defensa", "towerdefense", "tower"}, Seccion: "juegos_rich", Acceso: AccesoPublico,
		Uso:         ".torres",
		Descripcion: "Abre un juego de defensa de torres en WhatsApp.",
		Handler: func(c *Context) error {
			return b.enviarJuegoRichHoja(c, "assets/torres.html", "🏰 Torres Alien", "🏰 TORRES ALIEN")
		},
	})
	b.Registro.Add(&Comando{
		Nombre: ".bomberman", Alias: []string{"bomber", "bm", "bomba"}, Seccion: "juegos_rich", Acceso: AccesoPublico,
		Uso:         ".bomberman",
		Descripcion: "Abre Bomberman en WhatsApp.",
		Handler: func(c *Context) error {
			return b.enviarJuegoRichHoja(c, "assets/bomberman.html", "💣 Bomberman", "💣 BOMBERMAN")
		},
	})
	b.Registro.Add(&Comando{
		Nombre: ".mario", Alias: []string{"supermario", "smb", "nes"}, Seccion: "juegos_rich", Acceso: AccesoPublico,
		Uso:         ".mario",
		Descripcion: "Abre Super Mario de NES en WhatsApp.",
		Handler: func(c *Context) error {
			return b.enviarJuegoRichHoja(c, "assets/mario.html", "🍄 Mario", "🍄 MARIO")
		},
	})
	for _, j := range juegosRichExtra {
		j := j
		b.Registro.Add(&Comando{
			Nombre: j.Nombre, Alias: j.Alias, Seccion: "juegos_rich", Acceso: AccesoPublico,
			Uso:         j.Nombre,
			Descripcion: j.Descripcion,
			Handler: func(c *Context) error {
				return b.enviarJuegoRichHoja(c, "assets/"+j.Archivo+".html", j.Titulo, strings.ToUpper(j.Titulo))
			},
		})
	}
}

// juegoRichExtra describe un juego rich que solo se diferencia por su html y su
// texto: se registran todos en el bucle de registrarJuegosRich.
type juegoRichExtra struct {
	Nombre      string
	Alias       []string
	Archivo     string // assets/<archivo>.html
	Titulo      string // emoji + nombre que se ve en el mensaje
	Descripcion string
}

var juegosRichExtra = []juegoRichExtra{
	{".ajedrez", []string{"chess", "xadrez"}, "ajedrez", "♟️ Ajedrez", "Juega al ajedrez contra el bot en cuatro niveles de dificultad."},
	{".astajump", []string{"asta-jump", "jump", "astajuego", "platformer"}, "astajump", "⚔️ Asta Jump", "Salta entre plataformas en Asta Jump."},
	{".colorrush", []string{"colores", "reflejos"}, "colorrush", "🎨 Color Rush", "Pon a prueba tus reflejos con colores a contrarreloj."},
	{".dino", []string{"dinorunner"}, "dino", "🦖 Dino Runner", "Esquiva obstáculos en Dino Runner."},
	{".gato", []string{"tictactoe", "tateti"}, "gato", "⭕ Gato", "Juega al tres en raya contra el bot."},
	{".kartrush", []string{"kart", "carreras"}, "kartrush", "🏎️ Kart Rush", "Compite en carreras de karts con dificultad y vueltas ajustables."},
	{".memorama", []string{"memory", "memoria"}, "memorama", "🃏 Memorama", "Encuentra parejas de cartas contra el bot."},
	{".minigolf", []string{"golf", "golfito", "minigolfgame"}, "minigolf", "⛳ Mini Golf", "Juega un circuito de minigolf de 18 hoyos."},
	{".neondodge", []string{"neon", "dodge", "space"}, "neondodge", "🚀 Neon Dodge", "Esquiva obstáculos con tu nave espacial."},
	{".arkanoid", []string{"nave", "breakout", "ladrillos"}, "nave", "🕹️ Arkanoid", "Rompe ladrillos con una pelota y recoge mejoras."},
	{".pou", []string{"penales", "poupenales", "pou-penales"}, "pou", "⚽ Pou Penales", "Lanza penaltis eligiendo la zona de tiro."},
	{".vibora", []string{"snakefruits", "frutas", "snakegame"}, "vibora", "🐍 Snake Fruits", "Guía a la serpiente para recoger frutas."},
	{".salvapantallas", []string{"saver", "screensaver", "logo"}, "salvapantallas", "🌀 Salvapantallas", "Abre el salvapantallas interactivo con el logo del bot."},
}

// enviarJuegoRich es el formato anterior: el html va como fragmento en
// `sections` y se dibuja dentro del propio mensaje, con alto fijo. Ya no lo usa
// ningún comando; queda como respaldo por si algún juego se ve mal en la hoja.
func (b *Bot) enviarJuegoRich(c *Context, ruta, nombre, titulo string) error {
	if b.Wa == nil {
		return c.DecirTema("⚠️ WhatsApp no está conectado.", "error")
	}
	html, err := juegosRichFS.ReadFile(ruta)
	if err != nil {
		return err
	}
	fragment := fragmentoTetris(string(html))
	id, err := idRespuestaRich()
	if err != nil {
		return err
	}
	payload, err := json.Marshal(map[string]any{"response_id": id, "sections": []any{map[string]any{"view_model": map[string]any{"__typename": "GenAISingleLayoutViewModel", "primitive": map[string]any{"__typename": "GenAIaeacdsnwHtmlPrimitive", "payload": fragment, "trusted_sources": []string{}}}}}})
	if err != nil {
		return err
	}
	return b.enviarRichPayload(c, nombre, titulo, payload)
}

// enviarJuegoRichHoja manda el html con la estructura que usa el menú de Alya:
// el mensaje solo muestra un texto ("Abrir menú interactivo") y el html vive en
// embedded_screens -> FOAIDNixelButtonSheets, que WhatsApp abre como hoja.
// Es el formato que da la pantalla completa (comprobado con .mario). Si un
// juego se ve mal en la hoja, cambiar su handler a enviarJuegoRich.
func (b *Bot) enviarJuegoRichHoja(c *Context, ruta, nombre, titulo string) error {
	if b.Wa == nil {
		return c.DecirTema("⚠️ WhatsApp no está conectado.", "error")
	}
	html, err := juegosRichFS.ReadFile(ruta)
	if err != nil {
		return err
	}
	id, err := idRespuestaRich()
	if err != nil {
		return err
	}
	payload, err := payloadJuegoHoja(id, nombre, titulo, string(html))
	if err != nil {
		return err
	}
	return b.enviarRichPayload(c, nombre, titulo, payload)
}

var bodyTransparente = regexp.MustCompile(`(?is)\bbody\s*\{[^}]*background:\s*(transparent|0\s+0)`)

// payloadJuegoHoja arma el JSON de UnifiedResponse en formato hoja (ver
// enviarJuegoRichHoja). El html se manda sin <body>/<html>, con viewport.
func payloadJuegoHoja(id, nombre, titulo, html string) ([]byte, error) {
	cuerpo := html
	if found := tetrisBody.FindStringSubmatch(html); len(found) == 2 {
		cuerpo = strings.Join(tetrisStyles.FindAllString(html, -1), "\n") + "\n" + tetrisStyles.ReplaceAllString(found[1], "")
	}
	if !strings.Contains(strings.ToLower(cuerpo), "name=\"viewport\"") {
		cuerpo = "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no\">\n" + cuerpo
	}
	vista := func(primitivo map[string]any) map[string]any {
		return map[string]any{"__typename": "GenAIUnifiedResponseSection", "view_model": map[string]any{"__typename": "GenAISingleLayoutViewModel", "primitive": primitivo}}
	}
	// Los juegos con body transparente necesitan un fondo en <html> para no
	// depender del tema de la hoja. Va al final y solo cuando hace falta: el
	// payload debe seguir empezando por el viewport, igual que el de Alya, y el
	// de Mario (que pinta su propio fondo) queda sin tocar.
	if bodyTransparente.MatchString(cuerpo) {
		cuerpo += "\n<style>html{background:#0b0f1a}</style>"
	}
	return json.Marshal(map[string]any{
		"embedded_screens": []any{map[string]any{
			"title": nombre,
			"content": []any{map[string]any{
				"__typename": "FOAIDNixelButtonSheets",
				"tabs": []any{map[string]any{
					"id":         "tab_0",
					"tab_header": nombre,
					"sections": []any{vista(map[string]any{
						"__typename":      "GenAIaeacdsnwHtmlPrimitive",
						"payload":         cuerpo,
						"trusted_sources": []string{"example.com"},
						"url":             "https://whatsapp.com",
					})},
				}},
			}},
		}},
		"response_id": id,
		"sections": []any{vista(map[string]any{
			"__typename":     "GenAIBotProgressStatusPrimitive",
			"is_in_progress": true,
			"title":          titulo,
		})},
	})
}

// idRespuestaRich genera un response_id con forma de UUID v4.
func idRespuestaRich() (string, error) {
	idBytes := make([]byte, 16)
	if _, err := rand.Read(idBytes); err != nil {
		return "", err
	}
	return hex.EncodeToString(idBytes[:4]) + "-" + hex.EncodeToString(idBytes[4:6]) + "-4" + hex.EncodeToString(idBytes[6:8])[1:] + "-a" + hex.EncodeToString(idBytes[8:10])[1:] + "-" + hex.EncodeToString(idBytes[10:]), nil
}

// enviarRichPayload envuelve el JSON de UnifiedResponse en el mensaje rich
// (richResponseMessage dentro de botForwardedMessage, origen META_AI) y lo envía.
func (b *Bot) enviarRichPayload(c *Context, nombre, titulo string, payload []byte) error {
	if err := b.enviarRichPayloadErr(c, nombre, titulo, payload); err != nil {
		return c.DecirTema("⚠️ No pude enviar el juego: "+err.Error(), "error")
	}
	return nil
}

// enviarRichPayloadErr es el envío en sí: devuelve el error en lugar de
// avisar al chat, para que quien llama (p. ej. el menú) elija su alternativa.
func (b *Bot) enviarRichPayloadErr(c *Context, nombre, titulo string, payload []byte) error {
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return err
	}
	standard := waAICommonDeprecated.AIRichResponseMessageType_AI_RICH_RESPONSE_TYPE_STANDARD
	textType := waAICommonDeprecated.AIRichResponseSubMessageType_AI_RICH_RESPONSE_TEXT
	isForwarded := true
	forwardScore := uint32(1)
	origin := waE2E.ContextInfo_META_AI
	msg := &waE2E.Message{
		MessageContextInfo: &waE2E.MessageContextInfo{DeviceListMetadata: &waE2E.DeviceListMetadata{}, DeviceListMetadataVersion: proto.Int32(2), MessageSecret: secret, BotMetadata: &waAICommon.BotMetadata{MessageDisclaimerText: proto.String(nombre)}},
		BotForwardedMessage: &waE2E.FutureProofMessage{Message: &waE2E.Message{RichResponseMessage: &waE2E.AIRichResponseMessage{
			MessageType:     &standard,
			Submessages:     []*waAICommonDeprecated.AIRichResponseSubMessage{{MessageType: &textType, MessageText: proto.String(titulo)}},
			UnifiedResponse: &waAICommon.AIRichResponseUnifiedResponse{Data: payload},
			ContextInfo:     &waE2E.ContextInfo{ForwardingScore: &forwardScore, IsForwarded: &isForwarded, ForwardOrigin: &origin, ForwardedAiBotMessageInfo: &waAICommon.ForwardedAIBotMessageInfo{BotJID: proto.String("0@bot")}},
		}}},
	}
	b.Log.Info("enviando mensaje rich", "nombre", nombre, "bytes", len(payload), "chat", c.Chat.String())
	enviado, err := b.Wa.EnviarMensaje(c.Ctx, c.Chat, msg, "")
	if err != nil {
		b.Log.Warn("no se pudo enviar el mensaje rich", "nombre", nombre, "error", err)
		return err
	}
	b.Log.Info("mensaje rich enviado", "nombre", nombre, "id", string(enviado.ID))
	b.recordarEnvio(c.Chat, enviado.ID)
	return nil
}
