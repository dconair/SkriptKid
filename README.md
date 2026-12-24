# SkriptKid

Drehbuch, Auszüge, Storyboard und Animatic in einer App für iOS, macOS und Android.

- **Schreiben** im exakten Seitenformat (DIN A4 oder US Letter, Courier Prime 12 pt). Tab und Enter führen wie in Final Draft durch die Elemente.
- **Einsprechen**: Idee, Orte und Personen erzählen, dann den Dialog selbst durchspielen, auf Deutsch, Englisch oder gemischt. Claude ordnet jede Replik einer Figur zu, der Wortlaut bleibt. Geratene Stellen sind rot markiert und mit einem Tipp geklärt.
- **Erfinden und überarbeiten**: Aus einer kurzen Beschreibung eine ganze Szene samt Dialog schreiben lassen oder eine Stelle in zwei Fassungen umformen.
- **Auszüge**: Wer, wo, womit, in welcher Szene. Entsteht von selbst aus dem Skript.
- **Storyboard**: Sofort Skizzen aus Einstellungsgröße, Perspektive, Figuren und Kulisse. Auf Wunsch zeichnet eine Bild-KI daraus fertige Panels, in denen jede Figur gleich aussieht. Darüber zeichnen oder eigene Bilder einsetzen geht immer.
- **Animatic**: Bilder mit Kamerabewegung und einer eigenen, natürlich klingenden Stimme pro Figur, Deutsch und Englisch, auf dem Gerät gerechnet.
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
| `shared/picture.ts` | Vertrag für gezeichnete Bilder: Stil, Einstellung, Figurenvorlagen |
| `worker` | Kleiner Server bei Cloudflare für Claude, Bilder und Diktat. Eigenständiges Paket |
| `.github/workflows/app.yml` | Baut die Apps bei jedem Push |

Der Umbruch rechnet im Zeichenraster (60 × 54). Ansicht, Seitenzahl, Achtel und PDF kommen aus derselben Berechnung, beide Papierformate brechen an denselben Stellen um.

## Entwickeln

```bash
npm install
pip install onnx numpy && python3 app/scripts/voices.py   # einmalig: Stimmen holen (105 MB, nicht im Repo)
npm run dev          # http://localhost:5173
npm test             # Logik
npm run check        # Typen
npm run e2e          # Verhalten im Browser, braucht Playwright mit Chromium und die Stimmen
```

### Fertige Apps von GitHub

Jeder Push baut macOS, iPhone/iPad und Android. Das Repo ist öffentlich, deshalb ist das kostenlos. Auf der Seite des Laufs unter „Actions“ hängen ganz unten die Dateien:

- **macOS**: DMG öffnen, App in die Programme ziehen. Beim ersten Start unter Systemeinstellungen, Datenschutz & Sicherheit auf „Dennoch öffnen“ klicken.
- **iPhone und iPad**: Die unsignierte IPA mit Sideloadly oder AltStore und der eigenen Apple-ID aufspielen. Mit kostenloser Apple-ID läuft sie sieben Tage, dann erneuern.
- **Android**: APK öffnen und installieren. Ohne hinterlegten Schlüssel ist es eine Testfassung, vor jedem Update muss die alte Fassung gelöscht werden (vorher Sicherung exportieren). Für Updates ohne Löschen einen PKCS12-Schlüssel mit dem Alias `skriptkid` als GitHub Secrets `SKRIPTKID_KEYSTORE_BASE64` und `SKRIPTKID_KEYSTORE_PASSWORD` ablegen.

### Native Apps

```bash
cd app
npx tauri dev                      # macOS
npx tauri build                    # macOS: .app und .dmg
npx tauri ios init && npx tauri ios dev
npx tauri android init && node scripts/android.mjs && npx tauri android dev   # Skript trägt die Mikrofonrechte ein
npx tauri icon src-tauri/icons/icon.png   # nach jedem init: eigenes App-Symbol statt des Tauri-Logos
```

iOS und macOS brauchen einen Mac mit Xcode. Android braucht SDK, NDK und JDK 17 oder neuer. `src-tauri/gen` wird von `init` erzeugt und liegt nicht im Repo.

## Server einrichten

Ein kleiner Cloudflare Worker verbindet die App mit Claude, zeichnet Bilder und schreibt Diktat mit. Der API-Schlüssel liegt nur dort, nie in der App. Aus dem Ordner `worker`:

```bash
npm install
npm test
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put ACCESS_CODES     # name:code,name:code (Code: openssl rand -hex 24)
npx wrangler deploy
```

Danach in der App unter „Skript und Verbindung“ die Adresse des Workers und den eigenen Zugangscode eintragen. Modelle und Limits stehen in `worker/wrangler.jsonc`. Der Worker speichert und protokolliert keine Skripttexte, Bilder oder Aufnahmen, nur den Verbrauch pro Person.

| Aufgabe | Dienst | Kosten |
|---|---|---|
| Einsprechen ordnen, Bilder beschreiben, Requisiten erfassen | Claude Haiku 5.5 | geschätzt 0,1 bis 0,3 US-Cent pro Szene |
| Szenen erfinden, Stellen überarbeiten | Claude Sonnet 5.6 | geschätzt 2 bis 4 US-Cent pro Szene |
| Storyboard-Bilder | FLUX.2 klein 4B bei Cloudflare | 10.000 Neuronen am Tag frei, das sind rund 80 Bilder |
| Diktat | Whisper large v3 turbo bei Cloudflare | aus demselben Kontingent, rund 47 Neuronen pro Minute |
| Stimmen | Supertonic 3 auf dem Gerät | keine |

Der Worker begrenzt Anfragen pro Minute, nicht pro Tag. Setzt deshalb in der Claude Console ein monatliches Ausgabenlimit für diesen Schlüssel.

Die Zugangscodes sind für ein kleines Team gedacht. Für eine öffentliche App braucht es Konten und Abrechnung pro Nutzer.

## Grenzen

- Ohne Server gibt es Skizzen, Stimmen und alle Listen. Beim Einsprechen erkennt die App dann nur angesagte Namen („Juna sagt …“), diktiert wird über die Tastatur.
- Animatics lassen sich abspielen, aber noch nicht als Video sichern.
- Zweispaltiger Dialog (Dual Dialogue) bleibt beim Import und Export erhalten, wird aber untereinander gesetzt.
- Final Draft veröffentlicht keine FDX-Spezifikation. Der Export ist gegen den eigenen Import getestet, nicht gegen Final Draft selbst.

## Stimmen

[Supertonic 3](https://huggingface.co/Supertone/supertonic-3) von Supertone, Modell unter OpenRAIL-M, kommerziell nutzbar. Bedingungen: Hörbares als künstlich erzeugt kennzeichnen, niemanden ohne Einwilligung nachahmen, die Lizenz (`voices/LICENSE.txt` in der App) weitergeben. Der Hersteller hat das Projekt im September 2026 archiviert. Das Skript holt eine feste Fassung und prüft sie mit Prüfsummen.

## Schriften

Ronzino (Collletttivo) und Courier Prime (Quote-Unquote Apps), beide SIL Open Font License 1.1. Lizenztexte liegen neben den Dateien in `app/public/fonts`.
