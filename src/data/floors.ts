// Floors are a level plus a number ("Basement 1", "Ground", "Floor 12", "Roof"), so every department is written
// the same way and a hospital can have any number of floors.
export const FLOOR_LEVELS = ['Basement', 'Ground', 'Floor', 'Roof'] as const
export type FloorLevel = (typeof FLOOR_LEVELS)[number]

/** Basement and Floor need a number; Ground and Roof don't. */
export const isNumbered = (level: string) => level === 'Basement' || level === 'Floor'

export const floorName = (level: string, no: string) => (isNumbered(level) ? `${level} ${Number(no)}` : level)

/** Compares floors by meaning, so the earlier typed "2" or "2nd Floor" equals "Floor 2". */
export function floorKey(floor: string): string {
  const s = floor.trim().toLowerCase()
  const no = /\d+/.exec(s)?.[0]
  return no ? `${s.startsWith('b') ? 'basement' : 'floor'} ${Number(no)}` : s
}

const RANK: Record<string, number> = { basement: 0, ground: 1, floor: 2, roof: 3 }

/** Bottom to top: basements from the deepest, ground, floors by number, roof. */
export function compareFloors(a: string, b: string): number {
  const parts = (f: string) => { const [level, no] = floorKey(f).split(' '); return { rank: RANK[level] ?? 4, no: (level === 'basement' ? -1 : 1) * Number(no || 0) } }
  const x = parts(a), y = parts(b)
  return x.rank - y.rank || (x.no - y.no || 0) || a.localeCompare(b)
}
