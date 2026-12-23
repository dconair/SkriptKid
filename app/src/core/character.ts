/** Zusätze hinter dem Namen: (OFF), (V.O.), (CONT'D) … */
const EXT = /\s*\(([^)]*)\)\s*$/

export function cueName(raw: string): string {
  let s = raw.trim().replace(/\^$/, '').trim()
  while (EXT.test(s)) s = s.replace(EXT, '')
  return s.replace(/\s+/g, ' ').trim().toUpperCase()
}

export function cueExtension(raw: string): string {
  const m = raw.trim().replace(/\^$/, '').trim().match(/(\((?:[^)]*)\)\s*)+$/)
  return m ? m[0].trim() : ''
}

/** „ANNA UND BEN“, „ANNA/BEN“: gemeinsamer Einsatz mehrerer Figuren. */
export function cueNames(raw: string): string[] {
  const name = cueName(raw)
  if (!name) return []
  return name.split(/\s*(?:\/|&|\s+UND\s+|\s+AND\s+)\s*/).map((s) => s.trim()).filter(Boolean)
}
