import type { Route } from '@playwright/test'

/** Stateful fake of zones / checklists / cleaning / prep (response shapes only). */
export interface OpsState {
  zones: { id: string; name: string; sort_order: number; archived_at: null }[]
  templates: Record<string, unknown>[]
  runs: {
    id: string
    template_id: string
    run_date: string
    title: string
    kind: string
    zone_id: string | null
    due_at: string | null
    assigned_to: null
    status: string
    completed_at: string | null
    completed_by: null
    items: Record<string, unknown>[]
  }[]
  prep: Record<string, unknown>[]
}

function today() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Atlantic/Canary',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

const item = (
  id: string,
  position: number,
  text: string,
  response_type = 'check',
  extra: Record<string, unknown> = {},
) => ({
  id,
  position,
  text,
  description: null,
  response_type,
  unit_label: null,
  required: true,
  done: false,
  value_number: null,
  value_text: null,
  result: null,
  issue_note: null,
  done_by: null,
  done_at: null,
  revision: 0,
  ...extra,
})

export function demoOps(): OpsState {
  const d = today()
  return {
    zones: [
      { id: 'z-hot', name: 'Cocina caliente', sort_order: 10, archived_at: null },
      { id: 'z-cold', name: 'Cocina fría', sort_order: 20, archived_at: null },
    ],
    templates: [],
    runs: [
      {
        id: 'run-open',
        template_id: 't-open',
        run_date: d,
        title: 'Apertura de cocina',
        kind: 'opening',
        zone_id: 'z-hot',
        due_at: null,
        assigned_to: null,
        status: 'open',
        completed_at: null,
        completed_by: null,
        items: [
          item('i1', 0, 'Encender cámaras'),
          item('i2', 1, 'Temperatura cámara 1', 'number', { unit_label: '°C' }),
          item('i3', 2, 'Campana limpia', 'pass_fail'),
        ],
      },
      {
        id: 'run-clean',
        template_id: 't-clean',
        run_date: d,
        title: 'Limpiar plancha',
        kind: 'cleaning',
        zone_id: 'z-hot',
        due_at: null,
        assigned_to: null,
        status: 'open',
        completed_at: null,
        completed_by: null,
        items: [item('c1', 0, 'Rascar y desengrasar')],
      },
    ],
    prep: [
      {
        id: 'prep-1',
        template_id: null,
        task_date: d,
        name: 'Salsa de tomate',
        description: null,
        quantity_target: 5,
        quantity_done: 0,
        unit_id: 'u-l',
        zone_id: 'z-hot',
        shift: 'morning',
        priority: 'high',
        assigned_to: null,
        status: 'pending',
        block_reason: null,
        notes: null,
        completed_by: null,
        completed_at: null,
        revision: 0,
      },
    ],
  }
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

function recompute(run: OpsState['runs'][number]) {
  const remaining = run.items.filter((i) => i.required && !i.done).length
  run.status = remaining === 0 ? 'completed' : 'open'
  run.completed_at = remaining === 0 ? new Date().toISOString() : null
  return remaining
}

export async function handleOps(route: Route, s: OpsState): Promise<boolean> {
  const req = route.request()
  const url = new URL(req.url())
  const path = url.pathname
  const method = req.method()
  const body = (req.postDataJSON?.() ?? null) as Record<string, unknown> | null
  const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object')
  const idEq = url.searchParams.get('id')?.replace('eq.', '')
  const dateEq =
    url.searchParams.get('run_date')?.replace('eq.', '') ??
    url.searchParams.get('task_date')?.replace('eq.', '')

  if (path === '/rest/v1/restaurant_zones')
    return (json(route, method === 'GET' ? s.zones : [{ id: 'z-new' }]), true)
  if (path === '/rest/v1/rpc/ensure_today') return (json(route, today()), true)
  if (path === '/rest/v1/checklist_runs') {
    if (idEq)
      return (
        json(
          route,
          single
            ? (s.runs.find((r) => r.id === idEq) ?? null)
            : s.runs.filter((r) => r.id === idEq),
        ),
        true
      )
    if (url.searchParams.get('status'))
      return (
        json(
          route,
          s.runs
            .filter((r) => r.status === 'completed' && r.kind === 'cleaning')
            .map((r) => ({ template_id: r.template_id, completed_at: r.completed_at })),
        ),
        true
      )
    return (
      json(
        route,
        s.runs.filter((r) => !dateEq || r.run_date === dateEq),
      ),
      true
    )
  }
  if (path === '/rest/v1/checklist_templates') return (json(route, s.templates), true)
  if (path === '/rest/v1/rpc/save_checklist_template') {
    const items = (body?.p_items ?? []) as { id: string; required: boolean }[]
    if (items.length === 0)
      return (json(route, { code: '22023', message: 'need_items' }, 400), true)
    if (!items.some((i) => i.required))
      return (json(route, { code: '22023', message: 'need_required_item' }, 400), true)
    const tpl = {
      id: body?.p_template_id,
      archived_at: null,
      ...(body?.p_fields as object),
      items: items.map((i) => ({ archived_at: null, ...i })),
    }
    const at = s.templates.findIndex((x) => x.id === tpl.id)
    if (at >= 0) s.templates[at] = tpl
    else s.templates.push(tpl)
    return (json(route, body?.p_template_id), true)
  }
  if (path === '/rest/v1/rpc/set_run_item') {
    const run = s.runs.find((r) => r.items.some((i) => i.id === body?.p_item_id))!
    const it = run.items.find((i) => i.id === body?.p_item_id)!
    if (
      body?.p_done &&
      it.response_type === 'pass_fail' &&
      body?.p_result === 'fail' &&
      !body?.p_issue_note
    )
      return (json(route, { code: '22023', message: 'issue_note_required' }, 400), true)
    if (typeof body?.p_expected_revision === 'number' && body.p_expected_revision !== it.revision)
      return (json(route, { code: '40001', message: 'stale_version' }, 409), true)
    Object.assign(it, {
      revision: Number(it.revision ?? 0) + 1,
      done: body?.p_done,
      value_number: body?.p_value_number,
      result: body?.p_result,
      issue_note: body?.p_issue_note,
      done_at: body?.p_done ? new Date().toISOString() : null,
      done_by: body?.p_done ? 'u-me' : null,
    })
    const remaining = recompute(run)
    return (
      json(route, { remaining, status: run.status, replayed: false, revision: it.revision }),
      true
    )
  }
  if (path === '/rest/v1/rpc/cancel_run') return (json(route, null), true)
  if (path === '/rest/v1/prep_tasks') {
    if (method === 'POST') {
      s.prep.push({
        id: `prep-${s.prep.length + 1}`,
        quantity_done: 0,
        status: 'pending',
        template_id: null,
        revision: 0,
        ...body,
      })
      return (json(route, null, 201), true)
    }
    return (
      json(
        route,
        s.prep.filter((p) => !dateEq || p.task_date === dateEq),
      ),
      true
    )
  }
  if (path === '/rest/v1/prep_templates') return (json(route, null, 201), true)
  if (path === '/rest/v1/rpc/set_prep_progress') {
    const p = s.prep.find((x) => x.id === body?.p_task_id)!
    if (
      typeof body?.p_expected_revision === 'number' &&
      body.p_expected_revision !== (p.revision ?? 0)
    )
      return (json(route, { code: '40001', message: 'stale_version' }, 409), true)
    Object.assign(p, {
      revision: Number(p.revision ?? 0) + 1,
      status: body?.p_status,
      block_reason: body?.p_block_reason ?? null,
    })
    if (body?.p_quantity_done !== null && body?.p_quantity_done !== undefined)
      p.quantity_done = body.p_quantity_done
    return (json(route, p.revision), true)
  }
  return false
}
