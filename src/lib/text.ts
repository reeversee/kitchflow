/** Case- and accent-insensitive form for searching ("cebolla" finds "Cebolla", "nata" "Nata"). */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}
