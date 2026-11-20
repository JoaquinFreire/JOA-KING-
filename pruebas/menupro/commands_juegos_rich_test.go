package bot

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestPayloadJuegoHojaEstructura(t *testing.T) {
	html, err := juegosRichFS.ReadFile("assets/mario.html")
	if err != nil {
		t.Fatal(err)
	}
	datos, err := payloadJuegoHoja("id-prueba", "🍄 Mario", "🍄 MARIO", string(html))
	if err != nil {
		t.Fatal(err)
	}
	var raiz struct {
		EmbeddedScreens []struct {
			Title   string `json:"title"`
			Content []struct {
				Typename string `json:"__typename"`
				Tabs     []struct {
					ID        string `json:"id"`
					TabHeader string `json:"tab_header"`
					Sections  []struct {
						ViewModel struct {
							Primitive struct {
								Typename string `json:"__typename"`
								Payload  string `json:"payload"`
								URL      string `json:"url"`
							} `json:"primitive"`
						} `json:"view_model"`
					} `json:"sections"`
				} `json:"tabs"`
			} `json:"content"`
		} `json:"embedded_screens"`
		ResponseID string `json:"response_id"`
		Sections   []struct {
			ViewModel struct {
				Primitive struct {
					Typename string `json:"__typename"`
					Title    string `json:"title"`
				} `json:"primitive"`
			} `json:"view_model"`
		} `json:"sections"`
	}
	if err := json.Unmarshal(datos, &raiz); err != nil {
		t.Fatal(err)
	}
	if raiz.ResponseID != "id-prueba" || len(raiz.EmbeddedScreens) != 1 || len(raiz.Sections) != 1 {
		t.Fatalf("estructura inesperada: %s", string(datos[:200]))
	}
	if raiz.Sections[0].ViewModel.Primitive.Typename != "GenAIBotProgressStatusPrimitive" || raiz.Sections[0].ViewModel.Primitive.Title != "🍄 MARIO" {
		t.Fatalf("sección de estado incorrecta: %+v", raiz.Sections[0])
	}
	pantalla := raiz.EmbeddedScreens[0]
	if pantalla.Content[0].Typename != "FOAIDNixelButtonSheets" || pantalla.Content[0].Tabs[0].TabHeader != "🍄 Mario" {
		t.Fatalf("pantalla incorrecta: %+v", pantalla.Content[0].Typename)
	}
	prim := pantalla.Content[0].Tabs[0].Sections[0].ViewModel.Primitive
	if prim.Typename != "GenAIaeacdsnwHtmlPrimitive" || prim.URL != "https://whatsapp.com" {
		t.Fatalf("primitive incorrecto: %+v", prim.Typename)
	}
	for _, quiero := range []string{`name="viewport"`, "<style", "<script", "<canvas"} {
		if !strings.Contains(prim.Payload, quiero) {
			t.Errorf("el html enviado no contiene %q", quiero)
		}
	}
	if strings.Contains(strings.ToLower(prim.Payload), "<body") {
		t.Error("el html enviado no debe llevar <body>")
	}
}

// Todos los juegos rich salen en hoja: su html debe estar embebido y el JSON
// resultante debe ser válido, con script y sin <body>.
func TestJuegosRichTodosEnHoja(t *testing.T) {
	juegos := []string{"snake", "flappy", "bomberman", "torres", "tetris", "mario"}
	for _, extra := range juegosRichExtra {
		juegos = append(juegos, extra.Archivo)
	}
	for _, juego := range juegos {
		html, err := juegosRichFS.ReadFile("assets/" + juego + ".html")
		if err != nil {
			t.Fatalf("%s: %v", juego, err)
		}
		datos, err := payloadJuegoHoja("id", juego, juego, string(html))
		if err != nil || !json.Valid(datos) {
			t.Fatalf("%s: json inválido: %v", juego, err)
		}
		var raiz struct {
			Pantallas []struct {
				Content []struct {
					Tabs []struct {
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
			t.Fatalf("%s: %v", juego, err)
		}
		cuerpo := raiz.Pantallas[0].Content[0].Tabs[0].Sections[0].ViewModel.Primitive.Payload
		if !strings.HasPrefix(cuerpo, "<meta name=\"viewport\"") {
			t.Errorf("%s: el html enviado debe empezar por el viewport", juego)
		}
		// El fondo extra en <html> solo se añade a los juegos con body transparente.
		const fondoExtra = "\n<style>html{background:#0b0f1a}</style>"
		base := strings.TrimSuffix(cuerpo, fondoExtra)
		if got, want := strings.HasSuffix(cuerpo, fondoExtra), bodyTransparente.MatchString(base); got != want {
			t.Errorf("%s: fondo extra en <html> = %v; se esperaba %v", juego, got, want)
		}
		if !strings.Contains(cuerpo, "<script") || strings.Contains(strings.ToLower(cuerpo), "<body") {
			t.Errorf("%s: el html enviado debe tener <script> y no <body>", juego)
		}
	}
}
