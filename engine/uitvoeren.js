// Uitvoeren: een advies omzetten in een order op Bitvavo, maar ALLEEN na jouw akkoord in de app.
//
//   1. Na een advies met KOPEN/BIJKOPEN/VERKOPEN/DEELS VERKOPEN van crypto maakt de motor een 'voorstel'
//      (alleen als 'Uitvoeren' in je profiel aan staat). Het bedrag is dan al binnen je grenzen gezet.
//   2. Jij drukt in de app op Uitvoeren (status 'akkoord') of Afwijzen. De app kan verder niets veranderen.
//   3. Bij de volgende check (elke ± 5 minuten) controleert de motor alles opnieuw en plaatst de order:
//      Uitvoeren nog aan? Niet te laat? Koers niet meer dan 3% in je nadeel? Genoeg vrij geld?
//      Binnen max per order, max per week en max 25% per munt? Zo niet: niet uitvoeren, wel een melding.
//
// Hamerslag doet nooit iets zonder jouw tik, handelt alleen crypto tegen euro, en kan nooit iets opnemen.

import crypto from 'node:crypto';
import { ADVIES } from './config.js';
import { fetchBitvavo } from './sources.js';
import { bitvavoSaldo, bitvavoMarkt, plaatsOrder } from './bitvavo.js';

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const eur = v => `€${Number(v || 0).toLocaleString('nl-NL', { minimumFractionDigits: v < 100 ? 2 : 0, maximumFractionDigits: v < 100 ? 2 : 0 })}`;
const stuks = v => Number(v).toLocaleString('nl-NL', { maximumSignificantDigits: 6 });
const getal = v => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) && n >= 0 ? n : null; };
const KOOP = ['KOPEN', 'BIJKOPEN'], VERKOOP = ['VERKOPEN', 'DEELS VERKOPEN'];
export const OPEN = ['voorstel', 'akkoord'];

export function grenzen(profiel = {}, bezit = {}) {
  return {
    perOrder: getal(profiel.maxPerOrder) ?? ADVIES.maxPerOrder,
    perWeek: getal(profiel.maxPerWeek) ?? ADVIES.maxPerWeek,
    perMunt: ADVIES.maxPerMunt * Math.max(Number(profiel.inzet) || 0, Number(bezit.totaal) || 0),
  };
}
const magUitvoeren = (profiel, bezit) => profiel?.uitvoeren === true && bezit?.bitvavo?.aan && bezit.bitvavo.ok !== false;
const bitvavoWaarde = (bezit, sym) => (bezit.posities || []).filter(p => p.sym === sym && p.waar === 'Bitvavo').reduce((a, p) => a + (p.waarde || 0), 0);

async function gekochtDezeWeek(db, nu) {
  const rows = await db.opdrachtenSinds(new Date(nu - 7 * 864e5).toISOString()).catch(() => []);
  return rows.filter(o => o.kant === 'koop' && ['uitgevoerd', 'bezig', 'onzeker'].includes(o.status)).reduce((a, o) => a + (Number(o.resultaat?.eur) || Number(o.bedrag) || 0), 0);
}

// Hoeveel mag er (nog) gekocht worden, en waarom is het minder dan gevraagd?
function koopRuimte({ gevraagd, g, gekocht, munt, vrijEur }) {
  const opties = [
    [g.perOrder, `max ${eur(g.perOrder)} per order`],
    [g.perWeek - gekocht, `max ${eur(g.perWeek)} per week (al ${eur(gekocht)} gekocht)`],
    [g.perMunt - munt, `max 25% in één munt (${eur(g.perMunt)})`],
    [vrijEur * 0.995, `je hebt ${eur(vrijEur)} vrij op Bitvavo`],
  ];
  let bedrag = gevraagd, reden = null;
  for (const [max, r] of opties) if (max < bedrag) { bedrag = max; reden = r; }
  return { bedrag: Math.max(0, Math.floor(bedrag * 100) / 100), reden };
}

// ---------- 1. Voorstellen maken na een advies ----------
export async function maakVoorstellen({ db, advies, antwoord, bezit, profiel, nu = new Date() }) {
  if (!magUitvoeren(profiel, bezit) || !db.insertOpdracht) return [];
  const g = grenzen(profiel, bezit), gekocht = await gekochtDezeWeek(db, nu);
  const open = await db.opdrachtenMetStatus(['voorstel']).catch(() => []);
  const uit = [];
  for (const [i, x] of (antwoord.acties || []).entries()) {
    if (x.waar !== 'Bitvavo' || ![...KOOP, ...VERKOOP].includes(x.actie) || !x.asset) continue;
    const pos = (bezit.posities || []).find(p => p.sym === x.asset && p.waar === 'Bitvavo');
    const prijs = pos?.prijs || x.prijsBijAdvies;
    if (!(prijs > 0)) continue;
    const rij = { advies_id: advies.id, actie_nr: i, asset: x.asset, markt: `${x.asset}-EUR`, prijs, geldig_tot: new Date(nu.getTime() + ADVIES.voorstelUren * 3600e3).toISOString(), status: 'voorstel', alles: false, bedrag: null, reden: null };
    if (KOOP.includes(x.actie)) {
      if (!(x.bedrag > 0)) continue;
      const r = koopRuimte({ gevraagd: x.bedrag, g, gekocht, munt: bitvavoWaarde(bezit, x.asset), vrijEur: bezit.bitvavo?.eur || 0 });
      Object.assign(rij, { kant: 'koop', bedrag: r.bedrag, reden: r.reden ? `Verlaagd van ${eur(x.bedrag)}: ${r.reden}.` : null });
      if (r.bedrag < 5) Object.assign(rij, { status: 'geblokkeerd', reden: `Geen order mogelijk: ${r.reden || 'bedrag te klein'}.` });
    } else {
      if (!pos?.waarde) continue;   // niets om te verkopen op Bitvavo
      const alles = x.actie === 'VERKOPEN' || !(x.bedrag > 0) || x.bedrag >= pos.waarde * 0.95;
      Object.assign(rij, { kant: 'verkoop', alles, bedrag: alles ? Math.round(pos.waarde * 100) / 100 : Math.floor(x.bedrag * 100) / 100 });
    }
    // een nieuwer voorstel voor dezelfde munt vervangt het oude
    for (const o of open.filter(o => o.asset === x.asset)) await db.updateOpdracht(o.id, { status: 'vervangen', reden: 'Er is een nieuwer advies voor deze munt.' });
    uit.push(rij);
  }
  if (uit.length) await db.insertOpdracht(uit);
  return uit;
}

// ---------- 2. Goedgekeurde orders uitvoeren (elke check) ----------
export async function voerUit({ db, push, bezit, profiel, nu = new Date(), saldo = bitvavoSaldo, marktInfo = bitvavoMarkt, plaats = plaatsOrder, prijzen = fetchBitvavo } = {}) {
  if (!db.opdrachtenMetStatus) return [];
  const open = await db.opdrachtenMetStatus(OPEN).catch(() => []);
  if (!open.length) return [];
  const uit = [];
  const zet = async (o, patch, melding) => {
    await db.updateOpdracht(o.id, patch); Object.assign(o, patch); uit.push(o);
    if (melding) await push?.({ ...melding, url: './#advies', prio: 4, db });
  };
  const wat = o => o.kant === 'koop' ? `${eur(o.bedrag)} ${o.asset} kopen` : o.alles ? `al je ${o.asset} verkopen` : `${eur(o.bedrag)} ${o.asset} verkopen`;

  // Noodstop: Uitvoeren uitgezet in je profiel → alles wat nog openstaat vervalt
  if (profiel?.uitvoeren !== true) {
    for (const o of open) await zet(o, { status: o.status === 'akkoord' ? 'geblokkeerd' : 'verlopen', reden: 'Uitvoeren staat uit in je profiel.' }, o.status === 'akkoord' ? { titel: `Niet uitgevoerd: ${o.asset}`, tekst: `${wat(o)}: Uitvoeren staat uit in je profiel.` } : null);
    return uit;
  }
  if (!magUitvoeren(profiel, bezit)) return uit;   // Bitvavo even niet bereikbaar: volgende check opnieuw
  for (const o of open.filter(o => o.status === 'voorstel' && new Date(o.geldig_tot) < nu)) await zet(o, { status: 'verlopen', reden: 'Je hebt niet op tijd op Uitvoeren gedrukt. Vraag opnieuw advies als je het nog wilt.' });

  const akkoord = open.filter(o => o.status === 'akkoord').sort((a, b) => a.id - b.id);
  if (!akkoord.length) return uit;
  let s, koersen;
  try { s = Object.fromEntries((await saldo()).map(x => [x.sym, { ...x }])); koersen = await prijzen(); }
  catch (e) { log('⚠ uitvoeren: Bitvavo niet bereikbaar:', e.message); return uit; }   // volgende check opnieuw (akkoord blijft staan)
  const g = grenzen(profiel, bezit);
  let gekocht = await gekochtDezeWeek(db, nu);

  for (const o of akkoord) {
    const blok = (reden, titel = `Niet uitgevoerd: ${o.asset}`) => zet(o, { status: 'geblokkeerd', reden }, { titel, tekst: `${wat(o)}: ${reden}` });
    if (nu - new Date(o.akkoord_at || o.geldig_tot) > ADVIES.akkoordMinuten * 60e3) { await blok('Te laat: de check draaide niet op tijd. Vraag opnieuw advies als je het nog wilt.'); continue; }
    const prijsNu = koersen?.[o.asset]?.prijs;
    if (!(prijsNu > 0)) { await blok(`Geen actuele koers van ${o.asset} op Bitvavo.`); continue; }
    const beweging = prijsNu / o.prijs - 1;
    if (o.kant === 'koop' ? beweging > ADVIES.koersMarge : beweging < -ADVIES.koersMarge) {
      await blok(`De koers ${o.kant === 'koop' ? 'steeg' : 'zakte'} ${Math.abs(beweging * 100).toFixed(1).replace('.', ',')}% sinds het voorstel (${eur(o.prijs)} → ${eur(prijsNu)}). Vraag opnieuw advies.`, `Koers te ver bewogen: ${o.asset}`);
      continue;
    }
    let info;
    try { info = await marktInfo(o.markt); } catch (e) { await blok(e.message); continue; }
    if (info.status !== 'trading') { await blok(`Bitvavo handelt nu niet in ${o.asset} (${info.status}).`); continue; }

    const order = { markt: o.markt, kant: o.kant, info, clientOrderId: crypto.randomUUID(), operatorId: ADVIES.operatorId };
    if (o.kant === 'koop') {
      const munt = (s[o.asset]?.aantal || 0) * prijsNu;
      const r = koopRuimte({ gevraagd: Number(o.bedrag), g, gekocht, munt, vrijEur: s.EUR?.vrij ?? s.EUR?.aantal ?? 0 });
      if (r.bedrag < info.minEur) { await blok(`Kan niet: ${r.reden || 'bedrag te klein'} (minimum ${eur(info.minEur)}).`); continue; }
      order.eur = r.bedrag;
    } else {
      const vrij = s[o.asset]?.vrij ?? 0;
      if (!(vrij > 0)) { await blok(`Je hebt geen vrije ${o.asset} op Bitvavo.`); continue; }
      if (o.alles || Number(o.bedrag) >= vrij * prijsNu * 0.95) order.aantal = vrij;
      else order.eur = Number(o.bedrag);
      if ((order.eur ?? order.aantal * prijsNu) < info.minEur) { await blok(`Te klein voor een order (minimum ${eur(info.minEur)}).`); continue; }
    }

    // Eerst vastleggen dat we bezig zijn (met het order-nummer), dan pas plaatsen: nooit twee keer dezelfde order.
    await db.updateOpdracht(o.id, { status: 'bezig', client_order_id: order.clientOrderId });
    try {
      const r = await plaats(order);
      const tekst = o.kant === 'koop'
        ? `${stuks(r.aantal)} ${o.asset} gekocht voor ${eur(r.eur)}${r.gemPrijs ? ` (${eur(r.gemPrijs)} per stuk)` : ''}.`
        : `${stuks(r.aantal)} ${o.asset} verkocht voor ${eur(r.eur)}${r.gemPrijs ? ` (${eur(r.gemPrijs)} per stuk)` : ''}.`;
      await zet(o, { status: 'uitgevoerd', resultaat: r, uitgevoerd_at: nu.toISOString(), reden: null }, { titel: `${o.kant === 'koop' ? 'Gekocht' : 'Verkocht'}: ${o.asset}`, tekst });
      log(`ORDER ${o.markt} ${o.kant}: ${tekst}`);
      if (o.kant === 'koop') { gekocht += r.eur || order.eur; if (s.EUR) s.EUR.vrij = (s.EUR.vrij ?? s.EUR.aantal) - (r.eur || order.eur); }
      else if (s[o.asset]) s[o.asset].vrij -= r.aantal || 0;
      if (bezit.aankoop) bezit.aankoop.t = null;   // aankoopprijzen bij de volgende check opnieuw uitrekenen
    } catch (e) {
      if (e.geenAntwoord) await zet(o, { status: 'onzeker', reden: `Geen antwoord van Bitvavo. Kijk in de Bitvavo-app of de order is uitgevoerd (${e.message}).` }, { titel: `Controleer Bitvavo: ${o.asset}`, tekst: `Onbekend of "${wat(o)}" is gelukt. Kijk in de Bitvavo-app.` });
      else await zet(o, { status: 'mislukt', reden: e.message }, { titel: `Order mislukt: ${o.asset}`, tekst: `${wat(o)}: ${e.message}` });
      log('⚠ order mislukt:', e.message);
    }
  }
  return uit;
}
