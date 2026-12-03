import { describe, expect, it } from 'vitest'
import { can, isRole, PERMISSIONS, ROLES } from './permissions'

describe('permissions', () => {
  it('admin can do everything in the matrix', () => {
    for (const p of Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[])
      expect(can('admin', p)).toBe(true)
  })
  it('cooks cannot manage team, configure, export or confirm orders', () => {
    expect(can('cook', 'team.manage')).toBe(false)
    expect(can('cook', 'team.invite')).toBe(false)
    expect(can('cook', 'restaurant.configure')).toBe(false)
    expect(can('cook', 'data.export')).toBe(false)
    expect(can('cook', 'purchasing.confirmOrder')).toBe(false)
    expect(can('cook', 'inventory.updateStock')).toBe(true)
  })
  it('head chef cannot touch administrative permissions', () => {
    expect(can('head_chef', 'team.manage')).toBe(false)
    expect(can('head_chef', 'team.invite')).toBe(false)
    expect(can('head_chef', 'restaurant.configure')).toBe(false)
    expect(can('head_chef', 'team.resetCookPassword')).toBe(true)
    expect(can('head_chef', 'team.resetAnyPassword')).toBe(false)
  })
  it('no role means no permission', () => {
    expect(can(null, 'inventory.view')).toBe(false)
    expect(can(undefined, 'inventory.view')).toBe(false)
  })
  it('validates roles', () => {
    expect(ROLES.every(isRole)).toBe(true)
    expect(isRole('owner')).toBe(false)
  })
})
