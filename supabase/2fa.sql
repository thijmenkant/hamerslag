-- Tweestapsverificatie verplicht maken in de database zelf.
-- PAS UITVOEREN NADAT je in de app (Meer → Instellingen → Inloggen met code-app) de code-app hebt aangezet
-- én opnieuw hebt ingelogd met de code. Anders kan de app niets meer lezen tot je dit terugdraait.
--
-- Wat het doet: elke tabel in de app is alleen nog leesbaar/schrijfbaar voor een sessie die de 6 cijfers gaf (aal2).
-- Met alleen je wachtwoord krijg je dan niets te zien, ook niet buiten de app om. De motor (service_role) merkt er niets van.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('drop policy if exists "alleen met code-app" on %I', t);
    execute format('create policy "alleen met code-app" on %I as restrictive for all to authenticated using ((auth.jwt() ->> ''aal'') = ''aal2'') with check ((auth.jwt() ->> ''aal'') = ''aal2'')', t);
  end loop;
end $$;
notify pgrst, 'reload schema';

-- Terugdraaien (als je de code-app kwijt bent: voer dit uit in de SQL Editor):
-- do $$ declare t text; begin for t in select tablename from pg_tables where schemaname = 'public' loop
--   execute format('drop policy if exists "alleen met code-app" on %I', t); end loop; end $$;
