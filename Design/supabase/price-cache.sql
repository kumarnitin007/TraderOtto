-- Shared stock price cache for the quotes Edge Function (Alpaca latest trade).
--
-- One row per symbol, shared by every user, so Alpaca is called at most once per symbol per cache window no
-- matter how many people have the app open. Nothing here is per-user.
--
-- Access: only the `quotes` Edge Function (service role) reads and writes this table. The browser never
-- touches it and never calls Alpaca; it asks the Edge Function. So there are no policies and no grants.
-- Safe to re-run.

create table if not exists price_cache (
  symbol     text primary key,
  price      double precision not null,
  as_of      timestamptz not null,
  source     text not null default 'alpaca',
  updated_at timestamptz not null default now()
);

alter table price_cache enable row level security;
revoke all on price_cache from anon, authenticated;
