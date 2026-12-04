import type { Route } from '@playwright/test'

/** Stateful fake of temperatures (APPCC) and incidents — response shapes only. */
export interface FoodSafetyState {
  equipment: Record<string, unknown>[]
  records: Record<string, unknown>[]
  actions: Record<string, unknown>[]
  incidents: Record<string, unknown>[]
  events: Record<string, unknown>[]
}

export function demoFoodSafety(): FoodSafetyState {
  const now = new Date().toISOString()
  return {
    equipment: [
      {
        id: 'eq-meat',
        name: 'Cámara de carnes',
        type: 'cold_room',
        zone_id: 'z-cold',
        min_temp: '0.0',
        max_temp: '4.0',
        check_times: ['00:00:00', '23:59:00'],
        active: true,
        archived_at: null,
      },
      {
        id: 'eq-freezer',
        name: 'Congelador 1',
        type: 'freezer',
        zone_id: null,
        min_temp: null,
        max_temp: '-18.0',
        check_times: [],
        active: true,
        archived_at: null,
      },
    ],
    records: [],
    actions: [],
    incidents: [
      {
        id: 'inc-1',
        title: 'La campana hace ruido',
        description: 'Desde esta mañana, al encenderla.',
        category: 'breakdown',
        priority: 'urgent',
        zone_id: 'z-hot',
        equipment_id: null,
        status: 'open',
        assigned_to: null,
        resolution: null,
        created_by: 'u-other',
        created_at: now,
        updated_at: now,
        resolved_at: null,
        resolved_by: null,
        closed_at: null,
      },
    ],
    events: [
      {
        id: 'ev-1',
        incident_id: 'inc-1',
        kind: 'created',
        body: null,
        from_value: null,
        to_value: 'open',
        actor_id: 'u-other',
        created_at: now,
      },
    ],
  }
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

const rpcError = (route: Route, message: string) =>
  json(route, { code: '22023', message, details: null, hint: null }, 400)

/** Values of a PostgREST filter like `in.(a,b)` or `eq.x`. */
function filterValues(raw: string | null): string[] | null {
  if (!raw) return null
  if (raw.startsWith('eq.')) return [raw.slice(3)]
  const m = raw.match(/^in\.\((.*)\)$/)
  return m ? m[1]!.split(',').map((x) => x.replaceAll('"', '')) : null
}

export async function handleFoodSafety(
  route: Route,
  s: FoodSafetyState,
  userId: string,
): Promise<boolean> {
  const req = route.request()
  const url = new URL(req.url())
  const path = url.pathname
  const method = req.method()
  const body = (req.postDataJSON?.() ?? null) as Record<string, unknown> | null
  const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object')
  const where = (rows: Record<string, unknown>[]) =>
    rows.filter((row) =>
      [...url.searchParams.entries()].every(([key, raw]) => {
        if (['select', 'order', 'limit', 'offset', 'restaurant_id'].includes(key)) return true
        const vals = filterValues(raw)
        return vals === null || vals.includes(String(row[key]))
      }),
    )

  if (path === '/rest/v1/haccp_equipment') {
    if (method === 'POST') {
      s.equipment.push({ archived_at: null, ...body })
      return (json(route, null, 201), true)
    }
    if (method === 'PATCH') {
      const rows = where(s.equipment)
      for (const row of rows) Object.assign(row, body)
      return (
        json(
          route,
          rows.map((r) => ({ id: r.id })),
        ),
        true
      )
    }
    return (json(route, s.equipment), true)
  }
  if (path === '/rest/v1/temperature_records') return (json(route, where(s.records)), true)
  if (path === '/rest/v1/corrective_actions') return (json(route, where(s.actions)), true)

  if (path === '/rest/v1/rpc/record_temperature' || path === '/rest/v1/rpc/correct_temperature') {
    const correcting = path.endsWith('correct_temperature')
    const prior = correcting ? s.records.find((r) => r.id === body?.p_record_id) : undefined
    const eq = s.equipment.find((e) => e.id === (prior?.equipment_id ?? body?.p_equipment_id))!
    const min = prior ? prior.min_temp : eq.min_temp
    const max = prior ? prior.max_temp : eq.max_temp
    const value = Number(body?.p_value)
    const inRange = (min === null || value >= Number(min)) && (max === null || value <= Number(max))
    const rootId = (prior?.root_id as string | undefined) ?? null
    const hasAction = rootId !== null && s.actions.some((a) => a.record_id === rootId)
    if (!inRange && !hasAction && String(body?.p_action ?? '').trim().length < 3)
      return (await rpcError(route, 'action_required'), true)
    if (correcting && String(body?.p_reason ?? '').trim().length < 3)
      return (await rpcError(route, 'reason_required'), true)
    const id = `rec-${s.records.length + 1}`
    const now = new Date().toISOString()
    s.records.unshift({
      id,
      equipment_id: eq.id,
      value: value.toFixed(1),
      min_temp: min,
      max_temp: max,
      in_range: inRange,
      measured_at: (prior?.measured_at as string | undefined) ?? now,
      notes: body?.p_notes ?? null,
      recorded_by: userId,
      created_at: now,
      root_id: rootId ?? id,
      corrects_id: prior?.id ?? null,
      correction_reason: correcting ? body?.p_reason : null,
    })
    if (!inRange && !hasAction)
      s.actions.push({
        id: `ca-${s.actions.length + 1}`,
        record_id: rootId ?? id,
        action: body?.p_action,
        created_by: userId,
        created_at: now,
        status: 'pending_review',
        reviewed_by: null,
        reviewed_at: null,
        review_note: null,
      })
    return (json(route, { id, in_range: inRange, replayed: false }), true)
  }
  if (path === '/rest/v1/rpc/review_corrective_action') {
    const a = s.actions.find((x) => x.id === body?.p_action_id)!
    Object.assign(a, {
      status: 'reviewed',
      reviewed_by: userId,
      reviewed_at: new Date().toISOString(),
      review_note: body?.p_note ?? null,
    })
    return (json(route, null), true)
  }

  if (path === '/rest/v1/incidents') {
    const rows = where(s.incidents)
    return (json(route, single ? (rows[0] ?? null) : rows), true)
  }
  if (path === '/rest/v1/incident_events') return (json(route, where(s.events)), true)
  if (path === '/rest/v1/rpc/create_incident') {
    const now = new Date().toISOString()
    const id = body?.p_incident_id as string
    if (!s.incidents.some((i) => i.id === id)) {
      s.incidents.unshift({
        id,
        title: body?.p_title,
        description: body?.p_description ?? null,
        category: body?.p_category,
        priority: body?.p_priority ?? 'normal',
        zone_id: body?.p_zone_id ?? null,
        equipment_id: body?.p_equipment_id ?? null,
        status: 'open',
        assigned_to: null,
        resolution: null,
        created_by: userId,
        created_at: now,
        updated_at: now,
        resolved_at: null,
        resolved_by: null,
        closed_at: null,
      })
      s.events.push({
        id: `ev-${s.events.length + 1}`,
        incident_id: id,
        kind: 'created',
        body: null,
        from_value: null,
        to_value: 'open',
        actor_id: userId,
        created_at: now,
      })
    }
    return (json(route, id), true)
  }
  const incident = s.incidents.find((i) => i.id === body?.p_incident_id)
  const event = (kind: string, extra: Record<string, unknown>) =>
    s.events.push({
      id: body?.p_event_id,
      incident_id: incident?.id,
      kind,
      body: null,
      from_value: null,
      to_value: null,
      actor_id: userId,
      created_at: new Date().toISOString(),
      ...extra,
    })
  if (path === '/rest/v1/rpc/comment_incident') {
    event('comment', { body: body?.p_body })
    return (json(route, null), true)
  }
  if (path === '/rest/v1/rpc/set_incident_status') {
    const to = body?.p_status as string
    if ((to === 'resolved' || to === 'closed') && !body?.p_note && !incident?.resolution)
      return (await rpcError(route, 'resolution_required'), true)
    event('status', { from_value: incident?.status, to_value: to, body: body?.p_note ?? null })
    Object.assign(incident!, {
      status: to,
      resolution: body?.p_note ?? incident?.resolution ?? null,
    })
    return (json(route, null), true)
  }
  if (path === '/rest/v1/rpc/triage_incident') {
    if (body?.p_assigned_to !== incident?.assigned_to)
      event('assigned', { from_value: incident?.assigned_to, to_value: body?.p_assigned_to })
    Object.assign(incident!, { assigned_to: body?.p_assigned_to, priority: body?.p_priority })
    return (json(route, null), true)
  }
  return false
}
