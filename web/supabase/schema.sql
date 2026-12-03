-- PVC Scout: stored analyses
--
-- Run this once in the Supabase SQL editor of your project. The web app writes
-- and reads this table from server route handlers using the service-role key,
-- so Row Level Security stays on with no policies: the anon key can reach
-- nothing. Never expose the service-role key to the browser.

create table if not exists public.analyses (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  source text not null check (source in ('record', 'upload')),
  label text not null,
  record text,
  threshold double precision not null,
  n_beats integer not null,
  beats_flagged integer not null,
  burden_pred_pct double precision,
  burden_ref_pct double precision,
  sensitivity double precision,
  ppv double precision,
  duration_s double precision
);

-- `id` is not always a random uuid: the web app derives it from the run itself
-- (analysis id, threshold, beat counts, burden, duration), so a retried request
-- hits this primary key instead of inserting the same analysis a second time.

create index if not exists analyses_created_at_idx
  on public.analyses (created_at desc);

alter table public.analyses enable row level security;
