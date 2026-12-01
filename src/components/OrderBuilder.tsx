'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import {
  aggregateOrderIngredients,
  countSplitCourses,
  DISH_COMPONENTS_SELECT,
  dishCostForPortions,
  dishCostPerPortion,
  dishServedPortions,
  isCompositeDish,
  orderPrepLines,
  type AggregatedIngredient,
} from '@/utils/costing'
import {
  ClipboardList,
  User,
  Plus,
  Trash2,
  DollarSign,
  Loader2,
  AlertCircle,
  X,
  Beef,
  PlusCircle,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  ChefHat,
  Check,
  ShoppingCart,
  Wallet,
  CalendarClock,
  Printer,
  Building2,
  Phone,
  Mail,
  Receipt,
  UserPlus,
  Edit2,
} from 'lucide-react'
import Link from 'next/link'
import { CustomSelect } from '@/components/ui/CustomSelect'
import { AnchoredDropdown } from '@/components/ui/AnchoredDropdown'
import { DateInput } from '@/components/ui/DateInput'
import { formatDate, todayIso } from '@/utils/dates'
import { DEFAULT_DISH_CATEGORIES, DEFAULT_INGREDIENT_CATEGORIES, collectCategories, inCategory, isOnMenu, normalizeCategory } from '@/utils/categories'
import CustomerFormModal, { CUSTOMER_COLUMNS, CUSTOMER_TYPE_LABELS, type Customer } from '@/components/customers/CustomerFormModal'
import { CompositeBreakdown, PrepLineRow } from '@/components/OrderPrepParts'
import CustomerDebtWarning from '@/components/ledger/CustomerDebtWarning'
import InvoiceModal from '@/components/ledger/InvoiceModal'
import Money from '@/components/ledger/Money'
import OrderPaymentsPanel from '@/components/ledger/OrderPaymentsPanel'
import PaymentTermsSelect from '@/components/ledger/PaymentTermsSelect'
import RecordPaymentModal, { type SavedPaymentResult } from '@/components/ledger/RecordPaymentModal'
import {
  DEFAULT_BUSINESS_SETTINGS,
  errorMessage,
  fetchBusinessSettings,
  fetchCustomerLedgerData,
  ledgerFor,
  vatSnapshotFor,
  type BusinessSettings,
  type LedgerCustomerRow,
} from '@/components/ledger/ledgerData'
import { orderChargeTotal, orderDueDate, vatBreakdown } from '@/utils/ledger'
import { formatMoney } from '@/utils/money'

interface DishIngredientLine {
  quantity: number
  ingredients: {
    id: string
    name: string
    unit: string
    category?: string | null
    cost_per_unit: number
  }
}

// תתי-המנות של מנה מורכבת (שולחן שוק), עם מספר מנות לכל מנה של ההורה.
// תת-מנה יכולה להכיל בעצמה תתי-מנות (לחמניית שניצל › לחמניות ביס)
interface DishComponentLine {
  quantity: number
  component: {
    id: string
    name: string
    category: string | null
    dish_ingredients: DishIngredientLine[]
    dish_components?: DishComponentLine[]
  } | null
}

interface Dish {
  id: string
  name: string
  category: string
  is_menu_item: boolean
  dish_ingredients: DishIngredientLine[]
  dish_components?: DishComponentLine[]
}

interface OrderBuilderProps {
  orderId?: string
  /** לקוח שנבחר מראש באירוע חדש (למשל מתוך כרטסת הלקוח) */
  initialCustomerId?: string
}

interface SelectedDishItem {
  dishId: string
  isPrepared?: boolean
}

// קטגוריית המשימות שאליה נכנס מעקב התשלום של אירוע שהושלם
const PAYMENT_TASK_CATEGORY = 'קייטרינג'

export default function OrderBuilder({ orderId, initialCustomerId }: OrderBuilderProps) {
  const router = useRouter()
  // Shopping list: the item whose dishes popup is open, and the dish being opened from it
  const [usageItem, setUsageItem] = useState<AggregatedIngredient | null>(null)
  const [openingDishId, setOpeningDishId] = useState<string | null>(null)
  const supabase = createClient()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [dishesList, setDishesList] = useState<Dish[]>([])
  const [ingredientsCatalog, setIngredientsCatalog] = useState<any[]>([])

  const [customers, setCustomers] = useState<Customer[]>([])

  // Form States
  const [clientName, setClientName] = useState('')
  const [customerId, setCustomerId] = useState('')
  // null = טרם נבחר; חובה לבחור לפני שמירה
  const [issuesReceipt, setIssuesReceipt] = useState<boolean | null>(null)
  const [eventDate, setEventDate] = useState('')
  const [status, setStatus] = useState('Draft')
  const [portions, setPortions] = useState<number>(10)
  const [selectedDishes, setSelectedDishes] = useState<SelectedDishItem[]>([])
  const [saving, setSaving] = useState(false)

  // מצב פתיחה/כיווץ של מקטעי העמוד (כדי לקצר עמוד ארוך).
  // הכול מתחיל מכווץ, גם באירוע חדש וגם בעריכת אירוע קיים, כדי שהמשתמש
  // יבחר במה לפתוח ולא יקבל עמוד מלא.
  const [openSections, setOpenSections] = useState({
    prep: false,
    details: false,
    pricing: false,
    payments: false,
    dishes: false,
    shopping: false,
  })
  const toggleSection = (key: keyof typeof openSections) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }))

  // דיש שכרגע נשמר עבורו סטטוס הכנה (לחיווי טעינה)
  const [prepSavingDishId, setPrepSavingDishId] = useState<string | null>(null)
  // תתי-מנות שכבר הוכנו בהזמנה הזו (מנה שנבחרה בהזמנה עצמה נשמרת ב-selectedDishes)
  const [preparedComponents, setPreparedComponents] = useState<Set<string>>(new Set())

  // מעקב רכש: מזהי חומרי הגלם שכבר נרכשו עבור האירוע (+ חיווי שמירה לשורה)
  const [purchasedIngredients, setPurchasedIngredients] = useState<Set<string>>(new Set())
  const [purchaseSavingId, setPurchaseSavingId] = useState<string | null>(null)

  // Quote States
  const [quoteBasePrice, setQuoteBasePrice] = useState<number>(75)
  const [quoteStartersExtra, setQuoteStartersExtra] = useState<number>(0)
  const [quotePortionDiscount, setQuotePortionDiscount] = useState<number>(0)
  const [quoteGlobalDiscount, setQuoteGlobalDiscount] = useState<number>(0)
  const [quoteDeliveryType, setQuoteDeliveryType] = useState<string>('self')
  const [quoteDeliveryPrice, setQuoteDeliveryPrice] = useState<number>(0)
  const [actualCost, setActualCost] = useState<number | ''>('')

  const [initialStatus, setInitialStatus] = useState<string | null>(null)

  // כרטסת: תנאי תשלום ומועד לאירוע (null / '' = לפי הלקוח / מחושב), מע"מ, והכרטסת של הלקוח שנבחר
  const [orderPaymentTerms, setOrderPaymentTerms] = useState<string | null>(null)
  const [paymentDueOverride, setPaymentDueOverride] = useState('')
  const [invoiceDate, setInvoiceDate] = useState<string | null>(null)
  // אירוע קיים שומר את תמונת המצב של המע"מ שלו; לאירוע חדש היא נגזרת מהגדרות העסק
  const [storedVat, setStoredVat] = useState<{ vat_rate: number; prices_include_vat: boolean } | null>(null)
  const [includeVatChoice, setIncludeVatChoice] = useState<boolean | null>(null)
  const [businessSettings, setBusinessSettings] = useState<BusinessSettings>(DEFAULT_BUSINESS_SETTINGS)
  const [ledgerRow, setLedgerRow] = useState<LedgerCustomerRow | null>(null)
  const [ledgerVersion, setLedgerVersion] = useState(0)
  // markPaid: נפתח מלחיצה על "שולם"; paymentId: עריכת תשלום קיים (למשל השלמת פרטים לתשלום היסטורי)
  const [paymentModal, setPaymentModal] = useState<{ markPaid: boolean; paymentId?: string | null } | null>(null)
  const [invoiceOpen, setInvoiceOpen] = useState(false)
  const [statusNotice, setStatusNotice] = useState<string | null>(null)

  // מעקב תשלום: נשאל פעם אחת כשהאירוע עובר ל"הושלם", והמשימה נוצרת בשמירה.
  // `paymentTaskExists` נטען מהמסד כדי שלא ייווצרו שתי משימות על אותו אירוע.
  const [paymentTaskExists, setPaymentTaskExists] = useState(false)
  const [paymentAskOpen, setPaymentAskOpen] = useState(false)
  const [paymentDateOpen, setPaymentDateOpen] = useState(false)
  const [paymentDateInput, setPaymentDateInput] = useState('')
  const [paymentDateError, setPaymentDateError] = useState<string | null>(null)
  const [pendingPaymentDue, setPendingPaymentDue] = useState<string | null>(null)
  const [paymentAskDismissed, setPaymentAskDismissed] = useState(false)

  // Modal states
  const [summarySelectedDishes, setSummarySelectedDishes] = useState<string[]>([])

  // חלון לקוח: יצירת לקוח חדש מתוך ההזמנה, או עריכת הלקוח שנבחר
  const [customerModalOpen, setCustomerModalOpen] = useState(false)
  const [customerModalName, setCustomerModalName] = useState('')
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null)

  // Combobox dropdown state
  const [activeDropdown, setActiveDropdown] = useState<number | null>(null)
  // Trigger of the row whose dish popover is open — the portalled dropdown
  // anchors to it instead of living inside the clipped card.
  const dishTriggerRef = useRef<HTMLButtonElement | null>(null)
  const [dishSearch, setDishSearch] = useState('')

  const hasStartersSelected = selectedDishes.some((sd) => {
    const d = dishesList.find((dish) => dish.id === sd.dishId)
    return d?.category === 'ראשונות'
  })

  // תוספת הראשונות מתעדכנת רק כשבחירת הראשונות משתנה — לא בכל טעינה, כדי שאירוע
  // שנשמר בלי השדרוג לא יחזור אליו בשקט (ואז הסכום בטופס יהיה שונה מהכרטסת)
  const prevHasStarters = useRef<boolean | null>(null)
  useEffect(() => {
    if (loading || dishesList.length === 0) return
    if (prevHasStarters.current !== null && prevHasStarters.current !== hasStartersSelected) {
      setQuoteStartersExtra(hasStartersSelected ? 15 : 0)
    }
    prevHasStarters.current = hasStartersSelected
  }, [hasStartersSelected, loading, dishesList.length])

  const isLocked = orderId !== undefined && initialStatus === 'Paid'

  useEffect(() => {
    async function init() {
      try {
        setLoading(true)

        // 1. Fetch all available dishes with their ingredients and ingredient costs
        const { data: dishesData, error: dishesError } = await supabase
          .from('dishes')
          .select(`
            id,
            name,
            category,
            is_menu_item,
            dish_ingredients (
              quantity,
              ingredients (
                id,
                name,
                unit,
                category,
                cost_per_unit
              )
            ),
            ${DISH_COMPONENTS_SELECT}
          `)
          .order('name', { ascending: true })

        if (dishesError) throw dishesError
        setDishesList(dishesData as unknown as Dish[] || [])

        // Fetch ingredients catalog
        const { data: ingredientsData, error: ingredientsError } = await supabase
          .from('ingredients')
          .select('id, name, unit, category, cost_per_unit')

        if (ingredientsError) throw ingredientsError
        setIngredientsCatalog(ingredientsData || [])

        const { data: customersData, error: customersError } = await supabase
          .from('customers')
          .select(CUSTOMER_COLUMNS)
          .order('name', { ascending: true })

        if (customersError) throw customersError
        setCustomers((customersData as Customer[]) || [])

        // הגדרות העסק (מע"מ לאירוע חדש). כשל כאן לא חוסם את עורך האירוע
        try {
          setBusinessSettings(await fetchBusinessSettings(supabase))
        } catch (settingsError) {
          console.error('Error loading business settings:', settingsError)
        }

        // 2. If editing, fetch the order and its selected dishes
        if (orderId) {
          const { data: orderData, error: orderError } = await supabase
            .from('orders')
            .select(`
              id,
              client_name,
              customer_id,
              issues_receipt,
              event_date,
              status,
              portions,
              quote_base_price,
              quote_starters_extra,
              quote_portion_discount,
              quote_global_discount,
              quote_delivery_type,
              quote_delivery_price,
              actual_cost,
              payment_terms,
              payment_due_date,
              invoice_date,
              vat_rate,
              prices_include_vat,
              order_dishes (
                dish_id,
                is_prepared
              )
            `)
            .eq('id', orderId)
            .single()

          if (orderError) throw orderError

          setClientName(orderData.client_name)
          setCustomerId(orderData.customer_id || '')
          setIssuesReceipt(orderData.issues_receipt ?? null)
          setEventDate(orderData.event_date)
          setStatus(orderData.status)
          setInitialStatus(orderData.status)
          setPortions(orderData.portions || 10)

          // ?? ולא ||: מחיר בסיס 0 שנשמר נשאר 0 ולא הופך בשקט ל-75
          setQuoteBasePrice(Number(orderData.quote_base_price ?? 75))
          setQuoteStartersExtra(Number(orderData.quote_starters_extra || 0))
          setQuotePortionDiscount(Number(orderData.quote_portion_discount || 0))
          setQuoteGlobalDiscount(Number(orderData.quote_global_discount || 0))
          setQuoteDeliveryType(orderData.quote_delivery_type || 'self')
          setQuoteDeliveryPrice(Number(orderData.quote_delivery_price || 0))
          setActualCost(orderData.actual_cost !== null && orderData.actual_cost !== undefined ? Number(orderData.actual_cost) : '')
          setOrderPaymentTerms(orderData.payment_terms ?? null)
          setPaymentDueOverride(orderData.payment_due_date ?? '')
          setInvoiceDate(orderData.invoice_date ?? null)
          setStoredVat({
            vat_rate: Number(orderData.vat_rate ?? 0),
            prices_include_vat: orderData.prices_include_vat ?? true,
          })

          const odRows = orderData.order_dishes || []
          setSelectedDishes(odRows.map((od: any) => ({ dishId: od.dish_id, isPrepared: !!od.is_prepared })))
          setSummarySelectedDishes(odRows.map((od: any) => od.dish_id))

          // מעקב רכש קיים עבור האירוע
          const { data: purchaseRows, error: purchaseError } = await supabase
            .from('order_purchases')
            .select('ingredient_id, is_purchased')
            .eq('order_id', orderId)

          if (purchaseError) throw purchaseError

          const { data: componentPrepRows, error: componentPrepError } = await supabase
            .from('order_component_prep')
            .select('dish_id, is_prepared')
            .eq('order_id', orderId)

          if (componentPrepError) throw componentPrepError

          // האם כבר קיים מעקב תשלום לאירוע הזה? נכשל בשקט כדי שמסד שטרם עבר
          // את מיגרציית order_id לא ישבור את טעינת האירוע כולו.
          const { data: existingPaymentTask, error: paymentTaskError } = await supabase
            .from('tasks')
            .select('id')
            .eq('order_id', orderId)
            .maybeSingle()

          if (paymentTaskError) {
            console.error('Error checking existing payment task:', paymentTaskError)
          } else {
            setPaymentTaskExists(!!existingPaymentTask)
          }

          setPreparedComponents(
            new Set(
              (componentPrepRows || [])
                .filter((r) => r.is_prepared)
                .map((r) => r.dish_id as string)
            )
          )

          setPurchasedIngredients(
            new Set(
              (purchaseRows || [])
                .filter((r) => r.is_purchased)
                .map((r) => r.ingredient_id as string)
            )
          )
        } else {
          // New order defaults: add an empty item
          setSelectedDishes([{ dishId: '' }])
          setPortions(10)
          setSummarySelectedDishes([])

          // נפתח מכרטסת לקוח: הלקוח כבר נבחר
          const preselected = ((customersData as Customer[]) || []).find((c) => c.id === initialCustomerId)
          if (preselected) {
            setCustomerId(preselected.id)
            setClientName(preselected.name)
          }
        }
      } catch (err: unknown) {
        console.error('Error initializing Order Builder:', err)
        setError(err instanceof Error ? err.message : 'שגיאה בטעינת נתוני ההזמנה')
      } finally {
        setLoading(false)
      }
    }

    init()
  }, [supabase, orderId, initialCustomerId])

  // הכרטסת של הלקוח שנבחר: מצב התשלום של האירוע, ואזהרת חוב/מסגרת אשראי
  useEffect(() => {
    if (!customerId) return
    let cancelled = false
    fetchCustomerLedgerData(supabase, customerId)
      .then((row) => {
        if (!cancelled) setLedgerRow(row)
      })
      .catch((err: unknown) => console.error('Error loading customer ledger:', err))
    return () => {
      cancelled = true
    }
  }, [supabase, customerId, ledgerVersion])

  const today = todayIso()
  const activeLedgerRow = ledgerRow && ledgerRow.id === customerId ? ledgerRow : null
  const customerLedger = useMemo(
    () => (activeLedgerRow ? ledgerFor(activeLedgerRow, { today }) : null),
    [activeLedgerRow, today]
  )
  const orderItem = orderId ? customerLedger?.items.find((i) => i.id === orderId) ?? null : null
  const orderHasPayments = (orderItem?.paid ?? 0) > 0

  // Dynamic cost calculation based on current form choices
  const getDynamicCostDetails = () => {
    // Reconstruct order_dishes structure for aggregation function
    const mockOrderDishes = selectedDishes
      .filter((sd) => sd.dishId)
      .map((sd) => {
        const fullDish = dishesList.find((d) => d.id === sd.dishId)
        return {
          dishes: fullDish,
        }
      })

    return aggregateOrderIngredients(mockOrderDishes, portions, ingredientsCatalog)
  }

  const { ingredients: aggregatedIngredients, grandTotal } = getDynamicCostDetails()

  // Revenue & Profit Math
  const basePrice = Number(quoteBasePrice || 0)
  const startersExtra = Number(quoteStartersExtra || 0)
  const portionDiscount = Number(quotePortionDiscount || 0)
  const globalDiscount = Number(quoteGlobalDiscount || 0)
  const deliveryPrice = Number(quoteDeliveryPrice || 0)
  const deliveryType = quoteDeliveryType || 'self'
  const portionsCount = Number(portions || 0)

  const finalPortionPrice = basePrice + (hasStartersSelected ? startersExtra : 0) - portionDiscount
  const portionsTotal = finalPortionPrice * portionsCount

  const selectedCustomer = customers.find((c) => c.id === customerId) || null

  // מע"מ: אירוע קיים — תמונת המצב שנשמרה בו; אירוע חדש — לפי הגדרות העסק, תאריך האירוע וסוג הלקוח
  const baseVat = storedVat ?? vatSnapshotFor(businessSettings, eventDate, selectedCustomer?.customer_type)
  const vatRate = baseVat.vat_rate
  const pricesIncludeVat = includeVatChoice ?? baseVat.prices_include_vat
  const chargeFields = {
    portions: portionsCount,
    quote_base_price: basePrice,
    quote_starters_extra: hasStartersSelected ? startersExtra : 0,
    quote_portion_discount: portionDiscount,
    quote_global_discount: globalDiscount,
    quote_delivery_type: deliveryType,
    quote_delivery_price: deliveryPrice,
    vat_rate: vatRate,
    prices_include_vat: pricesIncludeVat,
  }
  // סה"כ לתשלום לקוח באגורות — אותה נוסחה כמו orders.client_total במסד
  const clientCharge = orderChargeTotal(chargeFields)
  const chargeVat = vatBreakdown(chargeFields, clientCharge)
  // הרווחיות נמדדת לפני מע"מ: כשהמחירים כוללים מע"מ, מוציאים אותו מההכנסה
  const vatExtractFactor = vatRate > 0 && pricesIncludeVat ? 100 / (100 + vatRate) : 1

  // EXCLUDE shipping from revenue
  const quoteRevenue = (portionsTotal - globalDiscount) * vatExtractFactor
  const quoteShipping = deliveryType === 'delivery' ? deliveryPrice : 0
  const quoteGrandTotal = clientCharge / 100 // Total client payment (incl. VAT when there is any)

  // מועד התשלום של האירוע לפי התנאים (של האירוע או של הלקוח), החשבונית והמועד הידני
  const customerTerms = selectedCustomer?.payment_terms ?? 'immediate'
  const dueInfo = eventDate
    ? orderDueDate(
        {
          event_date: eventDate,
          // תאריך חשבונית שהוזן מהכרטסת או מחלון החשבונית גובר על מה שנטען עם האירוע
          invoice_date: orderItem?.order.invoice_date ?? invoiceDate,
          payment_terms: orderPaymentTerms,
          payment_due_date: paymentDueOverride || null,
        },
        customerTerms
      )
    : null

  const costToUse = actualCost !== '' ? Number(actualCost) : grandTotal
  const expectedProfit = quoteRevenue - costToUse // Profit excludes shipping
  const profitMarginPercent = quoteRevenue > 0 ? (expectedProfit / quoteRevenue) * 100 : 0

  /* ------------------------- מעקב תשלום לאירוע שהושלם ------------------------ */

  const paymentTaskTitle = `תשלום ${clientName.trim()} ${formatDate(eventDate)}`.trim()

  // פירוט ההודעה של משימת התשלום: קייטרינג, משלוח והסכום המשוקלל.
  const paymentTaskDetails = [
    `קייטרינג - ₪${(portionsTotal - globalDiscount).toFixed(2)}`,
    deliveryType === 'delivery' ? `משלוח - ₪${quoteShipping.toFixed(2)}` : 'משלוח - באיסוף עצמי',
    `סה"כ - ₪${quoteGrandTotal.toFixed(2)}`,
  ].join('\n')

  // נבחר ל"הושלם": שואלים פעם אחת אם לפתוח מעקב תשלום — ורק אם עוד אין אחד.
  const handleStatusSelect = (nextStatus: string) => {
    if (isLocked) return
    setStatusNotice(null)

    if (nextStatus === 'Paid') {
      if (!orderId) {
        setError('יש לשמור את האירוע לפני שמסמנים אותו כשולם')
        return
      }
      // נשארה יתרה בכרטסת: רושמים את התשלום, והסטטוס יתעדכן ממנו
      if (orderItem && orderItem.remaining > 0) {
        openPaymentForOrder(true)
        return
      }
    }

    // אירוע ששולם במלואו כבר לא 'הושלם' — הוא 'שולם' (ואין צורך במשימת מעקב)
    if (nextStatus === 'Completed' && orderItem && orderItem.total > 0 && orderItem.remaining <= 0) {
      setStatus('Paid')
      setStatusNotice("האירוע כבר שולם במלואו, ולכן סומן 'שולם'. השינוי יישמר בשמירת האירוע.")
      return
    }

    setStatus(nextStatus)

    // חזרה לסטטוס אחר מבטלת מעקב שטרם נשמר, ומאפשרת לשאול שוב בפעם הבאה.
    if (nextStatus !== 'Completed') {
      setPendingPaymentDue(null)
      setPaymentAskDismissed(false)
      setPaymentAskOpen(false)
      setPaymentDateOpen(false)
      return
    }

    if (
      nextStatus === 'Completed' &&
      !paymentTaskExists &&
      !pendingPaymentDue &&
      !paymentAskDismissed
    ) {
      setPaymentAskOpen(true)
    }
  }

  const confirmPaymentTracking = () => {
    setPaymentAskOpen(false)
    // ברירת מחדל: מועד התשלום לפי תנאי התשלום (או תאריך האירוע), ומשם המשתמש מזיז.
    setPaymentDateInput(dueInfo?.dueDate || eventDate || todayIso())
    setPaymentDateError(null)
    setPaymentDateOpen(true)
  }

  const declinePaymentTracking = () => {
    setPaymentAskOpen(false)
    setPaymentAskDismissed(true)
  }

  const submitPaymentDate = (e: React.FormEvent) => {
    e.preventDefault()
    if (!paymentDateInput) {
      setPaymentDateError('יש לבחור תאריך תשלום')
      return
    }
    setPendingPaymentDue(paymentDateInput)
    setPaymentDateOpen(false)
  }

  /** מזהה קטגוריית "קייטרינג" בלוח המשימות, ויוצר אותה אם היא נמחקה. */
  const resolvePaymentCategoryId = async (): Promise<string> => {
    const { data: existing, error: findError } = await supabase
      .from('task_categories')
      .select('id')
      .eq('name', PAYMENT_TASK_CATEGORY)
      .limit(1)
      .maybeSingle()

    if (findError) throw findError
    if (existing) return existing.id

    const { data: positionRow } = await supabase
      .from('task_categories')
      .select('position')
      .order('position', { ascending: false })
      .limit(1)
      .maybeSingle()

    const { data: created, error: createError } = await supabase
      .from('task_categories')
      .insert({
        name: PAYMENT_TASK_CATEGORY,
        color: 'gold',
        position: (positionRow?.position ?? -1) + 1,
      })
      .select('id')
      .single()

    if (createError) throw createError
    return created.id
  }

  /**
   * נקרא רק אחרי שהאירוע כבר נשמר, כדי שלמשימה יהיה order_id אמיתי.
   * שכבת ההגנה מכפילות היא משולשת: בדיקה לפני ההוספה, אינדקס ייחודי חלקי
   * במסד, ובליעה שקטה של הפרת הייחודיות אם שני טאבים רצו במקביל.
   */
  const createPaymentTask = async (targetOrderId: string, dueDate: string) => {
    // האירוע כבר נשמר בשלב הזה, ולכן כשל כאן חייב להיאמר במפורש כדי שלא ייקרא
    // כאילו שמירת האירוע עצמה נכשלה.
    const fail = (cause: unknown): never => {
      const detail =
        cause && typeof cause === 'object' && 'message' in cause
          ? String((cause as { message: unknown }).message)
          : ''
      throw new Error(
        `האירוע נשמר, אך יצירת משימת מעקב התשלום נכשלה${detail ? `: ${detail}` : ''}`
      )
    }

    const { data: existing, error: existingError } = await supabase
      .from('tasks')
      .select('id')
      .eq('order_id', targetOrderId)
      .maybeSingle()

    if (existingError) fail(existingError)
    if (existing) {
      setPaymentTaskExists(true)
      return
    }

    let categoryId: string
    try {
      categoryId = await resolvePaymentCategoryId()
    } catch (err) {
      return fail(err)
    }

    const { error: insertError } = await supabase.from('tasks').insert({
      category_id: categoryId,
      title: paymentTaskTitle,
      details: paymentTaskDetails,
      status: 'open',
      priority: 'normal',
      due_date: dueDate,
      order_id: targetOrderId,
    })

    // 23505 = הפרת האינדקס הייחודי, כלומר מישהו אחר כבר יצר את המשימה.
    if (insertError && insertError.code !== '23505') fail(insertError)

    setPaymentTaskExists(true)
  }

  /* ------------------------------ לקוח ההזמנה ------------------------------ */

  const applyCustomer = (next: Customer) => {
    // שם האירוע מתמלא משם הלקוח, כל עוד לא הוקלד בו שם אחר
    const current = clientName.trim()
    if (!current || (selectedCustomer && current === selectedCustomer.name)) {
      setClientName(next.name)
    }
    setCustomerId(next.id)
  }

  const openCustomerModal = (customer: Customer | null, initialName = '') => {
    setEditingCustomer(customer)
    setCustomerModalName(initialName)
    setCustomerModalOpen(true)
  }

  const handleCustomerSelect = (value: string) => {
    const existing = customers.find((c) => c.id === value)
    if (existing) {
      applyCustomer(existing)
      return
    }
    // ערך שאינו מזהה לקוח הוא טקסט החיפוש, שנבחר כ"הוסף לקוח חדש"
    openCustomerModal(null, value)
  }

  const handleCustomerSaved = (saved: Customer) => {
    applyCustomer(saved)
    setCustomers((prev) =>
      [...prev.filter((c) => c.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name, 'he'))
    )
    setCustomerModalOpen(false)
    setEditingCustomer(null)
    router.refresh()
  }

  // Add a dish row
  const addDishRow = () => {
    setSelectedDishes([...selectedDishes, { dishId: '', isPrepared: false }])
  }

  // Remove a dish row
  const removeDishRow = (index: number) => {
    const newDishes = [...selectedDishes]
    newDishes.splice(index, 1)
    setSelectedDishes(newDishes.length > 0 ? newDishes : [{ dishId: '' }])
  }

  // Update selected dish item
  const updateDishRow = (index: number, field: keyof SelectedDishItem, value: string | number) => {
    const newDishes = [...selectedDishes]
    // החלפת המנה מאפסת את סטטוס ההכנה (מנה חדשה טרם הוכנה)
    newDishes[index] = { ...newDishes[index], dishId: value as string, isPrepared: false }
    setSelectedDishes(newDishes)
  }

  // סימון/ביטול הכנה של מנה בודדת — נשמר מיידית למסד הנתונים
  const togglePrepared = async (dishId: string, next: boolean) => {
    // עדכון אופטימי מקומי
    setSelectedDishes((prev) =>
      prev.map((sd) => (sd.dishId === dishId ? { ...sd, isPrepared: next } : sd))
    )

    if (!orderId) return // בהזמנה חדשה שטרם נשמרה אין שורה במסד לעדכן

    try {
      setPrepSavingDishId(dishId)
      const { error: prepError } = await supabase
        .from('order_dishes')
        .update({ is_prepared: next })
        .eq('order_id', orderId)
        .eq('dish_id', dishId)

      if (prepError) throw prepError
      router.refresh()
    } catch (err: unknown) {
      // שחזור המצב הקודם במקרה של כשל
      setSelectedDishes((prev) =>
        prev.map((sd) => (sd.dishId === dishId ? { ...sd, isPrepared: !next } : sd))
      )
      console.error('Error updating prep status:', err)
      setError('שגיאה בעדכון סטטוס ההכנה. נסה שוב.')
    } finally {
      setPrepSavingDishId(null)
    }
  }

  // סימון/ביטול הכנה של תת-מנה — נשמר מיידית למסד הנתונים
  const toggleComponentPrepared = async (dishId: string, next: boolean) => {
    if (!orderId) return // מעקב ההכנה מוצג רק לאירוע קיים

    const setComponentPrepared = (prepared: boolean) =>
      setPreparedComponents((prev) => {
        const updated = new Set(prev)
        if (prepared) updated.add(dishId)
        else updated.delete(dishId)
        return updated
      })

    // עדכון אופטימי מקומי
    setComponentPrepared(next)

    try {
      setPrepSavingDishId(dishId)
      const { error: prepError } = await supabase
        .from('order_component_prep')
        .upsert(
          {
            order_id: orderId,
            dish_id: dishId,
            is_prepared: next,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'order_id,dish_id' }
        )

      if (prepError) throw prepError
      router.refresh()
    } catch (err: unknown) {
      // שחזור המצב הקודם במקרה של כשל
      setComponentPrepared(!next)
      console.error('Error updating prep status:', err)
      setError('שגיאה בעדכון סטטוס ההכנה. נסה שוב.')
    } finally {
      setPrepSavingDishId(null)
    }
  }

  // סימון/ביטול רכישה של חומר גלם ברשימת הקניות — נשמר מיידית למסד הנתונים
  const togglePurchased = async (ingredientId: string, next: boolean) => {
    if (!orderId) return // רשימת הרכש נשמרת רק לאירוע קיים

    // עדכון אופטימי מקומי
    setPurchasedIngredients((prev) => {
      const updated = new Set(prev)
      if (next) updated.add(ingredientId)
      else updated.delete(ingredientId)
      return updated
    })

    try {
      setPurchaseSavingId(ingredientId)
      const { error: purchaseError } = await supabase
        .from('order_purchases')
        .upsert(
          {
            order_id: orderId,
            ingredient_id: ingredientId,
            is_purchased: next,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'order_id,ingredient_id' }
        )

      if (purchaseError) throw purchaseError
      router.refresh()
    } catch (err: unknown) {
      // שחזור המצב הקודם במקרה של כשל
      setPurchasedIngredients((prev) => {
        const updated = new Set(prev)
        if (next) updated.delete(ingredientId)
        else updated.add(ingredientId)
        return updated
      })
      console.error('Error updating purchase status:', err)
      setError('שגיאה בעדכון סטטוס הרכישה. נסה שוב.')
    } finally {
      setPurchaseSavingId(null)
    }
  }

  // Validation Helper
  const validateOrder = (validDishes: SelectedDishItem[]): string | null => {
    // הזמנה ששולמה נעולה, ולכן הזמנות ישנות בלי לקוח/קבלה לא נחסמות מעדכון עלות בפועל
    if (!isLocked && (!customerId || issuesReceipt === null)) {
      // השדות נמצאים במקטע "פרטי האירוע", שמתחיל מכווץ
      setOpenSections((prev) => ({ ...prev, details: true }))
      return !customerId ? 'יש לבחור לקוח להזמנה' : 'יש לבחור האם מוציאים קבלה על ההזמנה'
    }
    if (!clientName.trim()) {
      return 'שם האירוע הוא שדה חובה'
    }
    if (!eventDate) {
      return 'תאריך האירוע הוא שדה חובה'
    }
    if (!portions || portions <= 0) {
      return 'מספר המנות הכולל חייב להיות גדול מ-0'
    }
    if (validDishes.length === 0) {
      return 'יש לבחור לפחות מנה אחת'
    }

    // 1. Prevent duplicate dishes
    const dishIds = validDishes.map((d) => d.dishId)
    const uniqueDishIds = new Set(dishIds)
    if (uniqueDishIds.size !== dishIds.length) {
      const duplicateId = dishIds.find((id, index) => dishIds.indexOf(id) !== index)
      const duplicateDish = dishesList.find((d) => d.id === duplicateId)
      return `לא ניתן להוסיף את אותו מוצר פעמיים: "${duplicateDish?.name || ''}"`
    }

    // 2. Starters and Mains category limitations:
    // portion count < 60 -> max 2. portion count >= 60 -> max 3.
    const selectedDishObjs = validDishes
      .map((sd) => dishesList.find((d) => d.id === sd.dishId))
      .filter(Boolean) as Dish[]

    const startersCount = selectedDishObjs.filter((d) => d.category === 'ראשונות').length
    const mainsCount = selectedDishObjs.filter((d) => d.category === 'עיקריות').length
    const sidesCount = selectedDishObjs.filter((d) => d.category === 'תוספות').length

    const maxStarterMainAllowed = portions < 60 ? 2 : 3

    if (startersCount > maxStarterMainAllowed) {
      return `עבור הזמנה של ${portions} מנות, מותר לבחור לכל היותר ${maxStarterMainAllowed} מנות ראשונות (בחרת ${startersCount})`
    }

    if (mainsCount > maxStarterMainAllowed) {
      return `עבור הזמנה של ${portions} מנות, מותר לבחור לכל היותר ${maxStarterMainAllowed} מנות עיקריות (בחרת ${mainsCount})`
    }

    // 3. Sides count limitation: max 3 if <60, max 4 if >=60
    const maxSidesAllowed = portions < 60 ? 3 : 4
    if (sidesCount > maxSidesAllowed) {
      return `עבור הזמנה של ${portions} מנות, מותר לבחור לכל היותר ${maxSidesAllowed} תוספות (בחרת ${sidesCount})`
    }

    return null
  }

  /**
   * שמירת האירוע: פרטים, מנות, משימת מעקב תשלום, ואז סנכרון מצב התשלום מול הכרטסת
   * (סטטוס 'שולם' / 'הושלם' לפי מה ששולם בפועל). מחזיר את מזהה האירוע.
   * statusOverride: סטטוס לשמור במקום זה שבטופס (למשל 'הושלם' לפני רישום תשלום).
   */
  const persistOrder = async (statusOverride?: string): Promise<string> => {
    const validDishes = selectedDishes.filter((sd) => sd.dishId)
    const validationError = validateOrder(validDishes)
    if (validationError) throw new Error(validationError)

    let finalOrderId = orderId
    const { data: { user } } = await supabase.auth.getUser()

    const orderPayload = {
      client_name: clientName,
      customer_id: customerId || null,
      issues_receipt: issuesReceipt,
      event_date: eventDate,
      status: statusOverride ?? status,
      portions: portions,
      quote_base_price: quoteBasePrice,
      // התוספת נשמרת רק כשיש ראשונות, כדי שהסכום במסד (client_total) יהיה זהה לטופס
      quote_starters_extra: hasStartersSelected ? quoteStartersExtra : 0,
      quote_portion_discount: quotePortionDiscount,
      quote_global_discount: quoteGlobalDiscount,
      quote_delivery_type: quoteDeliveryType,
      quote_delivery_price: quoteDeliveryPrice,
      actual_cost: actualCost === '' ? null : Number(actualCost),
      payment_terms: orderPaymentTerms,
      payment_due_date: paymentDueOverride || null,
      vat_rate: vatRate,
      prices_include_vat: pricesIncludeVat,
    }

    if (orderId) {
      // Edit flow
      const { error: updateError } = await supabase
        .from('orders')
        .update(orderPayload)
        .eq('id', orderId)

      if (updateError) throw updateError

      // Clear previous dish allocations
      const { error: deleteError } = await supabase
        .from('order_dishes')
        .delete()
        .eq('order_id', orderId)

      if (deleteError) throw deleteError
    } else {
      // Create flow
      const { data: insertedOrder, error: insertError } = await supabase
        .from('orders')
        .insert([
          {
            ...orderPayload,
            user_id: user?.id || null,
          },
        ])
        .select()
        .single()

      if (insertError) throw insertError
      finalOrderId = insertedOrder.id
    }

    // Map dish rows to database insert (preserving personal prep status)
    const mappedOrderDishes = validDishes.map((sd) => ({
      order_id: finalOrderId!,
      dish_id: sd.dishId,
      is_prepared: sd.isPrepared ?? false,
    }))

    const { error: insertDishesError } = await supabase
      .from('order_dishes')
      .insert(mappedOrderDishes)

    if (insertDishesError) throw insertDishesError

    // מעקב התשלום נוצר רק אחרי שהאירוע נשמר, כדי שיהיה לו order_id לקשר אליו.
    if (pendingPaymentDue && finalOrderId) {
      await createPaymentTask(finalOrderId, pendingPaymentDue)
      setPendingPaymentDue(null)
    }

    // הסטטוס בטופס עשוי להיות ישן מול תשלום שנרשם בינתיים בכרטסת; הסנכרון מיישב
    // אותו לפי מה ששולם בפועל, ומחזיר לזכות הלקוח שיוכים שכבר לא תקפים.
    const { error: syncError } = await supabase.rpc('sync_order_payment_status', { p_order_ids: [finalOrderId] })
    if (syncError) {
      throw new Error(`האירוע נשמר, אך עדכון מצב התשלום נכשל: ${syncError.message}`)
    }

    return finalOrderId!
  }

  // Submit Order Form
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError(null)

    try {
      await persistOrder()
      router.push('/orders')
      router.refresh()
    } catch (err: unknown) {
      console.error('Error saving catering order:', err)
      setError(errorMessage(err, 'שגיאה בשמירת פרטי האירוע'))
      setSaving(false)
    }
  }

  // Save changes and generate/open client menu summary
  const handleSaveAndGenerateSummary = async () => {
    setSaving(true)
    setError(null)

    try {
      const finalOrderId = await persistOrder()

      // Open summary page in a new window/tab
      window.open(`/orders/${finalOrderId}/client-summary`, '_blank')

      if (!orderId) {
        router.push(`/orders/${finalOrderId}`)
      } else {
        setLedgerVersion((v) => v + 1)
        router.refresh()
      }
    } catch (err: unknown) {
      console.error('Error saving quote and summary:', err)
      setError(errorMessage(err, 'שגיאה בשמירת סיכום ההזמנה'))
    } finally {
      setSaving(false)
    }
  }

  /**
   * רישום תשלום על האירוע מתוך העורך. קודם שומרים את הטופס, כדי שהיתרה תחושב מהסכום
   * השמור. בלחיצה על "שולם" אירוע שכבר התקיים נשמר כ'הושלם', כך שתשלום שמכסה אותו
   * יהפוך אותו ל'שולם' ויסגור את משימת המעקב.
   */
  const openPaymentForOrder = async (markPaid: boolean) => {
    if (!orderId || !customerId) return
    setError(null)
    setStatusNotice(null)
    setSaving(true)
    try {
      if (!isLocked) {
        const statusOverride =
          markPaid && eventDate <= today && status !== 'Completed' && status !== 'Paid' ? 'Completed' : undefined
        await persistOrder(statusOverride)
        if (statusOverride) setStatus(statusOverride)
      }
      const fresh = await fetchCustomerLedgerData(supabase, customerId)
      setLedgerRow(fresh)
      setPaymentModal({ markPaid })
      router.refresh()
    } catch (err: unknown) {
      console.error('Error preparing payment:', err)
      setError(errorMessage(err, 'שגיאה בשמירת האירוע לפני רישום התשלום'))
    } finally {
      setSaving(false)
    }
  }

  const handleOrderPaymentSaved = (result: SavedPaymentResult) => {
    setPaymentModal(null)
    const wasPaid = initialStatus === 'Paid'
    const mine = result.orders.find((o) => o.id === orderId)
    if (mine) {
      setStatus(mine.status)
      // הסטטוס במסד אחרי התשלום: 'שולם' נועל את האירוע לעריכה בדיוק כמו סימון ידני,
      // ותשלום שהוקטן מחזיר אותו ל'הושלם' ופותח אותו שוב
      setInitialStatus(mine.status)
    }
    setStatusNotice(
      mine?.status === 'Paid'
        ? wasPaid
          ? 'פרטי התשלום עודכנו.'
          : "התשלום נרשם. האירוע שולם במלואו וסומן 'שולם', ומשימת מעקב התשלום נסגרה."
        : wasPaid && mine
          ? "פרטי התשלום עודכנו. נשארה יתרה, ולכן האירוע חזר ל'הושלם' — אפשר לרשום עליו את התשלום הבא."
          : 'התשלום נרשם בכרטסת.'
    )
    setLedgerVersion((v) => v + 1)
    router.refresh()
  }

  const getUnitLabel = (unit: string) => {
    switch (unit) {
      case 'kg': return 'ק"ג'
      case 'g': return 'גרם'
      case 'liter': return 'ליטר'
      case 'ml': return 'מ"ל'
      case 'unit': return 'יח\''
      default: return unit
    }
  }

  // מדפיס את רשימת הקניות בשחור-לבן דרך iframe נסתר, מהנתונים שמחושבים כרגע במסך
  const printShoppingList = (groups: { category: string; items: AggregatedIngredient[] }[]) => {
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    const qty = (n: number, unit: string) => `${Number(n.toFixed(2))} ${esc(getUnitLabel(unit))}`

    const sections = groups
      .map(
        (group) => `
          <section>
            <h2>${esc(group.category)} <span>(${group.items.length})</span></h2>
            ${group.items
              .map(
                (item) => `
                  <div class="item">
                    <div class="row">
                      <span class="box">${purchasedIngredients.has(item.ingredientId) ? '✓' : ''}</span>
                      <span class="name">${esc(item.ingredientName)}</span>
                      <span class="qty">${qty(item.totalQuantity, item.unit)}</span>
                    </div>
                    ${
                      item.dishes.length > 0
                        ? `<ul>${item.dishes
                            .map((d) => `<li><span>${esc(d.dishName)}</span><span>${qty(d.quantity, item.unit)}</span></li>`)
                            .join('')}</ul>`
                        : ''
                    }
                    ${item.autoNote ? `<p class="note">${esc(item.autoNote)}</p>` : ''}
                  </div>`
              )
              .join('')}
          </section>`
      )
      .join('')

    const dateLabel = formatDate(eventDate)
    const html = `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8" />
<title>רשימת קניות${clientName ? ` - ${esc(clientName)}` : ''}</title>
<style>
  @page { margin: 12mm; }
  * { box-sizing: border-box; color: #000 !important; background: #fff !important; }
  body { font-family: Arial, Helvetica, sans-serif; margin: 0; font-size: 12px; }
  header { border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 10px; }
  header h1 { font-size: 18px; margin: 0 0 4px; }
  header p { margin: 0; font-size: 12px; }
  section { margin-bottom: 12px; }
  h2 { font-size: 14px; margin: 0 0 4px; padding: 3px 0; border-bottom: 1px solid #000; }
  h2 span { font-weight: normal; font-size: 11px; }
  .item { padding: 4px 0; border-bottom: 1px dotted #888; break-inside: avoid; }
  .row { display: flex; align-items: center; gap: 8px; }
  .box { width: 14px; height: 14px; border: 1.5px solid #000; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; flex-shrink: 0; }
  .name { flex: 1; font-weight: bold; font-size: 13px; }
  .qty { font-weight: bold; white-space: nowrap; }
  ul { list-style: none; margin: 2px 22px 0 0; padding: 0; }
  li { display: flex; justify-content: space-between; gap: 8px; font-size: 11px; }
  li span:last-child { white-space: nowrap; }
  .note { margin: 2px 22px 0 0; font-size: 11px; font-style: italic; }
</style>
</head>
<body>
  <header>
    <h1>רשימת קניות${clientName ? ` – ${esc(clientName)}` : ''}</h1>
    <p>${dateLabel ? `תאריך אירוע: ${dateLabel} · ` : ''}${portions || 0} מנות</p>
  </header>
  ${sections}
</body>
</html>`

    const iframe = document.createElement('iframe')
    iframe.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'
    document.body.appendChild(iframe)
    const doc = iframe.contentWindow?.document
    if (!doc || !iframe.contentWindow) {
      iframe.remove()
      return
    }
    doc.open()
    doc.write(html)
    doc.close()
    const win = iframe.contentWindow
    win.onafterprint = () => setTimeout(() => iframe.remove(), 0)
    setTimeout(() => {
      win.focus()
      win.print()
    }, 50)
  }

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center min-h-[50vh]" dir="rtl">
        <Loader2 className="h-10 w-10 text-amber-500 animate-spin mb-4" />
        <p className="text-zinc-400 text-sm">טוען את בונה האירועים...</p>
      </div>
    )
  }

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header breadcrumb */}
      <div className="flex items-center gap-2 text-right justify-start">
        <Link href="/orders" className="text-zinc-400 hover:text-white transition-colors flex items-center gap-1 text-sm font-semibold">
          <ChevronRight className="h-4 w-4" />
          <span>חזרה להזמנות</span>
        </Link>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-right">
        <div>
          <h1 className="text-3xl font-extrabold text-white tracking-tight flex items-center gap-2.5 justify-start">
            <ClipboardList className="h-8 w-8 text-amber-500" />
            {isLocked ? 'צפייה בהזמנת אירוע' : orderId ? 'עריכת הזמנת אירוע' : 'הזמנת קייטרינג חדשה'}
          </h1>
          <p className="text-zinc-400 text-sm mt-1">
            {isLocked
              ? 'פרטי האירוע, המנות וכמויות הרכש, לצפייה בלבד.'
              : 'הגדר פרטי אירוע, הוסף מנות וסקור כמויות רכש מרוכזות.'}
          </p>
        </div>
      </div>

      {isLocked && (
        <div className="p-4 bg-amber-500/10 border border-amber-500/20 text-amber-400 rounded-xl flex items-center gap-3 text-right">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p className="text-xs font-semibold">אירוע זה שולם ונעול לעריכה ומוצג לצפייה בלבד. ניתן לעדכן רק את העלות בפועל.</p>
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl flex items-center gap-3 text-right">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p className="text-xs font-semibold">{error}</p>
          <button onClick={() => setError(null)} className="mr-auto ml-0 text-red-400 hover:text-red-300">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Main Grid split layout */}
      {/* One column, so the sections read in a single running order */}
      <div className="space-y-6 text-right">

        {/* Profitability & pricing metrics — above every section */}
        <div className="bg-zinc-950 border border-zinc-900 rounded-2xl p-6 shadow-xl relative overflow-hidden space-y-4">
          <div className="absolute top-0 left-0 p-4 opacity-5 pointer-events-none">
            <DollarSign className="h-24 w-24 text-amber-500" />
          </div>

          <div>
            <span className="block text-xxs font-bold text-zinc-400 uppercase tracking-wider mb-1">
              {actualCost !== '' ? 'מדדי רווחיות ותמחור בפועל (ללא משלוח)' : 'מדדי רווחיות ותמחור מוערכים (ללא משלוח)'}
            </span>
            <div className="grid grid-cols-2 gap-4 mt-3">
              <div>
                <span className="block text-[10px] text-zinc-500 font-semibold">סה"כ הכנסה צפויה</span>
                <span className="text-lg font-black text-emerald-400 font-mono">₪{quoteRevenue.toFixed(2)}</span>
              </div>
              <div>
                <span className="block text-[10px] text-zinc-500 font-semibold">
                  {actualCost !== '' ? 'עלות מזון בפועל' : 'עלות חומרי גלם (משוער)'}
                </span>
                <span className="text-lg font-black text-rose-400 font-mono">
                  ₪{costToUse.toFixed(2)}
                </span>
                {actualCost !== '' && (
                  <span className="block text-[9px] text-zinc-500">
                    משוער: ₪{grandTotal.toFixed(2)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="border-t border-zinc-900 pt-3 flex items-center justify-between">
            <div>
              <span className="block text-[10px] text-zinc-500 font-semibold">
                {actualCost !== '' ? 'רווח גולמי בפועל' : 'רווח גולמי מוערך'}
              </span>
              <span className={`text-xl font-black font-mono ${expectedProfit >= 0 ? 'text-amber-500' : 'text-red-500'}`}>
                ₪{expectedProfit.toFixed(2)}
              </span>
            </div>
            <div className="text-left">
              <span className="block text-[10px] text-zinc-500 font-semibold">
                {actualCost !== '' ? 'אחוז רווח בפועל' : 'אחוז רווח מוערך'}
              </span>
              <span className={`text-base font-black font-mono ${profitMarginPercent >= 30 ? 'text-emerald-400' : profitMarginPercent >= 15 ? 'text-amber-400' : 'text-red-400'}`}>
                {profitMarginPercent.toFixed(1)}%
              </span>
            </div>
          </div>

          {/* Profit Margin Progress Bar */}
          <div className="w-full bg-zinc-900 h-2 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                profitMarginPercent >= 30
                  ? 'bg-emerald-500'
                  : profitMarginPercent >= 15
                  ? 'bg-amber-500'
                  : 'bg-red-500'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, profitMarginPercent))}%` }}
            />
          </div>

          {/* Client Total and Shipping breakdown */}
          <div className="border-t border-zinc-900 pt-3 grid grid-cols-2 gap-4">
            <div>
              <span className="block text-[10px] text-zinc-500 font-semibold">עלות משלוח (בנפרד)</span>
              <span className="text-sm font-bold text-zinc-300 font-mono">
                {quoteShipping > 0 ? `₪${quoteShipping.toFixed(2)}` : 'אין משלוח'}
              </span>
            </div>
            <div className="text-left">
              <span className="block text-[10px] text-zinc-500 font-semibold">
                סה&quot;כ לתשלום לקוח{chargeVat.rate > 0 ? ' (כולל מע"מ)' : ''}
              </span>
              <span className="text-sm font-bold text-zinc-300 font-mono">₪{quoteGrandTotal.toFixed(2)}</span>
              {chargeVat.rate > 0 && (
                <span className="block text-[11px] text-zinc-500 font-semibold">
                  לפני מע&quot;מ {formatMoney(chargeVat.net)} · מע&quot;מ {chargeVat.rate}% {formatMoney(chargeVat.vat)}
                </span>
              )}
              {orderItem && (
                <span className="block text-[11px] font-semibold text-zinc-500">
                  שולם <Money value={orderItem.paid} className="text-emerald-400" /> · נותר{' '}
                  <Money value={orderItem.remaining} className={orderItem.state === 'overdue' ? 'text-red-400' : 'text-zinc-300'} />
                </span>
              )}
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 text-right">

          {/* Section 1: Order Details */}
          <div className="bg-zinc-950 border border-zinc-900 rounded-2xl shadow-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('details')}
              className="w-full flex items-center justify-between p-6 text-right cursor-pointer"
            >
              <h2 className="text-sm font-bold uppercase tracking-wider text-amber-400">פרטי האירוע</h2>
              {openSections.details ? <ChevronUp className="h-4 w-4 text-zinc-500" /> : <ChevronDown className="h-4 w-4 text-zinc-500" />}
            </button>
            {openSections.details && (
            <div className="px-6 pb-6 space-y-5">

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                  לקוח <span className="text-amber-500">*</span>
                </label>
                <div className="flex items-stretch gap-2">
                  <CustomSelect
                    className="flex-1 min-w-0"
                    // לקוחות הקייטרינג בלבד, וגם הלקוח שכבר משויך להזמנה אם השיוך שלו השתנה
                    options={customers.filter((c) => c.is_catering || c.id === customerId).map((c) => ({
                      value: c.id,
                      label: c.name,
                      category: CUSTOMER_TYPE_LABELS[c.customer_type],
                      subText: c.phone,
                    }))}
                    value={customerId}
                    onChange={handleCustomerSelect}
                    disabled={isLocked || saving || orderHasPayments}
                    groupByCategory
                    categoriesOrder={[CUSTOMER_TYPE_LABELS.private, CUSTOMER_TYPE_LABELS.company]}
                    creatable
                    createLabel={(query) => `הוסף לקוח חדש "${query}"`}
                    searchPlaceholder="חיפוש לפי שם או טלפון..."
                    placeholder={customers.length === 0 ? 'אין עדיין לקוחות, הוסף לקוח חדש' : 'בחר לקוח...'}
                  />
                  <button
                    type="button"
                    disabled={isLocked || saving || orderHasPayments}
                    onClick={() => openCustomerModal(null)}
                    title="לקוח חדש"
                    className="inline-flex items-center justify-center gap-1.5 px-3 bg-zinc-950 border border-zinc-900 hover:border-zinc-800 text-zinc-300 hover:text-white rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <UserPlus className="h-4 w-4" />
                    <span className="hidden sm:inline">חדש</span>
                  </button>
                </div>

                {orderHasPayments && !isLocked && (
                  <p className="mt-2 text-[11px] font-semibold text-zinc-500">
                    לאירוע שויכו תשלומים, ולכן אי אפשר להחליף לו לקוח. אפשר לנהל את התשלומים בכרטסת הלקוח.
                  </p>
                )}
                {!isLocked && selectedCustomer && (
                  <CustomerDebtWarning
                    ledger={customerLedger}
                    customerId={selectedCustomer.id}
                    creditLimit={selectedCustomer.credit_limit}
                    orderId={orderId}
                    thisOrderTotal={clientCharge}
                  />
                )}
                {selectedCustomer && (
                  <div className="mt-2 px-3 py-2 bg-zinc-900/30 border border-zinc-900 rounded-xl flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="inline-flex items-center gap-1 text-xxs font-extrabold text-zinc-300">
                      {selectedCustomer.customer_type === 'company' ? (
                        <Building2 className="h-3.5 w-3.5 text-zinc-500" />
                      ) : (
                        <User className="h-3.5 w-3.5 text-zinc-500" />
                      )}
                      {CUSTOMER_TYPE_LABELS[selectedCustomer.customer_type]}
                      {selectedCustomer.company_number && (
                        <span className="font-mono font-semibold text-zinc-400">· ח.פ {selectedCustomer.company_number}</span>
                      )}
                    </span>
                    <a
                      href={`tel:${selectedCustomer.phone}`}
                      dir="ltr"
                      className="inline-flex items-center gap-1 text-xxs font-mono font-semibold text-zinc-400 hover:text-amber-400 transition-colors"
                    >
                      <Phone className="h-3.5 w-3.5 text-zinc-500" />
                      {selectedCustomer.phone}
                    </a>
                    {selectedCustomer.email && (
                      <a
                        href={`mailto:${selectedCustomer.email}`}
                        className="inline-flex items-center gap-1 text-xxs font-semibold text-zinc-400 hover:text-amber-400 transition-colors min-w-0 truncate"
                      >
                        <Mail className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                        {selectedCustomer.email}
                      </a>
                    )}
                    {!isLocked && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => openCustomerModal(selectedCustomer)}
                        className="mr-auto ml-0 inline-flex items-center gap-1 text-[10px] font-bold text-zinc-500 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Edit2 className="h-3 w-3" />
                        ערוך פרטים
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                  קבלה <span className="text-amber-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: 'מוציא קבלה', value: true },
                    { label: 'ללא קבלה', value: false },
                  ].map((opt) => {
                    const isSelected = issuesReceipt === opt.value
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        disabled={isLocked || saving}
                        onClick={() => setIssuesReceipt(opt.value)}
                        className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold rounded-xl border transition-all cursor-pointer disabled:cursor-not-allowed ${isSelected
                            ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                            : 'bg-black/40 text-zinc-400 border-zinc-900 hover:text-zinc-200'
                          } ${isLocked ? 'opacity-60' : ''}`}
                      >
                        {opt.value && <Receipt className="h-4 w-4" />}
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                  שם האירוע
                </label>
                <div className="relative">
                  <User className="absolute right-3 top-1/2 -translate-y-1/2 h-4.5 w-4.5 text-zinc-400" />
                  <input
                    type="text"
                    required
                    disabled={isLocked}
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="למשל: ערב חברה פייזר"
                    className="w-full pr-10 pl-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white placeholder-zinc-600 text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all outline-none text-right disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2 font-sans">
                  תאריך אירוע
                </label>
                <div className="font-sans">
                  <DateInput
                    required
                    disabled={isLocked}
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white text-sm transition-all font-semibold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                  מספר מנות כולל
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="1"
                    required
                    disabled={isLocked}
                    value={portions || ''}
                    onChange={(e) => setPortions(Math.max(1, Number(e.target.value) || 0))}
                    placeholder="כמות מנות"
                    className="w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all outline-none text-right font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2 font-sans">
                סטטוס אירוע
              </label>
              <div className="flex flex-wrap gap-2">
                {[
                  { label: 'טיוטה', value: 'Draft' },
                  { label: 'מאושר', value: 'Confirmed' },
                  { label: 'הושלם', value: 'Completed' },
                  { label: 'שולם', value: 'Paid' }
                ].map((opt) => {
                  const isSelected = status === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={isLocked}
                      onClick={() => handleStatusSelect(opt.value)}
                      className={`px-5 py-2.5 text-xs font-bold rounded-lg border transition-all cursor-pointer ${isSelected
                          ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                          : 'bg-black/40 text-zinc-400 border-zinc-900 hover:text-zinc-200'
                        } ${isLocked ? 'opacity-60 cursor-not-allowed' : ''}`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>

              {pendingPaymentDue && (
                <div className="mt-3 p-3 bg-emerald-500/5 border border-emerald-500/20 rounded-xl flex items-center gap-2.5">
                  <Wallet className="h-4 w-4 text-emerald-400 shrink-0" />
                  <p className="text-[11px] font-bold text-emerald-400 leading-snug">
                    משימת מעקב תשלום תיפתח בשמירת האירוע — עד {formatDate(pendingPaymentDue)}
                  </p>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setPendingPaymentDue(null)}
                    className="mr-auto ml-0 text-[10px] font-bold text-zinc-400 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                  >
                    בטל
                  </button>
                </div>
              )}

              {paymentTaskExists && !pendingPaymentDue && (
                <div className="mt-3 p-3 bg-zinc-900/40 border border-zinc-800 rounded-xl flex items-center gap-2.5">
                  <Wallet className="h-4 w-4 text-zinc-400 shrink-0" />
                  <p className="text-[11px] font-bold text-zinc-400 leading-snug">
                    כבר קיימת משימת מעקב תשלום לאירוע זה בלוח המשימות.
                  </p>
                </div>
              )}

              {statusNotice && (
                <div className="mt-3 p-3 bg-emerald-500/5 border border-emerald-500/20 rounded-xl flex items-center gap-2.5">
                  <Check className="h-4 w-4 text-emerald-400 shrink-0" />
                  <p className="text-[11px] font-bold text-emerald-400 leading-snug">{statusNotice}</p>
                </div>
              )}

              {status === 'Draft' && orderHasPayments && orderItem && (
                <div className="mt-3 p-3 bg-amber-500/5 border border-amber-500/20 rounded-xl flex items-center gap-2.5">
                  <AlertCircle className="h-4 w-4 text-amber-400 shrink-0" />
                  <p className="text-[11px] font-bold text-amber-300 leading-snug">
                    לאירוע שויכו {formatMoney(orderItem.paid)}. טיוטה לא מקבלת תשלומים, ולכן בשמירה הסכום יחזור לזכות הלקוח.
                  </p>
                </div>
              )}
            </div>

            {selectedCustomer && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-black/30 border border-zinc-900 rounded-xl">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                    תנאי תשלום לאירוע
                  </label>
                  <PaymentTermsSelect
                    value={orderPaymentTerms}
                    onChange={setOrderPaymentTerms}
                    inheritFrom={customerTerms}
                    disabled={isLocked || saving}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                    מועד לתשלום
                  </label>
                  {paymentDueOverride ? (
                    <div className="flex items-center gap-2">
                      <DateInput
                        value={paymentDueOverride}
                        disabled={isLocked || saving}
                        onChange={(e) => setPaymentDueOverride(e.target.value)}
                        className="flex-1 px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white text-sm font-semibold"
                      />
                      {!isLocked && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => setPaymentDueOverride('')}
                          className="text-[11px] font-bold text-zinc-400 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                        >
                          חישוב אוטומטי
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-sm font-bold text-zinc-200">
                        {dueInfo ? formatDate(dueInfo.dueDate) : 'יחושב לפי תאריך האירוע'}
                      </span>
                      {dueInfo?.estimated && (
                        <span className="text-[11px] font-semibold text-zinc-500">משוער — יחושב מתאריך החשבונית כשתוזן</span>
                      )}
                      {!isLocked && (
                        <button
                          type="button"
                          disabled={saving || !dueInfo}
                          onClick={() => dueInfo && setPaymentDueOverride(dueInfo.dueDate)}
                          className="text-[11px] font-bold text-amber-400 hover:text-amber-300 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          קבע תאריך ידני
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
            </div>
            )}
          </div>

          {/* Section 2: Pricing & Revenue */}
          <div className="bg-zinc-950 border border-zinc-900 rounded-2xl shadow-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('pricing')}
              className="w-full flex items-center justify-between p-6 text-right cursor-pointer"
            >
              <h2 className="text-sm font-bold uppercase tracking-wider text-amber-400">תמחור והכנסות מהאירוע</h2>
              {openSections.pricing ? <ChevronUp className="h-4 w-4 text-zinc-500" /> : <ChevronDown className="h-4 w-4 text-zinc-500" />}
            </button>
            {openSections.pricing && (
            <div className="px-6 pb-6 space-y-5">

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                  מחיר מנה בסיס (₪)
                </label>
                <input
                  type="number"
                  required
                  disabled={isLocked}
                  min="0"
                  value={quoteBasePrice}
                  onChange={(e) => setQuoteBasePrice(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="למשל: 75"
                  className="w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all outline-none text-right font-semibold disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2 font-sans">
                  שדרוג ראשונות
                </label>
                <label className={`flex items-center gap-2.5 px-4 py-3 bg-black border border-zinc-900 rounded-xl text-white text-sm select-none ${(!hasStartersSelected || isLocked) ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    disabled={!hasStartersSelected || isLocked}
                    checked={hasStartersSelected && quoteStartersExtra === 15}
                    onChange={(e) => setQuoteStartersExtra(e.target.checked ? 15 : 0)}
                    className="rounded bg-black border-zinc-900 text-amber-500 focus:ring-amber-500 h-4.5 w-4.5 cursor-pointer disabled:cursor-not-allowed"
                  />
                  <span className="font-bold text-xs font-sans">תוספת שדרוג (₪15 למנה)</span>
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                  הנחה למנה (₪)
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={isLocked}
                  value={quotePortionDiscount}
                  onChange={(e) => setQuotePortionDiscount(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="למשל: 10"
                  className="w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all outline-none text-right font-semibold disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                  אופן אספקה
                </label>
                <CustomSelect
                  options={[
                    { value: 'self', label: 'איסוף עצמי' },
                    { value: 'delivery', label: 'משלוח / הובלה' },
                  ]}
                  value={quoteDeliveryType}
                  onChange={isLocked ? () => {} : setQuoteDeliveryType}
                  placeholder="בחר אופן אספקה..."
                />
              </div>

              {quoteDeliveryType === 'delivery' && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                    עלות משלוח (₪)
                  </label>
                  <input
                    type="number"
                    min="0"
                    disabled={isLocked}
                    value={quoteDeliveryPrice}
                    onChange={(e) => setQuoteDeliveryPrice(Math.max(0, Number(e.target.value) || 0))}
                    placeholder="למשל: 150"
                    className="w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all outline-none text-right font-semibold disabled:opacity-50"
                  />
                </div>
              )}

              {vatRate > 0 && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                    מע&quot;מ ({vatRate}%)
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { label: 'המחירים כוללים מע"מ', value: true },
                      { label: 'מע"מ יתווסף', value: false },
                    ].map((opt) => (
                      <button
                        key={String(opt.value)}
                        type="button"
                        disabled={isLocked || saving}
                        onClick={() => setIncludeVatChoice(opt.value)}
                        className={`px-3 py-2.5 text-xs font-bold rounded-xl border transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          pricesIncludeVat === opt.value
                            ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                            : 'bg-black/40 text-zinc-400 border-zinc-900 hover:text-zinc-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                  הנחה כוללת להזמנה (₪)
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={isLocked}
                  value={quoteGlobalDiscount}
                  onChange={(e) => setQuoteGlobalDiscount(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="למשל: 100"
                  className="w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all outline-none text-right font-semibold disabled:opacity-50"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2 font-sans">
                  עלות מזון בפועל (₪)
                </label>
                <input
                  type="number"
                  min="0"
                  value={actualCost}
                  onChange={(e) => setActualCost(e.target.value === '' ? '' : Math.max(0, Number(e.target.value) || 0))}
                  placeholder="עלות אמיתית..."
                  className="w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white text-sm focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-all outline-none text-right font-semibold"
                />
              </div>
            </div>

            {actualCost !== '' && (
              <div className="mt-4 p-4 bg-zinc-900/20 border border-zinc-900 rounded-xl space-y-2">
                <h3 className="text-xs font-bold text-zinc-300">השוואת עלויות רכש (משוער מול בפועל)</h3>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                  <div className="space-y-1">
                    <span className="text-zinc-400 block font-sans">חיסכון / חריגה מהתקציב:</span>
                    {(() => {
                      const diff = grandTotal - Number(actualCost)
                      const isSaving = diff >= 0
                      const percent = grandTotal > 0 ? (Math.abs(diff) / grandTotal) * 100 : 0
                      return (
                        <div className={`text-sm font-black flex items-center gap-1.5 ${isSaving ? 'text-emerald-400' : 'text-red-400'}`}>
                          <span>₪{Math.abs(diff).toFixed(2)}</span>
                          <span>({isSaving ? 'חיסכון' : 'חריגה'} של {percent.toFixed(1)}%)</span>
                        </div>
                      )
                    })()}
                  </div>
                  <div className="flex-1 max-w-xs bg-zinc-900 h-2 rounded-full overflow-hidden relative">
                    {(() => {
                      const actualNum = Number(actualCost)
                      const ratio = grandTotal > 0 ? Math.min(100, (actualNum / grandTotal) * 100) : 0
                      const isOver = actualNum > grandTotal
                      return (
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${isOver ? 'bg-red-500' : 'bg-emerald-500'}`}
                          style={{ width: `${ratio}%` }}
                        />
                      )
                    })()}
                  </div>
                </div>
              </div>
            )}
            </div>
            )}
          </div>

          {/* Payments & invoice (saved events only) */}
          {orderId && customerId && (
            <div className="bg-zinc-950 border border-zinc-900 rounded-2xl shadow-xl overflow-hidden">
              <button
                type="button"
                onClick={() => toggleSection('payments')}
                className="w-full flex items-center justify-between gap-3 p-6 text-right cursor-pointer"
              >
                <h2 className="text-sm font-bold uppercase tracking-wider text-amber-400">תשלומים וחשבונית</h2>
                <span className="flex items-center gap-2">
                  {orderItem && orderItem.total > 0 && (
                    <span className="text-[11px] font-bold text-zinc-400">
                      {orderItem.remaining > 0 ? (
                        <>
                          נותר <Money value={orderItem.remaining} className={orderItem.state === 'overdue' ? 'text-red-400' : ''} />
                        </>
                      ) : (
                        'שולם במלואו'
                      )}
                    </span>
                  )}
                  {openSections.payments ? <ChevronUp className="h-4 w-4 text-zinc-500" /> : <ChevronDown className="h-4 w-4 text-zinc-500" />}
                </span>
              </button>
              {openSections.payments && (
                <div className="px-6 pb-6">
                  <OrderPaymentsPanel
                    item={orderItem}
                    loadingLedger={!customerLedger}
                    isDraft={status === 'Draft'}
                    customerId={customerId}
                    liveTotal={clientCharge}
                    busy={saving}
                    onRecordPayment={() => openPaymentForOrder(false)}
                    onEditPayment={(paymentId) => setPaymentModal({ markPaid: false, paymentId })}
                    onInvoice={() => setInvoiceOpen(true)}
                  />
                </div>
              )}
            </div>
          )}

          {/* Section 3: Dish Selector */}
          <div className="bg-zinc-950 border border-zinc-900 rounded-2xl shadow-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('dishes')}
              className="w-full flex items-center justify-between p-6 text-right cursor-pointer"
            >
              <h2 className="text-sm font-bold uppercase tracking-wider text-amber-400">שיוך מנות וכמות מנות מתוכננת</h2>
              {openSections.dishes ? <ChevronUp className="h-4 w-4 text-zinc-500" /> : <ChevronDown className="h-4 w-4 text-zinc-500" />}
            </button>
            {openSections.dishes && (
            <div className="px-6 pb-6 space-y-5">

            <div className="space-y-5">
              {(() => {
                const splitCounts = countSplitCourses(
                  selectedDishes.map((sd) => dishesList.find((dish) => dish.id === sd.dishId)?.category)
                )

                // השורות מקובצות לפי קטגוריית המנה כדי שהרשימה תהיה קריאה.
                // idx המקורי נשמר לכל שורה, כי עליו נשענים עדכון/מחיקה ופתיחת הבורר.
                const rows = selectedDishes.map((item, idx) => ({
                  item,
                  idx,
                  dish: dishesList.find((d) => d.id === item.dishId),
                }))
                const assigned = rows.filter((r) => r.dish)
                const groups = collectCategories(
                  assigned.map((r) => r.dish!),
                  DEFAULT_DISH_CATEGORIES
                ).map((category) => ({
                  category,
                  rows: assigned.filter((r) => normalizeCategory(r.dish!.category) === category),
                }))

                // שורות שטרם נבחרה בהן מנה יורדות לסוף, ליד כפתור ההוספה
                const unassigned = rows.filter((r) => !r.dish)
                if (unassigned.length > 0) {
                  groups.push({ category: 'טרם נבחרה מנה', rows: unassigned })
                }

                const renderRow = ({ item, idx }: (typeof rows)[number]) => {
                  // Calculate single line dish plate cost
                  const dishObj = dishesList.find((d) => d.id === item.dishId)
                  const dishCost = dishCostPerPortion(dishObj)

                  const rowPortions = dishServedPortions(dishObj?.category, portions || 0, splitCounts)

                  const rowTotalCostScaled = dishCostForPortions(dishObj, rowPortions)

                  return (
                    <div key={idx} className="space-y-1.5">
                    <div
                      className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 p-3.5 bg-zinc-900/30 border border-zinc-800/50 hover:bg-zinc-900/40 hover:border-zinc-800/80 rounded-xl transition-all duration-200"
                    >
                      {/* Dish Selection */}
                      <div className="flex-1 min-w-[200px] relative">
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={(e) => {
                            if (isLocked) return
                            dishTriggerRef.current = e.currentTarget
                            setActiveDropdown(activeDropdown === idx ? null : idx)
                            setDishSearch('')
                          }}
                          className={`w-full text-right px-3.5 py-2.5 bg-zinc-950 border border-zinc-900 hover:border-zinc-800 rounded-lg text-zinc-200 text-sm focus:border-amber-500 transition-all outline-none flex items-center justify-between cursor-pointer ${isLocked ? 'opacity-60 cursor-not-allowed' : ''
                            }`}
                        >
                          <span className={dishObj ? "text-zinc-200 font-bold" : "text-zinc-400 font-medium"}>
                            {dishObj
                              ? `${dishObj.name} (₪${dishCost.toFixed(2)} / מנה)`
                              : "בחר מנה..."}
                          </span>
                          <span className="text-zinc-400 text-xs shrink-0">▼</span>
                        </button>

                        {/* Dropdown Popover */}
                        {activeDropdown === idx && (
                          <AnchoredDropdown
                            anchorRef={dishTriggerRef}
                            open
                            onClose={() => setActiveDropdown(null)}
                            maxHeight={320}
                            className="p-2 gap-2"
                          >
                            <div className="shrink-0">
                              <input
                                type="text"
                                placeholder="חפש מנה..."
                                value={dishSearch}
                                onChange={(e) => setDishSearch(e.target.value)}
                                className="w-full px-3 py-2 bg-black border border-zinc-900 rounded-lg text-white text-xs placeholder-zinc-600 focus:border-amber-500 outline-none text-right"
                                autoFocus
                              />
                            </div>
                            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-0.5 pr-1">
                                {(() => {
                                  const filteredOptions = dishesList.filter((d) =>
                                    d.name.toLowerCase().includes(dishSearch.toLowerCase()) &&
                                    !selectedDishes.some((sd, sidx) => sidx !== idx && sd.dishId === d.id)
                                  )
                                  if (filteredOptions.length === 0) {
                                    return <p className="text-xxs text-zinc-600 py-3.5 text-center">לא נמצאו מנות</p>
                                  }
                                  // מקובץ לפי הקטגוריות שהמנות עצמן משתמשות בהן, כדי שקטגוריה
                                  // חדשה תופיע כאן מעצמה בלי שינוי קוד
                                  return collectCategories(filteredOptions, DEFAULT_DISH_CATEGORIES).map((cat) => {
                                    const catDishes = inCategory(filteredOptions, cat)
                                    if (catDishes.length === 0) return null
                                    return (
                                      <div key={cat} className="space-y-0.5 mt-1.5 first:mt-0">
                                        <span className="block text-[10px] font-black text-amber-500/80 px-2 py-0.5 bg-zinc-900/40 rounded border border-zinc-900/30">
                                          {cat}
                                        </span>
                                        {catDishes.map((d) => {
                                          const isSelected = d.id === item.dishId
                                          const cost = dishCostPerPortion(d)
                                          return (
                                            <button
                                              key={d.id}
                                              type="button"
                                              onClick={() => {
                                                updateDishRow(idx, 'dishId', d.id)
                                                setActiveDropdown(null)
                                              }}
                                              className={`w-full text-right px-3 py-2 text-xs rounded-lg transition-colors cursor-pointer flex justify-between items-center ${isSelected
                                                  ? 'bg-amber-500/10 text-amber-400 font-black'
                                                  : 'text-zinc-300 hover:bg-zinc-900/60'
                                                }`}
                                            >
                                              <span className="flex items-center gap-1.5 min-w-0">
                                                <span className="truncate">{d.name}</span>
                                                {isCompositeDish(d) && (
                                                  <span className="shrink-0 text-[10px] font-bold text-amber-400/90 border border-amber-500/30 rounded px-1.5">
                                                    מנה מורכבת
                                                  </span>
                                                )}
                                                {!isOnMenu(d) && (
                                                  <span className="shrink-0 text-[10px] font-bold text-zinc-400 border border-dashed border-zinc-700 rounded px-1.5">
                                                    מחוץ לתפריט
                                                  </span>
                                                )}
                                              </span>
                                              <span className="text-xxs text-zinc-400 shrink-0 font-mono">
                                                ₪{cost.toFixed(2)}
                                              </span>
                                            </button>
                                          )
                                        })}
                                      </div>
                                    )
                                  })
                                })()}
                            </div>
                          </AnchoredDropdown>
                        )}
                      </div>

                      {/* Costing breakdown */}
                      <div className="w-32 text-left flex items-center justify-start font-mono text-sm shrink-0">
                        <span className="text-amber-500/70 text-xs ml-1">₪</span>
                        <span className="font-bold text-amber-500">{rowTotalCostScaled.toFixed(2)}</span>
                        <span className="text-zinc-400 text-xxs mr-1">
                          ({rowPortions} מנות)
                        </span>
                      </div>

                      {/* Remove row button */}
                      {!isLocked && (
                        <button
                          type="button"
                          onClick={() => removeDishRow(idx)}
                          className="p-2 hover:bg-red-500/10 text-zinc-400 hover:text-red-400 rounded-lg transition-all shrink-0 cursor-pointer text-center flex items-center justify-center self-end sm:self-auto"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {/* מנה מורכבת: כמה מכינים מכל תת-מנה ובכמה זה עולה */}
                    {dishObj && isCompositeDish(dishObj) && (
                      <CompositeBreakdown dish={dishObj} servings={rowPortions} />
                    )}
                    </div>
                  )
                }

                return groups.map((group) => (
                  <div key={group.category} className="space-y-2">
                    <div className="flex items-center gap-2 px-1">
                      <span className="text-[11px] font-black text-amber-500/80">{group.category}</span>
                      <span className="text-[10px] font-bold text-zinc-500 bg-zinc-900/60 px-2 py-0.5 rounded-full border border-zinc-900">
                        {group.rows.length}
                      </span>
                      <span className="flex-1 h-px bg-zinc-900" />
                    </div>
                    <div className="space-y-3">{group.rows.map(renderRow)}</div>
                  </div>
                ))
              })()}
            </div>

            {!isLocked && (
              <div className="flex justify-start pt-2">
                <button
                  type="button"
                  onClick={addDishRow}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-black border border-zinc-900 hover:border-zinc-800 text-xs font-bold text-amber-500 hover:text-amber-400 rounded-xl transition-all cursor-pointer"
                >
                  <PlusCircle className="h-4.5 w-4.5" />
                  הוסף שורת מנה
                </button>
              </div>
            )}
            </div>
            )}
          </div>

          {/* Section 4: Live Grocery requirements + purchase tracking */}
          {(() => {
            const purchasedItems = aggregatedIngredients.filter((i) =>
              purchasedIngredients.has(i.ingredientId)
            )
            const purchasedCount = purchasedItems.length
            const totalCount = aggregatedIngredients.length
            const remainingCount = totalCount - purchasedCount
            const purchasedPct = totalCount > 0 ? Math.round((purchasedCount / totalCount) * 100) : 0
            const purchasedValue = purchasedItems.reduce((sum, i) => sum + i.totalCost, 0)
            // Math.max: הפרש של שברים עשרוניים יכול לצאת ‎-0.00 כשהכל נרכש
            const remainingValue = Math.max(0, grandTotal - purchasedValue)
            // סימון רכש נשמר לפי מזהה אירוע, ולכן זמין רק לאחר שמירת האירוע
            const canTrackPurchases = !!orderId
            const shoppingGroups = collectCategories(aggregatedIngredients, DEFAULT_INGREDIENT_CATEGORIES).map(
              (category) => ({ category, items: inCategory(aggregatedIngredients, category) })
            )

            return (
              <div className="bg-zinc-950 border border-zinc-900 rounded-2xl shadow-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleSection('shopping')}
                  className="w-full flex items-center justify-between gap-3 p-6 text-right cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Beef className="h-4.5 w-4.5 text-amber-500 shrink-0" />
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold uppercase tracking-wider text-white text-right">
                        ריכוז רשימת קניות ורכש
                      </h3>
                      <p className="text-xxs text-zinc-400 mt-0.5 text-right">
                        {canTrackPurchases
                          ? 'סמן מה כבר נרכש ומה עוד נשאר להשלים'
                          : 'כמויות חומרי גלם מחושבות בזמן אמת עבור האירוע'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {canTrackPurchases && totalCount > 0 && (
                      <span className="text-xs font-black font-mono text-zinc-200">
                        {purchasedCount}/{totalCount} נרכשו
                      </span>
                    )}
                    {openSections.shopping ? (
                      <ChevronUp className="h-4 w-4 text-zinc-500" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-zinc-500" />
                    )}
                  </div>
                </button>

                {openSections.shopping && (
                  <div className="px-6 pb-6 space-y-4">
                    {!canTrackPurchases && (
                      <p className="text-xxs font-semibold text-zinc-500 bg-zinc-900/40 border border-zinc-900 rounded-xl px-3 py-2.5 flex items-center gap-2">
                        <ShoppingCart className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                        שמור את האירוע כדי לסמן אילו חומרי גלם כבר נרכשו.
                      </p>
                    )}

                    {totalCount > 0 && (
                      <div className={`grid grid-cols-1 gap-2 ${canTrackPurchases ? 'sm:grid-cols-3' : ''}`}>
                        {[
                          { label: 'סה"כ קנייה', value: grandTotal, color: 'text-zinc-200' },
                          ...(canTrackPurchases
                            ? [
                                { label: 'שווי שכבר נקנה', value: purchasedValue, color: 'text-emerald-400' },
                                { label: 'נשאר לקנות', value: remainingValue, color: 'text-amber-500' },
                              ]
                            : []),
                        ].map((tile) => (
                          <div
                            key={tile.label}
                            className="flex sm:block items-center justify-between gap-2 p-3 bg-zinc-900/20 border border-zinc-900 rounded-xl"
                          >
                            <span className="block text-[10px] text-zinc-500 font-semibold">{tile.label}</span>
                            <span className={`text-sm font-black font-mono ${tile.color}`}>
                              ₪{tile.value.toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {canTrackPurchases && totalCount > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xxs font-bold">
                          <span className="text-zinc-400">
                            {remainingCount > 0 ? `נותרו ${remainingCount} פריטים לרכישה` : 'הרכש הושלם'}
                          </span>
                          <span className="font-mono text-zinc-200">{purchasedPct}%</span>
                        </div>
                        <div className="w-full bg-zinc-900 h-2 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              purchasedPct === 100 ? 'bg-emerald-500' : 'bg-amber-500'
                            }`}
                            style={{ width: `${purchasedPct}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {totalCount > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-zinc-400">מוצרים לרכישה</span>
                        <button
                          type="button"
                          onClick={() => printShoppingList(shoppingGroups)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/40 border border-zinc-800 hover:border-zinc-600 hover:bg-zinc-900 text-zinc-400 hover:text-zinc-100 text-[10px] font-semibold transition-all cursor-pointer"
                        >
                          <Printer className="h-3 w-3 shrink-0" />
                          הדפס רשימה
                        </button>
                      </div>
                    )}

                    <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                      {totalCount === 0 ? (
                        <p className="text-zinc-600 text-xs py-4 text-center">טרם נבחרו מנות.</p>
                      ) : (
                        shoppingGroups.map((group) => (
                          <div key={group.category} className="space-y-2">
                            <div className="flex items-center gap-2 px-1">
                              <span className="text-[11px] font-black text-amber-500/80">{group.category}</span>
                              <span className="text-[10px] font-bold text-zinc-500 bg-zinc-900/60 px-2 py-0.5 rounded-full border border-zinc-900">
                                {group.items.filter((i) => purchasedIngredients.has(i.ingredientId)).length}/{group.items.length}
                              </span>
                              <span className="flex-1 h-px bg-zinc-900" />
                            </div>
                            {group.items.map((item) => {
                          const isPurchased = purchasedIngredients.has(item.ingredientId)
                          const isSavingThis = purchaseSavingId === item.ingredientId

                          const row = (
                            <>
                              {canTrackPurchases && (
                                <span
                                  className={`h-5 w-5 shrink-0 rounded-md border flex items-center justify-center transition-all ${
                                    isPurchased ? 'bg-emerald-500 border-emerald-500' : 'bg-black border-zinc-700'
                                  }`}
                                >
                                  {isSavingThis ? (
                                    <Loader2 className="h-3 w-3 animate-spin text-white" />
                                  ) : (
                                    isPurchased && <Check className="h-3.5 w-3.5 text-white" />
                                  )}
                                </span>
                              )}

                              <div className="min-w-0 flex-1 text-right">
                                <span
                                  className={`block text-xs font-bold truncate ${
                                    isPurchased
                                      ? 'text-emerald-300 line-through decoration-emerald-500/40'
                                      : 'text-zinc-200'
                                  }`}
                                >
                                  {item.ingredientName}
                                </span>
                                <span
                                  className={`text-xxs font-semibold uppercase font-mono mt-0.5 inline-block ${
                                    isPurchased ? 'text-emerald-400/70' : 'text-zinc-400'
                                  }`}
                                >
                                  {item.totalQuantity.toFixed(2)} {getUnitLabel(item.unit)}
                                </span>
                              </div>

                              <div className="text-left shrink-0 flex items-center gap-2">
                                {canTrackPurchases && (
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                      isPurchased ? 'text-emerald-400 bg-emerald-500/10' : 'text-zinc-500 bg-zinc-900'
                                    }`}
                                  >
                                    {isPurchased ? 'נרכש' : 'נשאר'}
                                  </span>
                                )}
                                <span
                                  className={`text-xs font-bold ${isPurchased ? 'text-emerald-500/70' : 'text-amber-500'}`}
                                >
                                  ₪{item.totalCost.toFixed(2)}
                                </span>
                              </div>
                            </>
                          )

                          const dishesButton = (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => setUsageItem(item)}
                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-black/40 border border-zinc-800 hover:border-zinc-600 hover:bg-zinc-900 text-zinc-400 hover:text-zinc-100 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                            >
                              <ChefHat className="h-3 w-3 shrink-0" />
                              <span className="text-[10px] font-semibold">
                                {item.dishes.length > 0 ? 'פירוט מנות' : 'איך זה חושב'}
                              </span>
                              {item.dishes.length > 0 && (
                                <span className="text-[9px] font-black text-zinc-200 bg-zinc-800 px-1.5 rounded-full shrink-0">
                                  {item.dishes.length}
                                </span>
                              )}
                              <ChevronLeft className="h-3 w-3 shrink-0" />
                            </button>
                          )

                          return (
                            <div
                              key={item.ingredientId}
                              className={`rounded-xl border transition-all ${
                                canTrackPurchases && isPurchased
                                  ? 'bg-emerald-500/5 border-emerald-500/20'
                                  : 'bg-zinc-900/20 border-zinc-900/80 hover:border-zinc-800/80'
                              }`}
                            >
                              {canTrackPurchases ? (
                                <button
                                  type="button"
                                  disabled={isLocked || saving || purchaseSavingId !== null}
                                  onClick={() => togglePurchased(item.ingredientId, !isPurchased)}
                                  className={`w-full p-3 pb-2 flex items-center gap-3 text-right cursor-pointer disabled:cursor-not-allowed ${
                                    isLocked ? '' : 'disabled:opacity-60'
                                  }`}
                                >
                                  {row}
                                </button>
                              ) : (
                                <div className="p-3 pb-2 flex items-center gap-3 text-right">{row}</div>
                              )}
                              <div className={`pb-3 pl-3 flex ${canTrackPurchases ? 'pr-11' : 'pr-3'}`}>{dishesButton}</div>
                            </div>
                          )
                            })}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })()}

          {/* Section 5: Preparation Tracking (personal) — hidden once completed/paid */}
          {orderId && status !== 'Completed' && status !== 'Paid' && (() => {
            const prepDishes = selectedDishes
              .filter((sd) => sd.dishId)
              .map((sd) => ({ ...sd, dish: dishesList.find((d) => d.id === sd.dishId) }))
              .filter((x) => x.dish) as (SelectedDishItem & { dish: Dish })[]

            // מנה מורכבת נפתחת לתתי-המנות שלה: כל מנה פעם אחת, עם הכמות הכוללת להזמנה
            const prepLines = orderPrepLines(prepDishes.map((x) => x.dish), portions || 0).map((line) => ({
              ...line,
              isPrepared: line.onOrder
                ? !!prepDishes.find((x) => x.dishId === line.dishId)?.isPrepared
                : preparedComponents.has(line.dishId),
            }))

            const totalPrep = prepLines.length
            const donePrep = prepLines.filter((line) => line.isPrepared).length
            const pct = totalPrep > 0 ? Math.round((donePrep / totalPrep) * 100) : 0

            const grouped = collectCategories(prepLines, DEFAULT_DISH_CATEGORIES).map((cat) => ({
              cat,
              items: inCategory(prepLines, cat),
            }))

            return (
              <div className="bg-zinc-950 border border-amber-500/20 rounded-2xl shadow-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleSection('prep')}
                  className="w-full flex items-center justify-between gap-3 p-6 text-right cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <ChefHat className="h-5 w-5 text-amber-500 shrink-0" />
                    <div>
                      <h2 className="text-sm font-bold uppercase tracking-wider text-amber-400">מעקב הכנה</h2>
                      <p className="text-xxs text-zinc-500 mt-0.5">סמן אילו מנות כבר הוכנו ומה עוד נשאר</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-black font-mono text-zinc-200">{donePrep}/{totalPrep} מוכן</span>
                    {openSections.prep ? <ChevronUp className="h-4 w-4 text-zinc-500" /> : <ChevronDown className="h-4 w-4 text-zinc-500" />}
                  </div>
                </button>

                {openSections.prep && (
                  <div className="px-6 pb-6 space-y-5">
                    {totalPrep === 0 ? (
                      <p className="text-zinc-600 text-xs py-2 text-center">טרם נבחרו מנות להזמנה זו. הוסף מנות ושמור כדי לעקוב אחר ההכנה.</p>
                    ) : (
                      <>
                        {/* Overall progress */}
                        <div className="space-y-1.5">
                          <div className="flex justify-between text-xxs font-bold">
                            <span className="text-zinc-400">התקדמות כללית</span>
                            <span className="font-mono text-zinc-200">{pct}%</span>
                          </div>
                          <div className="w-full bg-zinc-900 h-2 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${pct === 100 ? 'bg-emerald-500' : 'bg-amber-500'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        {/* Grouped by category */}
                        <div className="space-y-4">
                          {grouped.map((g) => {
                            const catDone = g.items.filter((line) => line.isPrepared).length
                            return (
                              <div key={g.cat} className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <h3 className="text-xxs font-extrabold uppercase tracking-wider text-zinc-500">{g.cat}</h3>
                                  <span className="text-[10px] font-mono text-zinc-500">{catDone}/{g.items.length}</span>
                                </div>
                                <div className="space-y-1.5">
                                  {g.items.map((line) => (
                                    <PrepLineRow
                                      key={line.dishId}
                                      line={line}
                                      isPrepared={line.isPrepared}
                                      isSaving={prepSavingDishId === line.dishId}
                                      disabled={saving || prepSavingDishId !== null}
                                      onToggle={() =>
                                        line.onOrder
                                          ? togglePrepared(line.dishId, !line.isPrepared)
                                          : toggleComponentPrepared(line.dishId, !line.isPrepared)
                                      }
                                    />
                                  ))}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            )
          })()}

          {/* Form Actions */}
          <div className="flex items-center justify-end gap-3 pt-4">
            <button
              type="button"
              onClick={() => {
                if (isLocked) {
                  window.open(`/orders/${orderId}/client-summary`, '_blank')
                } else {
                  handleSaveAndGenerateSummary()
                }
              }}
              disabled={saving}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-3 bg-zinc-950 border border-zinc-900 hover:border-zinc-800 text-zinc-300 hover:text-white font-bold rounded-xl text-xs shadow-md transition-all cursor-pointer mr-auto ml-0 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <span>הפקת סיכום ללקוח</span>
              )}
            </button>

            <Link
              href="/orders"
              className="px-5 py-3 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-semibold rounded-xl text-xs transition-all"
            >
              חזרה להזמנות
            </Link>
            {(!isLocked || orderId !== undefined) && (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-1.5 px-6 py-3 bg-gradient-to-r from-yellow-600 via-amber-500 to-yellow-600 hover:from-yellow-500 hover:via-amber-600 hover:to-yellow-500 text-white font-bold rounded-xl text-xs shadow-lg shadow-amber-500/10 transition-all cursor-pointer disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
                <span>{isLocked ? 'עדכן עלות בפועל' : (orderId ? 'שמור שינויים' : 'צור הזמנה')}</span>
              </button>
            )}
          </div>
        </form>
      </div>


      {/* שלב 1: האם לנהל מעקב תשלום על האירוע שהושלם */}
      {paymentAskOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/85 backdrop-blur-xs" dir="rtl">
          <div className="w-full max-w-md bg-zinc-950 border border-amber-500/20 rounded-2xl overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="p-6 text-right flex gap-4 items-start">
              <div className="p-2 bg-zinc-900/60 border border-zinc-800 rounded-xl shrink-0">
                <Wallet className="h-6 w-6 text-amber-500" />
              </div>
              <div className="space-y-2 flex-1">
                <h3 className="text-base font-bold text-white leading-tight">מעקב תשלום</h3>
                <p className="text-zinc-400 text-xs font-medium leading-relaxed">
                  האירוע סומן כהושלם. לפתוח משימת מעקב תשלום עבור {clientName.trim() || 'הלקוח'}?
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-3 p-6 pt-0">
              <button
                type="button"
                onClick={declinePaymentTracking}
                className="px-5 py-2.5 bg-zinc-950 border border-zinc-800 hover:bg-zinc-900 text-zinc-300 font-bold rounded-xl text-xs transition-all cursor-pointer"
              >
                לא, תודה
              </button>
              <button
                type="button"
                onClick={confirmPaymentTracking}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-gradient-to-r from-yellow-600 to-amber-500 hover:from-yellow-500 hover:to-amber-600 text-white font-bold rounded-xl text-xs shadow-md transition-all cursor-pointer"
              >
                <Check className="h-4 w-4" />
                כן, נהל מעקב
              </button>
            </div>
          </div>
        </div>
      )}

      {/* שלב 2: מתי מועד התשלום */}
      {paymentDateOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/85 backdrop-blur-xs" dir="rtl">
          <div className="w-full max-w-sm bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="h-14 flex items-center justify-between px-6 border-b border-zinc-900">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <CalendarClock className="h-5 w-5 text-amber-500" />
                מועד התשלום
              </h3>
              <button
                type="button"
                onClick={() => setPaymentDateOpen(false)}
                className="p-1 hover:bg-zinc-900 text-zinc-400 hover:text-white rounded-lg transition-all cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {paymentDateError && (
              <div className="p-4 bg-red-500/10 border-b border-red-500/20 text-red-400 text-xs font-semibold text-right">
                {paymentDateError}
              </div>
            )}

            <form onSubmit={submitPaymentDate} className="p-6 space-y-4 text-right">
              <div>
                <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-500 mb-2">
                  עד מתי לשלם?
                </label>
                <DateInput
                  required
                  value={paymentDateInput}
                  onChange={(e) => {
                    setPaymentDateInput(e.target.value)
                    setPaymentDateError(null)
                  }}
                  className="w-full px-4 py-2.5 bg-black border border-zinc-900 rounded-xl text-white text-sm transition-all font-semibold"
                />
              </div>

              <div className="p-3 bg-black/40 border border-zinc-900 rounded-xl space-y-1">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">תצוגה מקדימה של המשימה</p>
                <p className="text-xs font-bold text-zinc-200">{paymentTaskTitle}</p>
                <p className="text-[11px] font-medium text-zinc-400 whitespace-pre-wrap leading-relaxed">
                  {paymentTaskDetails}
                </p>
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-zinc-900">
                <button
                  type="button"
                  onClick={() => setPaymentDateOpen(false)}
                  className="px-4 py-2.5 bg-zinc-950 border border-zinc-800 hover:bg-zinc-900 text-zinc-300 font-bold rounded-xl text-xs transition-all cursor-pointer"
                >
                  ביטול
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-gradient-to-r from-yellow-600 to-amber-500 hover:from-yellow-500 hover:to-amber-600 text-white font-bold rounded-xl text-xs shadow-md transition-all cursor-pointer"
                >
                  <Check className="h-4 w-4" />
                  אשר
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {customerLedger && (
        <RecordPaymentModal
          isOpen={!!paymentModal}
          ledger={customerLedger}
          paymentId={paymentModal?.paymentId}
          focusOrderId={paymentModal?.paymentId ? null : orderId}
          onClose={() => setPaymentModal(null)}
          onSaved={handleOrderPaymentSaved}
        />
      )}
      {orderItem && (
        <InvoiceModal
          isOpen={invoiceOpen}
          items={[orderItem]}
          showAllocationNumber={businessSettings.taxStatus === 'licensed'}
          onClose={() => setInvoiceOpen(false)}
          onSaved={() => {
            setInvoiceOpen(false)
            setLedgerVersion((v) => v + 1)
            router.refresh()
          }}
        />
      )}

      <CustomerFormModal
        isOpen={customerModalOpen}
        customer={editingCustomer}
        initialName={customerModalName}
        defaultSegment="catering"
        requireCatering
        onClose={() => {
          setCustomerModalOpen(false)
          setEditingCustomer(null)
        }}
        onSaved={handleCustomerSaved}
      />

      {/* פופאפ: לאילו מנות באירוע שייך חומר הגלם */}
      {usageItem && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/85 backdrop-blur-xs"
          dir="rtl"
          onClick={() => !openingDishId && setUsageItem(null)}
        >
          <div
            className="w-full max-w-md bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden shadow-2xl animate-in fade-in zoom-in-95 duration-200 flex flex-col max-h-[80vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-zinc-900">
              <div className="min-w-0 text-right">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <ChefHat className="h-5 w-5 text-zinc-400 shrink-0" />
                  <span className="truncate">{usageItem.ingredientName}</span>
                </h3>
                <p className="text-xxs text-zinc-400 mt-1">
                  סה״כ {usageItem.totalQuantity.toFixed(2)} {getUnitLabel(usageItem.unit)} ·{' '}
                  {usageItem.dishes.length > 0 ? `משויך ל-${usageItem.dishes.length} מנות` : 'לא משויך למנה'}
                </p>
              </div>
              <button
                type="button"
                disabled={!!openingDishId}
                onClick={() => setUsageItem(null)}
                className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-900 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 space-y-2 overflow-y-auto">
              {usageItem.autoNote && (
                <p className="text-xxs font-semibold text-zinc-400 bg-zinc-900/40 border border-zinc-900 rounded-xl px-3 py-2.5">
                  {usageItem.autoNote}
                </p>
              )}
              {usageItem.dishes.map((d) => (
                <button
                  key={d.dishId}
                  type="button"
                  disabled={!!openingDishId}
                  onClick={() => {
                    setOpeningDishId(d.dishId)
                    router.push(`/dishes?edit=${encodeURIComponent(d.recipeDishId ?? d.dishId)}`)
                  }}
                  className="w-full p-3 rounded-xl border border-zinc-900 bg-zinc-900/20 hover:bg-zinc-900 hover:border-zinc-700 flex items-center gap-3 text-right transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed group"
                >
                  <div className="min-w-0 flex-1">
                    <span className="block text-xs font-bold text-zinc-200 group-hover:text-white truncate">
                      {d.dishName}
                    </span>
                    <span className="text-[10px] font-semibold text-zinc-500">{d.dishCategory}</span>
                  </div>
                  <span className="text-xs font-bold font-mono text-zinc-300 shrink-0">
                    {d.quantity.toFixed(2)} {getUnitLabel(usageItem.unit)}
                  </span>
                  {openingDishId === d.dishId ? (
                    <Loader2 className="h-4 w-4 animate-spin text-zinc-300 shrink-0" />
                  ) : (
                    <ChevronLeft className="h-4 w-4 text-zinc-600 group-hover:text-zinc-200 shrink-0" />
                  )}
                </button>
              ))}
            </div>

            {usageItem.dishes.length > 0 && (
              <p className="px-6 py-3 border-t border-zinc-900 text-[10px] text-zinc-500 text-right">
                לחיצה על מנה פותחת את המתכון שלה
              </p>
            )}
          </div>
        </div>
      )}

      {saving && (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-zinc-950/85 border border-zinc-900 rounded-2xl p-6 flex flex-col items-center shadow-2xl">
            <Loader2 className="h-10 w-10 text-amber-500 animate-spin mb-4" />
            <p className="text-zinc-200 text-sm font-bold">שומר אירוע, אנא המתן...</p>
          </div>
        </div>
      )}
    </div>
  )
}
