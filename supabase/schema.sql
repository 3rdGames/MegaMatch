-- Apply in a dedicated Supabase project. No client access to billing or journal tables.
create table if not exists public.mm_billing (
 user_id uuid primary key references auth.users(id) on delete cascade,
 reference uuid not null unique, plan text not null check (plan in ('monthly','annual')),
 environment text not null check(environment in ('test','live')),
 provider_id text unique, checkout_url text,
 status text not null default 'creating', paid_until timestamptz,
 updated_at timestamptz not null default now()
);
create table if not exists public.mm_journal (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 title text not null check(char_length(title) between 1 and 120),
 notes text not null default '' check(char_length(notes) <= 12000),
 amount_cents integer not null check(amount_cents between 0 and 10000000),
 created_at timestamptz not null default now()
);
create index if not exists mm_journal_user_created on public.mm_journal(user_id, created_at desc);
create table if not exists public.mm_budget (
 user_id uuid primary key references auth.users(id) on delete cascade,
 monthly_cents integer not null check(monthly_cents between 0 and 10000000)
);
alter table public.mm_billing enable row level security;
alter table public.mm_journal enable row level security;
alter table public.mm_budget enable row level security;
revoke all on public.mm_billing, public.mm_journal, public.mm_budget from anon, authenticated;
grant select,insert,update,delete on public.mm_billing,public.mm_journal,public.mm_budget to service_role;
