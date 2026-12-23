# SkriptKid

Drehbuch, Auszüge, Storyboard und Animatic in einer App für iOS, macOS und Android.

- **Schreiben** im exakten Seitenformat (DIN A4 oder US Letter, Courier Prime 12 pt). Tab und Enter führen wie in Final Draft durch die Elemente.
- **Beschreiben**: Eine Szene in eigenen Worten schildern oder diktieren. Claude liefert Ort, Personen, Komparsen, Requisiten, Szenentext und erste Bilder als Vorschlag.
- **Auszüge**: Wer, wo, womit, in welcher Szene. Entsteht von selbst aus dem Skript.
- **Storyboard**: Gezeichnete Skizzen aus Einstellungsgröße, Perspektive, Figuren und Kulisse, ohne Bild-KI. Darüber zeichnen oder eigene Bilder einsetzen.
- **Animatic**: Bilder mit Kamerabewegung, die Dialoge spricht das Gerät mit einer Stimme pro Figur.
- **Austausch**: PDF, Final Draft (.fdx), Fountain, CSV, vollständige Sicherung.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `app/src/core` | Reine Logik ohne Oberfläche: Umbruch, Fountain, FDX, Auszüge, Skizzen, Timing |
| `app/src/editor` | ProseMirror: Tastenlogik, Vorschläge, Seitenumbruch im Text |
| `app/src/ui`, `app/src/styles` | Oberfläche in Svelte 5, Bewegung mit GSAP |
| `app/src/platform` | Adapter für KI, Stimmen, Diktat und Dateien (nativ, Browser, Vorschau) |
| `app/src-tauri` | Native Hülle (Tauri 2) |
| `shared/ai.ts` | Vertrag zwischen App und Server: Aufgaben, Prompt, JSON-Schema, Prüfung |
| `worker` | Cloudflare Worker, der den Claude-Schlüssel hält. Eigenständiges Paket |

Der Umbruch rechnet im Zeichenraster (60 × 54). Ansicht, Seitenzahl, Achtel und PDF kommen aus derselben Berechnung, beide Papierformate brechen an denselben Stellen um.

## Entwickeln

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # Logik
npm run check        # Typen
npm run e2e          # Verhalten im Browser, braucht Playwright mit Chromium
```

### Native Apps

```bash
cd app
npx tauri dev                      # macOS
npx tauri build                    # macOS: .app und .dmg
npx tauri ios init && npx tauri ios dev
npx tauri android init && npx tauri android dev
npx tauri icon src-tauri/icons/icon.png   # nach jedem init: eigenes App-Symbol statt des Tauri-Logos
```

iOS und macOS brauchen einen Mac mit Xcode. Android braucht SDK, NDK und JDK 17 oder neuer. `src-tauri/gen` wird von `init` erzeugt und liegt nicht im Repo.

## Claude verbinden

Der API-Schlüssel liegt nur im Worker, nie in der App. Aus dem Ordner `worker`:

```bash
npm install
npm test
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put ACCESS_CODES     # name:code,name:code (Code: openssl rand -hex 24)
npx wrangler deploy
```

Danach in der App unter „Skript und Verbindung“ die Adresse des Workers und den eigenen Zugangscode eintragen. Modell und Limits stehen in `worker/wrangler.jsonc`. Der Worker speichert und protokolliert keine Skripttexte, nur Verbrauch pro Person.

Der Worker begrenzt Anfragen pro Minute, nicht pro Tag. Setzt deshalb in der Claude Console ein monatliches Ausgabenlimit für diesen Schlüssel.

Die Zugangscodes sind für ein kleines Team gedacht. Für eine öffentliche App braucht es Konten und Abrechnung pro Nutzer.

## Grenzen

- Systemstimmen sind nur zum Anhören. Apple erlaubt sie laut macOS-Lizenz nicht in Veröffentlichungen, deshalb gibt es keinen Audio- oder Videoexport.
- Zweispaltiger Dialog (Dual Dialogue) bleibt beim Import und Export erhalten, wird aber untereinander gesetzt.
- Final Draft veröffentlicht keine FDX-Spezifikation. Der Export ist gegen den eigenen Import getestet, nicht gegen Final Draft selbst.

## Schriften

Ronzino (Collletttivo) und Courier Prime (Quote-Unquote Apps), beide SIL Open Font License 1.1. Lizenztexte liegen neben den Dateien in `app/public/fonts`.
