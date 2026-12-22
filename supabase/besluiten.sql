-- Fase 2: elk besluit met het waarom (hoofdstuk 6) en het nakijken voor het leren (hoofdstuk 7).
-- Eén keer uitvoeren in Supabase (SQL Editor). Mag vaker: alles is 'if not exists'.
create table if not exists besluiten (
  id bigint generated always as identity primary key,
  t timestamptz not null default now(),
  soort text not null,              -- 'zitting' | 'spaarpot' | 'nieuws' | 'advies'
  round_id bigint,
  opdracht_id bigint,
  asset text,
  actie text,                       -- 'KOOP' | 'VERKOOP'
  uitkomst text not null,           -- aangenomen | afgewezen | gestopt | overgeslagen | geblokkeerd | voorgelegd
  echt boolean default false,       -- voorgelegd voor je echte geld?
  reden text,                       -- de ene zin
  redenen jsonb default '[]',       -- hooguit 3 redenen
  som jsonb,                        -- de rekensom in euro's
  prijs numeric, stop numeric, doel numeric, kans numeric,
  bron text,
  stemmen jsonb,                    -- voor/tegen/nodig + de beste argumenten
  signalen jsonb default '[]',
  uitleg jsonb,
  -- nakijken
  volg jsonb,                       -- hoogste/laagste en wat eerst kwam: doel of verkoopgrens
  na7 numeric, na30 numeric,
  goed7 boolean, goed30 boolean, goed boolean,
  bij_verkoop jsonb,
  klaar boolean not null default false
);
create index if not exists besluiten_t on besluiten (t desc);
create index if not exists besluiten_open on besluiten (t) where klaar = false;
alter table besluiten enable row level security;
revoke all on besluiten from anon, authenticated;
drop policy if exists "besluiten lezen" on besluiten;
create policy "besluiten lezen" on besluiten for select to authenticated using (true);
grant select on besluiten to authenticated;
grant all on besluiten to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Supabase de nieuwe tabel meteen laten zien aan de app (anders soms pas na een paar minuten)
notify pgrst, 'reload schema';
