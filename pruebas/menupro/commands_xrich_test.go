package bot

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"go.mau.fi/whatsmeow/proto/waAICommon"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"google.golang.org/protobuf/encoding/protowire"
	"google.golang.org/protobuf/proto"
)

// richDePrueba arma un mensaje igual al que envía .tetris: una respuesta rich
// con HTML dentro de un botForwardedMessage.
func richDePrueba(html string) *waE2E.Message {
	payload, _ := json.Marshal(map[string]any{
		"response_id": "abc",
		"sections": []any{map[string]any{"view_model": map[string]any{
			"primitive": map[string]any{
				"__typename":      "GenAIaeacdsnwHtmlPrimitive",
				"payload":         html,
				"trusted_sources": []string{},
			},
		}}},
	})
	return &waE2E.Message{
		BotForwardedMessage: &waE2E.FutureProofMessage{Message: &waE2E.Message{
			RichResponseMessage: &waE2E.AIRichResponseMessage{
				UnifiedResponse: &waAICommon.AIRichResponseUnifiedResponse{Data: payload},
			},
		}},
	}
}

func TestXRichDetectaMensajesRich(t *testing.T) {
	if !esMensajeRich(richDePrueba("<div>hola</div>")) {
		t.Fatal("un botForwardedMessage con rich debe detectarse")
	}
	directo := &waE2E.Message{RichResponseMessage: &waE2E.AIRichResponseMessage{}}
	if !esMensajeRich(directo) {
		t.Fatal("un richResponseMessage directo debe detectarse")
	}
	envuelto := &waE2E.Message{EphemeralMessage: &waE2E.FutureProofMessage{Message: richDePrueba("<b>x</b>")}}
	if len(richEnMensaje(envuelto)) != 1 {
		t.Fatal("el rich dentro de un mensaje efímero debe encontrarse")
	}
	if esMensajeRich(&waE2E.Message{Conversation: proto.String("hola")}) || esMensajeRich(nil) {
		t.Fatal("un texto normal o nil no es rich")
	}
}

func TestXRichListaCamposDesconocidos(t *testing.T) {
	msg := &waE2E.Message{Conversation: proto.String("hola")}
	var raw []byte
	raw = protowire.AppendTag(raw, 4999, protowire.VarintType)
	raw = protowire.AppendVarint(raw, 7)
	raw = protowire.AppendTag(raw, 5000, protowire.BytesType)
	raw = protowire.AppendString(raw, "fullscreen")
	msg.ProtoReflect().SetUnknown(raw)

	var out []string
	camposDesconocidos(msg.ProtoReflect(), "message", &out, 0)
	junto := strings.Join(out, "\n")
	for _, esperado := range []string{"campo 4999", "= 7", "campo 5000", "fullscreen"} {
		if !strings.Contains(junto, esperado) {
			t.Errorf("falta %q en los campos desconocidos:\n%s", esperado, junto)
		}
	}
}

func TestXRichDescribeWireAnidado(t *testing.T) {
	var interno []byte
	interno = protowire.AppendTag(interno, 3, protowire.VarintType)
	interno = protowire.AppendVarint(interno, 1)
	var externo []byte
	externo = protowire.AppendTag(externo, 9, protowire.BytesType)
	externo = protowire.AppendBytes(externo, interno)

	junto := strings.Join(describirWire("r", externo, 0), "\n")
	if !strings.Contains(junto, "mensaje anidado") || !strings.Contains(junto, "r.9: campo 3 (varint) = 1") {
		t.Fatalf("no se describió el mensaje anidado:\n%s", junto)
	}
}

func TestXRichGuardaReporteYHTML(t *testing.T) {
	b := &Bot{}
	b.Tenant.DataDir = t.TempDir()
	html := "<style>body{margin:0}</style><div id=\"juego\">" + strings.Repeat("tetris ", 60) + "</div>"
	msg := richDePrueba(html)

	arch, err := b.xrichGuardar(msg, nil, map[string]any{"modo": "prueba", "etiqueta": "chat/raro:1"})
	if err != nil {
		t.Fatal(err)
	}
	if !arch.Rich {
		t.Error("la captura debe marcar el mensaje como rich")
	}
	if len(arch.HTML) != 1 {
		t.Fatalf("se esperaba 1 archivo html, hay %d", len(arch.HTML))
	}
	if filepath.Dir(arch.JSON) != filepath.Join(b.Tenant.DataDir, "xrich") {
		t.Errorf("carpeta inesperada: %s", arch.JSON)
	}
	guardado, err := os.ReadFile(arch.HTML[0])
	if err != nil || string(guardado) != html {
		t.Fatalf("el html guardado no coincide (err=%v)", err)
	}

	datos, err := os.ReadFile(arch.JSON)
	if err != nil {
		t.Fatal(err)
	}
	var reporte map[string]any
	if err := json.Unmarshal(datos, &reporte); err != nil {
		t.Fatalf("el reporte no es JSON válido: %v", err)
	}
	if reporte["es_rich"] != true {
		t.Error("es_rich debe ser true")
	}
	if strings.Contains(string(datos), "tetris tetris tetris") {
		t.Error("el html no debe repetirse dentro del JSON")
	}
	// Los bytes exactos deben poder reconstruir el mensaje original.
	wire, err := base64.StdEncoding.DecodeString(reporte["wire_base64"].(string))
	if err != nil {
		t.Fatal(err)
	}
	var vuelta waE2E.Message
	if err := proto.Unmarshal(wire, &vuelta); err != nil {
		t.Fatal(err)
	}
	if !proto.Equal(&vuelta, msg) {
		t.Error("wire_base64 no reconstruye el mensaje original")
	}
	// Guardar no debe modificar el mensaje recibido.
	if len(msg.GetBotForwardedMessage().GetMessage().GetRichResponseMessage().GetUnifiedResponse().GetData()) == 0 {
		t.Error("xrichGuardar vació el UnifiedResponse.Data del mensaje original")
	}
}

func TestXRichSeVeEnAyudaYMenuComoInterruptorGlobal(t *testing.T) {
	b := botConRegistroPrueba()
	cmd := b.Registro.Buscar("xrich")
	if cmd == nil || cmd.Oculto || cmd.Acceso != AccesoDueno || cmd.SoloGrupo {
		t.Fatalf(".xrich debe estar visible, ser global y solo del dueño: %+v", cmd)
	}
	c := &Context{Bot: b, EsDueno: true}
	for nombre, texto := range map[string]string{
		"dueno": b.textoSeccion(c, b.Registro.porID["dueno"]), "catalogo": b.textoCatalogo(c),
	} {
		if !strings.Contains(texto, ".xrich on|off|estado") {
			t.Errorf("%s no documenta el interruptor .xrich:\n%s", nombre, texto)
		}
	}
	if !b.comandoPermitidoAyuda(c, cmd) {
		t.Error(".help .xrich debe mostrar la ficha")
	}
	fragment, _, _, err := b.htmlMenuRich(c)
	if err != nil {
		t.Errorf("htmlMenuRich: %v", err)
	} else {
		for _, esperado := range []string{"<b>.xrich</b>", ".help .xrich"} {
			if !strings.Contains(fragment, esperado) {
				t.Errorf("el menú rich no documenta el interruptor .xrich (%q)", esperado)
			}
		}
	}
}
