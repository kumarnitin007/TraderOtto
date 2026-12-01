-- Otto HQ — brokerage connections and saved positions (SnapTrade).
-- Paste this entire file into the Supabase SQL editor. Safe to run again.
--
-- br_snaptrade_users      each user's SnapTrade userId + userSecret. RLS on with NO policies and no
--                         grants: the browser can never read or write it. Only the broker-portfolio
--                         Edge Function (service role) touches it.
-- br_portfolio_snapshots  the last positions fetched from the brokers, one row per user. The app reads
--                         it directly (own row only) so the Brokers screen opens instantly; only the
--                         Edge Function writes it, when the user taps Sync.

create or replace function br_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- SnapTrade credentials (server-only)
-- ---------------------------------------------------------------------------

create table if not exists br_snaptrade_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  snaptrade_user_id text not null,
  snaptrade_user_secret text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint br_snaptrade_users_id_len check (char_length(snaptrade_user_id) between 1 and 200),
  constraint br_snaptrade_users_secret_len check (char_length(snaptrade_user_secret) between 1 and 400)
);

drop trigger if exists br_snaptrade_users_updated_at on br_snaptrade_users;
create trigger br_snaptrade_users_updated_at
before update on br_snaptrade_users
for each row execute function br_set_updated_at();

alter table br_snaptrade_users enable row level security;
revoke all on br_snaptrade_users from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Saved positions (user can read their own row; writes are server-only)
-- ---------------------------------------------------------------------------

create table if not exists br_portfolio_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  -- { fetchedAt, accounts: [{ id, broker, masked, netValue, positions: [...] }], connections: [...] }
  payload jsonb not null,
  fetched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint br_portfolio_snapshots_payload_obj check (jsonb_typeof(payload) = 'object')
);

drop trigger if exists br_portfolio_snapshots_updated_at on br_portfolio_snapshots;
create trigger br_portfolio_snapshots_updated_at
before update on br_portfolio_snapshots
for each row execute function br_set_updated_at();

alter table br_portfolio_snapshots enable row level security;

drop policy if exists br_portfolio_snapshots_select_own on br_portfolio_snapshots;
create policy br_portfolio_snapshots_select_own
  on br_portfolio_snapshots
  for select
  to authenticated
  using (user_id = auth.uid());

revoke all on br_portfolio_snapshots from anon, authenticated;
grant select on br_portfolio_snapshots to authenticated;
