// POST /functions/v1/join
//   { action: 'preview', code }                                   → { ok, restaurant_name, role }
//   { action: 'signup', code, email, password, displayName, locale } → { ok } | { ok:false, error }
// Creates the account ONLY when the invitation is valid. Public sign-ups stay disabled in
// Supabase Auth, so an invitation is the sole way to get an account (identity verification).
import { adminClient } from '../_shared/admin-client.ts'
import { clientKey, corsHeaders, json, readJsonBody } from '../_shared/http.ts'
import { normalizeCode, parseSignup } from '../_shared/validation.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, 405, { ok: false, error: 'method_not_allowed' })

  const body = await readJsonBody(req)
  if (!body) return json(req, 400, { ok: false, error: 'bad_request' })

  try {
    const supabase = adminClient()
    const subject = await clientKey(req)

    if (body.action === 'preview') {
      const code = normalizeCode(body.code, 10)
      if (!code) return json(req, 200, { ok: false, error: 'invalid' })
      const { data, error } = await supabase.rpc('svc_preview_invitation', {
        p_code: code,
        p_client_key: subject,
      })
      if (error) throw error
      return json(req, 200, data)
    }

    if (body.action === 'signup') {
      const parsed = parseSignup(body)
      if (!parsed.ok) return json(req, 200, parsed)
      const input = parsed.value

      const { data: preview, error: previewError } = await supabase.rpc('svc_preview_invitation', {
        p_code: input.code,
        p_client_key: subject,
      })
      if (previewError) throw previewError
      if (!preview?.ok) return json(req, 200, preview)

      // Every account-creation attempt is metered per client (limits e-mail probing).
      const { data: allowed, error: meterError } = await supabase.rpc('svc_signup_attempt_ok', {
        p_client_key: subject,
      })
      if (meterError) throw meterError
      if (!allowed) return json(req, 200, { ok: false, error: 'rate_limited' })

      const { data: created, error: createError } = await supabase.auth.admin.createUser({
        email: input.email,
        password: input.password,
        email_confirm: true, // the invitation code is the verification step
        user_metadata: { display_name: input.displayName },
      })
      if (createError || !created.user) {
        const exists = createError?.message?.toLowerCase().includes('already')
        return json(req, 200, { ok: false, error: exists ? 'email_exists' : 'signup_failed' })
      }

      const { data: redeemed, error: redeemError } = await supabase.rpc(
        'svc_redeem_invitation_for_user',
        {
          p_code: input.code,
          p_user_id: created.user.id,
          p_display_name: input.displayName,
          p_locale: input.locale,
          p_client_key: subject,
        },
      )
      if (redeemError || !redeemed?.ok) {
        // Compensate: never leave an account without the membership it was created for.
        const { error: deleteError } = await supabase.auth.admin.deleteUser(created.user.id)
        if (deleteError) {
          // The orphan has no membership, so RLS gives it no data; listed for cleanup in MAINTENANCE.md.
          console.error(
            'join: orphan account left after failed redemption',
            created.user.id,
            deleteError.message,
          )
        }
        if (redeemError) throw redeemError
        return json(req, 200, redeemed)
      }
      return json(req, 200, { ok: true })
    }

    return json(req, 400, { ok: false, error: 'bad_request' })
  } catch (error) {
    console.error('join failed', error instanceof Error ? error.message : error)
    return json(req, 500, { ok: false, error: 'server_error' })
  }
})
