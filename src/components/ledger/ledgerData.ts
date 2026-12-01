// טעינת נתוני הכרטסת עם ה-client של הדפדפן (RLS חל). משותף לכרטסת, לרשימת הלקוחות,
// לדוחות, לדף החשבון ולאזהרת החוב בעורך ההזמנה.

import type { createClient } from '@/utils/supabase/client'
import { CUSTOMER_COLUMNS, type Customer } from '@/components/customers/CustomerFormModal'
import {
  buildCustomerLedger,
  type CustomerLedger,
  type LedgerOptions,
  type LedgerOrder,
  type LedgerPayment,
} from '@/utils/ledger'

type Supabase = ReturnType<typeof createClient>

export const LEDGER_ORDER_COLUMNS =
  'id, customer_id, client_name, event_date, status, created_at, client_total, payment_terms, payment_due_date, invoice_number, invoice_date, invoice_allocation_number, issues_receipt, vat_rate, prices_include_vat'

export const LEDGER_PAYMENT_COLUMNS =
  'id, customer_id, payment_date, amount, method, reference, installments, check_due_date, receipt_number, notes, created_at, payment_allocations ( id, payment_id, order_id, amount )'

const LEDGER_CUSTOMER_SELECT = `
  ${CUSTOMER_COLUMNS},
  orders ( ${LEDGER_ORDER_COLUMNS} ),
  customer_payments ( ${LEDGER_PAYMENT_COLUMNS} )
`

export interface LedgerCustomerRow extends Customer {
  orders: LedgerOrder[]
  customer_payments: LedgerPayment[]
}

/** לקוח אחד עם כל האירועים והתשלומים שלו, או null כשאינו קיים */
export async function fetchCustomerLedgerData(supabase: Supabase, customerId: string): Promise<LedgerCustomerRow | null> {
  const { data, error } = await supabase
    .from('customers')
    .select(LEDGER_CUSTOMER_SELECT)
    .eq('id', customerId)
    .maybeSingle()
  if (error) throw error
  return (data as unknown as LedgerCustomerRow | null) ?? null
}

/** כל לקוחות הקייטרינג, עם האירועים והתשלומים של כל אחד */
export async function fetchAllLedgerData(supabase: Supabase): Promise<LedgerCustomerRow[]> {
  const { data, error } = await supabase
    .from('customers')
    .select(LEDGER_CUSTOMER_SELECT)
    .eq('is_catering', true)
    .order('name', { ascending: true })
  if (error) throw error
  return (data as unknown as LedgerCustomerRow[]) ?? []
}

export function ledgerFor(row: LedgerCustomerRow, options: LedgerOptions): CustomerLedger {
  return buildCustomerLedger(
    { customer: row, orders: row.orders ?? [], payments: row.customer_payments ?? [] },
    options
  )
}

/* ------------------------------ הגדרות עסק ------------------------------ */

export interface BusinessSettings {
  taxStatus: 'exempt' | 'licensed'
  vatRate: number
  /** YYYY-MM-DD, או ריק כשעדיין עוסק פטור */
  licensedSince: string
  businessName: string
  businessTaxId: string
  businessPhone: string
  businessEmail: string
  paymentInstructions: string
}

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  taxStatus: 'exempt',
  vatRate: 18,
  licensedSince: '',
  businessName: 'קייטרינג טעמא',
  businessTaxId: '',
  businessPhone: '',
  businessEmail: '',
  paymentInstructions: '',
}

/** מפתחות business_settings במסד מול השדות כאן */
export const BUSINESS_SETTING_KEYS: Record<keyof BusinessSettings, string> = {
  taxStatus: 'tax_status',
  vatRate: 'vat_rate',
  licensedSince: 'licensed_since',
  businessName: 'business_name',
  businessTaxId: 'business_tax_id',
  businessPhone: 'business_phone',
  businessEmail: 'business_email',
  paymentInstructions: 'payment_instructions',
}

export async function fetchBusinessSettings(supabase: Supabase): Promise<BusinessSettings> {
  const { data, error } = await supabase.from('business_settings').select('key, value')
  if (error) throw error
  const values = new Map((data ?? []).map((row: { key: string; value: string }) => [row.key, row.value]))
  const get = (field: keyof BusinessSettings) => values.get(BUSINESS_SETTING_KEYS[field])
  const vatRate = Number(get('vatRate'))
  return {
    taxStatus: get('taxStatus') === 'licensed' ? 'licensed' : 'exempt',
    vatRate: Number.isFinite(vatRate) && vatRate > 0 ? vatRate : DEFAULT_BUSINESS_SETTINGS.vatRate,
    licensedSince: get('licensedSince') ?? '',
    businessName: get('businessName') || DEFAULT_BUSINESS_SETTINGS.businessName,
    businessTaxId: get('businessTaxId') ?? '',
    businessPhone: get('businessPhone') ?? '',
    businessEmail: get('businessEmail') ?? '',
    paymentInstructions: get('paymentInstructions') ?? '',
  }
}

/**
 * המע"מ לאירוע חדש: 0 לעוסק פטור או לאירוע שלפני תחילת העוסק המורשה. לחברה המחיר
 * שמוזן הוא לפני מע"מ, ללקוח פרטי הוא כולל (כך גם apply_vat_from_date במסד).
 */
export function vatSnapshotFor(
  settings: BusinessSettings,
  eventDate: string,
  customerType: 'private' | 'company' | null | undefined
): { vat_rate: number; prices_include_vat: boolean } {
  const licensed =
    settings.taxStatus === 'licensed' && (!settings.licensedSince || !eventDate || eventDate >= settings.licensedSince)
  if (!licensed) return { vat_rate: 0, prices_include_vat: true }
  return { vat_rate: settings.vatRate, prices_include_vat: customerType !== 'company' }
}

/** הודעת שגיאה קריאה מ-PostgREST/RPC (השגיאות מהפונקציות במסד כבר בעברית) */
export function errorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message: unknown }).message === 'string') {
    return (err as { message: string }).message || fallback
  }
  return fallback
}
