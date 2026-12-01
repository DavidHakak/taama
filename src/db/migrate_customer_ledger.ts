import { loadEnvConfig } from '@next/env'
import postgres from 'postgres'
import { orderDueDate } from '../utils/ledger'
import { todayIso } from '../utils/dates'

loadEnvConfig(process.cwd())

/*
 * כרטסת לקוחות לקייטרינג: תנאי תשלום, תשלומים ושיוכם לאירועים, סכום חיוב שמור לכל
 * אירוע, תשתית מע"מ, ופונקציות שמירה אטומיות. בסוף — השלמת ההיסטוריה של אירועים
 * שסומנו "שולם" לפני שהיתה כרטסת.
 *
 * אפשר להריץ שוב: כל עמודה "if not exists", כל CHECK נמחק ונוצר מחדש, הפונקציות
 * "create or replace", והשלמת ההיסטוריה מדלגת על אירוע שכבר יש לו שיוך.
 *
 * ביטויים רגולריים נכתבים עם [+] ולא \+, כי postgres.js מוחק את ה-escape.
 */

// "סה"כ לתשלום לקוח" — מקביל ל-orderChargeTotal שב-src/utils/ledger.ts: מחיר למנה עם תוספת
// הראשונות פחות הנחה למנה, כפול המנות, פחות הנחה כללית, ועוד משלוח רק כשיש משלוח.
// כשהמחירים לא כוללים מע"מ, המע"מ מתווסף. עמודה מחושבת לא יכולה להפנות לעמודה מחושבת
// אחרת, ולכן כל הנוסחה כאן.
const CLIENT_TOTAL_EXPRESSION = `
  round(
    (
      (coalesce(quote_base_price, 0) + coalesce(quote_starters_extra, 0) - coalesce(quote_portion_discount, 0))
        * coalesce(portions, 0)
      - coalesce(quote_global_discount, 0)
      + case when quote_delivery_type = 'delivery' then coalesce(quote_delivery_price, 0) else 0 end
    ) * case when prices_include_vat then 1 else 1 + vat_rate / 100 end,
    2
  )
`

const LEGACY_NOTE = 'נרשם אוטומטית — האירוע סומן כשולם לפני הפעלת הכרטסת'

async function run() {
  const url = process.env.DATABASE_URL
  if (!url) {
    console.error('DATABASE_URL is not set in env')
    process.exit(1)
  }

  const sql = postgres(url)
  try {
    console.log('--- Starting Customer Ledger Migration ---')

    await sql.begin(async (tx) => {
      /* ------------------------------ לקוחות ------------------------------ */

      // תנאי התשלום של הלקוח. אירוע יכול לדרוס אותם (orders.payment_terms)
      await tx`alter table public.customers add column if not exists payment_terms text not null default 'immediate';`
      await tx`alter table public.customers drop constraint if exists customers_payment_terms_check;`
      await tx`
        alter table public.customers add constraint customers_payment_terms_check
          check (payment_terms ~ '^(immediate|eom|eom[+][0-9]{1,3}|net[+][0-9]{1,3})$');
      `
      // מסגרת אשראי: ריק = ללא מסגרת
      await tx`alter table public.customers add column if not exists credit_limit numeric(12,2);`
      await tx`alter table public.customers drop constraint if exists customers_credit_limit_check;`
      await tx`
        alter table public.customers add constraint customers_credit_limit_check
          check (credit_limit is null or credit_limit >= 0);
      `
      await tx`alter table public.customers add column if not exists billing_notes text;`
      console.log('- customers: payment_terms, credit_limit, billing_notes.')

      /* ------------------------------ אירועים ------------------------------ */

      // דריסה של תנאי הלקוח לאירוע מסוים, ומועד ידני שגובר על כל חישוב
      await tx`alter table public.orders add column if not exists payment_terms text;`
      await tx`alter table public.orders drop constraint if exists orders_payment_terms_check;`
      await tx`
        alter table public.orders add constraint orders_payment_terms_check
          check (payment_terms is null or payment_terms ~ '^(immediate|eom|eom[+][0-9]{1,3}|net[+][0-9]{1,3})$');
      `
      await tx`alter table public.orders add column if not exists payment_due_date date;`

      // מסמך החיוב (חשבונית / חשבון עסקה). תאריך החשבונית הוא הבסיס למועד התשלום כשהוא קיים
      await tx`alter table public.orders add column if not exists invoice_number text;`
      await tx`alter table public.orders add column if not exists invoice_date date;`
      // מספר הקצאה (חשבוניות ישראל) — רלוונטי רק לעוסק מורשה
      await tx`alter table public.orders add column if not exists invoice_allocation_number text;`

      // תמונת מצב של המע"מ ביום יצירת האירוע, כדי שמעבר לעוסק מורשה לא ישנה אירועים ישנים
      await tx`alter table public.orders add column if not exists vat_rate numeric(5,2) not null default 0;`
      await tx`alter table public.orders drop constraint if exists orders_vat_rate_check;`
      await tx`alter table public.orders add constraint orders_vat_rate_check check (vat_rate >= 0 and vat_rate <= 100);`
      await tx`alter table public.orders add column if not exists prices_include_vat boolean not null default true;`

      await tx.unsafe(
        `alter table public.orders add column if not exists client_total numeric(12,2)
           generated always as (${CLIENT_TOTAL_EXPRESSION}) stored;`
      )
      // בהרצה חוזרת: מעדכן את הנוסחה אם השתנתה (PG17)
      await tx.unsafe(`alter table public.orders alter column client_total set expression as (${CLIENT_TOTAL_EXPRESSION});`)

      // הסנכרון של סטטוס התשלום נשען על ארבעת הערכים האלה בדיוק
      await tx`alter table public.orders drop constraint if exists orders_status_check;`
      await tx`
        alter table public.orders add constraint orders_status_check
          check (status in ('Draft', 'Confirmed', 'Completed', 'Paid'));
      `
      console.log('- orders: payment terms, due date, invoice, VAT snapshot, client_total, status check.')

      /* ------------------------------ תשלומים ------------------------------ */

      await tx`
        create or replace function public.touch_updated_at()
        returns trigger
        language plpgsql
        set search_path = ''
        as $$
        begin
          new.updated_at = now();
          return new;
        end;
        $$;
      `

      await tx`
        create table if not exists public.customer_payments (
          id uuid primary key default gen_random_uuid(),
          customer_id uuid not null references public.customers(id) on delete restrict,
          payment_date date not null,
          amount numeric(12,2) not null,
          method text not null,
          reference text,
          installments smallint,
          check_due_date date,
          receipt_number text,
          notes text,
          created_by uuid default auth.uid(),
          created_at timestamp with time zone not null default now(),
          updated_at timestamp with time zone not null default now()
        );
      `
      await tx`alter table public.customer_payments drop constraint if exists customer_payments_amount_check;`
      await tx`alter table public.customer_payments add constraint customer_payments_amount_check check (amount > 0);`
      await tx`alter table public.customer_payments drop constraint if exists customer_payments_method_check;`
      await tx`
        alter table public.customer_payments add constraint customer_payments_method_check
          check (method in ('bank_transfer', 'cash', 'credit_card', 'check', 'bit', 'paybox', 'other', 'legacy'));
      `
      await tx`alter table public.customer_payments drop constraint if exists customer_payments_installments_check;`
      await tx`
        alter table public.customer_payments add constraint customer_payments_installments_check
          check (installments is null or (method = 'credit_card' and installments between 1 and 36));
      `
      await tx`alter table public.customer_payments drop constraint if exists customer_payments_check_due_date_check;`
      await tx`
        alter table public.customer_payments add constraint customer_payments_check_due_date_check
          check (check_due_date is null or method = 'check');
      `
      await tx`create index if not exists customer_payments_customer_date_idx on public.customer_payments (customer_id, payment_date);`
      await tx`drop trigger if exists customer_payments_touch_updated_at on public.customer_payments;`
      await tx`
        create trigger customer_payments_touch_updated_at
          before update on public.customer_payments
          for each row execute function public.touch_updated_at();
      `

      // שיוך תשלום לאירועים. בלי customer_id בכוונה: עמודה כזו הייתה הופכת את הטבלה לטבלת
      // קישור בין לקוחות להזמנות ושוברת את ה-embed הקיים customers → orders (PGRST201).
      // מחיקת אירוע מוחקת את השיוך, והכסף נשאר בתשלום כזכות לקוח.
      await tx`
        create table if not exists public.payment_allocations (
          id uuid primary key default gen_random_uuid(),
          payment_id uuid not null references public.customer_payments(id) on delete cascade,
          order_id uuid not null references public.orders(id) on delete cascade,
          amount numeric(12,2) not null,
          created_at timestamp with time zone not null default now(),
          constraint payment_allocations_payment_order_key unique (payment_id, order_id)
        );
      `
      await tx`alter table public.payment_allocations drop constraint if exists payment_allocations_amount_check;`
      await tx`alter table public.payment_allocations add constraint payment_allocations_amount_check check (amount > 0);`
      await tx`create index if not exists payment_allocations_order_id_idx on public.payment_allocations (order_id);`

      for (const table of ['customer_payments', 'payment_allocations']) {
        await tx.unsafe(`alter table public.${table} enable row level security;`)
        await tx.unsafe(`drop policy if exists "Allow approved access" on public.${table};`)
        await tx.unsafe(`
          create policy "Allow approved access" on public.${table}
            for all to authenticated using (private.check_is_approved());
        `)
      }
      console.log('- customer_payments and payment_allocations tables with RLS.')

      /* ------------------------------ הגדרות עסק ------------------------------ */

      await tx`
        create table if not exists public.business_settings (
          key text primary key,
          value text not null default '',
          updated_at timestamp with time zone not null default now()
        );
      `
      await tx`alter table public.business_settings enable row level security;`
      await tx`drop policy if exists "Allow approved read" on public.business_settings;`
      await tx`
        create policy "Allow approved read" on public.business_settings
          for select to authenticated using (private.check_is_approved());
      `
      await tx`drop policy if exists "Allow admin write" on public.business_settings;`
      await tx`
        create policy "Allow admin write" on public.business_settings
          for all to authenticated using (private.check_is_admin()) with check (private.check_is_admin());
      `
      await tx`
        insert into public.business_settings (key, value) values
          ('tax_status', 'exempt'),
          ('vat_rate', '18'),
          ('licensed_since', ''),
          ('business_name', 'קייטרינג טעמא'),
          ('business_tax_id', ''),
          ('business_phone', ''),
          ('business_email', ''),
          ('payment_instructions', '')
        on conflict (key) do nothing;
      `
      console.log('- business_settings table with RLS and defaults.')

      /* ------------------------- פונקציות (RPC) ------------------------- */
      // כולן security invoker: ה-RLS של המשתמש המחובר חל על כל שורה בתוכן.

      // סנכרון אחרי כל שינוי בתשלומים או באירוע: מנקה שיוכים שכבר לא תקפים, ומעדכן את
      // סטטוס האירוע ואת משימת מעקב התשלום שלו.
      await tx`
        create or replace function public.sync_order_payment_status(p_order_ids uuid[])
        returns jsonb
        language plpgsql
        security invoker
        set search_path = ''
        as $$
        declare
          v_order record;
          v_alloc record;
          v_capacity numeric(12,2);
          v_excess numeric(12,2);
          v_released numeric(12,2);
          v_paid numeric(12,2);
          v_status text;
          v_result jsonb := '[]'::jsonb;
        begin
          for v_order in
            select o.id, o.customer_id, o.status, coalesce(o.client_total, 0) as total
            from public.orders o
            where o.id = any(coalesce(p_order_ids, '{}'))
            order by o.id
            for update
          loop
            v_released := 0;

            -- אירוע שעבר ללקוח אחר: השיוכים מתשלומים של הלקוח הקודם חוזרים לזכותו
            with gone as (
              delete from public.payment_allocations a
              using public.customer_payments p
              where a.order_id = v_order.id
                and p.id = a.payment_id
                and p.customer_id is distinct from v_order.customer_id
              returning a.amount
            )
            select v_released + coalesce(sum(gone.amount), 0) into v_released from gone;

            -- טיוטה לא מקבלת תשלומים, ואירוע לא משולם מעבר לסכומו: מקצצים את השיוכים
            -- החדשים ביותר, והכסף נשאר בתשלום כזכות לקוח
            v_capacity := case when v_order.status = 'Draft' then 0 else greatest(v_order.total, 0) end;
            select coalesce(sum(a.amount), 0) - v_capacity into v_excess
            from public.payment_allocations a
            where a.order_id = v_order.id;

            if v_excess > 0 then
              for v_alloc in
                select a.id, a.amount
                from public.payment_allocations a
                join public.customer_payments p on p.id = a.payment_id
                where a.order_id = v_order.id
                -- אותו סדר כמו ב-buildCustomerLedger: תאריך, זמן רישום, ואז מזהה התשלום
                order by p.payment_date desc, p.created_at desc, p.id desc
              loop
                exit when v_excess <= 0;
                if v_alloc.amount <= v_excess then
                  delete from public.payment_allocations where id = v_alloc.id;
                  v_excess := v_excess - v_alloc.amount;
                  v_released := v_released + v_alloc.amount;
                else
                  update public.payment_allocations set amount = amount - v_excess where id = v_alloc.id;
                  v_released := v_released + v_excess;
                  v_excess := 0;
                end if;
              end loop;
            end if;

            select coalesce(sum(a.amount), 0) into v_paid
            from public.payment_allocations a
            where a.order_id = v_order.id;

            -- 'הושלם' שכוסה במלואו → 'שולם'; 'שולם' שנפתחה לו יתרה → 'הושלם'
            v_status := v_order.status;
            if v_order.status = 'Completed' and v_order.total > 0 and v_paid >= v_order.total then
              v_status := 'Paid';
            elsif v_order.status = 'Paid' and v_paid < v_order.total then
              v_status := 'Completed';
            end if;

            if v_status <> v_order.status then
              update public.orders set status = v_status where id = v_order.id;
              if v_status = 'Paid' then
                update public.tasks
                set status = 'done', completed_at = coalesce(completed_at, now())
                where order_id = v_order.id and status <> 'done';
              else
                update public.tasks
                set status = 'open', completed_at = null
                where order_id = v_order.id and status = 'done';
              end if;
            end if;

            v_result := v_result || jsonb_build_object(
              'id', v_order.id, 'status', v_status, 'paid', v_paid, 'released', v_released
            );
          end loop;

          return v_result;
        end;
        $$;
      `

      // יצירה או עריכה של תשלום יחד עם החלוקה שלו לאירועים, בטרנזקציה אחת.
      // p_allocations: [{ "order_id": uuid, "amount": number }]
      await tx`
        create or replace function public.save_customer_payment(
          p_payment_id uuid,
          p_payment jsonb,
          p_allocations jsonb
        )
        returns jsonb
        language plpgsql
        security invoker
        set search_path = ''
        as $$
        declare
          v_payment_id uuid := p_payment_id;
          v_customer_id uuid := nullif(p_payment->>'customer_id', '')::uuid;
          v_amount numeric(12,2) := nullif(p_payment->>'amount', '')::numeric;
          v_date date := nullif(p_payment->>'payment_date', '')::date;
          v_method text := p_payment->>'method';
          v_allocations jsonb := coalesce(p_allocations, '[]'::jsonb);
          v_existing record;
          v_old_orders uuid[] := '{}';
          v_new_orders uuid[] := '{}';
          v_alloc_sum numeric(12,2);
          v_row record;
        begin
          if v_customer_id is null then
            raise exception 'חסר לקוח לתשלום';
          end if;
          if v_date is null then
            raise exception 'חסר תאריך תשלום';
          end if;
          if v_amount is null or v_amount <= 0 then
            raise exception 'סכום התשלום חייב להיות גדול מאפס';
          end if;
          if v_method is null or v_method not in ('bank_transfer', 'cash', 'credit_card', 'check', 'bit', 'paybox', 'other', 'legacy') then
            raise exception 'אמצעי תשלום לא מוכר';
          end if;
          if jsonb_typeof(v_allocations) <> 'array' then
            raise exception 'חלוקת התשלום אינה תקינה';
          end if;
          if exists (
            select 1 from jsonb_array_elements(v_allocations) e
            where coalesce(nullif(e->>'amount', '')::numeric, 0) <= 0 or nullif(e->>'order_id', '') is null
          ) then
            raise exception 'כל שורה בחלוקה צריכה אירוע וסכום חיובי';
          end if;
          if (select count(*) from jsonb_array_elements(v_allocations))
             <> (select count(distinct e->>'order_id') from jsonb_array_elements(v_allocations) e) then
            raise exception 'אותו אירוע מופיע פעמיים בחלוקה';
          end if;

          select coalesce(sum((e->>'amount')::numeric), 0), coalesce(array_agg((e->>'order_id')::uuid), '{}')
          into v_alloc_sum, v_new_orders
          from jsonb_array_elements(v_allocations) e;

          if v_alloc_sum > v_amount then
            raise exception 'החלוקה לאירועים (%) גבוהה מסכום התשלום (%)', v_alloc_sum, v_amount;
          end if;

          if v_payment_id is not null then
            select * into v_existing from public.customer_payments where id = v_payment_id for update;
            if not found then
              raise exception 'התשלום לא נמצא';
            end if;
            if v_existing.customer_id <> v_customer_id then
              raise exception 'לא ניתן להעביר תשלום ללקוח אחר';
            end if;
            select coalesce(array_agg(a.order_id), '{}') into v_old_orders
            from public.payment_allocations a
            where a.payment_id = v_payment_id;
          end if;

          -- "היסטורי" שמור לתשלומים שנוצרו בהשלמת ההיסטוריה
          if v_method = 'legacy' then
            if v_payment_id is null then
              raise exception 'יש לבחור אמצעי תשלום';
            end if;
            if v_existing.method <> 'legacy' then
              raise exception 'יש לבחור אמצעי תשלום';
            end if;
          end if;

          -- נעילת האירועים המעורבים בסדר קבוע, כדי ששתי לשוניות לא ייתקעו זו על זו
          perform 1 from public.orders where id = any(v_old_orders || v_new_orders) order by id for update;

          for v_row in
            select (e->>'order_id')::uuid as order_id, o.id, o.customer_id, o.status, o.client_name
            from jsonb_array_elements(v_allocations) e
            left join public.orders o on o.id = (e->>'order_id')::uuid
          loop
            if v_row.id is null then
              raise exception 'אחד האירועים בחלוקה לא נמצא';
            end if;
            if v_row.customer_id is distinct from v_customer_id then
              raise exception 'האירוע "%" שייך ללקוח אחר', v_row.client_name;
            end if;
            if v_row.status = 'Draft' then
              raise exception 'לא ניתן לשייך תשלום לטיוטה ("%")', v_row.client_name;
            end if;
          end loop;

          if v_payment_id is null then
            insert into public.customer_payments (
              customer_id, payment_date, amount, method, reference, installments,
              check_due_date, receipt_number, notes
            ) values (
              v_customer_id, v_date, v_amount, v_method,
              nullif(btrim(p_payment->>'reference'), ''),
              case when v_method = 'credit_card' then nullif(p_payment->>'installments', '')::smallint end,
              case when v_method = 'check' then nullif(p_payment->>'check_due_date', '')::date end,
              nullif(btrim(p_payment->>'receipt_number'), ''),
              nullif(btrim(p_payment->>'notes'), '')
            )
            returning id into v_payment_id;
          else
            update public.customer_payments set
              payment_date = v_date,
              amount = v_amount,
              method = v_method,
              reference = nullif(btrim(p_payment->>'reference'), ''),
              installments = case when v_method = 'credit_card' then nullif(p_payment->>'installments', '')::smallint end,
              check_due_date = case when v_method = 'check' then nullif(p_payment->>'check_due_date', '')::date end,
              receipt_number = nullif(btrim(p_payment->>'receipt_number'), ''),
              notes = nullif(btrim(p_payment->>'notes'), '')
            where id = v_payment_id;
            delete from public.payment_allocations where payment_id = v_payment_id;
          end if;

          insert into public.payment_allocations (payment_id, order_id, amount)
          select v_payment_id, (e->>'order_id')::uuid, (e->>'amount')::numeric
          from jsonb_array_elements(v_allocations) e;

          -- אף אירוע לא משולם מעבר לסכומו
          for v_row in
            select o.client_name, coalesce(o.client_total, 0) as total, sum(a.amount) as allocated
            from public.orders o
            join public.payment_allocations a on a.order_id = o.id
            where o.id = any(v_new_orders)
            group by o.id, o.client_name, o.client_total
          loop
            if v_row.allocated > greatest(v_row.total, 0) then
              raise exception 'לאירוע "%" שויכו % מתוך סכום של %', v_row.client_name, v_row.allocated, v_row.total;
            end if;
          end loop;

          return jsonb_build_object(
            'payment_id', v_payment_id,
            'orders', public.sync_order_payment_status(v_old_orders || v_new_orders)
          );
        end;
        $$;
      `

      await tx`
        create or replace function public.delete_customer_payment(p_payment_id uuid)
        returns jsonb
        language plpgsql
        security invoker
        set search_path = ''
        as $$
        declare
          v_orders uuid[];
        begin
          perform 1 from public.customer_payments where id = p_payment_id for update;
          if not found then
            raise exception 'התשלום לא נמצא';
          end if;
          select coalesce(array_agg(a.order_id), '{}') into v_orders
          from public.payment_allocations a
          where a.payment_id = p_payment_id;

          delete from public.customer_payments where id = p_payment_id;

          return jsonb_build_object('orders', public.sync_order_payment_status(v_orders));
        end;
        $$;
      `

      // קיזוז זכות פתוחה: מוסיף שיוכים לתשלומים קיימים.
      // p_allocations: [{ "payment_id": uuid, "order_id": uuid, "amount": number }]
      await tx`
        create or replace function public.apply_customer_credit(p_allocations jsonb)
        returns jsonb
        language plpgsql
        security invoker
        set search_path = ''
        as $$
        declare
          v_allocations jsonb := coalesce(p_allocations, '[]'::jsonb);
          v_orders uuid[];
          v_payments uuid[];
          v_row record;
        begin
          if jsonb_typeof(v_allocations) <> 'array' then
            raise exception 'חלוקת הזכות אינה תקינה';
          end if;
          if exists (
            select 1 from jsonb_array_elements(v_allocations) e
            where coalesce(nullif(e->>'amount', '')::numeric, 0) <= 0
              or nullif(e->>'order_id', '') is null
              or nullif(e->>'payment_id', '') is null
          ) then
            raise exception 'כל שורה בקיזוז צריכה תשלום, אירוע וסכום חיובי';
          end if;

          select coalesce(array_agg(distinct (e->>'order_id')::uuid), '{}'),
                 coalesce(array_agg(distinct (e->>'payment_id')::uuid), '{}')
          into v_orders, v_payments
          from jsonb_array_elements(v_allocations) e;

          perform 1 from public.customer_payments where id = any(v_payments) order by id for update;
          perform 1 from public.orders where id = any(v_orders) order by id for update;

          for v_row in
            select p.id as payment_id, p.customer_id as payment_customer,
                   o.id as order_id, o.customer_id as order_customer, o.status, o.client_name
            from jsonb_array_elements(v_allocations) e
            left join public.customer_payments p on p.id = (e->>'payment_id')::uuid
            left join public.orders o on o.id = (e->>'order_id')::uuid
          loop
            if v_row.payment_id is null or v_row.order_id is null then
              raise exception 'תשלום או אירוע בקיזוז לא נמצאו';
            end if;
            if v_row.payment_customer is distinct from v_row.order_customer then
              raise exception 'האירוע "%" שייך ללקוח אחר', v_row.client_name;
            end if;
            if v_row.status = 'Draft' then
              raise exception 'לא ניתן לשייך תשלום לטיוטה ("%")', v_row.client_name;
            end if;
          end loop;

          insert into public.payment_allocations (payment_id, order_id, amount)
          select (e->>'payment_id')::uuid, (e->>'order_id')::uuid, sum((e->>'amount')::numeric)
          from jsonb_array_elements(v_allocations) e
          group by 1, 2
          on conflict (payment_id, order_id)
          do update set amount = public.payment_allocations.amount + excluded.amount;

          for v_row in
            select p.payment_date, p.amount, sum(a.amount) as allocated
            from public.customer_payments p
            join public.payment_allocations a on a.payment_id = p.id
            where p.id = any(v_payments)
            group by p.id, p.payment_date, p.amount
          loop
            if v_row.allocated > v_row.amount then
              raise exception 'התשלום מ-% שויך מעבר לסכומו', to_char(v_row.payment_date, 'DD/MM/YY');
            end if;
          end loop;

          for v_row in
            select o.client_name, coalesce(o.client_total, 0) as total, sum(a.amount) as allocated
            from public.orders o
            join public.payment_allocations a on a.order_id = o.id
            where o.id = any(v_orders)
            group by o.id, o.client_name, o.client_total
          loop
            if v_row.allocated > greatest(v_row.total, 0) then
              raise exception 'לאירוע "%" שויכו % מתוך סכום של %', v_row.client_name, v_row.allocated, v_row.total;
            end if;
          end loop;

          return jsonb_build_object('orders', public.sync_order_payment_status(v_orders));
        end;
        $$;
      `

      // מעבר לעוסק מורשה: מחיל מע"מ על אירועים מתאריך התחילה ואילך שעוד לא הופקה להם
      // חשבונית ושעוד אין להם מע"מ. לחברה המחיר שהוזן הוא לפני מע"מ, ללקוח פרטי הוא כולל.
      await tx`
        create or replace function public.apply_vat_from_date(p_rate numeric, p_since date)
        returns jsonb
        language plpgsql
        security invoker
        set search_path = ''
        as $$
        declare
          v_ids uuid[];
        begin
          if not private.check_is_admin() then
            raise exception 'רק מנהל יכול להחיל מע"מ על אירועים';
          end if;
          if p_rate is null or p_rate <= 0 or p_rate > 100 then
            raise exception 'שיעור המע"מ אינו תקין';
          end if;
          if p_since is null then
            raise exception 'חסר תאריך תחילה';
          end if;

          with changed as (
            update public.orders o
            set vat_rate = p_rate,
                prices_include_vat = (c.customer_type = 'private')
            from public.customers c
            where c.id = o.customer_id
              and o.event_date >= p_since
              and o.invoice_number is null
              and o.vat_rate = 0
            returning o.id
          )
          select coalesce(array_agg(changed.id), '{}') into v_ids from changed;

          return jsonb_build_object(
            'count', coalesce(array_length(v_ids, 1), 0),
            'orders', public.sync_order_payment_status(v_ids)
          );
        end;
        $$;
      `

      for (const signature of [
        'public.sync_order_payment_status(uuid[])',
        'public.save_customer_payment(uuid, jsonb, jsonb)',
        'public.delete_customer_payment(uuid)',
        'public.apply_customer_credit(jsonb)',
        'public.apply_vat_from_date(numeric, date)',
      ]) {
        await tx.unsafe(`revoke execute on function ${signature} from public, anon;`)
        await tx.unsafe(`grant execute on function ${signature} to authenticated;`)
      }
      console.log('- RPC functions created; anon cannot execute them.')
    })

    /* ----------------------- השלמת היסטוריה ----------------------- */
    // חייבת לרוץ לפני כל סנכרון: אירוע 'שולם' בלי שיוך היה חוזר ל'הושלם'.
    await sql.begin(async (tx) => {
      // הלקוח של האירועים ששולמו (הלל) משלם תמיד בשוטף+30
      const owners = await tx<{ id: string; name: string }[]>`
        update public.customers c
        set payment_terms = 'eom+30'
        where c.payment_terms = 'immediate'
          and exists (
            select 1 from public.orders o
            where o.customer_id = c.id
              and o.status = 'Paid'
              and o.client_total > 0
              and not exists (select 1 from public.payment_allocations a where a.order_id = o.id)
          )
        returning c.id, c.name;
      `
      for (const owner of owners) console.log(`- payment terms set to שוטף+30 for "${owner.name}".`)

      const paidOrders = await tx<{
        id: string
        client_name: string
        customer_id: string
        client_total: string
        event_date: string
        invoice_date: string | null
        payment_terms: string | null
        payment_due_date: string | null
        customer_terms: string
      }[]>`
        select o.id, o.client_name, o.customer_id, o.client_total,
               o.event_date::text as event_date, o.invoice_date::text as invoice_date,
               o.payment_terms, o.payment_due_date::text as payment_due_date,
               c.payment_terms as customer_terms
        from public.orders o
        join public.customers c on c.id = o.customer_id
        where o.status = 'Paid'
          and o.client_total > 0
          and not exists (select 1 from public.payment_allocations a where a.order_id = o.id)
        order by o.event_date, o.created_at;
      `

      const today = todayIso()
      for (const order of paidOrders) {
        // שולם במועד לפי תנאי התשלום — ולא אחרי היום
        const due = orderDueDate(order, order.customer_terms).dueDate
        const paymentDate = due < today ? due : today
        const [payment] = await tx<{ id: string }[]>`
          insert into public.customer_payments (customer_id, payment_date, amount, method, notes)
          values (${order.customer_id}, ${paymentDate}, ${order.client_total}, 'legacy', ${LEGACY_NOTE})
          returning id;
        `
        await tx`
          insert into public.payment_allocations (payment_id, order_id, amount)
          values (${payment.id}, ${order.id}, ${order.client_total});
        `
        console.log(`- legacy payment: "${order.client_name}" ${order.event_date} → ₪${order.client_total} on ${paymentDate}.`)
      }

      if (paidOrders.length > 0) {
        const closed = await tx<{ title: string }[]>`
          update public.tasks
          set status = 'done', completed_at = coalesce(completed_at, now())
          where order_id in ${tx(paidOrders.map((o) => o.id))}
            and status <> 'done'
          returning title;
        `
        for (const task of closed) console.log(`- payment task closed: "${task.title}".`)
      }
      console.log(`- history backfill: ${paidOrders.length} legacy payment(s).`)
    })

    await sql`notify pgrst, 'reload schema';`
    console.log('Customer ledger migration completed successfully!')
  } catch (err) {
    console.error('Migration failed:', err)
    process.exitCode = 1
  } finally {
    await sql.end()
  }
}

run()
