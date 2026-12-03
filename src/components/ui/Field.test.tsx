import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Field } from './Field'
import { Input } from './Input'

describe('Field', () => {
  it('associates label, hint and error for assistive tech', () => {
    const { rerender } = render(
      <Field label="Correo" hint="Tu correo de trabajo">
        <Input />
      </Field>,
    )
    const input = screen.getByLabelText('Correo')
    expect(input).toHaveAccessibleDescription('Tu correo de trabajo')
    expect(input).not.toHaveAttribute('aria-invalid')

    rerender(
      <Field label="Correo" error="Introduce un correo válido">
        <Input />
      </Field>,
    )
    expect(screen.getByLabelText('Correo')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('Introduce un correo válido')
  })
})
