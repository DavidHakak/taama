import { loadEnvConfig } from '@next/env'
import postgres from 'postgres'

loadEnvConfig(process.cwd())

async function run() {
  const url = process.env.DATABASE_URL
  if (!url) {
    console.error('DATABASE_URL is not set in env')
    process.exit(1)
  }

  const sql = postgres(url)
  try {
    console.log('--- Starting Order Component Prep Migration ---')

    // מעקב הכנה של תתי-מנות: שורה לכל תת-מנה בתוך הזמנה, מסמנת אם כבר הוכנה.
    // לא תלוי ב-order_dishes, ששורותיה נמחקות ונוצרות מחדש בכל שמירה של ההזמנה.
    await sql`
      create table if not exists public.order_component_prep (
        order_id uuid references public.orders(id) on delete cascade not null,
        dish_id uuid references public.dishes(id) on delete cascade not null,
        is_prepared boolean not null default false,
        updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
        primary key (order_id, dish_id)
      );
    `
    console.log('- order_component_prep table created or verified.')

    await sql`create index if not exists order_component_prep_dish_id_idx on public.order_component_prep (dish_id);`
    console.log('- order_component_prep index created.')

    // אותה מדיניות בדיוק כמו על orders / order_dishes (הפונקציה יושבת בסכמת private)
    await sql`alter table public.order_component_prep enable row level security;`
    await sql`drop policy if exists "Allow approved access" on public.order_component_prep;`
    await sql`
      create policy "Allow approved access" on public.order_component_prep
        for all to authenticated using (private.check_is_approved());
    `
    console.log('- order_component_prep RLS policy applied.')

    console.log('Order component prep migration completed successfully!')
  } catch (err) {
    console.error('Migration failed:', err)
    process.exitCode = 1
  } finally {
    await sql.end()
  }
}

run()
