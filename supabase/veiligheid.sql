-- Veiligheid voor echte orders (hoofdstuk 10). Plak dit in Supabase → SQL Editor → Run. Je kunt het vaker draaien.

-- 1. Elk order-nummer (client_order_id) maar één keer: nooit twee keer dezelfde order.
create unique index if not exists opdrachten_client_order_id_uniek on opdrachten (client_order_id) where client_order_id is not null;

-- 2. Een voorstel heeft altijd een bedrag, of is "alles verkopen".
--    (not valid: oude rijen worden niet gecontroleerd, alle nieuwe wel)
alter table opdrachten drop constraint if exists opdrachten_bedrag_check;
alter table opdrachten add constraint opdrachten_bedrag_check check (alles = true or bedrag > 0) not valid;

-- 3. Het tijdstip van jouw akkoord zet de database zelf, niet de app.
--    De app mag alleen nog de status veranderen (van 'voorstel' naar 'akkoord' of 'afgewezen').
create or replace function opdracht_akkoord_tijd() returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    new.akkoord_at := case when new.status = 'akkoord' and old.status = 'voorstel' then now() else old.akkoord_at end;
  end if;
  return new;
end $$;
drop trigger if exists opdracht_akkoord_tijd on opdrachten;
create trigger opdracht_akkoord_tijd before update on opdrachten for each row execute function opdracht_akkoord_tijd();
revoke update on opdrachten from authenticated;
grant update (status) on opdrachten to authenticated;
