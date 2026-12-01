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
    console.log('--- Starting App Installs Migration ---')

    // One row per *device* that opened the installed app. The id is created on
    // the device, so a guest's install is counted before they ever log in.
    await sql`
      create table if not exists public.app_installs (
        device_id uuid primary key,
        user_id uuid references public.profiles(id) on delete set null,
        platform text not null,
        user_agent text,
        first_seen_at timestamp with time zone default now() not null,
        last_seen_at timestamp with time zone default now() not null
      );
    `
    console.log('- app_installs table created or verified.')

    await sql`create index if not exists app_installs_user_id_idx on public.app_installs (user_id);`
    console.log('- index created.')

    await sql`alter table public.app_installs enable row level security;`

    // Writes go through the server's own connection only. Staff may read it
    // through the API; customers have no access at all.
    await sql`drop policy if exists "Approved staff read app installs" on public.app_installs;`
    await sql`
      create policy "Approved staff read app installs"
        on public.app_installs
        for select
        to authenticated
        using (private.check_is_approved());
    `
    console.log('- app_installs RLS policy applied.')

    const policies = await sql`
      select policyname, cmd, qual from pg_policies where tablename = 'app_installs'
    `
    console.log('- policies now in place:', policies)

    console.log('App installs migration completed successfully!')
  } catch (err) {
    console.error('Migration failed:', err)
    process.exitCode = 1
  } finally {
    await sql.end()
  }
}

run()
