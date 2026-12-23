# Hinweise für die Arbeit an SkriptKid

- Sprache in Oberfläche, Kommentaren und Commits: Deutsch. Bezeichner: Englisch.
- Vor „fertig“: `npm run check`, `npm test`, `npm run e2e`, bei Änderungen am Worker `npm run worker:check` und `npm run worker:test`.
- `app/src/core` bleibt frei von DOM, Svelte und Plattformcode.
- Jede Änderung am Skript läuft über eine ProseMirror-Transaktion (`Session.dispatch`), sonst funktioniert Rückgängig nicht.
- Bilder und Auszugsdaten hängen an Element-IDs. IDs nie neu vergeben, wenn ein Element nur bearbeitet wird.
- Umbruch nur in `core/layout.ts` ändern. Ansicht und PDF müssen dieselben Zeilen zeigen, `tests/layout.test.ts` und der Browsertest prüfen das.
- KI-Aufgaben nur über `shared/ai.ts` erweitern: Schema, Prompt und `readResult` gehören zusammen. Antworten sind Vorschläge und werden erst nach Bestätigung eingesetzt.
- Farbe trägt Bedeutung: vier Streifenfarben (innen/außen, Tag/Nacht) und Rot für die aktive Stelle. Sonst neutralgrau.
- Bewegung nur über `ui/motion.ts` (maskiertes Aufdecken von links), immer mit `prefers-reduced-motion`.
- Kein Schlüssel im Repo oder in der App. `worker/.dev.vars` ist ignoriert.
