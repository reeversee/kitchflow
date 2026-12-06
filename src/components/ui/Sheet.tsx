import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { IconButton } from './IconButton'

interface SheetProps {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  closeLabel: string
}

/**
 * Modal built on native <dialog>: focus trap, Esc to close, inert background and top layer come
 * from the browser (Safari ≥15.4). Bottom sheet on phones (thumb reach), centred dialog on wider screens.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  closeLabel,
}: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    // Backdrop click closes; keyboard users get Esc natively from <dialog>.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        // Click on the backdrop (the dialog element itself) closes.
        if (e.target === ref.current) onClose()
      }}
      className={cn(
        'm-0 mt-auto w-full max-w-none bg-transparent p-0 text-fg backdrop:animate-fade-in',
        'sm:m-auto sm:max-w-lg',
      )}
    >
      {open && (
        <div
          className={cn(
            'flex max-h-[92dvh] animate-sheet-in flex-col rounded-t-2xl bg-surface pb-safe shadow-lg',
            'sm:max-h-[85dvh] sm:rounded-2xl sm:pb-0',
          )}
        >
          <div
            className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-border-strong sm:hidden"
            aria-hidden
          />
          <header className="flex items-start justify-between gap-3 px-5 pt-3 sm:pt-5">
            <div className="flex flex-col gap-1 pt-2">
              <h2 id={titleId} className="text-xl font-semibold tracking-[-0.015em]">
                {title}
              </h2>
              {description && <div className="text-sm text-muted">{description}</div>}
            </div>
            <IconButton
              label={closeLabel}
              icon={<X className="size-5" />}
              onClick={onClose}
              className="-mr-2"
            />
          </header>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && (
            <footer className="flex flex-col-reverse gap-2 border-t border-border px-5 pt-4 pb-5 sm:flex-row sm:justify-end">
              {footer}
            </footer>
          )}
        </div>
      )}
    </dialog>
  )
}
