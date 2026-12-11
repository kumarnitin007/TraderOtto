-- Otto Readings module schema & RLS

create table if not exists reading_templates (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  unit text not null,
  decimals int not null default 1,
  kind text not null default 'single' check (kind in ('single','pair')),
  default_min numeric,
  default_max numeric,
  default_min2 numeric,
  default_max2 numeric,
  messages jsonb not null default '[]',
  version int not null default 1,
  active boolean not null default true
);

create table if not exists reading_series (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  template_id uuid references reading_templates,
  name text not null,
  unit text not null,
  decimals int not null default 1,
  kind text not null default 'single' check (kind in ('single','pair')),
  band_min numeric,
  band_max numeric,
  band_min2 numeric,
  band_max2 numeric,
  pin_level text not null default 'normal' check (pin_level in ('pinned','high','normal')),
  sort_order int not null default 0,
  user_text text,
  ai_overrides jsonb,
  ai_version int,
  user_edited boolean not null default false,
  reminder jsonb,
  created_at timestamptz not null default now()
);

create table if not exists readings (
  id uuid primary key default gen_random_uuid(),
  series_id uuid not null references reading_series on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  value numeric not null,
  value2 numeric,
  recorded_at timestamptz not null default now(),
  note text,
  source text not null default 'manual' check (source in ('manual','nl','import'))
);

create index if not exists readings_series_recorded_idx
  on readings (series_id, recorded_at desc);

create table if not exists reading_series_messages (
  id uuid primary key default gen_random_uuid(),
  series_id uuid not null references reading_series on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  trigger text not null,
  text text not null,
  threshold jsonb
);

-- Row Level Security
alter table reading_templates enable row level security;
alter table reading_series enable row level security;
alter table readings enable row level security;
alter table reading_series_messages enable row level security;

-- Templates: readable by any authenticated user; writable only via service role
drop policy if exists "reading_templates_select_authenticated" on reading_templates;
create policy "reading_templates_select_authenticated"
  on reading_templates for select
  to authenticated
  using (active = true);

-- Series: strictly per auth.uid()
drop policy if exists "reading_series_owner_all" on reading_series;
create policy "reading_series_owner_all"
  on reading_series for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Readings: strictly per auth.uid()
drop policy if exists "readings_owner_all" on readings;
create policy "readings_owner_all"
  on readings for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Series AI messages: strictly per auth.uid()
drop policy if exists "reading_series_messages_owner_all" on reading_series_messages;
create policy "reading_series_messages_owner_all"
  on reading_series_messages for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Seed templates
insert into reading_templates (slug, name, unit, decimals, kind, default_min, default_max, default_min2, default_max2, messages)
values
  ('weight', 'Weight', 'lb', 1, 'single', 120, 161, null, null, '[
    {"trigger":"in_range","text":"Inside your weight range."},
    {"trigger":"above_range","text":"Above your upper weight bound today."},
    {"trigger":"below_range","text":"Below your lower weight bound today."},
    {"trigger":"back_in_range","text":"Back inside your weight range."},
    {"trigger":"new_low","text":"Lowest recorded weight in this series."},
    {"trigger":"new_high","text":"Highest recorded weight in this series."},
    {"trigger":"streak_in_range","text":"Three readings in a row inside your range.","threshold":{"streak":3}},
    {"trigger":"change_30d_up","text":"30-day trend is up from last month.","threshold":{"percent":2}},
    {"trigger":"change_30d_down","text":"30-day trend is down from last month.","threshold":{"percent":2}},
    {"trigger":"stale","text":"It has been over 14 days since your last weight entry.","threshold":{"days":14}}
  ]'::jsonb),
  ('blood_pressure', 'Blood pressure', 'mmHg', 0, 'pair', 90, 120, 60, 80, '[
    {"trigger":"in_range","text":"Blood pressure is inside your set range."},
    {"trigger":"above_range","text":"Above your set blood pressure range today."},
    {"trigger":"below_range","text":"Below your set blood pressure range today."},
    {"trigger":"back_in_range","text":"Back inside your blood pressure range."},
    {"trigger":"new_low","text":"Lowest blood pressure reading recorded so far."},
    {"trigger":"new_high","text":"Highest blood pressure reading recorded so far."},
    {"trigger":"streak_in_range","text":"3 readings in a row inside your range.","threshold":{"streak":3}},
    {"trigger":"stale","text":"No blood pressure entry logged in the last 14 days.","threshold":{"days":14}}
  ]'::jsonb),
  ('resting_pulse', 'Resting pulse', 'bpm', 0, 'single', 60, 100, null, null, '[
    {"trigger":"in_range","text":"Resting pulse is inside your set range."},
    {"trigger":"above_range","text":"Above your set resting pulse range today."},
    {"trigger":"below_range","text":"Below your set resting pulse range today."},
    {"trigger":"back_in_range","text":"Back inside your resting pulse range."},
    {"trigger":"stale","text":"No resting pulse entry logged in the last 14 days.","threshold":{"days":14}}
  ]'::jsonb),
  ('oxygen', 'Oxygen', '%', 0, 'single', 95, 100, null, null, '[
    {"trigger":"in_range","text":"Oxygen is inside your set range."},
    {"trigger":"above_range","text":"Above your set oxygen range today."},
    {"trigger":"below_range","text":"Below your set oxygen range today."},
    {"trigger":"back_in_range","text":"Back inside your oxygen range."},
    {"trigger":"stale","text":"No oxygen entry logged in the last 14 days.","threshold":{"days":14}}
  ]'::jsonb),
  ('temperature', 'Temperature', '°F', 1, 'single', 97, 99, null, null, '[
    {"trigger":"in_range","text":"Temperature is inside your set range."},
    {"trigger":"above_range","text":"Above your set temperature range today."},
    {"trigger":"below_range","text":"Below your set temperature range today."},
    {"trigger":"back_in_range","text":"Back inside your temperature range."},
    {"trigger":"stale","text":"No temperature entry logged in the last 14 days.","threshold":{"days":14}}
  ]'::jsonb),
  ('blank', 'Blank reading', '', 1, 'single', null, null, null, null, '[]'::jsonb)
on conflict (slug) do nothing;
