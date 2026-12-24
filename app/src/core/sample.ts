import { parseFountain } from './fountain'
import { uid, type FigureFacing, type FigurePose, type Project, type SetPiece, type Shot, type ShotAngle, type ShotMove, type ShotSize } from './types'
import { sceneRanges } from './breakdown'

/** Eigenes Beispielskript, damit beim ersten Start nichts leer ist. In der App als „Beispiel“ markiert. */
const TEXT = `Title: Linie 9
Author: dav1d designs
Draft date: Beispielfassung

.AUSSEN. HALTESTELLE AM DEICH – NACHT

Wind. Eine einzelne Laterne, darunter ein Wartehäuschen aus Beton. Dahinter nur Dunkelheit und das Meer.

OSKAR (74), Mantel über dem Schlafanzug, sitzt auf der Bank. Auf seinen Knien steht eine Thermoskanne. Er schaut auf die Uhr, dann auf die leere Straße.

Der Fahrplan hinter ihm ist überklebt: LINIE 9 EINGESTELLT.

OSKAR
(zur Thermoskanne)
Zwei Minuten. Der ist immer zwei Minuten zu spät.

Er schraubt den Becher ab und gießt ein. Dann nimmt er einen zweiten Becher aus der Manteltasche, stellt ihn neben sich auf die Bank und gießt auch den voll.

.INNEN. LEITSTELLE – NACHT

Ein Raum voller Monitore. Auf den meisten passiert nichts. JUNA (28), Headset um den Hals, faltet aus einem Dienstplan ein Boot.

Auf Monitor 14: die Haltestelle am Deich. Oskar. Zwei Becher.

Juna beugt sich vor.

JUNA
Der sitzt da schon wieder.

Sie drückt eine Taste. Ein Funkgerät knackt.

JUNA
Tarek? Bist du noch auf der Straße?

TAREK (OFF)
Ich bin auf dem Weg ins Depot. Ich habe seit elf Minuten Feierabend.

JUNA
Wie weit ist es von dir bis zum Deich?

Stille in der Leitung.

TAREK (OFF)
Juna. Da fährt seit drei Jahren nichts mehr hin.

JUNA
Ich weiß. Stell trotzdem die Neun ein.

.INNEN. LINIENBUS – NACHT

Leere Sitze, das Licht flackert. Am Steuer TAREK (45), breite Schultern, müde Augen. Er sieht auf das Funkgerät und dann auf den Schalter für die Anzeige.

Er dreht ihn. Über der Windschutzscheibe klappern die Ziffern. Vier. Sieben. Neun.

TAREK
(leise)
Das glaubt mir keiner.

Er setzt den Blinker.

.AUSSEN. HALTESTELLE AM DEICH – NACHT

Scheinwerfer wandern über den Beton. Oskar steht auf, streicht den Mantel glatt und nimmt beide Becher.

Der Bus hält. Zischend geht die Tür auf. Oskar und Tarek sehen sich an.

OSKAR
Sie sind neu.

TAREK
Aushilfe.

Oskar steigt ein und reicht ihm einen der Becher.

OSKAR
Meine Frau hat die Strecke gefahren. Einunddreißig Jahre. Den Tee hat sie immer erst an der Endstation getrunken. Vorher, hat sie gesagt, ist er zu heiß, und außerdem hat man dann etwas, worauf man sich freuen kann.

Tarek nimmt den Becher und stellt ihn vorsichtig neben das Lenkrad.

TAREK
Dann fahren wir mal zur Endstation.

.AUSSEN. DEICHSTRASSE – TAG

Morgenlicht, flach und gelb. Der Bus steht am Ende der Straße, alle Türen offen. Schafe ziehen vorbei, als wäre er schon immer da gewesen.

Auf den Stufen sitzen Oskar und Tarek und trinken Tee.

.INNEN. LEITSTELLE – TAG

Juna schläft auf dem Pult, den Kopf auf den Armen. Neben ihr steht das Papierboot.

Auf Monitor 14 ist die Haltestelle leer. Auf der Bank liegt ein einzelner Schraubverschluss.
`

type S = [ShotSize, ShotAngle, ShotMove, [string, number, FigureFacing, FigurePose][], SetPiece[], string, number[], number?]
/** Bilder zu den Szenen; Zahlen = Elemente nach der Überschrift, die das Bild zeigt. */
const SHOTS: Record<number, S[]> = {
  0: [
    ['totale', 'normal', 'fest', [['OSKAR', 0.62, 'links', 'sitzt']], ['laterne', 'bank', 'wasser'], 'Eine Laterne, ein Wartehäuschen, sonst nur Nacht und Meer.', [1], 5],
    ['halbnah', 'normal', 'ranfahrt', [['OSKAR', 0.5, 'links', 'sitzt']], ['bank'], 'Oskar mit Thermoskanne. Er schaut auf die Uhr, dann auf die Straße.', [2]],
    ['detail', 'normal', 'schwenk-rechts', [], ['bank'], 'Der überklebte Fahrplan: LINIE 9 EINGESTELLT.', [3], 3],
    ['nah', 'untersicht', 'fest', [['OSKAR', 0.45, 'kamera', 'sitzt']], [], 'Oskar spricht mit der Thermoskanne.', [4, 5, 6]],
    ['gross', 'aufsicht', 'fest', [['OSKAR', 0.5, 'rechts', 'sitzt']], ['bank'], 'Zwei Becher. Er gießt beide voll.', [7]],
  ],
  1: [
    ['totale', 'aufsicht', 'fest', [['JUNA', 0.4, 'rechts', 'sitzt']], ['tisch', 'regal', 'lampe'], 'Juna allein zwischen Monitoren.', [1]],
    ['nah', 'normal', 'ranfahrt', [['JUNA', 0.5, 'rechts', 'sitzt']], ['tisch'], 'Sie beugt sich zu Monitor 14.', [2, 3, 4, 5]],
    ['gross', 'normal', 'fest', [['JUNA', 0.42, 'kamera', 'sitzt']], [], 'Juna am Funk, Tarek nur als Stimme.', [6, 7, 8, 9, 10, 11, 12]],
    ['nah', 'untersicht', 'fest', [['JUNA', 0.6, 'links', 'sitzt']], ['lampe'], 'Sie wartet auf die Antwort.', [13, 14, 15, 16, 17]],
  ],
  2: [
    ['halbtotale', 'normal', 'mitfahrt', [['TAREK', 0.3, 'rechts', 'sitzt']], ['fenster', 'stuhl'], 'Der leere Bus. Tarek am Steuer.', [1]],
    ['detail', 'normal', 'fest', [], [], 'Die Anzeige klappert: vier, sieben, neun.', [2], 3],
    ['nah', 'normal', 'fest', [['TAREK', 0.5, 'rechts', 'sitzt']], ['fenster'], 'Tarek setzt den Blinker.', [3, 4, 5, 6]],
  ],
  3: [
    ['totale', 'normal', 'fest', [['OSKAR', 0.3, 'rechts', 'steht']], ['laterne', 'strasse'], 'Scheinwerfer wandern über den Beton. Oskar steht auf.', [1]],
    ['halbnah', 'normal', 'fest', [['OSKAR', 0.3, 'rechts', 'steht'], ['TAREK', 0.72, 'links', 'sitzt']], ['tuer'], 'Die Tür geht auf. Sie sehen sich an.', [2, 3, 4, 5, 6]],
    ['nah', 'untersicht', 'ranfahrt', [['OSKAR', 0.5, 'rechts', 'steht']], [], 'Oskar erzählt von seiner Frau.', [7, 8, 9]],
    ['gross', 'normal', 'fest', [['TAREK', 0.5, 'links', 'sitzt']], ['fenster'], 'Tarek stellt den Becher ans Lenkrad.', [10, 11, 12]],
  ],
}

export const SAMPLE_ID = 'beispiel-linie-9'

export function sampleProject(): Project {
  const parsed = parseFountain(TEXT)
  const project: Project = {
    id: SAMPLE_ID, title: parsed.title, author: parsed.author, contact: '', draft: parsed.draft,
    lang: 'de', format: 'a4', sceneNumbers: true, elements: parsed.elements, shots: {}, scenes: {},
    cast: {
      OSKAR: { hair: 'kranz', tone: 2, voice: 'M2', about: '74, schmal, kurze weiße Haare, langer dunkler Mantel über gestreiftem Schlafanzug' },
      JUNA: { hair: 'dutt', tone: 1, voice: 'F4', about: '28, schlank, dunkle Haare zum Dutt, Headset um den Hals, helle Kapuzenjacke' },
      TAREK: { hair: 'bart', tone: 3, voice: 'M1', about: '45, breite Schultern, kurzer schwarzer Vollbart, müde Augen, dunkle Busfahrerjacke' },
    },
    sample: true, updatedAt: Date.now(),
  }
  const ranges = sceneRanges(project.elements)
  const meta: [number, string[], string[]][] = [
    [0, ['Thermoskanne', 'Zwei Becher', 'Armbanduhr', 'Überklebter Fahrplan'], []],
    [1, ['Headset', 'Funkgerät', 'Papierboot', 'Monitorwand'], []],
    [2, ['Funkgerät', 'Zielanzeige'], []],
    [3, ['Thermoskanne', 'Zwei Becher'], []],
    [4, ['Zwei Becher'], ['Schafherde']],
    [5, ['Papierboot', 'Schraubverschluss', 'Monitorwand'], []],
  ]
  for (const [i, props, extras] of meta) project.scenes[project.elements[ranges[i]!.from]!.id] = { props, extras, silent: [] }
  for (const [key, list] of Object.entries(SHOTS)) {
    const { from } = ranges[Number(key)]!
    const night = Number(key) < 4
    const exterior = key === '0' || key === '3'
    project.shots[project.elements[from]!.id] = list.map(([size, angle, move, figures, set, caption, covers, seconds]): Shot => ({
      id: uid('s'), size, angle, move, set, caption, seconds, night, exterior, strokes: [],
      figures: figures.map(([name, x, facing, pose]) => ({ name, x, facing, pose })),
      covers: covers.map((c) => project.elements[from + c]!.id),
    }))
  }
  return project
}
