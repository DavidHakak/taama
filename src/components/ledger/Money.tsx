import { formatMoney } from '@/utils/money'

interface MoneyProps {
  /** אגורות */
  value: number
  whole?: boolean
  className?: string
  style?: React.CSSProperties
}

/** סכום בש"ח. dir="ltr" כדי שסימן המינוס והשקל לא יתהפכו בתוך טקסט עברי */
export default function Money({ value, whole, className = '', style }: MoneyProps) {
  return (
    <span dir="ltr" className={`font-mono tabular-nums whitespace-nowrap ${className}`} style={style}>
      {formatMoney(value, { whole })}
    </span>
  )
}
