import { useQuery } from '@tanstack/react-query'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { fetchAll } from '@/lib/pages'
import { supabase } from '@/lib/supabase'

/** The 14 groups of Regulation (EU) No 1169/2011, Annex II, in the official order. */
export const ALLERGENS = [
  'gluten',
  'crustaceans',
  'eggs',
  'fish',
  'peanuts',
  'soybeans',
  'milk',
  'nuts',
  'celery',
  'mustard',
  'sesame',
  'sulphites',
  'lupin',
  'molluscs',
] as const
export type Allergen = (typeof ALLERGENS)[number]

/** "pending" is never stored: a group without an answer is pending verification. */
export type AllergenStatus = 'contains' | 'may_contain' | 'free' | 'pending'
export const STATUSES: readonly AllergenStatus[] = ['contains', 'may_contain', 'free', 'pending']

export interface AllergenProfile {
  product_id: string
  verified_by: string | null
  verified_at: string
  notes: string | null
  version: number
  statuses: Partial<Record<Allergen, Exclude<AllergenStatus, 'pending'>>>
}

export interface ProfileRow extends Omit<AllergenProfile, 'statuses'> {
  product_allergens: { allergen: Allergen; status: 'contains' | 'may_contain' | 'free' }[] | null
}

export function toProfiles(rows: ProfileRow[]): Map<string, AllergenProfile> {
  const map = new Map<string, AllergenProfile>()
  for (const { product_allergens: answers, ...profile } of rows) {
    const statuses: AllergenProfile['statuses'] = {}
    for (const a of answers ?? []) statuses[a.allergen] = a.status
    map.set(profile.product_id, { ...profile, statuses })
  }
  return map
}

export const allergenKeys = {
  all: (rid: string) => ['allergens', rid] as const,
}

/** Every verified product of the restaurant, keyed by product id. */
export function useAllergenProfiles() {
  const { restaurant_id: rid } = useActiveMembership()
  return useQuery({
    queryKey: allergenKeys.all(rid),
    queryFn: async () => {
      // Answers are embedded in their profile: one request is one SQL snapshot, so a version is
      // never paired with answers from another save (the version guards later overwrites).
      const profiles = await fetchAll<ProfileRow>((from, to) =>
        supabase
          .from('product_allergen_profiles')
          .select(
            'product_id, verified_by, verified_at, notes, version, product_allergens(allergen, status)',
          )
          .eq('restaurant_id', rid)
          .order('product_id')
          .range(from, to),
      )
      return toProfiles(profiles)
    },
  })
}

export function statusOf(profile: AllergenProfile | undefined, allergen: Allergen): AllergenStatus {
  return profile?.statuses[allergen] ?? 'pending'
}

/** Overview of a product: what it contains, may contain, and how many groups are unanswered. */
export function summarize(profile: AllergenProfile | undefined) {
  const contains = ALLERGENS.filter((a) => statusOf(profile, a) === 'contains')
  const mayContain = ALLERGENS.filter((a) => statusOf(profile, a) === 'may_contain')
  const pending = ALLERGENS.filter((a) => statusOf(profile, a) === 'pending').length
  return { verified: Boolean(profile), contains, mayContain, pending }
}

export async function setProductAllergens(input: {
  productId: string
  statuses: Record<Allergen, AllergenStatus>
  notes: string | null
  expectedVersion: number | null
}): Promise<number> {
  const { data, error } = await supabase.rpc('set_product_allergens', {
    p_product_id: input.productId,
    p_statuses: input.statuses,
    p_notes: input.notes,
    p_expected_version: input.expectedVersion,
  })
  if (error) throw error
  return data as number
}
