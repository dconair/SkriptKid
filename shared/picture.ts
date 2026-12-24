/**
 * Vertrag für gezeichnete Storyboard-Bilder. Stil und Bildaufbau legt der Server fest,
 * die App schickt nur Angaben zum Bild. So bleibt die Route kein offener Bildgenerator.
 */
export interface PictureRequest {
  kind: 'bild' | 'figur'
  size: string
  angle: string
  /** Was zu sehen ist; am besten auf Englisch, siehe Aufgabe „pictures“ */
  picture: string
  /** `pose`, `x` (0 = links, 1 = rechts) und `facing` kommen aus der Skizze und bestimmen den Bildaufbau. */
  people: { name: string; look: string; pose: string; facing: string; x: number }[]
  night: boolean
  /** Figurenbilder als JPEG-Data-URL, damit eine Person in jedem Bild gleich aussieht */
  refs: { name: string; image: string }[]
  seed: number
}
export const PICTURE = { width: 1024, height: 576, face: 448, refs: 3, refBytes: 260_000 }

const STYLE = 'Hand-drawn film storyboard panel: loose black ink pen lines, flat grey marker shading, strictly black, white and grey. The drawing fills the whole image edge to edge. No border, no text, no lettering, no speech bubbles.'
const FRAMING: Record<string, string> = {
  totale: 'Extreme wide shot: the whole location is visible, people are small in the frame.',
  halbtotale: 'Wide shot: people are visible from head to feet.',
  amerikanisch: 'Medium long shot: people are cropped at the knees.',
  halbnah: 'Medium shot: people are cropped at the waist.',
  nah: 'Medium close-up: people are cropped at the chest, faces are large.',
  gross: 'Tight close-up: one face fills the frame from chin to forehead, almost no background.',
  detail: 'Extreme close-up of a single detail that fills the frame.',
}
const ANGLE: Record<string, string> = {
  normal: 'Camera at eye level.', untersicht: 'Low camera looking up.', aufsicht: 'High camera looking down.',
  vogel: "Bird's-eye view from directly above.", schraeg: 'Tilted camera, slanted horizon.',
}
const POSE: Record<string, string> = { steht: 'standing', sitzt: 'sitting', geht: 'walking', liegt: 'lying down' }
const FACING: Record<string, string> = { links: 'facing left', rechts: 'facing right', kamera: 'facing the camera', weg: 'seen from behind' }

export function picturePrompt(r: PictureRequest): string {
  const people = r.people.map((p) => {
    const at = r.refs.findIndex((x) => x.name === p.name)
    const stage = r.kind === 'figur' ? '' : [POSE[p.pose], p.x < 0.4 ? 'on the left' : p.x > 0.6 ? 'on the right' : 'in the center', FACING[p.facing]].filter(Boolean).join(', ')
    return `${p.name}${stage && ` (${stage})`}: ${p.look}${at < 0 ? '' : ` (the person in image ${at + 1}: keep face, hair and clothes)`}`
  })
  if (r.kind === 'figur') return `${STYLE} Character reference: one person from the knees up, facing the viewer, neutral expression, plain white background. ${people[0]}`
  return [STYLE, FRAMING[r.size] ?? '', ANGLE[r.angle] ?? '', r.night ? 'Night, dark surroundings, strong contrast.' : 'Daylight.', r.picture, people.length ? `Characters: ${people.join('; ')}. ${people.length === 1 ? 'This is the only person' : `These ${people.length} are the only people`} in the whole picture; every other seat and place is empty.` : 'No people.'].filter(Boolean).join(' ')
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '')

export function readPicture(v: unknown): PictureRequest | null {
  if (!isObj(v)) return null
  const rows = (x: unknown, n: number) => (Array.isArray(x) ? x.filter(isObj).slice(0, n) : [])
  const r: PictureRequest = {
    kind: v.kind === 'figur' ? 'figur' : 'bild', size: text(v.size, 20), angle: text(v.angle, 20), picture: text(v.picture, 900), night: v.night === true,
    people: rows(v.people, 5).map((p) => ({ name: text(p.name, 60), look: text(p.look, 300), pose: text(p.pose, 10), facing: text(p.facing, 10), x: typeof p.x === 'number' && p.x >= 0 && p.x <= 1 ? p.x : 0.5 })).filter((p) => p.name),
    refs: rows(v.refs, PICTURE.refs).map((x) => ({ name: text(x.name, 60), image: typeof x.image === 'string' ? x.image : '' })),
    seed: typeof v.seed === 'number' && Number.isFinite(v.seed) ? Math.abs(Math.trunc(v.seed)) % 2147483647 : 1,
  }
  if (r.refs.some((x) => !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(x.image) || x.image.length > PICTURE.refBytes)) return null
  return r.kind === 'figur' ? (r.people.length ? r : null) : r.picture ? r : null
}
