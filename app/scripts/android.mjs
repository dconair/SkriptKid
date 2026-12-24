// Ergänzt nach „tauri android init“ die Mikrofonrechte. `gen/` wird jedes Mal neu erzeugt und liegt nicht im Repo.
import { readFileSync, writeFileSync } from 'node:fs'

const file = new URL('../src-tauri/gen/android/app/src/main/AndroidManifest.xml', import.meta.url)
let xml = readFileSync(file, 'utf8')
for (const name of ['RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS']) {
  if (!xml.includes(`permission.${name}"`)) xml = xml.replace(/(<manifest[^>]*>)/, `$1\n    <uses-permission android:name="android.permission.${name}" />`)
}
writeFileSync(file, xml)
console.log('Mikrofonrechte eingetragen')
