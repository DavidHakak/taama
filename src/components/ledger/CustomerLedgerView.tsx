"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BookOpenText,
  Building2,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  Edit2,
  Hourglass,
  Loader2,
  Mail,
  MessageCircle,
  Phone,
  Printer,
  Sparkles,
  TriangleAlert,
  User,
  Wallet,
  X,
} from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import { useCustomDialogs } from "@/hooks/useCustomDialogs";
import CustomerFormModal, {
  CUSTOMER_TYPE_LABELS,
} from "@/components/customers/CustomerFormModal";
import AgingBar from "@/components/ledger/AgingBar";
import InvoiceModal from "@/components/ledger/InvoiceModal";
import LedgerEventsTab from "@/components/ledger/LedgerEventsTab";
import LedgerPaymentsTab from "@/components/ledger/LedgerPaymentsTab";
import LedgerRowsTab, {
  type LedgerRange,
} from "@/components/ledger/LedgerRowsTab";
import Money from "@/components/ledger/Money";
import RecordPaymentModal, {
  type SavedPaymentResult,
} from "@/components/ledger/RecordPaymentModal";
import { AnchoredDropdown } from "@/components/ui/AnchoredDropdown";
import {
  DEFAULT_BUSINESS_SETTINGS,
  errorMessage,
  fetchBusinessSettings,
  fetchCustomerLedgerData,
  ledgerFor,
  type BusinessSettings,
  type LedgerCustomerRow,
} from "@/components/ledger/ledgerData";
import { formatDate, todayIso } from "@/utils/dates";
import { formatMoney, fromAgorot, toAgorot } from "@/utils/money";
import {
  buildReminderText,
  daysLabel,
  describePaymentTerms,
  formatPaymentTerms,
  planCreditApplication,
  toWhatsappPhone,
  type LedgerItem,
  type LedgerPaymentView,
} from "@/utils/ledger";

type Tab = "events" | "ledger" | "payments";

const TABS: { value: Tab; label: string }[] = [
  { value: "events", label: "לפי אירועים" },
  { value: "ledger", label: "כרטסת" },
  { value: "payments", label: "תשלומים" },
];

const actionButton =
  "inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-zinc-950 border border-zinc-900 hover:border-zinc-800 text-zinc-300 hover:text-white rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50";

function StatCard({
  label,
  children,
  sub,
}: {
  label: string;
  children: React.ReactNode;
  sub?: React.ReactNode;
}) {
  return (
    <div className="bg-zinc-950 border border-zinc-900 rounded-2xl p-4">
      <span className="block text-xs font-semibold text-zinc-500 mb-1.5">
        {label}
      </span>
      <div className="text-xl font-black text-zinc-100">{children}</div>
      {sub && (
        <div className="text-[11px] font-semibold text-zinc-500 mt-1">
          {sub}
        </div>
      )}
    </div>
  );
}

/** כרטסת לקוח: חיובים מול תשלומים, יתרות, גיול, ופעולות גבייה */
export default function CustomerLedgerView({
  customerId,
}: {
  customerId: string;
}) {
  const router = useRouter();
  const supabase = createClient();
  const { showAlert, showConfirm, CustomDialogs } = useCustomDialogs();
  const today = todayIso();

  const [row, setRow] = useState<LedgerCustomerRow | null>(null);
  const [settings, setSettings] = useState<BusinessSettings>(
    DEFAULT_BUSINESS_SETTINGS,
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("events");
  const [range, setRange] = useState<LedgerRange>({ from: "", to: "" });
  const [paymentModal, setPaymentModal] = useState<{
    paymentId: string | null;
    focusOrderId: string | null;
  } | null>(null);
  const [invoiceItems, setInvoiceItems] = useState<LedgerItem[] | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  // האירועים שסומנו בטאב "לפי אירועים" — גם לחשבונית וגם להדפסה מתוך "דף חשבון"
  const [selectedEvents, setSelectedEvents] = useState<Set<string>>(new Set());
  const [printOpen, setPrintOpen] = useState(false);
  const printButtonRef = useRef<HTMLButtonElement>(null);

  const fetchLedger = useCallback(
    () =>
      Promise.all([
        fetchCustomerLedgerData(supabase, customerId),
        fetchBusinessSettings(supabase),
      ]),
    [supabase, customerId],
  );

  useEffect(() => {
    let cancelled = false;
    fetchLedger()
      .then(([data, business]) => {
        if (cancelled) return;
        setRow(data);
        setSettings(business);
      })
      .catch((err: unknown) => {
        console.error("Error loading customer ledger:", err);
        if (!cancelled) setError(errorMessage(err, "שגיאה בטעינת הכרטסת"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchLedger]);

  const load = async () => {
    const [data, business] = await fetchLedger();
    setRow(data);
    setSettings(business);
  };

  const ledger = useMemo(
    () =>
      row
        ? ledgerFor(row, {
            today,
            from: range.from || null,
            to: range.to || null,
          })
        : null,
    [row, today, range],
  );

  /** טעינה מחדש אחרי שינוי, וסנכרון ה-router עם המסד */
  const refresh = async () => {
    await load();
    router.refresh();
  };

  const runMutation = async (
    mutate: () => Promise<string | null>,
    failure: string,
  ) => {
    try {
      setBusy(true);
      const successMessage = await mutate();
      await refresh();
      if (successMessage) showAlert(successMessage, "הצלחה", "success");
    } catch (err: unknown) {
      console.error(failure, err);
      showAlert(errorMessage(err, failure), "שגיאה", "error");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24">
        <Loader2 className="h-10 w-10 text-zinc-400 animate-spin mb-4" />
        <p className="text-zinc-400 text-sm">טוען את הכרטסת...</p>
      </div>
    );
  }

  if (!row || !ledger) {
    return (
      <div className="space-y-4 text-right" dir="rtl">
        <Link
          href="/customers"
          className="inline-flex items-center gap-1 text-sm font-semibold text-zinc-400 hover:text-white"
        >
          <ChevronRight className="h-4 w-4" />
          חזרה ללקוחות
        </Link>
        <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl flex items-center gap-3">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p className="text-xs font-semibold">{error ?? "הלקוח לא נמצא."}</p>
        </div>
      </div>
    );
  }

  const { summary } = ledger;
  const creditLimit =
    row.credit_limit !== null && row.credit_limit !== undefined
      ? toAgorot(row.credit_limit)
      : null;
  // חשיפה: כל מה שעוד לא שולם, כולל אירועים עתידיים, פחות זכות שטרם קוזזה
  const exposure =
    summary.openBalance + summary.futureRemaining - summary.unallocatedCredit;
  const reminderText = buildReminderText(ledger, {
    businessName: settings.businessName,
    paymentInstructions: settings.paymentInstructions,
  });
  const whatsappPhone = toWhatsappPhone(row.phone);
  const hasDebt = summary.netBalance > 0;
  const creditPlan = planCreditApplication(ledger);
  const legacyPayments = ledger.payments.filter((p) => p.isLegacy);
  const TypeIcon = row.customer_type === "company" ? Building2 : User;
  // מה אפשר להדפיס מ"דף חשבון". האפשרות של הטאב הפתוח מסומנת, והיא מודפסת לפי מה שנבחר בו
  const statementBase = `/customers/${row.id}/statement`;
  const selectedEventIds = ledger.items
    .filter((i) => selectedEvents.has(i.id))
    .map((i) => i.id);
  const rangeParams = `${range.from ? `&from=${range.from}` : ""}${range.to ? `&to=${range.to}` : ""}`;
  const rangeLabel =
    range.from || range.to
      ? `${range.from ? formatDate(range.from) : "מההתחלה"} – ${range.to ? formatDate(range.to) : "היום"}`
      : "כל התקופה";
  const printOptions: {
    key: string;
    tab: Tab | null;
    href: string;
    title: string;
    detail: string;
  }[] = [
    {
      key: "summary",
      tab: null,
      href: statementBase,
      title: "דף חשבון מקוצר",
      detail: "יתרה, אירועים פתוחים לתשלום ותשלומים מ-90 הימים האחרונים",
    },
    {
      key: "ledger",
      tab: "ledger",
      href: `${statementBase}?view=ledger${rangeParams}`,
      title: `כרטסת מלאה · ${rangeLabel}`,
      detail:
        "כל אירוע עם התשלומים ששולמו עליו ומה נשאר, כל תשלום ועל מה שולם, והתנועות. את הטווח בוחרים בטאב \"כרטסת\"",
    },
    {
      key: "events",
      tab: "events",
      href:
        selectedEventIds.length > 0
          ? `${statementBase}?view=events&ids=${selectedEventIds.join(",")}`
          : `${statementBase}?view=events`,
      title:
        selectedEventIds.length === 0
          ? "כל האירועים"
          : selectedEventIds.length === 1
            ? "האירוע שסומן"
            : `${selectedEventIds.length} האירועים שסומנו`,
      detail:
        selectedEventIds.length > 0
          ? "רק מה שסומן בטאב \"לפי אירועים\", כל אירוע עם התשלומים שלו"
          : "כל אירוע עם התשלומים שלו. כדי להדפיס רק חלק, מסמנים אותם בטאב \"לפי אירועים\"",
    },
    {
      key: "payments",
      tab: "payments",
      href: `${statementBase}?view=payments`,
      title: "רשימת תשלומים",
      detail: "כל התשלומים: מתי, כמה, באיזה אמצעי ועל אילו אירועים",
    },
  ];

  const handlePaymentSaved = (result: SavedPaymentResult) => {
    setPaymentModal(null);
    const before = new Map(ledger.items.map((i) => [i.id, i]));
    runMutation(async () => {
      const nowPaid = result.orders
        .filter(
          (o) =>
            o.status === "Paid" && before.get(o.id)?.order.status !== "Paid",
        )
        .map((o) => before.get(o.id)?.name)
        .filter(Boolean);
      return nowPaid.length > 0
        ? `התשלום נשמר.\nהאירועים שסומנו כ'שולם' (ומשימות מעקב התשלום שלהם נסגרו): ${nowPaid.join(", ")}`
        : "התשלום נשמר.";
    }, "שגיאה ברענון הכרטסת");
  };

  const handleDelete = (view: LedgerPaymentView) => {
    const reopened = view.allocations.map((a) => `"${a.orderName}"`).join(", ");
    showConfirm(
      `למחוק את התשלום מ-${formatDate(view.date)} על ${formatMoney(view.amount)}?` +
        (reopened
          ? `\n${reopened} ייפתחו שוב לתשלום על הסכום ששויך אליהם.`
          : ""),
      () =>
        runMutation(async () => {
          const { error: rpcError } = await supabase.rpc(
            "delete_customer_payment",
            { p_payment_id: view.id },
          );
          if (rpcError) throw rpcError;
          return "התשלום נמחק.";
        }, "שגיאה במחיקת התשלום"),
      "מחיקת תשלום",
    );
  };

  const handleApplyCredit = () => {
    const names = [
      ...new Set(
        creditPlan.map(
          (l) => ledger.items.find((i) => i.id === l.order_id)?.name,
        ),
      ),
    ].join(", ");
    const total = creditPlan.reduce((sum, l) => sum + l.amount, 0);
    showConfirm(
      `לקזז ${formatMoney(total)} מהזכות של הלקוח מול: ${names}?\nהקיזוז סוגר קודם את האירוע שמועד התשלום שלו הכי מוקדם.`,
      () =>
        runMutation(async () => {
          const { error: rpcError } = await supabase.rpc(
            "apply_customer_credit",
            {
              p_allocations: creditPlan.map((l) => ({
                ...l,
                amount: fromAgorot(l.amount),
              })),
            },
          );
          if (rpcError) throw rpcError;
          return "הזכות קוזזה מול החובות.";
        }, "שגיאה בקיזוז הזכות"),
      "קיזוז זכות",
    );
  };

  const paceLabel =
    summary.avgDaysLate === null
      ? "—"
      : summary.avgDaysLate === 0
        ? "בזמן"
        : summary.avgDaysLate > 0
          ? `${daysLabel(summary.avgDaysLate)} אחרי המועד`
          : `${daysLabel(-summary.avgDaysLate)} לפני המועד`;

  return (
    <div className="space-y-6 text-right" dir="rtl">
      <Link
        href="/customers"
        className="inline-flex items-center gap-1 text-sm font-semibold text-zinc-400 hover:text-white transition-colors"
      >
        <ChevronRight className="h-4 w-4" />
        חזרה ללקוחות
      </Link>

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
            <BookOpenText className="h-8 w-8 text-zinc-400" />
            {row.name}
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-semibold text-zinc-400">
            <span className="inline-flex items-center gap-1">
              <TypeIcon className="h-3.5 w-3.5 text-zinc-500" />
              {CUSTOMER_TYPE_LABELS[row.customer_type]}
              {row.company_number && (
                <span className="font-mono text-zinc-500">
                  · ח.פ {row.company_number}
                </span>
              )}
            </span>
            <a
              href={`tel:${row.phone}`}
              dir="ltr"
              className="inline-flex items-center gap-1 font-mono hover:text-white"
            >
              <Phone className="h-3.5 w-3.5 text-zinc-500" />
              {row.phone}
            </a>
            {row.email && (
              <a
                href={`mailto:${row.email}`}
                className="inline-flex items-center gap-1 hover:text-white"
              >
                <Mail className="h-3.5 w-3.5 text-zinc-500" />
                {row.email}
              </a>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              title={describePaymentTerms(row.payment_terms)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-extrabold border bg-zinc-800 text-zinc-100 border-zinc-600"
            >
              <Hourglass className="h-3 w-3" />
              תנאי תשלום: {formatPaymentTerms(row.payment_terms)}
            </span>
            {creditLimit !== null && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-extrabold border ${
                  exposure > creditLimit
                    ? "bg-red-500/10 text-red-400 border-red-500/20"
                    : "bg-zinc-900/60 text-zinc-300 border-zinc-800"
                }`}
              >
                מסגרת אשראי <Money value={creditLimit} whole /> · בשימוש{" "}
                <Money value={Math.max(exposure, 0)} whole />
              </span>
            )}
          </div>
          {row.billing_notes && (
            <p className="text-xs text-zinc-400 max-w-2xl whitespace-pre-line">
              <span className="font-bold text-zinc-500">הערות גבייה: </span>
              {row.billing_notes}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2 lg:justify-end lg:max-w-md">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              setPaymentModal({ paymentId: null, focusOrderId: null })
            }
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-zinc-100 hover:bg-white text-zinc-950 font-bold text-xs rounded-xl shadow-lg shadow-black/40 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
          >
            <Wallet className="h-4 w-4" />
            רשום תשלום
          </button>
          <button
            ref={printButtonRef}
            type="button"
            onClick={() => setPrintOpen((open) => !open)}
            aria-expanded={printOpen}
            className={actionButton}
          >
            <Printer className="h-4 w-4" />
            דף חשבון
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${printOpen ? "rotate-180" : ""}`}
            />
          </button>
          <AnchoredDropdown
            anchorRef={printButtonRef}
            open={printOpen}
            onClose={() => setPrintOpen(false)}
            matchAnchorWidth={false}
            width={320}
            maxHeight={420}
          >
            <div className="p-1.5 overflow-y-auto space-y-1">
              <span className="block px-2.5 pt-1 pb-0.5 text-[11px] font-bold text-zinc-500">
                מה להדפיס?
              </span>
              {printOptions.map((option) => {
                const current = option.tab === tab;
                return (
                  <Link
                    key={option.key}
                    href={option.href}
                    target="_blank"
                    onClick={() => setPrintOpen(false)}
                    className={`block px-3 py-2.5 rounded-lg border transition-colors ${
                      current
                        ? "bg-zinc-900 border-zinc-600 hover:border-zinc-400"
                        : "border-transparent hover:bg-zinc-900"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-zinc-100">
                        {option.title}
                      </span>
                      {current && (
                        <span className="shrink-0 px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-950 text-[10px] font-extrabold">
                          הטאב הפתוח
                        </span>
                      )}
                    </span>
                    <span className="block mt-0.5 text-[11px] font-semibold text-zinc-400 leading-relaxed">
                      {option.detail}
                    </span>
                  </Link>
                );
              })}
            </div>
          </AnchoredDropdown>
          {whatsappPhone && hasDebt && (
            <a
              href={`https://wa.me/${whatsappPhone}?text=${encodeURIComponent(reminderText)}`}
              target="_blank"
              rel="noopener noreferrer"
              className={actionButton}
            >
              <MessageCircle className="h-4 w-4" />
              תזכורת בוואטסאפ
            </a>
          )}
          {row.email && hasDebt && (
            <a
              href={`mailto:${row.email}?subject=${encodeURIComponent(`ריכוז חשבון — ${settings.businessName}`)}&body=${encodeURIComponent(reminderText)}`}
              className={actionButton}
            >
              <Mail className="h-4 w-4" />
              תזכורת במייל
            </a>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => setEditOpen(true)}
            className={actionButton}
          >
            <Edit2 className="h-4 w-4" />
            ערוך לקוח
          </button>
          <Link
            href={`/orders/new?customer=${row.id}`}
            className={actionButton}
          >
            <CalendarPlus className="h-4 w-4" />
            אירוע חדש
          </Link>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl flex items-center gap-3">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p className="text-xs font-semibold">{error}</p>
          <button
            onClick={() => setError(null)}
            className="mr-auto ml-0 text-red-400 hover:text-red-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {summary.unallocatedCredit > 0 && (
        <div className="p-4 bg-zinc-900 border border-zinc-700 rounded-xl flex flex-wrap items-center gap-3">
          <Sparkles className="h-5 w-5 text-zinc-200 shrink-0" />
          <p className="text-xs font-semibold text-zinc-100 flex-1 min-w-[200px]">
            ללקוח זכות של <Money value={summary.unallocatedCredit} /> מתשלומים
            שלא שויכו לאירוע.
            {creditPlan.length === 0 &&
              " אין כרגע חוב פתוח לקזז מולה — אפשר לקזז אותה כשיהיה אירוע חדש."}
          </p>
          {creditPlan.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={handleApplyCredit}
              className="px-3.5 py-2 text-xs font-bold rounded-lg bg-zinc-100 text-zinc-950 border border-zinc-100 hover:bg-white transition-all cursor-pointer disabled:opacity-50"
            >
              קזז מול חובות פתוחים
            </button>
          )}
        </div>
      )}

      {legacyPayments.length > 0 && (
        <div className="p-4 bg-zinc-900 border border-zinc-700 rounded-xl flex flex-wrap items-center gap-3">
          <TriangleAlert className="h-5 w-5 text-zinc-200 shrink-0" />
          <p className="text-xs font-semibold text-zinc-100 flex-1 min-w-[220px]">
            {legacyPayments.length === 1
              ? "תשלום אחד נרשם"
              : `${legacyPayments.length} תשלומים נרשמו`}{" "}
            אוטומטית לאירועים שסומנו כשולמו לפני שהייתה כרטסת — בתאריך משוער לפי
            תנאי התשלום ובלי אמצעי תשלום. כדאי לעדכן אותם לפרטים האמיתיים
            (תאריך, אמצעי, אסמכתא, קבלה). אם אירוע שולם בכמה תשלומים, מקטינים את
            הסכום לתשלום הראשון ורושמים את השאר בנפרד.
          </p>
          <button
            type="button"
            onClick={() => setTab("payments")}
            className="px-3.5 py-2 text-xs font-bold rounded-lg bg-zinc-100 text-zinc-950 border border-zinc-100 hover:bg-white transition-all cursor-pointer"
          >
            לעדכון התשלומים
          </button>
        </div>
      )}

      {ledger.warnings.length > 0 && (
        <div className="p-4 bg-zinc-900/40 border border-zinc-800 rounded-xl space-y-1">
          {ledger.warnings.map((w) => (
            <p
              key={w}
              className="flex items-start gap-2 text-xs font-semibold text-zinc-300"
            >
              <TriangleAlert className="h-4 w-4 text-zinc-200 shrink-0 mt-px" />
              {w}
            </p>
          ))}
        </div>
      )}

      {/* Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <StatCard
          label="יתרה לתשלום"
          sub={
            summary.openItemsCount > 0
              ? `${summary.openItemsCount} אירועים פתוחים`
              : "אין אירועים פתוחים"
          }
        >
          {summary.netBalance < 0 ? (
            <span className="text-zinc-100">
              זכות <Money value={-summary.netBalance} />
            </span>
          ) : (
            <Money value={summary.netBalance} />
          )}
        </StatCard>
        <StatCard
          label="באיחור"
          sub={
            summary.overdue > 0
              ? `הוותיק ביותר: ${daysLabel(summary.oldestOverdueDays)}`
              : "אין חוב באיחור"
          }
        >
          <Money
            value={summary.overdue}
            className={summary.overdue > 0 ? "text-red-400" : ""}
          />
        </StatCard>
        <StatCard label="לתשלום ב-30 הימים הקרובים">
          <Money value={summary.dueSoon} />
        </StatCard>
        <StatCard
          label="שולם עד היום"
          sub={
            <>
              מתוך <Money value={summary.billed} /> שחויבו
              {summary.lastPaymentDate
                ? ` · אחרון ${formatDate(summary.lastPaymentDate)}`
                : ""}
            </>
          }
        >
          <Money value={summary.paidTotal} className="text-zinc-100" />
        </StatCard>
        <StatCard
          label="אירועים עתידיים"
          sub={
            summary.futurePrepaid > 0 ? (
              <>
                שולמו מראש <Money value={summary.futurePrepaid} />
              </>
            ) : undefined
          }
        >
          <Money value={summary.futureBilled} />
        </StatCard>
        <StatCard
          label="קצב תשלום ממוצע"
          sub={
            summary.pendingChecksCount > 0 ? (
              <>
                צ&apos;קים שטרם נפרעו: <Money value={summary.pendingChecks} />
              </>
            ) : undefined
          }
        >
          <span className="text-base">{paceLabel}</span>
        </StatCard>
      </div>

      {summary.openBalance > 0 && (
        <div className="bg-zinc-950 border border-zinc-900 rounded-2xl p-4 space-y-3">
          <span className="block text-xs font-semibold text-zinc-500">
            ניהול היתרה הפתוחה
          </span>
          <AgingBar aging={summary.aging} />
        </div>
      )}

      {/* Tabs */}
      <div className="inline-flex p-1 bg-zinc-950 border border-zinc-900 rounded-xl gap-1">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => setTab(t.value)}
            className={`px-4 py-2 text-xs font-bold rounded-lg transition-all cursor-pointer ${
              tab === t.value
                ? "bg-zinc-100 text-zinc-950 shadow-md"
                : "text-zinc-300 hover:text-white hover:bg-zinc-800"
            }`}
          >
            {t.label}
            {t.value === "payments" && ledger.payments.length > 0
              ? ` (${ledger.payments.length})`
              : ""}
          </button>
        ))}
      </div>

      {tab === "events" && (
        <LedgerEventsTab
          ledger={ledger}
          busy={busy}
          onRecordPayment={(orderId) =>
            setPaymentModal({ paymentId: null, focusOrderId: orderId })
          }
          onEditPayment={(paymentId) =>
            setPaymentModal({ paymentId, focusOrderId: null })
          }
          onInvoice={(items) => setInvoiceItems(items)}
          selected={selectedEvents}
          onSelectedChange={setSelectedEvents}
        />
      )}
      {tab === "ledger" && (
        <LedgerRowsTab ledger={ledger} range={range} onRangeChange={setRange} />
      )}
      {tab === "payments" && (
        <LedgerPaymentsTab
          ledger={ledger}
          busy={busy}
          onEdit={(paymentId) =>
            setPaymentModal({ paymentId, focusOrderId: null })
          }
          onDelete={handleDelete}
        />
      )}

      <RecordPaymentModal
        isOpen={!!paymentModal}
        ledger={ledger}
        paymentId={paymentModal?.paymentId}
        focusOrderId={paymentModal?.focusOrderId}
        onClose={() => setPaymentModal(null)}
        onSaved={handlePaymentSaved}
      />
      <InvoiceModal
        isOpen={!!invoiceItems}
        items={invoiceItems ?? []}
        showAllocationNumber={settings.taxStatus === "licensed"}
        onClose={() => setInvoiceItems(null)}
        onSaved={() => {
          setInvoiceItems(null);
          runMutation(async () => null, "שגיאה ברענון הכרטסת");
        }}
      />
      <CustomerFormModal
        isOpen={editOpen}
        customer={row}
        defaultSegment="catering"
        requireCatering={row.orders.length > 0}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          setEditOpen(false);
          runMutation(async () => null, "שגיאה ברענון הכרטסת");
        }}
      />
      <CustomDialogs />
      {busy && (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-zinc-950/85 border border-zinc-900 rounded-2xl p-6 flex flex-col items-center shadow-2xl">
            <Loader2 className="h-10 w-10 text-zinc-400 animate-spin mb-4" />
            <p className="text-zinc-200 text-sm font-bold">
              מעבד בקשה, אנא המתן...
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
