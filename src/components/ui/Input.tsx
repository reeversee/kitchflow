import {
  forwardRef,
  useState,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { Eye, EyeOff, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/cn'

// 16px minimum font size: prevents iOS Safari from zooming into focused fields.
export const controlClass = cn(
  'w-full rounded-md border border-border-strong bg-surface px-3.5 text-base text-fg shadow-xs',
  'placeholder:text-subtle transition-[border-color,box-shadow] duration-150',
  'hover:border-muted/60 focus:border-primary focus:ring-3 focus:ring-primary/20 focus:outline-none',
  'aria-[invalid=true]:border-danger aria-[invalid=true]:focus:ring-danger/20',
  'disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted',
)

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...rest }, ref) {
    return <input ref={ref} className={cn(controlClass, 'h-12', className)} {...rest} />
  },
)

interface PasswordInputProps extends InputHTMLAttributes<HTMLInputElement> {
  showLabel: string
  hideLabel: string
}

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  function PasswordInput({ className, showLabel, hideLabel, ...rest }, ref) {
    const [visible, setVisible] = useState(false)
    return (
      <div className="relative">
        <input
          ref={ref}
          type={visible ? 'text' : 'password'}
          className={cn(controlClass, 'h-12 pr-12', className)}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? hideLabel : showLabel}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-md text-muted hover:text-fg"
        >
          {visible ? (
            <EyeOff className="size-5" aria-hidden />
          ) : (
            <Eye className="size-5" aria-hidden />
          )}
        </button>
      </div>
    )
  },
)

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, children, ...rest }, ref) {
    return (
      <div className="relative">
        <select
          ref={ref}
          className={cn(controlClass, 'h-12 appearance-none pr-10', className)}
          {...rest}
        >
          {children}
        </select>
        <ChevronDown
          className="pointer-events-none absolute top-1/2 right-3 size-5 -translate-y-1/2 text-muted"
          aria-hidden
        />
      </div>
    )
  },
)

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn(controlClass, 'min-h-24 py-3', className)} {...rest} />
})
