import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { CheckCircle2, Info, XCircle } from 'lucide-react'
import { cn } from '@/lib/cn'

type ToastTone = 'success' | 'error' | 'info'
interface ToastItem {
  id: number
  tone: ToastTone
  message: string
  action?: { label: string; onClick: () => void } | undefined
}

interface ToastApi {
  show: (
    message: string,
    opts?: { tone?: ToastTone; action?: ToastItem['action']; durationMs?: number },
  ) => void
}

const ToastContext = createContext<ToastApi | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => setItems((all) => all.filter((t) => t.id !== id)), [])

  const show = useCallback<ToastApi['show']>(
    (message, opts) => {
      const id = nextId.current++
      setItems((all) => [
        ...all.slice(-2),
        { id, message, tone: opts?.tone ?? 'success', action: opts?.action },
      ])
      window.setTimeout(() => dismiss(id), opts?.durationMs ?? (opts?.action ? 6000 : 3500))
    },
    [dismiss],
  )

  const api = useMemo(() => ({ show }), [show])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+5rem)] z-50 flex flex-col items-center gap-2 px-4 lg:bottom-6"
      >
        {items.map((t) => {
          const Icon = t.tone === 'success' ? CheckCircle2 : t.tone === 'error' ? XCircle : Info
          return (
            <div
              key={t.id}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className="pointer-events-auto flex w-full max-w-sm animate-toast-in items-center gap-3 rounded-xl bg-surface px-4 py-3.5 text-[0.9375rem] font-medium text-fg shadow-lg ring-1 ring-border"
            >
              <Icon
                className={cn(
                  'size-5 shrink-0',
                  t.tone === 'success' && 'text-success',
                  t.tone === 'error' && 'text-danger',
                )}
                aria-hidden
              />
              <span className="flex-1">{t.message}</span>
              {t.action && (
                <button
                  type="button"
                  className="-my-2 -mr-2 min-h-11 rounded-full px-3.5 font-semibold text-accent hover:bg-primary-soft"
                  onClick={() => {
                    t.action?.onClick()
                    dismiss(t.id)
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}
