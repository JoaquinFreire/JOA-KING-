package bot

// Utilidades de decodificación de mensajes Rich. El interruptor público .xrich
// vive en commands_richhtml.go; este archivo contiene el decodificador que usa
// tanto la captura automática como las pruebas, sin responder al mensaje.

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types/events"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/encoding/protowire"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/reflect/protoreflect"
)

// xrichArchivos son las rutas de una captura ya escrita.
type xrichArchivos struct {
	JSON       string
	HTML       []string
	Duplicados int // HTML idénticos ya almacenados y omitidos.
	// Desconocidos son los campos que el esquema de whatsmeow no reconoce.
	Desconocidos []string
	Rich         bool
}

// xrichAuto se llama al inicio de Procesar cuando la captura está activa.
func (b *Bot) xrichAuto(evt *events.Message) {
	defer func() {
		if r := recover(); r != nil && b != nil && b.Log != nil {
			b.Log.Error("pánico en captura Rich", "panic", r)
		}
	}()
	if b == nil || evt == nil || b.xrich == nil || evt.Info.IsFromMe {
		return
	}
	// El estado es global y todos los subbots comparten la carpeta. Por eso
	// también se descartan mensajes de cualquier otra sesión IDKBOT: para el
	// cliente que no lo envió, el mensaje de un subbot hermano parece externo.
	autor := evt.Info.Sender
	if autor.IsEmpty() {
		autor = evt.Info.Chat
	}
	if (b.Wa != nil && b.Wa.EsPropio(autor)) || (b.Manager != nil && b.Manager.EsCuentaPropia(autor)) {
		return
	}

	// La extracción automática solo guarda Rich recibidos de otras personas.
	// whatsmeow puede exponer el contenido útil en RawMessage o en Message,
	// dependiendo del envoltorio y de cómo llegó el evento. Examinar solo uno
	// deja fuera precisamente algunos Rich recibidos directamente.
	htmls := htmlsRichEnMensajes(evt.RawMessage, evt.Message)
	if len(htmls) == 0 {
		return
	}

	// La clave global evita guardar dos veces el mismo mensaje entrante cuando
	// lo reciben varias instancias/subbots que comparten DataRoot.
	clave := claveEventoRich(evt, evt.RawMessage, evt.Message)
	if !b.xrich.iniciarCaptura(clave) {
		return
	}
	guardado := false
	defer func() { b.xrich.terminarCaptura(clave, guardado) }()

	arch, err := b.xrichGuardarHTMLExtraidos(htmls, etiquetaEventoRich(clave))
	if err != nil {
		if b.Log != nil {
			b.Log.Warn("xrich: no se pudo guardar HTML", "chat", evt.Info.Chat.String(), "id", evt.Info.ID, "error", err)
		}
		return
	}
	// Aunque todos los HTML fueran duplicados, la captura se procesó bien y
	// no hay que reintentar el mismo evento continuamente.
	guardado = true
	if len(arch.HTML) == 0 {
		return
	}
	b.xrich.registrar(arch)
	if b.Log != nil {
		b.Log.Info("xrich: HTML rich guardado", "archivos", len(arch.HTML), "carpeta", b.dirRichHTML())
	}
}

// claveEventoRich es global: no incluye el tenant, porque todos los subbots
// comparten el mismo estado y reciben el mismo ID de WhatsApp.
func etiquetaEventoRich(clave string) string {
	hash := sha256.Sum256([]byte(clave))
	return "evento-" + hex.EncodeToString(hash[:6])
}

func claveEventoRich(evt *events.Message, mensajes ...*waE2E.Message) string {
	if evt != nil && evt.Info.ID != "" {
		return evt.Info.Chat.ToNonAD().String() + "|" + string(evt.Info.ID)
	}
	h := sha256.New()
	for _, mensaje := range mensajes {
		if mensaje == nil {
			continue
		}
		wire, err := proto.MarshalOptions{Deterministic: true}.Marshal(mensaje)
		if err == nil {
			_, _ = h.Write(wire)
		}
	}
	return "sin-id|" + hex.EncodeToString(h.Sum(nil))
}

// xrichGuardar escribe el reporte y los HTML de un mensaje. desenvuelto puede
// ser nil (o igual a raw) si no hay una versión distinta.
func (b *Bot) xrichGuardar(raw, desenvuelto *waE2E.Message, origen map[string]any) (xrichArchivos, error) {
	var arch xrichArchivos
	if raw == nil {
		return arch, fmt.Errorf("mensaje vacío")
	}
	if b == nil || strings.TrimSpace(b.Tenant.DataDir) == "" {
		return arch, fmt.Errorf("directorio de datos del inquilino no configurado")
	}
	dir := filepath.Join(b.Tenant.DataDir, "xrich")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return arch, err
	}

	ahora := time.Now()
	origen = origenSeguro(origen)
	base := ahora.Format("20060102-150405.000") + "-" + nombreArchivoSeguro(origenTexto(origen))
	var htmls []string

	ricos := richEnMensaje(raw)
	resumenRich := make([]any, 0, len(ricos))
	for i, r := range ricos {
		entrada := map[string]any{"indice": i, "message_type": r.GetMessageType().String()}
		subs := make([]any, 0, len(r.GetSubmessages()))
		for _, s := range r.GetSubmessages() {
			subs = append(subs, rawProto(s))
		}
		entrada["submensajes"] = subs
		if ci := r.GetContextInfo(); ci != nil {
			entrada["context_info"] = rawProto(ci)
		}
		if u := r.GetUnifiedResponse(); u != nil {
			entrada["unified_response"] = decodificarUnificado(u.GetData(), &htmls)
		}
		if o := r.GetOriginalRecipientMetadata(); o != nil {
			entrada["original_recipient_metadata"] = decodificarUnificado(o.GetData(), &htmls)
		}
		resumenRich = append(resumenRich, entrada)
	}

	var desconocidos []string
	camposDesconocidos(raw.ProtoReflect(), "message", &desconocidos, 0)
	if desenvuelto != nil && desenvuelto != raw && !proto.Equal(raw, desenvuelto) {
		camposDesconocidos(desenvuelto.ProtoReflect(), "message_desenvuelto", &desconocidos, 0)
	}

	wire, err := proto.MarshalOptions{Deterministic: true}.Marshal(raw)
	if err != nil {
		return arch, err
	}

	reporte := map[string]any{
		"capturado":           ahora.Format(time.RFC3339Nano),
		"origen":              origen,
		"es_rich":             esMensajeRich(raw) || esMensajeRich(desenvuelto),
		"rich":                resumenRich,
		"campos_desconocidos": desconocidos,
		"proto_json":          rawProto(sinDatosUnificados(raw)),
		"wire_base64":         base64.StdEncoding.EncodeToString(wire),
		"nota": "proto_json omite UnifiedResponse.Data (está decodificado en rich[].unified_response); " +
			"wire_base64 son los bytes exactos del mensaje, con los campos que el esquema no conoce.",
	}
	if desenvuelto != nil && desenvuelto != raw && !proto.Equal(raw, desenvuelto) {
		reporte["proto_json_desenvuelto"] = rawProto(sinDatosUnificados(desenvuelto))
	}
	salida, err := json.MarshalIndent(reporte, "", "  ")
	if err != nil {
		return arch, err
	}

	arch.JSON = filepath.Join(dir, base+".json")
	if err := os.WriteFile(arch.JSON, salida, 0o600); err != nil {
		return arch, err
	}
	for i, h := range htmls {
		ruta := filepath.Join(dir, fmt.Sprintf("%s.payload%d.html", base, i+1))
		if err := os.WriteFile(ruta, []byte(h), 0o600); err != nil {
			return arch, err
		}
		arch.HTML = append(arch.HTML, ruta)
	}
	arch.Desconocidos = desconocidos
	arch.Rich = len(ricos) > 0 || esMensajeRich(raw) || esMensajeRich(desenvuelto)
	return arch, nil
}

func origenTexto(origen map[string]any) string {
	if etiqueta, ok := origen["etiqueta"].(string); ok && etiqueta != "" {
		return etiqueta
	}
	return "mensaje"
}

// origenSeguro reemplaza por texto cualquier valor que json no pueda serializar,
// para que un campo raro del origen nunca impida guardar la captura.
func origenSeguro(origen map[string]any) map[string]any {
	for k, v := range origen {
		if _, err := json.Marshal(v); err != nil {
			origen[k] = fmt.Sprintf("%+v", v)
		}
	}
	return origen
}

func nombreArchivoSeguro(s string) string {
	var sb strings.Builder
	for _, r := range s {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', r == '-', r == '_':
			sb.WriteRune(r)
		default:
			sb.WriteByte('_')
		}
		if sb.Len() >= 40 {
			break
		}
	}
	if sb.Len() == 0 {
		return "mensaje"
	}
	return sb.String()
}

// mensajesEnvueltos devuelve los mensajes anidados dentro de los envoltorios
// más comunes (reenviado de bot, efímero, ver una vez, editado...).
func mensajesEnvueltos(m *waE2E.Message) []*waE2E.Message {
	if m == nil {
		return nil
	}
	var out []*waE2E.Message
	for _, f := range []*waE2E.FutureProofMessage{
		m.GetBotForwardedMessage(), m.GetBotInvokeMessage(), m.GetEphemeralMessage(),
		m.GetViewOnceMessage(), m.GetViewOnceMessageV2(), m.GetViewOnceMessageV2Extension(),
		m.GetDocumentWithCaptionMessage(), m.GetEditedMessage(), m.GetGroupMentionedMessage(),
		m.GetAssociatedChildMessage(),
	} {
		if f != nil && f.GetMessage() != nil {
			out = append(out, f.GetMessage())
		}
	}
	if d := m.GetDeviceSentMessage(); d != nil && d.GetMessage() != nil {
		out = append(out, d.GetMessage())
	}
	return out
}

func recorrerMensaje(m *waE2E.Message, f func(*waE2E.Message)) {
	recorrerMensajeProf(m, f, 0)
}

func recorrerMensajeProf(m *waE2E.Message, f func(*waE2E.Message), prof int) {
	if m == nil || prof > 8 {
		return
	}
	f(m)
	for _, hijo := range mensajesEnvueltos(m) {
		recorrerMensajeProf(hijo, f, prof+1)
	}
}

// richEnMensaje devuelve todos los AIRichResponseMessage, a cualquier nivel.
func richEnMensaje(m *waE2E.Message) []*waE2E.AIRichResponseMessage {
	var out []*waE2E.AIRichResponseMessage
	recorrerMensaje(m, func(x *waE2E.Message) {
		if r := x.GetRichResponseMessage(); r != nil {
			out = append(out, r)
		}
	})
	return out
}

// esMensajeRich indica si el mensaje (o algo dentro) es una respuesta rich o
// trae metadatos de bot.
func esMensajeRich(m *waE2E.Message) bool {
	encontrado := false
	recorrerMensaje(m, func(x *waE2E.Message) {
		if x.GetRichResponseMessage() != nil || x.GetBotForwardedMessage() != nil ||
			x.GetBotInvokeMessage() != nil || x.GetMessageContextInfo().GetBotMetadata() != nil {
			encontrado = true
		}
	})
	return encontrado
}

// sinDatosUnificados devuelve una copia sin los bytes de UnifiedResponse.Data
// (en el reporte van decodificados aparte). No toca el mensaje original.
func sinDatosUnificados(m *waE2E.Message) *waE2E.Message {
	if m == nil {
		return nil
	}
	copia := proto.Clone(m).(*waE2E.Message)
	recorrerMensaje(copia, func(x *waE2E.Message) {
		if r := x.GetRichResponseMessage(); r != nil {
			if r.UnifiedResponse != nil {
				r.UnifiedResponse.Data = nil
			}
			if r.OriginalRecipientMetadata != nil {
				r.OriginalRecipientMetadata.Data = nil
			}
		}
	})
	return copia
}

// rawProto serializa un mensaje protobuf a JSON listo para incrustar.
func rawProto(m proto.Message) any {
	if m == nil {
		return nil
	}
	b, err := protojson.MarshalOptions{}.Marshal(m)
	if err != nil {
		return "error al serializar: " + err.Error()
	}
	return json.RawMessage(b)
}

// htmlsRichEnMensajes reutiliza el mismo decodificador del comando .xrich,
// pero lo aplica directamente a mensajes del evento (sin citar ni responder).
// Las dos representaciones pueden ser distintas; se inspeccionan ambas y se
// eliminan bloques idénticos para no guardar dos veces el mismo HTML.
func htmlsRichEnMensajes(mensajes ...*waE2E.Message) []string {
	var htmls []string
	for _, mensaje := range mensajes {
		for _, rico := range richEnMensaje(mensaje) {
			if unificado := rico.GetUnifiedResponse(); unificado != nil {
				_ = decodificarUnificado(unificado.GetData(), &htmls)
			}
			if original := rico.GetOriginalRecipientMetadata(); original != nil {
				_ = decodificarUnificado(original.GetData(), &htmls)
			}
		}
	}
	return htmls
}

// decodificarUnificado interpreta los bytes de una respuesta unificada. Si es
// JSON lo devuelve estructurado y saca cada bloque de HTML a htmls, dejando una
// referencia en su lugar; si no, devuelve los bytes en base64.
func decodificarUnificado(data []byte, htmls *[]string) any {
	if len(data) == 0 {
		return nil
	}
	var v any
	dec := json.NewDecoder(strings.NewReader(string(data)))
	dec.UseNumber()
	if err := dec.Decode(&v); err != nil {
		contenido := string(data)
		if esContenidoHTML(contenido) {
			agregarHTMLUnico(htmls, contenido)
			return fmt.Sprintf("(HTML de %d bytes, guardado en archivo)", len(contenido))
		}
		return map[string]any{"no_es_json": err.Error(), "base64": base64.StdEncoding.EncodeToString(data)}
	}
	return extraerHTML(v, htmls)
}

func extraerHTML(v any, htmls *[]string) any {
	switch x := v.(type) {
	case map[string]any:
		for k, hijo := range x {
			x[k] = extraerHTML(hijo, htmls)
		}
		return x
	case []any:
		for i, hijo := range x {
			x[i] = extraerHTML(hijo, htmls)
		}
		return x
	case string:
		if esContenidoHTML(x) {
			agregarHTMLUnico(htmls, x)
			return fmt.Sprintf("(HTML #%d de %d bytes, guardado en el archivo .payload%d.html)", len(*htmls), len(x), len(*htmls))
		}
	}
	return v
}

func esContenidoHTML(s string) bool {
	x := strings.ToLower(strings.TrimSpace(s))
	if len(x) < 8 || !strings.Contains(x, "<") || !strings.Contains(x, ">") {
		return false
	}
	for _, inicio := range []string{
		"<!doctype html", "<html", "<head", "<body", "<div", "<main", "<section",
		"<article", "<style", "<script", "<svg", "<canvas", "<table", "<form",
		"<iframe", "<button", "<meta", "<link", "<title",
	} {
		if strings.HasPrefix(x, inicio) {
			return true
		}
	}
	// Los fragmentos pueden comenzar con cualquier etiqueta; exigir una
	// etiqueta de cierre evita confundir comparaciones u operadores con HTML.
	return strings.Contains(x, "</")
}

func agregarHTMLUnico(htmls *[]string, contenido string) {
	for _, existente := range *htmls {
		if existente == contenido {
			return
		}
	}
	*htmls = append(*htmls, contenido)
}

// camposDesconocidos recorre el mensaje y anota, con su ruta, los campos que el
// esquema compilado no conoce. Ahí es donde aparecería cualquier bandera nueva
// que WhatsApp haya agregado (por ejemplo para abrir en pantalla completa).
func camposDesconocidos(m protoreflect.Message, ruta string, out *[]string, prof int) {
	if !m.IsValid() || prof > 24 {
		return
	}
	if u := m.GetUnknown(); len(u) > 0 {
		*out = append(*out, describirWire(ruta, u, 0)...)
	}
	m.Range(func(fd protoreflect.FieldDescriptor, v protoreflect.Value) bool {
		nombre := string(fd.Name())
		switch {
		case fd.IsMap():
			if fd.MapValue().Message() != nil {
				v.Map().Range(func(k protoreflect.MapKey, mv protoreflect.Value) bool {
					camposDesconocidos(mv.Message(), ruta+"."+nombre+"["+k.String()+"]", out, prof+1)
					return true
				})
			}
		case fd.IsList():
			if fd.Message() != nil {
				l := v.List()
				for i := 0; i < l.Len(); i++ {
					camposDesconocidos(l.Get(i).Message(), fmt.Sprintf("%s.%s[%d]", ruta, nombre, i), out, prof+1)
				}
			}
		case fd.Message() != nil:
			camposDesconocidos(v.Message(), ruta+"."+nombre, out, prof+1)
		}
		return true
	})
}

// describirWire convierte bytes protobuf sin esquema en líneas legibles. Los
// bytes que parecen otro mensaje protobuf se describen de forma anidada.
func describirWire(ruta string, b []byte, prof int) []string {
	var out []string
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 {
			return append(out, ruta+": etiqueta ilegible")
		}
		b = b[n:]
		campo := fmt.Sprintf("%s: campo %d", ruta, num)
		switch typ {
		case protowire.VarintType:
			v, n := protowire.ConsumeVarint(b)
			if n < 0 {
				return append(out, campo+" (varint ilegible)")
			}
			out = append(out, fmt.Sprintf("%s (varint) = %d", campo, v))
			b = b[n:]
		case protowire.Fixed32Type:
			v, n := protowire.ConsumeFixed32(b)
			if n < 0 {
				return append(out, campo+" (fixed32 ilegible)")
			}
			out = append(out, fmt.Sprintf("%s (fixed32) = 0x%08x", campo, v))
			b = b[n:]
		case protowire.Fixed64Type:
			v, n := protowire.ConsumeFixed64(b)
			if n < 0 {
				return append(out, campo+" (fixed64 ilegible)")
			}
			out = append(out, fmt.Sprintf("%s (fixed64) = 0x%016x", campo, v))
			b = b[n:]
		case protowire.BytesType:
			v, n := protowire.ConsumeBytes(b)
			if n < 0 {
				return append(out, campo+" (bytes ilegibles)")
			}
			b = b[n:]
			switch {
			case textoImprimible(v):
				out = append(out, fmt.Sprintf("%s (texto, %d bytes) = %q", campo, len(v), limitarTextoExtraido(string(v), 200)))
			case prof < 4 && pareceWire(v):
				out = append(out, fmt.Sprintf("%s (mensaje anidado, %d bytes)", campo, len(v)))
				out = append(out, describirWire(fmt.Sprintf("%s.%d", ruta, num), v, prof+1)...)
			default:
				corte := v
				if len(corte) > 48 {
					corte = corte[:48]
				}
				out = append(out, fmt.Sprintf("%s (bytes, %d) = %s", campo, len(v), hex.EncodeToString(corte)))
			}
		case protowire.StartGroupType:
			_, n := protowire.ConsumeGroup(num, b)
			if n < 0 {
				return append(out, campo+" (grupo ilegible)")
			}
			out = append(out, campo+" (grupo)")
			b = b[n:]
		default:
			return append(out, campo+": tipo de cable desconocido")
		}
	}
	return out
}

func textoImprimible(b []byte) bool {
	if len(b) == 0 || !utf8.Valid(b) {
		return false
	}
	for _, r := range string(b) {
		if r < 0x20 && r != '\n' && r != '\t' && r != '\r' {
			return false
		}
	}
	return true
}

// pareceWire indica si todos los bytes se leen como campos protobuf válidos con
// números razonables; evita tratar datos binarios cualquiera como mensajes.
func pareceWire(b []byte) bool {
	if len(b) == 0 {
		return false
	}
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 || num < 1 || num > 2000 {
			return false
		}
		b = b[n:]
		m := protowire.ConsumeFieldValue(num, typ, b)
		if m < 0 {
			return false
		}
		b = b[m:]
	}
	return true
}
