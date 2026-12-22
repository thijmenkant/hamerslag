-- Hamerslag: database. Plak dit in Supabase → SQL Editor → Run.
-- Alleen ingelogde gebruikers (jij) mogen lezen. Alleen de motor (service key) schrijft.

create table if not exists traders (
  id text primary key,
  name text not null,
  role text,
  style text,
  look jsonb,
  active boolean default true,
  joined_at timestamptz default now(),
  left_at timestamptz,
  left_reason text,
  goed int default 0,
  fout int default 0,
  voor int default 0,
  tegen int default 0,
  bronnen int default 0,
  model text default 'haiku'   -- haiku | sonnet | opus | fable: het brein waarmee deze trader stemt
);
alter table traders add column if not exists model text default 'haiku';
alter table traders add column if not exists geschrapt int default 0;  -- bijdragen geschrapt door de bronnencheck

create table if not exists rounds (
  id bigserial primary key,
  no int,
  started_at timestamptz default now(),
  finished_at timestamptz,
  status text,            -- bezig | klaar | fout
  phase text,             -- analyse | voorstel | debat | stemming | klaar | fout
  proposal jsonb,
  outcome text,           -- UITGEVOERD | AFGEWEZEN | HUISREGEL | GEEN VOORSTEL
  votes_for int,
  trade jsonb,
  spoed jsonb,            -- gevuld bij een spoedzitting (nieuwsreflex)
  error text
);
alter table rounds add column if not exists spoed jsonb;
alter table rounds add column if not exists aanleiding jsonb;  -- waarom deze zitting begon (zittingscheck)

create table if not exists sources (
  round_id bigint references rounds(id) on delete cascade,
  id text,
  kind text,
  publisher text,
  title text,
  url text,
  published_at timestamptz,
  data jsonb,
  primary key (round_id, id)
);

create table if not exists messages (
  id bigserial primary key,
  round_id bigint references rounds(id) on delete cascade,
  seq int,
  phase text,             -- systeem | voorstel | debat | stem | uitslag
  trader_id text,
  text text,
  sources text[] default '{}',
  action jsonb,
  created_at timestamptz default now()
);
create index if not exists messages_round on messages(round_id, seq);

create table if not exists trades (
  id bigserial primary key,
  round_id bigint references rounds(id) on delete set null,
  t timestamptz default now(),
  actie text, asset text,
  bedrag numeric, prijs numeric, qty numeric, fee numeric,
  votes_for int
);

create table if not exists snapshots (
  t timestamptz primary key default now(),
  value numeric, cash numeric, bench numeric
);

create table if not exists market (
  symbol text primary key,
  name text, kind text,
  price numeric, chg1h numeric, chg24h numeric, chg7d numeric,
  rsi numeric, trend text, rank int,
  source text, url text,
  updated_at timestamptz,
  history jsonb
);
alter table market add column if not exists rank int;
alter table market add column if not exists cat text;   -- vastgoed, obligatie, grondstof, europa, ...

create table if not exists voorzittingen (   -- elk uur: de uurcheck en (als er iets gebeurt) de voorzitting
  id bigserial primary key,
  t timestamptz default now(),
  aanleiding jsonb,        -- wat er gebeurde (koers, nieuws, vangnet, beurs open, stilte)
  kansen jsonb,            -- kansen met score 1-10 volgens de voorzitter en de agendacommissie
  besluit text,            -- RUSTIG | GEEN_ZITTING | ZITTING
  reden text,
  model text               -- met welk AI-model de voorzitting besliste
);
alter table voorzittingen add column if not exists model text;

create table if not exists headlines (
  id bigserial primary key,
  round_id bigint references rounds(id) on delete set null,
  title text, publisher text, url text unique,
  published_at timestamptz, category text, importance int default 0
);

create table if not exists state (
  id int primary key default 1,
  cash numeric,
  positions jsonb default '{}',
  start_value numeric,
  bench jsonb,
  started_at timestamptz,
  pending jsonb default '[]',
  last_rotation text,
  updated_at timestamptz default now()
);
alter table state add column if not exists data jsonb;   -- de hele toestand van de motor (cash, posities, kosten, dividendpot, ...)

-- Beveiliging: lezen alleen voor ingelogde gebruikers
do $$
declare t text;
begin
  foreach t in array array['traders','rounds','sources','messages','trades','snapshots','market','headlines','state','voorzittingen'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "lezen ingelogd" on %I', t);
    execute format('create policy "lezen ingelogd" on %I for select to authenticated using (true)', t);
  end loop;
end $$;

-- Rechten (nieuwe Supabase-projecten geven tabellen niet meer automatisch vrij aan de API):
-- de motor (service_role) mag alles, ingelogde gebruikers (de app) alleen lezen, anonieme bezoekers niets.
grant usage on schema public to authenticated, service_role;
grant select on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Live meekijken: de app krijgt nieuwe berichten en rondes direct binnen
do $$
begin
  begin alter publication supabase_realtime add table messages; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table rounds; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table market; exception when duplicate_object then null; end;
end $$;

-- Vragen van de eigenaar aan de zaal ("moeten we in goud investeren?").
-- De app (ingelogd) mag een vraag toevoegen en lezen; de motor (service_role) pakt hem op.
create table if not exists verzoeken (
  id bigint generated always as identity primary key,
  t timestamptz not null default now(),
  vraag text not null check (char_length(vraag) between 3 and 300),
  status text not null default 'wacht' check (status in ('wacht','gestart','klaar','fout','geweigerd')),
  assets text[],
  reden text,
  round_no int,
  uitkomst text,
  behandeld_at timestamptz
);
alter table verzoeken enable row level security;
drop policy if exists "verzoeken lezen" on verzoeken;
create policy "verzoeken lezen" on verzoeken for select to authenticated using (true);
drop policy if exists "verzoeken toevoegen" on verzoeken;
create policy "verzoeken toevoegen" on verzoeken for insert to authenticated with check (status = 'wacht' and round_no is null and behandeld_at is null);
grant select, insert on verzoeken to authenticated;
grant all on verzoeken to service_role;

-- Live voortgang voor de statusbalk (één rij): welke bronnen zijn binnen, in welke fase zit de motor.
create table if not exists live (
  id int primary key default 1 check (id = 1),
  data jsonb,
  updated_at timestamptz default now()
);
alter table live enable row level security;
drop policy if exists "live lezen" on live;
create policy "live lezen" on live for select to authenticated using (true);
grant select on live to authenticated;
grant all on live to service_role;

-- Meldingen van de app zelf: elk apparaat dat ze aanzet (Web Push).
create table if not exists push_abonnementen (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  apparaat text,
  t timestamptz default now()
);
alter table push_abonnementen enable row level security;
drop policy if exists "meldingen aanmelden" on push_abonnementen;
create policy "meldingen aanmelden" on push_abonnementen for insert to authenticated with check (true);
drop policy if exists "meldingen afmelden" on push_abonnementen;
create policy "meldingen afmelden" on push_abonnementen for delete to authenticated using (true);
drop policy if exists "meldingen lezen" on push_abonnementen;
create policy "meldingen lezen" on push_abonnementen for select to authenticated using (true);
grant select, insert, delete on push_abonnementen to authenticated;
grant all on push_abonnementen to service_role;

-- Dagvoorspelling: elke middag kijken de traders 1-7 dagen vooruit (alleen voorspellen, niet handelen).
create table if not exists dagvoorspelling (
  datum date primary key,
  t timestamptz default now(),
  stemming text,
  agenda jsonb,
  themas jsonb,
  vooruit jsonb
);
create table if not exists voorspellingen (
  id bigserial primary key,
  datum date, t timestamptz default now(),
  asset text, naam text, richting text check (richting in ('OP','NEER','GELIJK')), kans int,
  reden text, bronnen jsonb, thema text, keten jsonb, vooruit boolean default false, basiskans int, startprijs numeric, marge numeric, tot timestamptz,
  uitkomst text check (uitkomst in ('goed','fout')), eindprijs numeric, verandering numeric, beoordeeld_at timestamptz
);
alter table dagvoorspelling enable row level security;
alter table voorspellingen enable row level security;
drop policy if exists "dagvoorspelling lezen" on dagvoorspelling;
create policy "dagvoorspelling lezen" on dagvoorspelling for select to authenticated using (true);
drop policy if exists "voorspellingen lezen" on voorspellingen;
create policy "voorspellingen lezen" on voorspellingen for select to authenticated using (true);
grant select on dagvoorspelling, voorspellingen to authenticated;
grant all on dagvoorspelling, voorspellingen to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Basiskans (hoe vaak ging het het afgelopen jaar zo, over dezelfde termijn) per voorspelling.
alter table voorspellingen add column if not exists basiskans int;

-- Wedvoorstellen staan in state.wedVoorstellen; de weddenschappen zelf in state.wedden.

-- Mijn advies: persoonlijk advies voor ECHT geld. Hamerslag voert zelf nooit iets uit met echt geld.
-- De app (ingelogd) stelt vragen en bewaart je profiel; de motor (service_role) antwoordt en zet je echte bezit klaar.
create table if not exists adviezen (
  id bigint generated always as identity primary key,
  t timestamptz not null default now(),
  vraag text not null check (char_length(vraag) between 3 and 500),
  soort text not null default 'vraag' check (soort in ('vraag','seintje')),
  status text not null default 'wacht' check (status in ('wacht','bezig','klaar','fout','geweigerd')),
  antwoord jsonb,
  reden text,
  behandeld_at timestamptz
);
alter table adviezen enable row level security;
drop policy if exists "adviezen lezen" on adviezen;
create policy "adviezen lezen" on adviezen for select to authenticated using (true);
drop policy if exists "adviezen vragen" on adviezen;
create policy "adviezen vragen" on adviezen for insert to authenticated with check (status = 'wacht' and soort = 'vraag' and antwoord is null and behandeld_at is null);
grant select, insert on adviezen to authenticated;
grant all on adviezen to service_role;

-- Jouw profiel (inzet, risico, termijn, seintjes aan/uit) en wat je bij een broker hebt: één rij, door de app te bewerken.
create table if not exists mijn_profiel (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}',
  updated_at timestamptz default now()
);
alter table mijn_profiel enable row level security;
drop policy if exists "profiel lezen" on mijn_profiel;
create policy "profiel lezen" on mijn_profiel for select to authenticated using (true);
drop policy if exists "profiel maken" on mijn_profiel;
create policy "profiel maken" on mijn_profiel for insert to authenticated with check (id = 1);
drop policy if exists "profiel wijzigen" on mijn_profiel;
create policy "profiel wijzigen" on mijn_profiel for update to authenticated using (id = 1) with check (id = 1);
grant select, insert, update on mijn_profiel to authenticated;
grant all on mijn_profiel to service_role;

-- Je echte bezit (Bitvavo + wat je zelf invulde), bijgewerkt door de motor. De app mag alleen lezen.
create table if not exists mijn_bezit (
  id int primary key default 1 check (id = 1),
  data jsonb,
  updated_at timestamptz default now()
);
alter table mijn_bezit enable row level security;
drop policy if exists "bezit lezen" on mijn_bezit;
create policy "bezit lezen" on mijn_bezit for select to authenticated using (true);
grant select on mijn_bezit to authenticated;
grant all on mijn_bezit to service_role;

-- Uitvoeren: een voorstel uit een advies wordt pas een echte order op Bitvavo als jij in de app op 'Uitvoeren' drukt.
-- De app mag ALLEEN de status van een open voorstel op 'akkoord' of 'afgewezen' zetten (zolang het geldig is).
-- Bedrag, munt en de rest maakt alleen de motor (service_role). Zet in Supabase "Allow new users to sign up" UIT.
create table if not exists opdrachten (
  id bigint generated always as identity primary key,
  t timestamptz not null default now(),
  advies_id bigint references adviezen(id) on delete set null,
  actie_nr int,
  asset text not null,
  markt text not null,
  kant text not null check (kant in ('koop','verkoop')),
  bedrag numeric,
  alles boolean not null default false,
  prijs numeric,
  geldig_tot timestamptz not null,
  status text not null default 'voorstel' check (status in ('voorstel','akkoord','afgewezen','verlopen','vervangen','bezig','uitgevoerd','geblokkeerd','mislukt','onzeker')),
  akkoord_at timestamptz,
  client_order_id uuid,
  resultaat jsonb,
  reden text,
  uitgevoerd_at timestamptz
);
-- Echt geld via het parlement: wat voor voorstel (kern / actief deel / advies), van wie, en de stop-loss en het doel.
alter table opdrachten add column if not exists soort text;
alter table opdrachten add column if not exists bron text;
alter table opdrachten add column if not exists round_id bigint;
alter table opdrachten add column if not exists stop numeric;
alter table opdrachten add column if not exists doel numeric;
alter table opdrachten add column if not exists signalen jsonb;
create index if not exists opdrachten_status on opdrachten (status);
alter table opdrachten enable row level security;
revoke all on opdrachten from anon, authenticated;
drop policy if exists "opdrachten lezen" on opdrachten;
create policy "opdrachten lezen" on opdrachten for select to authenticated using (true);
drop policy if exists "opdrachten beslissen" on opdrachten;
create policy "opdrachten beslissen" on opdrachten for update to authenticated
  using (status = 'voorstel' and geldig_tot > now())
  with check (status in ('akkoord','afgewezen'));
grant select on opdrachten to authenticated;
grant update (status, akkoord_at) on opdrachten to authenticated;
grant all on opdrachten to service_role;

-- De verkenner: elk idee dat hij bekeek, ook wat hij tegenhield (gemiste kansen). Na 3 dagen nagekeken:
-- was het achteraf een goede trade geweest? Zo zien we of het filter te streng is. Alleen de motor schrijft.
create table if not exists ideeen (
  id bigint generated always as identity primary key,
  t timestamptz not null default now(),
  round_id bigint,
  asset text not null,
  actie text not null,
  bron text,
  status text not null,          -- 'debat' (doorgelaten), 'tegengehouden' (rekensom niet positief), 'geblokkeerd' (huisregel)
  reden text,
  prijs numeric,
  stop numeric, doel numeric,
  kans numeric, basiskans numeric, ev numeric,
  na3_prijs numeric, na3_rendement numeric, goed boolean, nagekeken_at timestamptz
);
create index if not exists ideeen_open on ideeen (t) where goed is null;
alter table ideeen enable row level security;
revoke all on ideeen from anon, authenticated;
drop policy if exists "ideeen lezen" on ideeen;
create policy "ideeen lezen" on ideeen for select to authenticated using (true);
grant select on ideeen to authenticated;
grant all on ideeen to service_role;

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
