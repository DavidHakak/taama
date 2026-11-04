'use client'

import React from 'react'
import { Calendar } from 'lucide-react'
import { formatDate } from '@/utils/dates'

interface DateInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value'> {
  /** `YYYY-MM-DD`, same as a native date input. */
  value: string
}

/**
 * A native date input draws its value in the browser's own locale, and CSS can't
 * change that. So the real input sits invisibly on top, keeping its picker and its
 * `required`/`min` validation, and the value is drawn underneath as dd/mm/yy.
 * `className` styles the visible box.
 */
export function DateInput({ value, className = '', ...inputProps }: DateInputProps) {
  return (
    <div
      className={`relative flex items-center justify-between gap-2 focus-within:border-amber-500 focus-within:ring-1 focus-within:ring-amber-500 has-[:disabled]:opacity-50 ${className}`}
    >
      <span className={value ? undefined : 'text-zinc-500'}>{value ? formatDate(value) : 'dd/mm/yy'}</span>
      <Calendar className="h-4 w-4 shrink-0 text-zinc-500" />
      <input
        {...inputProps}
        type="date"
        value={value}
        onClick={(e) => e.currentTarget.showPicker?.()}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
    </div>
  )
}
