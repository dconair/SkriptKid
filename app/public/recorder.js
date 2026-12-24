// Reicht den Mikrofonton in kleinen Blöcken an die App weiter. Läuft im Audio-Thread des Browsers.
registerProcessor('recorder', class extends AudioWorkletProcessor {
  process([input]) { if (input[0]) this.port.postMessage(input[0].slice()); return true }
})
