// POST /functions/v1/reset-password  { email, code, password } → { ok } | { ok:false, error }
// Codes are issued in-app by an admin/head chef (no e-mail provider needed, zero cost).
// Two-phase: the code is reserved, Auth updates the password, then the outcome is recorded
// (success → audited; failure → code released for a retry within its validity).
import { adminClient } from '../_shared/admin-client.ts'
import { clientKey, corsHeaders, json, readJsonBody } from '../_shared/http.ts'
import { parseReset } from '../_shared/validation.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, 405, { ok: false, error: 'method_not_allowed' })

  const body = await readJsonBody(req)
  if (!body) return json(req, 400, { ok: false, error: 'bad_request' })
  const parsed = parseReset(body)
  if (!parsed.ok) return json(req, 200, parsed)

  try {
    const supabase = adminClient()
    const { data, error } = await supabase.rpc('svc_consume_password_reset', {
      p_email: parsed.value.email,
      p_code: parsed.value.code,
      p_client_key: await clientKey(req),
    })
    if (error) throw error
    if (!data?.ok) return json(req, 200, { ok: false, error: data?.error ?? 'invalid' })

    const { error: updateError } = await supabase.auth.admin.updateUserById(data.user_id, {
      password: parsed.value.password,
    })
    const { error: finishError } = await supabase.rpc('svc_finish_password_reset', {
      p_code_id: data.code_id,
      p_success: !updateError,
    })
    if (finishError) console.error('reset-password finish failed', finishError.message)
    if (updateError) return json(req, 200, { ok: false, error: 'update_failed' })
    return json(req, 200, { ok: true })
  } catch (error) {
    console.error('reset-password failed', error instanceof Error ? error.message : error)
    return json(req, 500, { ok: false, error: 'server_error' })
  }
})
