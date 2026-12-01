"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { aggregateOrderIngredients, DISH_COMPONENTS_SELECT } from "@/utils/costing";
import { formatDate, todayIso } from "@/utils/dates";
import { formatMoney, toAgorot } from "@/utils/money";
import { orderDueDate, paymentState, type LedgerItem } from "@/utils/ledger";
import Money from "@/components/ledger/Money";
import PaymentStateBadge from "@/components/ledger/PaymentStateBadge";
import {
  ClipboardList,
  Plus,
  Calendar,
  Printer,
  Edit2,
  Eye,
  Trash2,
  Loader2,
  AlertCircle,
  X,
  Filter,
  Receipt,
} from "lucide-react";

interface Ingredient {
  id: string;
  name: string;
  unit: string;
  cost_per_unit: number;
}

interface DishIngredient {
  quantity: number;
  ingredients: Ingredient;
}

interface Dish {
  name: string;
  category: string;
  dish_ingredients: DishIngredient[];
}

interface OrderDish {
  dishes: Dish;
}

interface Order {
  id: string;
  client_name: string;
  issues_receipt: boolean | null;
  customers: { name: string; payment_terms: string | null } | null;
  customer_id: string | null;
  client_total: number | string | null;
  payment_terms: string | null;
  payment_due_date: string | null;
  invoice_date: string | null;
  vat_rate: number | string | null;
  prices_include_vat: boolean | null;
  payment_allocations: { amount: number | string }[] | null;
  event_date: string;
  status: string;
  portions: number;
  created_at: string;
  quote_base_price?: number;
  quote_starters_extra?: number;
  quote_portion_discount?: number;
  quote_global_discount?: number;
  quote_delivery_type?: string;
  quote_delivery_price?: number;
  actual_cost?: number;
  order_dishes: OrderDish[];
}

/** מצב התשלום של אירוע ברשימה — אותם כללים כמו בכרטסת הלקוח */
interface OrderPayment
  extends Pick<LedgerItem, "state" | "daysOverdue" | "paid" | "remaining" | "total"> {
  dueDate: string;
}

function orderPayment(order: Order, today: string): OrderPayment | null {
  if (order.status === "Draft") return null;
  const total = Math.max(toAgorot(order.client_total), 0);
  const allocated = (order.payment_allocations ?? []).reduce((sum, a) => sum + toAgorot(a.amount), 0);
  const paid = Math.min(allocated, total);
  const remaining = total - paid;
  const { dueDate } = orderDueDate(order, order.customers?.payment_terms);
  const { state, daysOverdue } = paymentState({ paid, remaining, dueDate, eventDate: order.event_date, today });
  return { state, daysOverdue, paid, remaining, total, dueDate };
}

export default function OrdersPage() {
  const router = useRouter();
  const supabase = createClient();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [orders, setOrders] = useState<Order[]>([]);
  const [ingredientsCatalog, setIngredientsCatalog] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const fetchOrders = async () => {
    try {
      setLoading(true);

      // Fetch orders with nested dish & ingredient data
      const { data, error: fetchError } = await supabase
        .from("orders")
        .select(
          `
          id,
          client_name,
          issues_receipt,
          customer_id,
          client_total,
          payment_terms,
          payment_due_date,
          invoice_date,
          vat_rate,
          prices_include_vat,
          payment_allocations ( amount ),
          customers (
            name,
            payment_terms
          ),
          event_date,
          status,
          portions,
          created_at,
          quote_base_price,
          quote_starters_extra,
          quote_portion_discount,
          quote_global_discount,
          quote_delivery_type,
          quote_delivery_price,
          actual_cost,
          order_dishes (
            dishes (
              name,
              category,
              dish_ingredients (
                quantity,
                ingredients (
                  id,
                  name,
                  unit,
                  cost_per_unit
                )
              ),
              ${DISH_COMPONENTS_SELECT}
            )
          )
        `,
        )
        .order("event_date", { ascending: false });

      if (fetchError) throw fetchError;
      setOrders((data as unknown as Order[]) || []);

      // Fetch ingredients catalog
      const { data: ingData, error: ingError } = await supabase
        .from("ingredients")
        .select("id, name, unit, cost_per_unit");

      if (ingError) throw ingError;
      setIngredientsCatalog(ingData || []);
    } catch (err: unknown) {
      console.error("Error fetching orders:", err);
      setError(err instanceof Error ? err.message : "שגיאה בטעינת הזמנות");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, [supabase]);

  // Helpers to calculate costing
  const calculateOrderCost = (order: Order) => {
    return aggregateOrderIngredients(
      order.order_dishes,
      order.portions || 10,
      ingredientsCatalog,
    ).grandTotal;
  };

  const calculateOrderRevenue = (order: Order) => {
    const basePrice = Number(order.quote_base_price || 0);
    const startersExtra = Number(order.quote_starters_extra || 0);
    const portionDiscount = Number(order.quote_portion_discount || 0);
    const globalDiscount = Number(order.quote_global_discount || 0);
    const portionsCount = Number(order.portions || 0);

    const hasStarters = order.order_dishes?.some(
      (od) => od.dishes?.category === "ראשונות",
    );

    const finalPortionPrice =
      basePrice + (hasStarters ? startersExtra : 0) - portionDiscount;
    const portionsTotal = finalPortionPrice * portionsCount;
    const revenue = portionsTotal - globalDiscount;
    // הכנסה לפני מע"מ: כשהמחירים שהוזנו כוללים מע"מ, מוציאים אותו
    const vatRate = Number(order.vat_rate ?? 0);
    return vatRate > 0 && order.prices_include_vat !== false ? revenue / (1 + vatRate / 100) : revenue;
  };

  // Delete Order
  const handleDeleteOrder = async (id: string) => {
    const order = orders.find((o) => o.id === id);
    const allocated = (order?.payment_allocations ?? []).reduce((sum, a) => sum + toAgorot(a.amount), 0);
    if (
      !confirm(
        "האם אתה בטוח שברצונך למחוק אירוע זה? כל המנות המשויכות אליו יימחקו מהמערכת." +
          (allocated > 0
            ? `\nלאירוע שויכו ${formatMoney(allocated)} מתשלומים — התשלומים יישארו בכרטסת הלקוח כזכות.`
            : ""),
      )
    ) {
      return;
    }

    try {
      setLoading(true);
      const { error: deleteError } = await supabase
        .from("orders")
        .delete()
        .eq("id", id);

      if (deleteError) throw deleteError;
      await fetchOrders();
      router.refresh();
    } catch (err: unknown) {
      console.error("Error deleting order:", err);
      setError(err instanceof Error ? err.message : "שגיאה במחיקת האירוע");
      setLoading(false);
    }
  };

  const today = todayIso();
  const payments = new Map(orders.map((o) => [o.id, orderPayment(o, today)]));

  // Filter orders by status, or by what is still owed on them
  const filteredOrders = orders.filter((order) => {
    if (statusFilter === "all") return true;
    const payment = payments.get(order.id);
    if (statusFilter === "unpaid") return !!payment && payment.remaining > 0;
    if (statusFilter === "overdue") return payment?.state === "overdue";
    return order.status.toLowerCase() === statusFilter.toLowerCase();
  });

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "Draft":
        return "טיוטה";
      case "Confirmed":
        return "מאושר";
      case "Completed":
        return "הושלם";
      case "Paid":
        return "שולם";
      default:
        return status;
    }
  };

  return (
    <div className="space-y-8" dir="rtl">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-right">
        <div>
          <h1 className="text-3xl font-extrabold text-white tracking-tight flex items-center gap-2.5 justify-start">
            <ClipboardList className="h-8 w-8 text-amber-500" />
            הזמנות ואירועים
          </h1>
          <p className="text-zinc-400 text-sm mt-1">
            נהל אירועים, סקור דוחות עלויות וחשב כמויות רכש מרוכזות.
          </p>
        </div>
        <Link
          href="/orders/new"
          className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-gradient-to-r from-yellow-600 via-amber-500 to-yellow-600 hover:from-yellow-500 hover:via-amber-600 hover:to-yellow-500 text-pure-white font-bold text-sm rounded-xl shadow-lg shadow-amber-500/10 active:scale-[0.98] transition-all"
        >
          <Plus className="h-4 w-4" />
          צור הזמנה חדשה
        </Link>
      </div>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl flex items-center gap-3 text-right">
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

      {/* Filters Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-zinc-950 p-4 border border-zinc-900 rounded-2xl text-right">
        <div className="flex items-center gap-2">
          <Filter className="h-4.5 w-4.5 text-zinc-500" />
          <span className="text-xs font-semibold uppercase text-zinc-400 tracking-wider">
            סינון לפי סטטוס:
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { label: "הכל", value: "all" },
            { label: "טיוטה", value: "draft" },
            { label: "מאושר", value: "confirmed" },
            { label: "הושלם", value: "completed" },
            { label: "שולם", value: "paid" },
            { label: "פתוח לתשלום", value: "unpaid" },
            { label: "באיחור", value: "overdue" },
          ].map((status) => {
            const isSelected = statusFilter === status.value;
            return (
              <button
                key={status.value}
                onClick={() => setStatusFilter(status.value)}
                className={`px-4 py-2 text-xs font-bold rounded-lg border transition-all cursor-pointer ${
                  isSelected
                    ? "bg-zinc-100 text-zinc-950 border-zinc-100 shadow-sm"
                    : "bg-zinc-900 text-zinc-200 border-zinc-700 hover:border-zinc-500 hover:bg-zinc-800 hover:text-white"
                }`}
              >
                {status.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Orders List Container */}
      <div className="bg-zinc-950 border border-zinc-900 rounded-2xl overflow-hidden shadow-xl text-right">
        {loading && orders.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20">
            <Loader2 className="h-10 w-10 text-amber-500 animate-spin mb-4" />
            <p className="text-zinc-400 text-sm">טוען את מאגר ההזמנות...</p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="text-center py-16">
            <ClipboardList className="h-12 w-12 text-zinc-700 mx-auto mb-4" />
            <p className="text-zinc-550 text-zinc-500 text-sm font-medium">
              לא נמצאו הזמנות קייטרינג במערכת.
            </p>
            {statusFilter !== "all" && (
              <p className="text-zinc-600 text-xs mt-1">
                נסה לאפס או לשנות את סינון הסטטוס.
              </p>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-zinc-900 bg-black/40 text-zinc-400 text-xs font-bold uppercase tracking-wider">
                  <th className="py-4.5 px-6">שם לקוח / אירוע</th>
                  <th className="py-4.5 px-6">תאריך אירוע</th>
                  <th className="py-4.5 px-6">כמות מנות</th>
                  <th className="py-4.5 px-6">סטטוס</th>
                  <th className="py-4.5 px-6">תשלום</th>
                  <th className="py-4.5 px-6">הכנסה</th>
                  <th className="py-4.5 px-6">עלות מזון</th>
                  <th className="py-4.5 px-6">רווח גולמי</th>
                  <th className="py-4.5 px-6 text-left">פעולות</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-900 text-zinc-300 text-sm">
                {filteredOrders.map((order) => {
                  const estCost = calculateOrderCost(order);
                  const hasActualCost =
                    order.actual_cost !== null &&
                    order.actual_cost !== undefined;
                  const actualCostNum = hasActualCost
                    ? Number(order.actual_cost)
                    : 0;
                  const costToUse = hasActualCost ? actualCostNum : estCost;
                  const revenue = calculateOrderRevenue(order);
                  const profit = revenue - costToUse;
                  const payment = payments.get(order.id);

                  return (
                    <tr
                      key={order.id}
                      className="hover:bg-zinc-900/20 transition-colors"
                    >
                      <td className="py-5 px-6">
                        <Link
                          href={`/orders/${order.id}`}
                          className={`font-bold hover:text-amber-400 transition-colors block ${
                            order.status === "Paid" ? "text-zinc-400" : "text-zinc-100"
                          }`}
                        >
                          {order.client_name}
                        </Link>
                        {(order.customers || order.issues_receipt !== null) && (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                            {order.customers &&
                              order.customers.name !== order.client_name && (
                                <span className="text-xxs font-semibold text-zinc-500">
                                  {order.customers.name}
                                </span>
                              )}
                            {order.issues_receipt !== null && (
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-bold ${
                                  order.issues_receipt
                                    ? "text-zinc-300"
                                    : "text-zinc-600"
                                }`}
                              >
                                {order.issues_receipt && (
                                  <Receipt className="h-3 w-3" />
                                )}
                                {order.issues_receipt ? "עם קבלה" : "ללא קבלה"}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-5 px-6">
                        <span className="flex items-center gap-1.5 text-zinc-300 justify-start">
                          <Calendar className="h-4 w-4 text-zinc-500" />
                          {formatDate(order.event_date)}
                        </span>
                      </td>
                      <td className="py-5 px-6 font-semibold text-zinc-300">
                        {order.portions} מנות
                      </td>
                      <td className="py-5 px-6">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-full text-xxs font-extrabold uppercase tracking-wide border ${
                            order.status === "Completed"
                              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                              : order.status === "Paid"
                                ? "bg-blue-500/10 text-blue-400 border-blue-500/20"
                                : order.status === "Confirmed"
                                  ? "bg-amber-500/10 text-amber-400 border-amber-500/20"
                                  : "bg-zinc-900/50 text-zinc-400 border-zinc-800"
                          }`}
                        >
                          {getStatusLabel(order.status)}
                        </span>
                      </td>
                      <td className="py-5 px-6 whitespace-nowrap">
                        {payment && payment.total > 0 ? (
                          <div className="space-y-1">
                            <PaymentStateBadge item={payment} />
                            {payment.remaining > 0 && (
                              <span className="block text-[11px] font-semibold text-zinc-500">
                                נותר <Money value={payment.remaining} className="text-zinc-300" /> · עד{" "}
                                {formatDate(payment.dueDate)}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-zinc-600">—</span>
                        )}
                      </td>
                      <td className="py-5 px-6 font-black text-emerald-450 text-emerald-400">
                        ₪{revenue.toFixed(2)}
                      </td>
                      <td className="py-5 px-6">
                        {hasActualCost ? (
                          <div className="space-y-1 text-right justify-start">
                            <span className="font-bold text-rose-400 font-mono block">
                              ₪{actualCostNum.toFixed(2)}
                            </span>
                            {(() => {
                              const diff = estCost - actualCostNum;
                              const isSaving = diff >= 0;
                              return (
                                <span
                                  className={`text-[10px] font-extrabold block ${isSaving ? "text-emerald-455 text-emerald-400" : "text-rose-400"}`}
                                >
                                  {isSaving ? "חיסכון:" : "חריגה:"} ₪
                                  {Math.abs(diff).toFixed(0)}
                                </span>
                              );
                            })()}
                          </div>
                        ) : (
                          <div className="space-y-0.5 text-right justify-start">
                            <span className="font-semibold text-zinc-450 text-zinc-400 font-mono block">
                              ₪{estCost.toFixed(2)}
                            </span>
                            <span className="text-[10px] text-zinc-550 text-zinc-500 font-semibold block">
                              (משוער)
                            </span>
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-5 px-6 font-black ${profit >= 0 ? "text-amber-500" : "text-red-500"}`}
                      >
                        <div className="space-y-0.5">
                          <span className="font-mono">
                            ₪{profit.toFixed(2)}
                          </span>
                          {hasActualCost && (
                            <span className="text-[10px] text-zinc-500 font-bold block">
                              (רווח בפועל)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-5 px-6 text-left space-x-2 space-x-reverse shrink-0">
                        <Link
                          href={`/orders/${order.id}/print`}
                          className="inline-flex p-2 bg-zinc-900 hover:bg-amber-500/10 text-zinc-400 hover:text-amber-400 rounded-lg transition-all"
                          title="הדפסה וריכוז עלויות"
                        >
                          <Printer className="h-4 w-4" />
                        </Link>
                        {/* אירוע ששולם נעול לעריכה, ונפתח לצפייה בלבד */}
                        <Link
                          href={`/orders/${order.id}`}
                          className="inline-flex p-2 bg-zinc-900 hover:bg-amber-500/10 text-zinc-400 hover:text-amber-400 rounded-lg transition-all"
                          title={order.status === "Paid" ? "צפייה באירוע" : "ערוך אירוע"}
                        >
                          {order.status === "Paid" ? (
                            <Eye className="h-4 w-4" />
                          ) : (
                            <Edit2 className="h-4 w-4" />
                          )}
                        </Link>
                        <button
                          onClick={() => handleDeleteOrder(order.id)}
                          className="inline-flex p-2 bg-zinc-900 hover:bg-red-500/10 text-zinc-400 hover:text-red-400 rounded-lg transition-all cursor-pointer"
                          title="מחק אירוע"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
