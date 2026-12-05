export type TrackingMode = 'quick' | 'exact'
export type StockStatus = 'ok' | 'low' | 'out' | 'unknown'
export type MovementType =
  'quick_status' | 'count' | 'in' | 'out' | 'waste' | 'adjustment' | 'transfer' | 'receipt'
export type UnitDimension = 'mass' | 'volume' | 'count'
export type LocationKind =
  'cold_room' | 'freezer' | 'fridge' | 'dry_store' | 'prep' | 'service' | 'other'

export interface Unit {
  id: string
  code: string | null
  name: string
  symbol: string
  dimension: UnitDimension
  factor_to_si: number | null
  allows_decimals: boolean
  sort_order: number
  archived_at: string | null
}

export interface Category {
  id: string
  name: string
  sort_order: number
  archived_at: string | null
}

export interface Location {
  id: string
  name: string
  kind: LocationKind
  sort_order: number
  archived_at: string | null
}

export interface Product {
  id: string
  restaurant_id: string
  name: string
  description: string | null
  category_id: string | null
  tracking_mode: TrackingMode
  base_unit_id: string
  min_stock: number | null
  target_stock: number | null
  default_location_id: string | null
  purchase_unit_id: string | null
  purchase_factor: number | null
  notes: string | null
  quick_status: StockStatus
  stock_version: number
  last_reviewed_at: string | null
  last_reviewed_by: string | null
  archived_at: string | null
  updated_at: string
  /** Client-only: a change made on this device that the server does not have (yet). */
  sync?: 'pending' | 'conflict' | 'error'
}

/** Product merged with its derived stock (view product_stock). */
export interface ProductWithStock extends Product {
  status: StockStatus
  quantity: number
}

export interface Balance {
  location_id: string
  quantity: number
}

export interface Movement {
  id: string
  movement_type: MovementType
  location_id: string | null
  to_location_id: string | null
  quantity: number | null
  quantity_before: number | null
  quantity_after: number | null
  status_before: StockStatus | null
  status_after: StockStatus | null
  reason: string | null
  created_by: string | null
  created_at: string
}

export interface StockResult {
  product_id: string
  status: StockStatus
  quantity: number
  stock_version: number
  replayed: boolean
  conflict?: boolean
}

export interface Catalog {
  units: Unit[]
  categories: Category[]
  locations: Location[]
}
