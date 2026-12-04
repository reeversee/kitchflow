import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowLeft, ArrowUp, BookOpen, Plus, Trash2 } from 'lucide-react'
import {
  Alert,
  Button,
  EmptyState,
  Field,
  IconButton,
  Input,
  ListSkeleton,
  SegmentedControl,
  Select,
  Switch,
  Textarea,
} from '@/components/ui'
import { useToast } from '@/components/ui/Toast'
import { ProductPicker } from '@/features/inventory/ProductPicker'
import { useActiveMembership } from '@/features/restaurant/RestaurantProvider'
import { parseQuantity } from '@/features/waste/stats'
import { rpcErrorCode } from '@/lib/errors'
import { useOperationId } from '@/lib/useOperationId'
import {
  recipeKeys,
  saveRecipe,
  useRecipeVersion,
  type RecipeDraft,
  type RecipeSummary,
  type RecipeVersion,
} from './api'
import { useRecipeContext, useRecipeError, type RecipeContext } from './display'
import type { Line } from './logic'

interface IngredientRow {
  key: string
  kind: Line['kind']
  product_id: string
  subrecipe_id: string
  name: string
  quantity: string
  unit_id: string
  note: string
}

interface StepRow {
  key: string
  body: string
  minutes: string
}

const newKey = () => crypto.randomUUID()
const emptyIngredient = (): IngredientRow => ({
  key: newKey(),
  kind: 'product',
  product_id: '',
  subrecipe_id: '',
  name: '',
  quantity: '',
  unit_id: '',
  note: '',
})
const emptyStep = (): StepRow => ({ key: newKey(), body: '', minutes: '' })
const text = (n: number | null) => (n === null ? '' : String(n).replace('.', ','))
const minutesOf = (raw: string) => {
  const s = raw.trim()
  if (!s) return null
  return /^\d{1,4}$/.test(s) && Number(s) <= 1440 ? Number(s) : Number.NaN
}

export function RecipeFormPage() {
  const { id } = useParams()
  const { t } = useTranslation()
  const ctx = useRecipeContext()
  const recipe = id ? ctx.recipeById.get(id) : undefined
  const version = useRecipeVersion(id ?? '', recipe?.current_version_id)

  if (ctx.isLoading || version.isLoading) return <ListSkeleton rows={6} />
  if (ctx.isError || version.isError) return <Alert tone="danger" title={t('states.errorTitle')} />
  if (id && (!recipe || !version.data || recipe.archived_at))
    return (
      <div className="flex flex-col gap-4">
        <BackLink to="/recipes" />
        <EmptyState icon={<BookOpen />} title={t('states.notFoundTitle')} />
      </div>
    )
  return <RecipeForm recipe={recipe} version={version.data ?? undefined} ctx={ctx} />
}

function BackLink({ to }: { to: string }) {
  const { t } = useTranslation()
  return (
    <Link
      to={to}
      aria-label={t('app.back')}
      className="-ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2"
    >
      <ArrowLeft className="size-5" aria-hidden />
    </Link>
  )
}

function RecipeForm({
  recipe,
  version,
  ctx,
}: {
  recipe: RecipeSummary | undefined
  version: RecipeVersion | undefined
  ctx: RecipeContext
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { restaurant_id: rid } = useActiveMembership()
  const errorMessage = useRecipeError()
  const operationId = useOperationId()

  // Fixed for the life of the form: the recipe id (new recipes) and the version it edits.
  const [recipeId] = useState(() => recipe?.id ?? crypto.randomUUID())
  const [expected] = useState(recipe ? recipe.current_version : null)
  const [name, setName] = useState(recipe?.name ?? '')
  const [category, setCategory] = useState(recipe?.category ?? '')
  const [isBase, setIsBase] = useState(recipe?.is_base ?? false)
  const [description, setDescription] = useState(version?.description ?? '')
  const [servings, setServings] = useState(version ? text(version.servings) : '')
  const [yieldQty, setYieldQty] = useState(text(version?.yield_quantity ?? null))
  const [yieldUnit, setYieldUnit] = useState(version?.yield_unit_id ?? '')
  const [prep, setPrep] = useState(text(version?.prep_minutes ?? null))
  const [cook, setCook] = useState(text(version?.cook_minutes ?? null))
  const [equipment, setEquipment] = useState(version?.equipment ?? '')
  const [storage, setStorage] = useState(version?.storage ?? '')
  const [notes, setNotes] = useState(version?.notes ?? '')
  const [ingredients, setIngredients] = useState<IngredientRow[]>(() =>
    version
      ? version.ingredients.map((i) => ({
          key: newKey(),
          kind: i.kind,
          product_id: i.product_id ?? '',
          subrecipe_id: i.subrecipe_id ?? '',
          name: i.name ?? '',
          quantity: text(i.quantity),
          unit_id: i.unit_id ?? '',
          note: i.note ?? '',
        }))
      : [emptyIngredient()],
  )
  const [steps, setSteps] = useState<StepRow[]>(() =>
    version
      ? version.steps.map((s) => ({ key: newKey(), body: s.body, minutes: text(s.minutes) }))
      : [emptyStep()],
  )
  const [error, setError] = useState<string | null>(null)

  const units = ctx.units.filter((u) => !u.archived_at || u.id === yieldUnit)
  const categories = useMemo(
    () => [...new Set(ctx.recipes.flatMap((r) => r.category ?? []))].toSorted(),
    [ctx.recipes],
  )

  const save = useMutation({
    mutationFn: (draft: RecipeDraft) =>
      // A new version id per distinct draft; the same draft retried keeps its id (idempotent).
      saveRecipe(rid, recipeId, operationId(JSON.stringify(draft)), expected, draft),
    onSuccess: (n) => {
      void queryClient.invalidateQueries({ queryKey: recipeKeys.all(rid) })
      toast.show(t('recipes.saved', { n }))
      navigate(`/recipes/${recipeId}`, { replace: true })
    },
    onError: (e) => {
      const code = rpcErrorCode(e)
      if (code === 'stale_version' || code === 'operation_conflict')
        void queryClient.invalidateQueries({ queryKey: recipeKeys.all(rid) })
      setError(errorMessage(e))
    },
  })

  const build = (): RecipeDraft | string => {
    if (name.trim().length < 2) return t('recipes.errors.invalid_name')
    const serv = parseQuantity(servings)
    if (!(serv > 0)) return t('recipes.errors.invalid_servings')
    const yq = yieldQty.trim() ? parseQuantity(yieldQty) : null
    if (yq !== null && !(yq > 0)) return t('recipes.errors.invalid_quantity')
    if ((yq === null) !== !yieldUnit) return t('recipes.errors.invalid_unit')
    const prepMin = minutesOf(prep)
    const cookMin = minutesOf(cook)
    if (Number.isNaN(prepMin) || Number.isNaN(cookMin)) return t('recipes.errors.invalid_minutes')

    const lines: RecipeDraft['ingredients'] = []
    for (const row of ingredients) {
      const subject =
        row.kind === 'product'
          ? row.product_id
          : row.kind === 'subrecipe'
            ? row.subrecipe_id
            : row.name.trim()
      // A row left completely empty is simply dropped.
      if (!subject && !row.quantity.trim() && !row.note.trim()) continue
      if (!subject) return t('recipes.errors.invalid_ingredient')
      const qty = row.quantity.trim() ? parseQuantity(row.quantity) : null
      if (qty !== null && !(qty > 0)) return t('recipes.errors.invalid_quantity')
      if (qty !== null && !row.unit_id) return t('recipes.errors.invalid_unit')
      lines.push({
        kind: row.kind,
        product_id: row.kind === 'product' ? row.product_id : null,
        subrecipe_id: row.kind === 'subrecipe' ? row.subrecipe_id : null,
        name: row.kind === 'text' ? row.name.trim() : null,
        quantity: qty,
        unit_id: qty !== null || row.kind !== 'text' ? row.unit_id || null : null,
        note: row.note.trim() || null,
      })
    }
    const stepList: RecipeDraft['steps'] = []
    for (const row of steps) {
      if (!row.body.trim() && !row.minutes.trim()) continue
      if (!row.body.trim()) return t('recipes.errors.invalid_step')
      const m = minutesOf(row.minutes)
      if (Number.isNaN(m)) return t('recipes.errors.invalid_minutes')
      stepList.push({ body: row.body.trim(), minutes: m })
    }
    return {
      name: name.trim(),
      category: category.trim() || null,
      is_base: isBase,
      description: description.trim() || null,
      servings: serv,
      yield_quantity: yq,
      yield_unit_id: yq !== null ? yieldUnit : null,
      prep_minutes: prepMin,
      cook_minutes: cookMin,
      equipment: equipment.trim() || null,
      storage: storage.trim() || null,
      notes: notes.trim() || null,
      ingredients: lines,
      steps: stepList,
    }
  }

  const patchIngredient = (key: string, patch: Partial<IngredientRow>) =>
    setIngredients((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const patchStep = (key: string, patch: Partial<StepRow>) =>
    setSteps((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  return (
    <form
      noValidate
      className="flex flex-col gap-5 pb-4"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        const draft = build()
        if (typeof draft === 'string') return setError(draft)
        save.mutate(draft)
      }}
    >
      <header className="flex items-center gap-2">
        <BackLink to={recipe ? `/recipes/${recipe.id}` : '/recipes'} />
        <h1 className="text-xl font-bold tracking-[-0.02em]">
          {recipe ? t('recipes.editTitle') : t('recipes.newTitle')}
        </h1>
      </header>

      <Field label={t('recipes.fields.name')}>
        <Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label={t('recipes.fields.category')} optionalLabel={t('app.optional')}>
        <Input
          value={category}
          maxLength={40}
          list="recipe-categories"
          placeholder={t('recipes.fields.categoryHint')}
          onChange={(e) => setCategory(e.target.value)}
        />
      </Field>
      <datalist id="recipe-categories">
        {categories.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </datalist>
      <Switch
        label={t('recipes.fields.isBase')}
        description={t('recipes.fields.isBaseHint')}
        checked={isBase}
        onChange={setIsBase}
      />
      <Field label={t('recipes.fields.description')} optionalLabel={t('app.optional')}>
        <Textarea
          value={description}
          maxLength={2000}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label={t('recipes.fields.servings')}>
          <Input
            inputMode="decimal"
            value={servings}
            onChange={(e) => setServings(e.target.value)}
          />
        </Field>
        <div />
        <Field label={t('recipes.fields.yield')} optionalLabel={t('app.optional')}>
          <Input
            inputMode="decimal"
            value={yieldQty}
            onChange={(e) => setYieldQty(e.target.value)}
          />
        </Field>
        <Field label={t('recipes.fields.yieldUnit')}>
          <Select value={yieldUnit} onChange={(e) => setYieldUnit(e.target.value)}>
            <option value="">—</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.symbol}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('recipes.fields.prep')} optionalLabel={t('app.optional')}>
          <Input inputMode="numeric" value={prep} onChange={(e) => setPrep(e.target.value)} />
        </Field>
        <Field label={t('recipes.fields.cook')} optionalLabel={t('app.optional')}>
          <Input inputMode="numeric" value={cook} onChange={(e) => setCook(e.target.value)} />
        </Field>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-lg font-bold">{t('recipes.sections.ingredients')}</legend>
        {ingredients.length === 0 && <p className="text-muted">{t('recipes.ingredient.none')}</p>}
        {ingredients.map((row, index) => (
          <IngredientEditor
            key={row.key}
            row={row}
            index={index}
            last={index === ingredients.length - 1}
            ctx={ctx}
            selfId={recipe?.id}
            onChange={(patch) => patchIngredient(row.key, patch)}
            onMove={(delta) => setIngredients((rows) => move(rows, index, delta))}
            onRemove={() => setIngredients((rows) => rows.filter((r) => r.key !== row.key))}
          />
        ))}
        <Button
          variant="secondary"
          disabled={ingredients.length >= 100}
          onClick={() => setIngredients((rows) => [...rows, emptyIngredient()])}
        >
          <Plus className="size-[1.125rem]" aria-hidden />
          {t('recipes.ingredient.add')}
        </Button>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-lg font-bold">{t('recipes.sections.steps')}</legend>
        {steps.length === 0 && <p className="text-muted">{t('recipes.step.none')}</p>}
        {steps.map((row, index) => {
          const n = index + 1
          return (
            <div
              key={row.key}
              className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
            >
              <Field label={t('recipes.fields.step', { n })}>
                <Textarea
                  value={row.body}
                  maxLength={1000}
                  onChange={(e) => patchStep(row.key, { body: e.target.value })}
                />
              </Field>
              <div className="flex items-end gap-2">
                <Field
                  label={t('recipes.fields.stepMinutes')}
                  optionalLabel={t('app.optional')}
                  className="w-32"
                >
                  <Input
                    inputMode="numeric"
                    value={row.minutes}
                    onChange={(e) => patchStep(row.key, { minutes: e.target.value })}
                  />
                </Field>
                <span className="flex-1" />
                <IconButton
                  label={t('recipes.step.up', { n })}
                  icon={<ArrowUp className="size-5" aria-hidden />}
                  disabled={index === 0}
                  onClick={() => setSteps((rows) => move(rows, index, -1))}
                />
                <IconButton
                  label={t('recipes.step.down', { n })}
                  icon={<ArrowDown className="size-5" aria-hidden />}
                  disabled={index === steps.length - 1}
                  onClick={() => setSteps((rows) => move(rows, index, 1))}
                />
                <IconButton
                  label={t('recipes.step.remove', { n })}
                  icon={<Trash2 className="size-5" aria-hidden />}
                  onClick={() => setSteps((rows) => rows.filter((r) => r.key !== row.key))}
                />
              </div>
            </div>
          )
        })}
        <Button
          variant="secondary"
          disabled={steps.length >= 60}
          onClick={() => setSteps((rows) => [...rows, emptyStep()])}
        >
          <Plus className="size-[1.125rem]" aria-hidden />
          {t('recipes.step.add')}
        </Button>
      </fieldset>

      <Field label={t('recipes.fields.equipment')} optionalLabel={t('app.optional')}>
        <Textarea
          value={equipment}
          maxLength={1000}
          onChange={(e) => setEquipment(e.target.value)}
        />
      </Field>
      <Field label={t('recipes.fields.storage')} optionalLabel={t('app.optional')}>
        <Textarea value={storage} maxLength={1000} onChange={(e) => setStorage(e.target.value)} />
      </Field>
      <Field label={t('recipes.fields.notes')} optionalLabel={t('app.optional')}>
        <Textarea value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
      </Field>

      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" block loading={save.isPending}>
        {t('app.save')}
      </Button>
    </form>
  )
}

function move<T>(rows: T[], index: number, delta: number): T[] {
  const target = index + delta
  if (target < 0 || target >= rows.length) return rows
  const next = [...rows]
  ;[next[index], next[target]] = [next[target]!, next[index]!]
  return next
}

function IngredientEditor({
  row,
  index,
  last,
  ctx,
  selfId,
  onChange,
  onMove,
  onRemove,
}: {
  row: IngredientRow
  index: number
  last: boolean
  ctx: RecipeContext
  selfId: string | undefined
  onChange: (patch: Partial<IngredientRow>) => void
  onMove: (delta: number) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const products = useMemo(
    () =>
      [...ctx.productName]
        .filter(([id]) => id === row.product_id || ctx.activeProducts.has(id))
        .map(([id, name]) => ({ id, name }))
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    [ctx.productName, ctx.activeProducts, row.product_id],
  )
  // Sub-recipes: other live recipes with a saved version (bases first).
  const subrecipes = ctx.recipes
    .filter(
      (r) =>
        r.id !== selfId && r.current_version_id && (!r.archived_at || r.id === row.subrecipe_id),
    )
    .toSorted((a, b) => Number(b.is_base) - Number(a.is_base) || a.name.localeCompare(b.name))
  const units = ctx.units.filter((u) => !u.archived_at || u.id === row.unit_id)
  const label =
    (row.kind === 'product'
      ? ctx.productName.get(row.product_id)
      : row.kind === 'subrecipe'
        ? ctx.recipeById.get(row.subrecipe_id)?.name
        : row.name.trim()) || `#${index + 1}`

  return (
    <div
      role="group"
      aria-label={t('recipes.ingredient.label', { n: index + 1 })}
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
    >
      <SegmentedControl
        label={t('recipes.sections.ingredients')}
        hideLabel
        value={row.kind}
        onChange={(kind) => onChange({ kind })}
        options={[
          { value: 'product', label: t('recipes.ingredient.product') },
          { value: 'subrecipe', label: t('recipes.ingredient.subrecipe') },
          { value: 'text', label: t('recipes.ingredient.text') },
        ]}
      />
      {row.kind === 'product' ? (
        <ProductPicker
          products={products}
          value={row.product_id}
          label={t('recipes.ingredient.product')}
          onChange={(id) =>
            onChange({
              product_id: id,
              // The product's base unit is the natural default; an explicit choice is kept.
              unit_id: row.unit_id || ctx.productBaseUnit.get(id) || '',
            })
          }
        />
      ) : row.kind === 'subrecipe' ? (
        <Field label={t('recipes.ingredient.subrecipe')}>
          <Select
            value={row.subrecipe_id}
            onChange={(e) => onChange({ subrecipe_id: e.target.value })}
          >
            <option value="">{t('recipes.ingredient.chooseSubrecipe')}</option>
            {subrecipes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
                {r.archived_at ? ` ${t('recipes.ingredient.archived')}` : ''}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <Field label={t('recipes.ingredient.text')}>
          <Input
            value={row.name}
            maxLength={120}
            placeholder={t('recipes.ingredient.textPlaceholder')}
            onChange={(e) => onChange({ name: e.target.value })}
          />
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('recipes.fields.quantity')}>
          <Input
            inputMode="decimal"
            value={row.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
          />
        </Field>
        <Field label={t('recipes.fields.unit')}>
          <Select value={row.unit_id} onChange={(e) => onChange({ unit_id: e.target.value })}>
            <option value="">—</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.symbol}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label={t('recipes.fields.note')} optionalLabel={t('app.optional')}>
        <Input
          value={row.note}
          maxLength={200}
          placeholder={t('recipes.fields.notePlaceholder')}
          onChange={(e) => onChange({ note: e.target.value })}
        />
      </Field>
      <div className="flex justify-end gap-1">
        <IconButton
          label={t('recipes.ingredient.up', { name: label })}
          icon={<ArrowUp className="size-5" aria-hidden />}
          disabled={index === 0}
          onClick={() => onMove(-1)}
        />
        <IconButton
          label={t('recipes.ingredient.down', { name: label })}
          icon={<ArrowDown className="size-5" aria-hidden />}
          disabled={last}
          onClick={() => onMove(1)}
        />
        <IconButton
          label={t('recipes.ingredient.remove', { name: label })}
          icon={<Trash2 className="size-5" aria-hidden />}
          onClick={onRemove}
        />
      </div>
    </div>
  )
}
