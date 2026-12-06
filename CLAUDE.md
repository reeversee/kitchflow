# KitchFlow — instructions for AI agents (Claude Code)

KitchFlow is a PWA for professional kitchen operations (inventory, purchase needs, tasks, HACCP,
recipes…). Owner: a cook in Tenerife. Real use, multi-year horizon, **0 €/month operating budget**.
The master specification lives in the owner's original prompt; its durable distillation is in
`docs/PRODUCT.md`. Current state and next action: **`docs/PROJECT_STATUS.md` — read it first.**

## Non-negotiables (priority order)
1. Security → 2. Data integrity → 3. Zero cost → 4. Ease of use → 5. Reliability → 6. Performance
→ 7. Maintainability → 8. Accessibility → 9. Visual design → 10. Extra features.

- Never add paid services, trials, or anything that needs a credit card. Check `docs/COSTS.md`.
- Never put the Supabase service_role key (or any secret) in frontend code or `VITE_*` vars.
- Every tenant table: RLS enabled + explicit policies + PGlite tests (cross-tenant + per role).
- Sensitive writes go through SECURITY DEFINER RPCs with `set search_path = ''`, deriving the
  caller from `auth.uid()` and re-checking membership/role. Never trust a client `restaurant_id`.
- UI permission checks (`src/lib/permissions.ts`) are cosmetic; the DB is the boundary.
- No fake data or fake metrics in production paths. Unbuilt modules show the honest "planned" page.
- Out of scope unless the owner approves: POS, finance/ERP, invoicing, delivery, marketplace,
  automatic purchasing, payroll, reservations, social features.

## Owner decisions (2026-12-03)
- No transactional e-mail: invitation code = identity verification; password reset via one-time
  code issued in-app by admin/head chef (Edge Functions `join`, `reset-password`).
- No Docker: SQL/RLS tests run on PGlite (`npm run test:db`); app runs against Supabase cloud.
- UI in **Spanish and Italian** from day one; each user picks; restaurant has a default.

## Stack & commands
React 19 + Vite 8 + TypeScript 7 (strict) + Tailwind 4 + React Router 8 + TanStack Query 5 +
RHF + Zod 4 + i18next. Supabase (Postgres, Auth, Edge Functions). Lint: oxlint (typescript-eslint
does not support TS 7 yet). Tests: Vitest (unit + PGlite db), Playwright (e2e with mocked API).

```
npm run dev          # local app (needs .env.local)
npm run check        # typecheck + lint + format + all tests + build  ← run before every commit
npm run test:db      # migrations + RLS security tests on PGlite
npm run test:e2e     # Playwright (builds with --mode e2e, mocked Supabase)
```

## Conventions
- Code, identifiers, comments in English. UI strings only via i18n: add keys to
  `src/locales/es.ts` (source) AND `src/locales/it.ts` (type-checked parity + test).
- Feature folders in `src/features/<feature>/` (api.ts, pages, components). Shared UI in
  `src/components/ui` (design system — reuse before creating). Tokens in `src/styles/index.css`.
- Touch targets ≥ 44px, inputs ≥ 16px font, states never by colour alone, no modals-in-modals.
- Migrations: new file `supabase/migrations/<timestamp>_<name>.sql`, never edit an applied one.
- Navigation registry: `src/app/modules.tsx` (flip `status` to `available` when a module ships).
- Commit routine work after `npm run check` passes; ask before destructive/external actions.

## Docs map
`docs/ARCHITECTURE.md` · `docs/DATABASE.md` · `docs/PERMISSIONS.md` · `docs/SECURITY.md` ·
`docs/DESIGN_SYSTEM.md` · `docs/TESTING.md` · `docs/DEPLOYMENT.md` · `docs/BACKUP.md` ·
`docs/BRAND_GUIDELINES.md` · `docs/UI_UX_GUIDELINES.md` · `docs/ASSET_LICENSES.md` ·
`docs/COSTS.md` · `docs/COMPATIBILITY.md` · `docs/DECISIONS.md` · `docs/ROADMAP.md` · `docs/MAINTENANCE.md` ·
`docs/USER_GUIDE.md` · `docs/PRIVACY.md` · `AGENTS.md` (collaboration with Codex).

Update `docs/PROJECT_STATUS.md` at the end of every work block.
