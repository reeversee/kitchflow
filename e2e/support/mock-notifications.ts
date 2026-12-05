import type { Route } from '@playwright/test'

/**
 * Stateful fake of the notification centre: list, unread count, "mark read" and preferences.
 * Who receives what (roles, modules, dedupe, frequency) is tested in SQL (PGlite).
 */
export interface NotificationsState {
  items: Notice[]
  /** Kinds switched off by the person. */
  muted: Set<string>
  refreshes: number
}

interface Notice {
  id: string
  kind: string
  data: Record<string, unknown>
  link: string
  occurrences: number
  created_at: string
  updated_at: string
  read_at: string | null
}

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

const notice = (
  id: string,
  kind: string,
  minutes: number,
  data: Record<string, unknown>,
  link: string,
  extra: Partial<Notice> = {},
): Notice => ({
  id,
  kind,
  data,
  link,
  occurrences: 1,
  created_at: ago(minutes),
  updated_at: ago(minutes),
  read_at: null,
  ...extra,
})

export function demoNotifications(lead: boolean): NotificationsState {
  const items = lead
    ? [
        notice(
          'n-temp',
          'temperature',
          4,
          { equipment: 'Cámara de carnes', value: 9.5, max: 4 },
          '/haccp/equipment/eq-meat',
          { occurrences: 2 },
        ),
        notice(
          'n-inc',
          'incident',
          30,
          { event: 'created', title: 'Fuga en el lavavajillas', priority: 'urgent' },
          '/incidents/inc-1',
        ),
        notice(
          'n-out',
          'stock_out',
          45,
          { count: 4, names: ['Nata 35 %', 'Solomillo de cerdo', 'Tomate pera'] },
          '/inventory?status=out',
        ),
        notice(
          'n-exp',
          'expiry_soon',
          50,
          { count: 2, names: ['Nata 35 %', 'Salsa brava'] },
          '/expiry',
        ),
        notice(
          'n-late',
          'order_late',
          26 * 60,
          { count: 1, names: ['Distribuciones Norte'] },
          '/purchasing',
          { read_at: ago(20 * 60) },
        ),
      ]
    : [
        notice(
          'n-prep',
          'task_assigned',
          10,
          { name: 'Fondo oscuro', date: '2027-01-01' },
          '/mise-en-place',
        ),
        notice(
          'n-sch',
          'schedule',
          90,
          { event: 'published', week_start: '2027-01-04' },
          '/schedules',
        ),
      ]
  return { items, muted: new Set(), refreshes: 0 }
}

const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers })

export async function handleNotifications(route: Route, s: NotificationsState): Promise<boolean> {
  const req = route.request()
  const url = new URL(req.url())
  const path = url.pathname
  const body = (req.postDataJSON?.() ?? {}) as Record<string, unknown>

  if (path === '/rest/v1/notifications') {
    const readAt = url.searchParams.get('read_at')
    const rows = s.items
      .filter((n) =>
        readAt === 'is.null' ? !n.read_at : readAt === 'not.is.null' ? Boolean(n.read_at) : true,
      )
      .toSorted((a, b) => b.updated_at.localeCompare(a.updated_at))
      .slice(0, Number(url.searchParams.get('limit') ?? 1000))
    if (req.method() === 'HEAD')
      return (
        await route.fulfill({
          status: 200,
          headers: {
            'content-range': `*/${rows.length}`,
            'access-control-allow-origin': '*',
            'access-control-expose-headers': 'content-range',
          },
        }),
        true
      )
    return (await json(route, rows, 200, { 'content-range': `0-${rows.length}/*` }), true)
  }
  if (path === '/rest/v1/notification_preferences')
    return (
      await json(
        route,
        [...s.muted].map((kind) => ({ kind, enabled: false })),
      ),
      true
    )
  if (path === '/rest/v1/rpc/refresh_notifications') {
    s.refreshes++
    return (await json(route, null), true)
  }
  if (path === '/rest/v1/rpc/mark_notifications_read') {
    const ids = body.p_ids as string[] | null
    let n = 0
    for (const item of s.items)
      if (!item.read_at && (ids === null || ids.includes(item.id))) {
        item.read_at = new Date().toISOString()
        n++
      }
    return (await json(route, n), true)
  }
  if (path === '/rest/v1/rpc/set_notification_preference') {
    const kind = String(body.p_kind)
    if (body.p_enabled) s.muted.delete(kind)
    else {
      s.muted.add(kind)
      for (const item of s.items)
        if (item.kind === kind && !item.read_at) item.read_at = new Date().toISOString()
    }
    return (await json(route, null), true)
  }
  return false
}
