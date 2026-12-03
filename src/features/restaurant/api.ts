import { supabase } from '@/lib/supabase'
import type { MyContext } from './types'

export const contextKey = (userId: string | undefined) => ['my-context', userId] as const

export async function fetchMyContext(): Promise<MyContext> {
  const { data, error } = await supabase.rpc('my_context')
  if (error) throw error
  return data as MyContext
}
