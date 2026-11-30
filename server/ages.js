// The youngest age a rating allows, in years ("PEGI 12" -> 12, "ESRB T" -> 13), or null
// when it can't tell (no rating, or "Rating pending"). Used by the age filter.
const LETTERS = {
  ESRB: { EC: 3, E: 6, 'E10+': 10, T: 13, M: 17, AO: 18 },
  ACB: { G: 0, PG: 8, M: 15, 'MA15+': 15, 'R18+': 18 },
  CERO: { A: 0, B: 12, C: 15, D: 17, Z: 18 },
  GRAC: { ALL: 0 },
  CLASSIND: { L: 0 }
};

export function minAge(rating) {
  if (!rating) return null;
  const m = /^(\S+)\s+(.+)$/.exec(String(rating).trim());
  if (!m) return null;
  const board = m[1].toUpperCase().replace(/[^A-Z]/g, '');
  const value = m[2].trim().toUpperCase();
  const letter = LETTERS[board]?.[value];
  if (letter != null) return letter;
  const n = /^(\d{1,2})\+?$/.exec(value);
  return n ? Number(n[1]) : null;
}
