-- =============================================================================
-- Otto Vault - encrypted sharing between users
-- Run in the Supabase SQL editor AFTER vault-schema.sql, as the postgres role.
--
-- SECURITY MODEL
--   * Each user has an ECDH P-256 keypair. The public key is published in
--     ov_directory. The private key is stored encrypted under the user's vault
--     key (ov_user_keys), so only an unlocked vault can use it.
--   * A share is encrypted in the sender's browser to the recipient's public
--     key. Supabase stores ciphertext and routing metadata only: who sent it,
--     who it is for, how many items, and its status.
--   * The message, item titles and secrets are all inside the ciphertext.
--   * When a share is accepted, declined, revoked or expired, the ciphertext is
--     wiped. The row stays as a small receipt.
--   * Users appear in other users' lists only if they opt in (discoverable).
-- =============================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Private key, wrapped by the user's vault key. Owner-only.
-- ---------------------------------------------------------------------------
create table if not exists ov_user_keys (
  user_id uuid primary key references auth.users(id) on delete cascade,
  -- Kept alongside the private key so a half-finished setup can be completed.
  public_key bytea not null,
  private_key_ciphertext bytea not null,
  private_key_nonce bytea not null,
  key_version integer not null default 1,
  created_at timestamptz not null default now(),
  constraint ov_user_keys_public_key_len check (octet_length(public_key) = 65),
  constraint ov_user_keys_ciphertext_len check (octet_length(private_key_ciphertext) >= 16),
  constraint ov_user_keys_nonce_len check (octet_length(private_key_nonce) = 12),
  constraint ov_user_keys_key_version_ok check (key_version > 0)
);

-- ---------------------------------------------------------------------------
-- Public directory. Holds the public key and a display identity.
-- The email must match the signed-in user's verified JWT email, so nobody can
-- publish a directory entry under someone else's address.
-- ---------------------------------------------------------------------------
create table if not exists ov_directory (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  email text not null,
  public_key bytea not null,
  discoverable boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ov_directory_name_len check (char_length(btrim(display_name)) between 1 and 80),
  constraint ov_directory_email_len check (char_length(email) between 3 and 320),
  constraint ov_directory_public_key_len check (octet_length(public_key) = 65)
);

create index if not exists ov_directory_discoverable_idx
  on ov_directory (lower(display_name))
  where discoverable;

-- ---------------------------------------------------------------------------
-- Shares. One row per send.
-- ---------------------------------------------------------------------------
create table if not exists ov_shares (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  sender_public_key bytea not null,
  ephemeral_public_key bytea not null,
  ciphertext bytea,
  nonce bytea,
  item_count integer not null,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  responded_at timestamptz,
  constraint ov_shares_not_self check (sender_id <> recipient_id),
  constraint ov_shares_status_ok
    check (status in ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  constraint ov_shares_item_count_ok check (item_count between 1 and 200),
  constraint ov_shares_sender_key_len check (octet_length(sender_public_key) = 65),
  constraint ov_shares_ephemeral_key_len check (octet_length(ephemeral_public_key) = 65),
  -- Ciphertext exists exactly while the share is pending.
  constraint ov_shares_payload_shape check (
    (status = 'pending'
      and ciphertext is not null
      and nonce is not null
      and octet_length(ciphertext) between 16 and 1048576
      and octet_length(nonce) = 12)
    or
    (status <> 'pending' and ciphertext is null and nonce is null)
  )
);

create index if not exists ov_shares_recipient_idx
  on ov_shares (recipient_id, created_at desc);
create index if not exists ov_shares_sender_idx
  on ov_shares (sender_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create or replace function ov_directory_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists ov_directory_touch_trg on ov_directory;
create trigger ov_directory_touch_trg
before update on ov_directory
for each row execute function ov_directory_touch();

-- Keeps the owner of a directory row fixed.
create or replace function ov_directory_guard()
returns trigger
language plpgsql
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'user_id cannot be changed';
  end if;
  return new;
end;
$$;

drop trigger if exists ov_directory_guard_trg on ov_directory;
create trigger ov_directory_guard_trg
before update on ov_directory
for each row execute function ov_directory_guard();

-- Limits spam: at most 20 pending shares from one sender to one recipient.
create or replace function ov_shares_limit()
returns trigger
language plpgsql
as $$
begin
  if (
    select count(*) from ov_shares
    where sender_id = new.sender_id
      and recipient_id = new.recipient_id
      and status = 'pending'
  ) >= 20 then
    raise exception 'Too many pending shares for this recipient';
  end if;
  return new;
end;
$$;

drop trigger if exists ov_shares_limit_trg on ov_shares;
create trigger ov_shares_limit_trg
before insert on ov_shares
for each row execute function ov_shares_limit();

-- A share is immutable except for one transition out of 'pending':
--   recipient: pending -> accepted | declined
--   sender:    pending -> revoked
--   either:    pending -> expired (only after expires_at)
-- Every transition wipes the ciphertext.
create or replace function ov_shares_guard()
returns trigger
language plpgsql
as $$
declare
  actor uuid := auth.uid();
begin
  if new.id is distinct from old.id
     or new.sender_id is distinct from old.sender_id
     or new.recipient_id is distinct from old.recipient_id
     or new.sender_public_key is distinct from old.sender_public_key
     or new.ephemeral_public_key is distinct from old.ephemeral_public_key
     or new.item_count is distinct from old.item_count
     or new.created_at is distinct from old.created_at
     or new.expires_at is distinct from old.expires_at then
    raise exception 'Share routing fields cannot be changed';
  end if;

  if old.status <> 'pending' then
    raise exception 'This share has already been answered';
  end if;

  if new.status = 'accepted' or new.status = 'declined' then
    if actor is distinct from old.recipient_id then
      raise exception 'Only the recipient can accept or decline a share';
    end if;
  elsif new.status = 'revoked' then
    if actor is distinct from old.sender_id then
      raise exception 'Only the sender can revoke a share';
    end if;
  elsif new.status = 'expired' then
    if old.expires_at > now() then
      raise exception 'This share has not expired yet';
    end if;
  else
    raise exception 'Invalid share status transition';
  end if;

  new.responded_at = now();
  return new;
end;
$$;

drop trigger if exists ov_shares_guard_trg on ov_shares;
create trigger ov_shares_guard_trg
before update on ov_shares
for each row execute function ov_shares_guard();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table ov_user_keys enable row level security;
alter table ov_directory enable row level security;
alter table ov_shares enable row level security;

drop policy if exists ov_user_keys_owner_select on ov_user_keys;
drop policy if exists ov_user_keys_owner_insert on ov_user_keys;
drop policy if exists ov_user_keys_owner_delete on ov_user_keys;
create policy ov_user_keys_owner_select on ov_user_keys
for select to authenticated using (auth.uid() = user_id);
create policy ov_user_keys_owner_insert on ov_user_keys
for insert to authenticated with check (auth.uid() = user_id);
create policy ov_user_keys_owner_delete on ov_user_keys
for delete to authenticated using (auth.uid() = user_id);

-- A directory row is visible to its owner, to everyone if discoverable, and to
-- the other side of any share (so a recipient can see who sent them something
-- even if the sender is not discoverable).
drop policy if exists ov_directory_select on ov_directory;
drop policy if exists ov_directory_owner_insert on ov_directory;
drop policy if exists ov_directory_owner_update on ov_directory;
drop policy if exists ov_directory_owner_delete on ov_directory;
create policy ov_directory_select on ov_directory
for select to authenticated
using (
  auth.uid() = user_id
  or discoverable
  or exists (
    select 1 from ov_shares s
    where (s.recipient_id = auth.uid() and s.sender_id = ov_directory.user_id)
       or (s.sender_id = auth.uid() and s.recipient_id = ov_directory.user_id)
  )
);
create policy ov_directory_owner_insert on ov_directory
for insert to authenticated
with check (
  auth.uid() = user_id
  and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
);
create policy ov_directory_owner_update on ov_directory
for update to authenticated
using (auth.uid() = user_id)
with check (
  auth.uid() = user_id
  and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
);
create policy ov_directory_owner_delete on ov_directory
for delete to authenticated using (auth.uid() = user_id);

-- Shares: both parties can read their own; only senders create; the guard
-- trigger restricts what each party may change.
drop policy if exists ov_shares_party_select on ov_shares;
drop policy if exists ov_shares_sender_insert on ov_shares;
drop policy if exists ov_shares_party_update on ov_shares;
drop policy if exists ov_shares_party_delete on ov_shares;
create policy ov_shares_party_select on ov_shares
for select to authenticated
using (auth.uid() = sender_id or auth.uid() = recipient_id);
create policy ov_shares_sender_insert on ov_shares
for insert to authenticated
with check (
  auth.uid() = sender_id
  and status = 'pending'
  -- The sender must be in the directory so the recipient can identify them,
  -- and the recipient must have opted in to being discoverable.
  and exists (
    select 1 from ov_directory d
    where d.user_id = sender_id and d.public_key = sender_public_key
  )
  and exists (
    select 1 from ov_directory d
    where d.user_id = recipient_id and d.discoverable
  )
);
create policy ov_shares_party_update on ov_shares
for update to authenticated
using (auth.uid() = sender_id or auth.uid() = recipient_id)
with check (auth.uid() = sender_id or auth.uid() = recipient_id);
create policy ov_shares_party_delete on ov_shares
for delete to authenticated
using (auth.uid() = sender_id or auth.uid() = recipient_id);

revoke all on ov_user_keys, ov_directory, ov_shares from anon;
grant select, insert, delete on ov_user_keys to authenticated;
grant select, insert, update, delete on ov_directory to authenticated;
grant select, insert, update, delete on ov_shares to authenticated;
