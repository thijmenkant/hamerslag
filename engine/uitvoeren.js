// Uitvoeren: een voorstel omzetten in een order op Bitvavo, maar ALLEEN na jouw akkoord in de app.
//
//   1. Een voorstel komt van een advies (jouw vraag of een seintje), van het parlement (actief deel)
//      of van de spaarpot (instapplan en 1× per maand bijstellen). Het bedrag staat al binnen je grenzen.
//   2. Jij drukt in de app op Uitvoeren (status 'akkoord') of Afwijzen. De app kan verder niets veranderen.
//   3. Bij de volgende check (elke ± 5 minuten) controleert de motor alles opnieuw en plaatst de order:
//      Uitvoeren nog aan? Niet te laat? Koers niet meer dan 3% in je nadeel? Binnen de grenzen per munt,
//      het actieve deel, de euro-buffer, de noodrem, max per order en per week? Zo niet: geen order, wel een melding.
//   4. Na een aankoop van een kans zet de motor de verkoopgrens als echte stop-loss-order op Bitvavo.
//      Die hoort bij jouw akkoord op de aankoop; daarna schuift hij alleen omhoog (verkoopgrens.js).
//
// Hamerslag doet nooit iets zonder jouw tik, handelt alleen crypto tegen euro, en kan nooit iets opnemen.

import crypto from 'node:crypto';
import { ADVIES, ECHT } from './config.js';
import { isKern, maxVoorMunt, zetSpaarpot } from './plan.js';
import { fetchBitvavo } from './sources.js';
import { besluitVanOpdracht, bewaarBesluit } from './besluiten.js';
import { bitvavoSaldo, bitvavoMarkt, plaatsOrder, plaatsStopLoss, orderStatus, annuleerOrder } from './bitvavo.js';

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const eur = v => `€${Number(v || 0).toLocaleString('nl-NL', { minimumFractionDigits: v < 100 ? 2 : 0, maximumFractionDigits: v < 100 ? 2 : 0 })}`;
const stuks = v => Number(v).toLocaleString('nl-NL', { maximumSignificantDigits: 6 });
const pctTekst = v => `${Math.round(v * 100)}%`;
const getal = v => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) && n >= 0 ? n : null; };
const KOOP = ['KOPEN', 'BIJKOPEN'], VERKOOP = ['VERKOPEN', 'DEELS VERKOPEN'];
export const OPEN = ['voorstel', 'akkoord'];
export { isKern };

export function grenzen(profiel = {}) {
  return { perOrder: getal(profiel.maxPerOrder) ?? ADVIES.maxPerOrder, perWeek: getal(profiel.maxPerWeek) ?? ADVIES.maxPerWeek };
}
export const magUitvoeren = (profiel, bezit) => profiel?.uitvoeren === true && bezit?.bitvavo?.aan && bezit.bitvavo.ok !== false;

// Je Bitvavo-stand als getallen: totaal (basis voor alle percentages), per munt, het actieve deel en vrij geld
export function standUitBezit(bezit = {}, profiel = {}) {
  const pos = (bezit.posities || []).filter(p => p.waar === 'Bitvavo');
  const munt = Object.fromEntries(pos.map(p => [p.sym, p.waarde || 0]));
  const vrijEur = bezit.bitvavo?.eur || 0;
  const totaal = vrijEur + pos.reduce((a, p) => a + (p.waarde || 0), 0);
  zetSpaarpot(bezit.spaarpot?.munten, totaal > 0 ? totaal : Number(profiel.inzet) || null);   // de gekozen spaarpot-munten (zonder keuze: Bitcoin)
  return { basis: totaal > 0 ? totaal : Number(profiel.inzet) || 0, munt, actief: pos.filter(p => !isKern(p.sym)).reduce((a, p) => a + (p.waarde || 0), 0), vrijEur, noodrem: !!bezit.noodrem?.aan };
}
function standUitSaldo(s, koersen, noodrem) {
  const munt = {};
  for (const [sym, x] of Object.entries(s)) if (sym !== 'EUR') munt[sym] = (x.aantal || 0) * (koersen?.[sym]?.prijs || 0);
  const vrijEur = s.EUR?.vrij ?? s.EUR?.aantal ?? 0;
  const totaal = (s.EUR?.aantal ?? vrijEur) + Object.values(munt).reduce((a, b) => a + b, 0);
  return { basis: totaal, munt, actief: Object.entries(munt).filter(([k]) => !isKern(k)).reduce((a, [, v]) => a + v, 0), vrijEur, noodrem };
}

export async function gekochtDezeWeek(db, nu) {
  const rows = await db.opdrachtenSinds(new Date(nu - 7 * 864e5).toISOString()).catch(() => []);
  return rows.filter(o => o.kant === 'koop' && o.soort !== 'kern' && ['uitgevoerd', 'bezig', 'onzeker'].includes(o.status)).reduce((a, o) => a + (Number(o.resultaat?.eur) || Number(o.bedrag) || 0), 0);
}

// Hoeveel mag er (nog) gekocht worden, en waarom is het minder dan gevraagd?
// De spaarpot (volgens plan) telt niet mee voor max per order en per week; de rest geldt altijd.
// ultiem: een ultieme kans mag de euro-buffer tot de helft gebruiken (10% → 5%).
export function koopRuimte({ gevraagd, sym, soort, g, gekocht, stand, ultiem = false }) {
  if (stand.noodrem) return { bedrag: 0, reden: `de noodrem staat aan (${pctTekst(-ECHT.noodrem)} verlies): er wordt niets gekocht` };
  const opties = [];
  if (soort !== 'kern') opties.push([g.perOrder, `max ${eur(g.perOrder)} per order`], [g.perWeek - gekocht, `max ${eur(g.perWeek)} per week (al ${eur(gekocht)} gekocht)`]);
  opties.push([maxVoorMunt(sym) * stand.basis - (stand.munt[sym] || 0), `max ${pctTekst(maxVoorMunt(sym))} in ${sym} (${eur(maxVoorMunt(sym) * stand.basis)})`]);
  if (!isKern(sym)) opties.push([ECHT.actiefDeel * stand.basis - stand.actief, `het actieve deel is hoogstens ${pctTekst(ECHT.actiefDeel)} (${eur(ECHT.actiefDeel * stand.basis)})`]);
  const buffer = ultiem ? ECHT.ultiem.buffer : ECHT.buffer;
  opties.push([(stand.vrijEur - buffer * stand.basis) * 0.995, `${pctTekst(buffer)} blijft als euro-buffer staan (je hebt ${eur(stand.vrijEur)} vrij)`]);
  let bedrag = gevraagd, reden = null;
  for (const [max, r] of opties) if (max < bedrag) { bedrag = max; reden = r; }
  return { bedrag: Math.max(0, Math.floor(bedrag * 100) / 100), reden };
}

// Een voorstel vastleggen. Een nieuwer voorstel voor dezelfde munt vervangt een ouder, nog open voorstel.
export async function maakOpdracht(db, rij, nu = new Date()) {
  const open = await db.opdrachtenMetStatus(['voorstel']).catch(() => []);
  for (const o of open.filter(o => o.asset === rij.asset)) await db.updateOpdracht(o.id, { status: 'vervangen', reden: 'Er is een nieuwer voorstel voor deze munt.' });
  const [r] = await db.insertOpdracht([{ status: 'voorstel', alles: false, reden: null, markt: `${rij.asset}-EUR`, geldig_tot: new Date(nu.getTime() + ADVIES.voorstelUren * 3600e3).toISOString(), ...rij }]);
  // Het waarom (hoofdstuk 6): voorstellen uit een zitting krijgen hun besluit in de zitting zelf
  if (!(r || rij).round_id) await bewaarBesluit(db, besluitVanOpdracht(r || rij, nu));
  return r || rij;
}

// ---------- 1. Voorstellen maken na een advies ----------
export async function maakVoorstellen({ db, advies, antwoord, bezit, profiel, nu = new Date() }) {
  if (!magUitvoeren(profiel, bezit) || !db.insertOpdracht) return [];
  const g = grenzen(profiel), gekocht = await gekochtDezeWeek(db, nu), stand = standUitBezit(bezit, profiel);
  const uit = [];
  for (const [i, x] of (antwoord.acties || []).entries()) {
    if (x.waar !== 'Bitvavo' || ![...KOOP, ...VERKOOP].includes(x.actie) || !x.asset) continue;
    const pos = (bezit.posities || []).find(p => p.sym === x.asset && p.waar === 'Bitvavo');
    const prijs = pos?.prijs || x.prijsBijAdvies;
    if (!(prijs > 0)) continue;
    const rij = { soort: 'advies', bron: advies.soort === 'seintje' ? 'Seintje' : 'Jouw vraag', advies_id: advies.id, actie_nr: i, asset: x.asset, prijs };
    if (KOOP.includes(x.actie)) {
      if (!(x.bedrag > 0)) continue;
      const r = koopRuimte({ gevraagd: x.bedrag, sym: x.asset, soort: 'advies', g, gekocht, stand });
      Object.assign(rij, { kant: 'koop', bedrag: r.bedrag, reden: r.reden ? `Verlaagd van ${eur(x.bedrag)}: ${r.reden}.` : null, stop: x.stopLoss && x.stopLoss < prijs ? x.stopLoss : null, doel: x.doel || null });
      if (r.bedrag < 5) Object.assign(rij, { status: 'geblokkeerd', bedrag: x.bedrag, reden: `Geen order mogelijk: ${r.reden || 'bedrag te klein'}.` });
    } else {
      if (!pos?.waarde) continue;   // niets om te verkopen op Bitvavo
      const alles = x.actie === 'VERKOPEN' || !(x.bedrag > 0) || x.bedrag >= pos.waarde * 0.95;
      Object.assign(rij, { kant: 'verkoop', alles, bedrag: alles ? Math.round(pos.waarde * 100) / 100 : Math.floor(x.bedrag * 100) / 100 });
    }
    uit.push(await maakOpdracht(db, rij, nu));
  }
  return uit;
}

// ---------- 2. Goedgekeurde orders uitvoeren (elke check) ----------
export async function voerUit({ db, push, bezit, profiel, nu = new Date(), saldo = bitvavoSaldo, marktInfo = bitvavoMarkt, plaats = plaatsOrder, prijzen = fetchBitvavo, stopOrder = plaatsStopLoss, annuleer = annuleerOrder } = {}) {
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
  for (const o of open.filter(o => o.status === 'voorstel' && new Date(o.geldig_tot) < nu)) await zet(o, { status: 'verlopen', reden: 'Niet op tijd op Uitvoeren gedrukt.' });

  const eerst = o => o.kant === 'verkoop' ? 0 : 1;   // eerst verkopen: dat maakt geld vrij
  const akkoord = open.filter(o => o.status === 'akkoord').sort((a, b) => eerst(a) - eerst(b) || a.id - b.id);
  if (!akkoord.length) return uit;
  let s, koersen;
  const haalSaldo = async () => { s = Object.fromEntries((await saldo()).map(x => [x.sym, { ...x }])); };
  try { await haalSaldo(); koersen = await prijzen(); }
  catch (e) { log('⚠ uitvoeren: Bitvavo niet bereikbaar:', e.message); return uit; }   // volgende check opnieuw (akkoord blijft staan)
  const g = grenzen(profiel);
  let gekocht = await gekochtDezeWeek(db, nu);

  for (const o of akkoord) {
    const blok = (reden, titel = `Niet uitgevoerd: ${o.asset}`) => zet(o, { status: 'geblokkeerd', reden }, { titel, tekst: `${wat(o)}: ${reden}` });
    if (nu - new Date(o.akkoord_at || o.geldig_tot) > ADVIES.akkoordMinuten * 60e3) { await blok('Te laat: de check draaide niet op tijd. Wacht op een nieuw voorstel of vraag opnieuw advies.'); continue; }
    const prijsNu = koersen?.[o.asset]?.prijs;
    if (!(prijsNu > 0)) { await blok(`Geen actuele koers van ${o.asset} op Bitvavo.`); continue; }
    const beweging = prijsNu / o.prijs - 1;
    if (o.kant === 'koop' ? beweging > ADVIES.koersMarge : beweging < -ADVIES.koersMarge) {
      await blok(`De koers ${o.kant === 'koop' ? 'steeg' : 'zakte'} ${Math.abs(beweging * 100).toFixed(1).replace('.', ',')}% sinds het voorstel (${eur(o.prijs)} → ${eur(prijsNu)}).`, `Koers te ver bewogen: ${o.asset}`);
      continue;
    }
    let info;
    try { info = await marktInfo(o.markt); } catch (e) { await blok(e.message); continue; }
    if (info.status !== 'trading') { await blok(`Bitvavo handelt nu niet in ${o.asset} (${info.status}).`); continue; }

    const order = { markt: o.markt, kant: o.kant, info, clientOrderId: crypto.randomUUID(), operatorId: ADVIES.operatorId };
    let oudeStops = [];
    if (o.kant === 'koop') {
      const r = koopRuimte({ gevraagd: Number(o.bedrag), sym: o.asset, soort: o.soort, g, gekocht, stand: standUitSaldo(s, koersen, !!bezit.noodrem?.aan) });
      if (r.bedrag < Math.max(info.minEur, o.soort === 'advies' ? 5 : ECHT.minTrade * 0.5)) { await blok(`Kan niet: ${r.reden || 'bedrag te klein'}.`); continue; }
      order.eur = r.bedrag;
    } else {
      // Staat er een stop-loss van ons op deze munt, dan zitten die munten 'vast' in die order: eerst annuleren.
      oudeStops = await openStops(db, o.asset);
      for (const st of oudeStops) {
        try { await annuleer({ markt: o.markt, orderId: st.resultaat.stopOrder.orderId, operatorId: ADVIES.operatorId }); await db.updateOpdracht(st.id, { resultaat: { ...st.resultaat, stopOrder: { ...st.resultaat.stopOrder, status: 'geannuleerd' } } }); }
        catch (e) { log('⚠ stop annuleren mislukt:', e.message); }
      }
      if (oudeStops.length) { try { await haalSaldo(); } catch { /* dan met het oude saldo */ } }
      const vrij = s[o.asset]?.vrij ?? 0;
      if (!(vrij > 0)) { await blok(`Je hebt geen vrije ${o.asset} op Bitvavo.`); continue; }
      if (o.alles || Number(o.bedrag) >= vrij * prijsNu * 0.95) order.aantal = vrij;
      else order.eur = Number(o.bedrag);
      if ((order.eur ?? order.aantal * prijsNu) < info.minEur) { await blok(`Te klein voor een order (minimum ${eur(info.minEur)}).`); continue; }
    }

    // Eerst vastleggen dat we bezig zijn (met het order-nummer), dan pas plaatsen: nooit twee keer dezelfde order.
    await db.updateOpdracht(o.id, { status: 'bezig', client_order_id: order.clientOrderId });
    let r;
    try { r = await plaats(order); }
    catch (e) {
      if (e.geenAntwoord) await zet(o, { status: 'onzeker', reden: `Geen antwoord van Bitvavo. Kijk in de Bitvavo-app of de order is uitgevoerd (${e.message}).` }, { titel: `Controleer Bitvavo: ${o.asset}`, tekst: `Onbekend of "${wat(o)}" is gelukt. Kijk in de Bitvavo-app.` });
      else await zet(o, { status: 'mislukt', reden: e.message }, { titel: `Order mislukt: ${o.asset}`, tekst: `${wat(o)}: ${e.message}` });
      log('⚠ order mislukt:', e.message);
      continue;
    }
    const resultaat = { ...r };
    // Stop-loss als echte order (alleen bij een aankoop met een stop)
    if (o.kant === 'koop' && o.stop > 0 && o.stop < prijsNu && r.aantal > 0) {
      const aantal = r.aantal - (String(r.kostenMunt || '').toUpperCase() === o.asset ? r.kosten : 0);
      try {
        resultaat.stopOrder = { ...(await stopOrder({ markt: o.markt, aantal, stop: Number(o.stop), info, clientOrderId: crypto.randomUUID(), operatorId: ADVIES.operatorId })), status: 'open' };
        // De verkoopgrens schuift mee: onthoud de afstand (10% of 15%) en de hoogste koers sinds de aankoop
        resultaat.afstand = Math.round((1 - Number(o.stop) / Number(o.prijs)) * 1e4) / 1e4;
        resultaat.hoogste = Math.max(prijsNu, r.gemPrijs || 0);
      }
      catch (e) { resultaat.stopFout = e.message; log('⚠ stop-loss zetten mislukt:', e.message); }
    }
    // Deels verkocht? Zet de stop terug op wat er over is.
    if (o.kant === 'verkoop' && !order.aantal && oudeStops.length) {
      try {
        await haalSaldo();
        const rest = s[o.asset]?.vrij || 0, stopPrijs = Math.max(...oudeStops.map(x => Number(x.resultaat.stopOrder.stop) || 0));
        if (rest > 0 && stopPrijs > 0 && stopPrijs < prijsNu) resultaat.stopOrder = { ...(await stopOrder({ markt: o.markt, aantal: rest, stop: stopPrijs, info, clientOrderId: crypto.randomUUID(), operatorId: ADVIES.operatorId })), status: 'open' };
      } catch (e) { resultaat.stopFout = e.message; }
    }
    const per = r.gemPrijs ? ` (${eur(r.gemPrijs)} per stuk)` : '';
    const tekst = `${stuks(r.aantal)} ${o.asset} ${o.kant === 'koop' ? 'gekocht' : 'verkocht'} voor ${eur(r.eur)}${per}.${resultaat.stopOrder ? ` Verkoopgrens staat op ${eur(resultaat.stopOrder.stop)}: hij verkoopt vanzelf als ${o.asset} ${Math.round((resultaat.afstand || 0) * 100)}% onder zijn hoogste koers zakt. Stijgt hij, dan schuift de grens mee.` : ''}${resultaat.stopFout ? ` Let op: de verkoopgrens kon niet gezet worden (${resultaat.stopFout}). Zet zelf een stop-loss in de Bitvavo-app.` : ''}`;
    await zet(o, { status: 'uitgevoerd', resultaat, uitgevoerd_at: nu.toISOString(), reden: null }, { titel: `${o.kant === 'koop' ? 'Gekocht' : 'Verkocht'}: ${o.asset}`, tekst });
    log(`ORDER ${o.markt} ${o.kant}: ${tekst}`);
    if (o.kant === 'koop') {
      if (o.soort !== 'kern') gekocht += r.eur || order.eur;
      if (s.EUR) { s.EUR.vrij = (s.EUR.vrij ?? s.EUR.aantal) - (r.eur || order.eur); s.EUR.aantal = (s.EUR.aantal ?? 0) - (r.eur || order.eur); }
      (s[o.asset] ||= { aantal: 0, vrij: 0 }).aantal += r.aantal || 0;
    } else if (s[o.asset]) { s[o.asset].vrij -= r.aantal || 0; s[o.asset].aantal -= r.aantal || 0; }
    if (bezit.aankoop) bezit.aankoop.t = null;   // aankoopprijzen bij de volgende check opnieuw uitrekenen
  }
  return uit;
}

async function openStops(db, asset) {
  const rows = await db.opdrachtenMetStatus(['uitgevoerd']).catch(() => []);
  return rows.filter(o => o.asset === asset && o.resultaat?.stopOrder?.status === 'open' && o.resultaat.stopOrder.orderId);
}

// ---------- 3. Na de order: is een stop-loss afgegaan? En hoe pakte een aankoop uit na 7 en 30 dagen? ----------
export async function naControle({ db, push, nu = new Date(), prijsVan = () => null, status = orderStatus } = {}) {
  if (!db.opdrachtenMetStatus) return [];
  const rows = await db.opdrachtenMetStatus(['uitgevoerd']).catch(() => []);
  const uit = [];
  for (const o of rows) {
    const res = o.resultaat || {};
    let veranderd = false;
    if (res.stopOrder?.status === 'open' && res.stopOrder.orderId) {
      try {
        const st = await status({ markt: o.markt, orderId: res.stopOrder.orderId });
        if (st.status === 'filled') {
          res.stopOrder = { ...res.stopOrder, status: 'uitgevoerd', eur: st.eur, gemPrijs: st.gemPrijs, t: nu.toISOString() }; veranderd = true;
          const winst = res.eur ? st.eur - res.eur : null;
          await push?.({ titel: `Verkoopgrens geraakt: ${o.asset} verkocht`, tekst: `${stuks(st.aantal)} ${o.asset} vanzelf verkocht voor ${eur(st.eur)}${winst != null ? ` (${winst >= 0 ? '+' : '−'}${eur(Math.abs(winst))} t.o.v. de aankoop)` : ''}. ${winst != null && winst >= 0 ? 'De grens was meegeschoven, dus de winst is binnen.' : 'Zo bleef het verlies beperkt.'}`, url: './#advies', prio: 4, db });
          uit.push({ id: o.id, stop: 'uitgevoerd' });
        } else if (['canceled', 'expired'].includes(st.status)) { res.stopOrder = { ...res.stopOrder, status: 'geannuleerd' }; veranderd = true; }
      } catch (e) { log('⚠ stop-status opvragen mislukt:', e.message); }
    }
    // Hoe pakte de aankoop uit? (voor het weekoverzicht en om te leren welke voorstellen goed zijn)
    if (o.kant === 'koop' && res.gemPrijs && o.uitgevoerd_at) {
      const dagen = (nu - new Date(o.uitgevoerd_at)) / 864e5, p = prijsVan(o.asset);
      for (const n of [7, 30]) if (dagen >= n && res[`na${n}`] == null && p) { res[`na${n}`] = Math.round((p / res.gemPrijs - 1) * 1e4) / 1e4; veranderd = true; }
    }
    if (veranderd) await db.updateOpdracht(o.id, { resultaat: res });
  }
  return uit;
}
