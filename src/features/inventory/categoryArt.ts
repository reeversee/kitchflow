/**
 * Category illustration for products without a photo (Microsoft Fluent Emoji, flat, MIT; see
 * docs/ASSET_LICENSES.md). Category names are the restaurant's own words, so the match is by
 * keyword at the start of a word, in Spanish and Italian, ignoring accents and case.
 * Unknown categories get no illustration (the row shows a neutral icon): never a guess that
 * could suggest the wrong product.
 */
const RULES: [RegExp, string][] = [
  [/\b(pesc|pescad|marisc|frutti di mare)/, 'fish'],
  [/\b(gamba|langost|crostac)/, 'shrimp'],
  [/\b(carn|embutid|salum)/, 'cut_of_meat'],
  [/\b(verdur|hortaliz|ortagg)/, 'leafy_green'],
  [/\b(frut)/, 'red_apple'],
  [/\b(lacte|latticin|ques|formagg)/, 'cheese_wedge'],
  [/\b(huev|uov)/, 'egg'],
  [/\b(pasta)/, 'spaghetti'],
  [/\b(arroz|riso)/, 'cooked_rice'],
  [/\b(harin|farin|pan\b|pane\b|panader|panific)/, 'bread'],
  [/\b(especi|spezi|condiment)/, 'hot_pepper'],
  [/\b(conserv)/, 'canned_food'],
  [/\b(congelad|surgelat)/, 'ice'],
  [/\b(salsa|sals)/, 'jar'],
  [/\b(elabora|prepara)/, 'pot_of_food'],
  [/\b(aceit|olio|oli\b)/, 'olive'],
  [/\b(seco|secos|secch|frutos secos)/, 'peanuts'],
  [/\b(limpiez|pulizi|deterg)/, 'sponge'],
  [/\b(bebid|bevand)/, 'cup_with_straw'],
  [/\b(postre|dolc|reposter|pasticc)/, 'shortcake'],
]

const normalise = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function categoryArt(name: string | null | undefined): string | null {
  if (!name) return null
  const n = normalise(name)
  for (const [re, file] of RULES) if (re.test(n)) return `/assets/categories/${file}_flat.svg`
  return null
}
