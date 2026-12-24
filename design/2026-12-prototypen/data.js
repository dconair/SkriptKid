// Beispielskript „Linie 9“ und die Bilder dazu. Rahmen: Mitte x/y und Höhe s, jeweils Anteil am ganzen Bild.
export const TONES = { an: 'Außen, Nacht', in: 'Innen, Nacht', at: 'Außen, Tag', it: 'Innen, Tag' }
export const PEOPLE = {
  OSKAR: { about: '74, Mantel über dem Schlafanzug. Wartet jede Nacht auf einen Bus, den es nicht mehr gibt.' },
  JUNA: { about: '28, Nachtdienst in der Leitstelle. Faltet Boote aus Dienstplänen.' },
  TAREK: { about: '45, Busfahrer. Hat seit elf Minuten Feierabend.' },
}
export const PLACES = ['HALTESTELLE AM DEICH', 'LEITSTELLE', 'LINIENBUS', 'DEICHSTRASSE']
// Zeilen: a Handlung, c Figur, p Klammer, d Dialog
export const SCENES = [
  { n: 1, place: 'AUSSEN', loc: 'HALTESTELLE AM DEICH', name: 'Haltestelle am Deich', time: 'NACHT', tone: 'an', who: ['OSKAR'], beat: 'Oskar wartet auf einen Bus, den es nicht mehr gibt.',
    lines: [['a', 'Wind. Eine einzelne Laterne, darunter ein Wartehäuschen aus Beton. Dahinter nur Dunkelheit und das Meer.'], ['a', 'OSKAR (74), Mantel über dem Schlafanzug, sitzt auf der Bank. Auf seinen Knien steht eine Thermoskanne.'], ['c', 'OSKAR'], ['p', '(zur Thermoskanne)'], ['d', 'Zwei Minuten. Der ist immer zwei Minuten zu spät.'], ['a', 'Er gießt zwei Becher voll und stellt einen neben sich auf die Bank.']],
    shots: [
      { id: '1a', size: 'Totale', secs: 7, cap: 'Eine Laterne, ein Wartehäuschen, sonst nur Nacht und Meer.', from: [.7, .6, .42], to: [.5, .5, 1] },
      { id: '1b', size: 'Halbnah', secs: 5, cap: 'Oskar schaut auf die Uhr, dann auf die leere Straße.', from: [.54, .5, .92], to: [.64, .4, .56] },
      { id: '1c', size: 'Detail', secs: 4, cap: 'Zwei Becher. Er gießt beide voll.', from: [.36, .5, .66], to: [.64, .5, .66] },
    ] },
  { n: 2, place: 'INNEN', loc: 'LEITSTELLE', name: 'Leitstelle', time: 'NACHT', tone: 'in', who: ['JUNA', 'TAREK'], beat: 'Juna entdeckt ihn auf dem Monitor und funkt Tarek an.',
    lines: [['a', 'Ein Raum voller Monitore. Auf den meisten passiert nichts. JUNA (28), Headset um den Hals, faltet aus einem Dienstplan ein Boot.'], ['a', 'Auf Monitor 14: die Haltestelle am Deich. Oskar. Zwei Becher.'], ['c', 'JUNA'], ['d', 'Der sitzt da schon wieder.'], ['a', 'Sie drückt eine Taste. Ein Funkgerät knackt.'], ['c', 'JUNA'], ['d', 'Tarek? Bist du noch auf der Straße?'], ['c', 'TAREK (OFF)'], ['d', 'Ich habe seit elf Minuten Feierabend.'], ['c', 'JUNA'], ['d', 'Wie weit ist es von dir bis zum Deich?']],
    shots: [
      { id: '2a', size: 'Totale', secs: 6, cap: 'Juna allein zwischen Monitoren.', from: [.5, .5, 1], to: [.5, .47, .6] },
      { id: '2b', size: 'Nah', secs: 5, cap: 'Sie beugt sich zu Monitor 14.', from: [.4, .5, .8], to: [.74, .47, .52] },
      { id: '2c', size: 'Groß', secs: 6, cap: 'Juna am Funk, Tarek nur als Stimme.', from: [.53, .48, .94], to: [.53, .48, .94] },
    ] },
  { n: 3, place: 'INNEN', loc: 'LINIENBUS', name: 'Linienbus', time: 'NACHT', tone: 'in', who: ['TAREK'], beat: 'Tarek dreht die Anzeige auf die Neun.',
    lines: [['a', 'Leere Sitze, das Licht flackert. Am Steuer TAREK (45), müde Augen. Er sieht auf den Schalter für die Anzeige.'], ['a', 'Er dreht ihn. Vier. Sieben. Neun.'], ['c', 'TAREK'], ['p', '(leise)'], ['d', 'Das glaubt mir keiner.']],
    shots: [
      { id: '3a', size: 'Halbtotale', secs: 7, cap: 'Der leere Bus. Tarek am Steuer.', from: [.34, .5, .9], to: [.66, .5, .9] },
      { id: '3b', size: 'Detail', secs: 4, cap: 'Er dreht den Schalter: Vier, Sieben, Neun.', from: [.5, .5, .96], to: [.46, .52, .5] },
    ] },
  { n: 4, place: 'AUSSEN', loc: 'HALTESTELLE AM DEICH', name: 'Haltestelle am Deich', time: 'NACHT', tone: 'an', who: ['OSKAR', 'TAREK'], beat: 'Der Bus hält. Zum ersten Mal seit drei Jahren.',
    lines: [['a', 'Scheinwerfer wandern über den Beton. Oskar steht auf, streicht den Mantel glatt und nimmt beide Becher.'], ['a', 'Der Bus hält. Zischend geht die Tür auf.'], ['c', 'OSKAR'], ['d', 'Sie sind neu.'], ['c', 'TAREK'], ['d', 'Aushilfe.']],
    shots: [
      { id: '4a', size: 'Totale', secs: 6, cap: 'Scheinwerfer wandern über den Beton. Oskar steht auf.', from: [.66, .5, .9], to: [.34, .5, .9] },
      { id: '4b', size: 'Halbnah', secs: 5, cap: 'Die Tür geht auf. Sie sehen sich an.', from: [.42, .5, .68], to: [.5, .5, 1] },
      { id: '4c', size: 'Groß', secs: 5, cap: 'Tarek stellt den Becher ans Lenkrad.', from: [.5, .5, .96], to: [.4, .66, .56] },
    ] },
  { n: 5, place: 'AUSSEN', loc: 'DEICHSTRASSE', name: 'Deichstraße', time: 'MORGEN', tone: 'at', who: ['OSKAR', 'TAREK'], beat: 'Tee an der Endstation.',
    lines: [['a', 'Morgenlicht, flach und gelb. Der Bus steht am Ende der Straße, alle Türen offen. Schafe ziehen vorbei, als wäre er schon immer da gewesen.'], ['a', 'Auf den Stufen sitzen Oskar und Tarek und trinken Tee.']],
    shots: [{ id: '5a', size: 'Totale', secs: 8, cap: 'Der Bus am Ende der Straße. Schafe ziehen vorbei.', from: [.48, .52, .42], to: [.5, .5, 1] }] },
  { n: 6, place: 'INNEN', loc: 'LEITSTELLE', name: 'Leitstelle', time: 'TAG', tone: 'it', who: ['JUNA'], beat: 'Juna schläft. Auf Monitor 14 ist die Bank leer.',
    lines: [['a', 'Juna schläft auf dem Pult, den Kopf auf den Armen. Neben ihr steht das Papierboot.'], ['a', 'Auf Monitor 14 ist die Haltestelle leer.']],
    shots: [{ id: '6a', size: 'Nah', secs: 6, cap: 'Juna schläft. Neben ihr das Papierboot.', from: [.36, .55, .66], to: [.67, .52, .66] }] },
]
export const ALL_SHOTS = SCENES.flatMap((s) => s.shots.map((x) => Object.assign(x, { scene: s })))

/** Beispiel fürs freie Erzählen. {-Füllwort-} fällt weg, {alt|neu} ist eine Korrektur, [Schlüssel:Text] landet im Gedächtnis. */
export const TALK = 'Also {-ähm-} es geht um [f1:Oskar, so Mitte siebzig], der sitzt [h1:jede Nacht an einer Bushaltestelle], [o1:am Deich], wo gar kein Bus mehr fährt. {-Ja, und-} In der [o2:Leitstelle] ist [f2:Juna], die ist {Ende zwanzig, nee, sagen wir|28}, und die [h2:sieht ihn auf dem Monitor]. {-Und dann, äh,-} Sie funkt [f3:Tarek] an, [h3:den Busfahrer, der hat eigentlich schon Feierabend]. Der sagt so was wie: [r1:Da fährt doch seit drei Jahren nichts mehr hin.] Und sie: [r2:Ich weiß. Stell trotzdem die Neun ein.] {-Und ähm-} Am Ende trinken die beiden [h4:Tee an der Endstation], [o3:draußen, morgens], mit Schafen {-oder so-}.'
export const MEMORY = {
  f1: ['Figuren', 'OSKAR', 'Mitte siebzig, wartet jede Nacht'], f2: ['Figuren', 'JUNA', '28, arbeitet in der Leitstelle'], f3: ['Figuren', 'TAREK', 'Busfahrer, hat eigentlich Feierabend'],
  o1: ['Orte', 'Haltestelle am Deich', 'außen, nachts'], o2: ['Orte', 'Leitstelle', 'innen, nachts'], o3: ['Orte', 'Endstation', 'außen, morgens'],
  h1: ['Handlung', 'Oskar wartet auf einen Bus, der nicht mehr fährt', ''], h2: ['Handlung', 'Juna entdeckt ihn auf dem Monitor', ''], h3: ['Handlung', 'Sie funkt Tarek an', ''], h4: ['Handlung', 'Tee an der Endstation', ''],
  r1: ['Dialogideen', 'TAREK', 'Da fährt doch seit drei Jahren nichts mehr hin.'], r2: ['Dialogideen', 'JUNA', 'Ich weiß. Stell trotzdem die Neun ein.'],
  q1: ['Noch offen', 'Warum wartet Oskar ausgerechnet auf die Neun?', ''], q2: ['Noch offen', 'Was bringt Tarek dazu, doch zu fahren?', ''],
}
