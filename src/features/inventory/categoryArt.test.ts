import { describe, expect, it } from 'vitest'
import { categoryArt } from './categoryArt'

describe('categoryArt', () => {
  it('maps the seeded Spanish and Italian categories', () => {
    expect(categoryArt('Carnes')).toContain('cut_of_meat')
    expect(categoryArt('Pescados y mariscos')).toContain('fish')
    expect(categoryArt('Pesce e frutti di mare')).toContain('fish')
    expect(categoryArt('Frutas')).toContain('red_apple')
    expect(categoryArt('Lácteos')).toContain('cheese_wedge')
    expect(categoryArt('Latticini')).toContain('cheese_wedge')
    expect(categoryArt('Productos secos')).toContain('peanuts')
    expect(categoryArt('Prodotti per la pulizia')).toContain('sponge')
    expect(categoryArt('Aceites')).toContain('olive')
    expect(categoryArt('Oli')).toContain('olive')
  })
  it('never guesses: unknown or generic names get nothing', () => {
    expect(categoryArt('Otros')).toBeNull()
    expect(categoryArt('Altro')).toBeNull()
    expect(categoryArt('Cosas de Juan')).toBeNull()
    expect(categoryArt(null)).toBeNull()
  })
})
