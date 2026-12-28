// Mijn advies: persoonlijk beleggingsadvies voor ECHT geld (Bitvavo en je broker).
// Hamerslag doet niets met echt geld zonder jouw tik: staat 'Uitvoeren' aan in je profiel, dan krijg je bij
// een koop- of verkoopadvies voor crypto een knop, en pas na jouw akkoord plaatst de motor de order (uitvoeren.js).
//
// Elke 5 minuten (in de nieuwscheck, kost geen AI tenzij er iets te beantwoorden is):
//   0. orders die jij goedkeurde uitvoeren (na alle controles)
//   1. je echte bezit bijwerken (Bitvavo + wat je zelf invulde voor je broker)
//   2. vragen uit de app beantwoorden (Sonnet, denkt wat langer na want het gaat om echt geld)
//   3. seintjes: stop-loss of doel uit een advies geraakt, iets wat je hebt zakt hard,
//      of het parlement doet een trade met een grote meerderheid → melding (en zo nodig een advies)

import { boekVers, grenzen as kostenGrenzen, maandCode, meter as kostenMeter } from './kosten.js';
import { ADVIES, CONFIG, ECHT, beursOpen, vindAsset } from './config.js';
import { assetsUitVraag } from './vraag.js';
import { fetchBitvavo } from './sources.js';
import { heeftBitvavo, bitvavoSaldo, bitvavoGeschiedenis, kostprijzen, nettoInleg } from './bitvavo.js';
import { meld } from './bronstatus.js';
import { maakVoorstellen, voerUit, grenzen, naControle, magUitvoeren } from './uitvoeren.js';
import { echtBijhouden, leesEigen, eigenVoorstel } from './echtgeld.js';
import { kiesSpaarpot, instapCheck, maandCheck } from './spaarpot.js';
import { schuifGrenzen, ernstigNieuws } from './verkoopgrens.js';

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r2 = v => Math.round(v * 100) / 100;
const pct = v => v == null || !Number.isFinite(v) ? '?' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1).replace('.', ',')}%`;
const eur = v => `€${Number(v || 0).toLocaleString('nl-NL', { maximumFractionDigits: v >= 100 ? 0 : 2 })}`;
const dagVan = nu => new Date(nu.getTime() + 3600e3).toISOString().slice(0, 10);   // ruwweg NL-datum
export const ACTIES = ['KOPEN', 'BIJKOPEN', 'VERKOPEN', 'DEELS VERKOPEN', 'HOUDEN', 'WACHTEN', 'NIET DOEN'];

// ---------- 1. Mijn bezit ----------
export async function verversBezit({ db, nu = new Date(), prijzenBitvavo = fetchBitvavo, saldo = bitvavoSaldo, geschiedenis = bitvavoGeschiedenis, metBitvavo = heeftBitvavo() } = {}) {
  const profiel = (await db.laadProfiel()) || {};
  const oud = (await db.laadMijnBezit()) || {};
  const markt = Object.fromEntries((await db.loadMarket()).map(m => [m.symbol, m]));
  let bv = {};
  try { bv = await prijzenBitvavo(); } catch { /* dan de prijzen uit de markttabel */ }
  const prijsVan = sym => bv[sym]?.prijs ?? (markt[sym] ? Number(markt[sym].price) : null);
  const chgVan = sym => bv[sym]?.chg24h ?? (markt[sym]?.chg24h != null ? Number(markt[sym].chg24h) : null);

  const bitvavo = { aan: metBitvavo, posities: [], eur: 0, t: nu.toISOString() };
  if (metBitvavo) {
    try {
      const s = await saldo();
      // aankoopprijzen hoogstens elke 6 uur opnieuw (de geschiedenis verandert alleen als jij iets doet)
      let aankoop = oud.aankoop;
      if (!aankoop?.t || nu - new Date(aankoop.t) > 6 * 3600e3 || s.some(x => x.sym !== 'EUR' && !aankoop.per?.[x.sym])) {
        try { const items = await geschiedenis(); aankoop = { t: nu.toISOString(), per: kostprijzen(items), inleg: nettoInleg(items) ?? aankoop?.inleg ?? null }; }
        catch (e) { log('⚠ Bitvavo-geschiedenis:', e.message); aankoop = { t: nu.toISOString(), per: aankoop?.per || {}, inleg: aankoop?.inleg ?? null, fout: e.message }; }
      }
      for (const x of s) {
        if (x.sym === 'EUR') { bitvavo.eur = r2(x.aantal); continue; }
        const prijs = prijsVan(x.sym), gem = aankoop?.per?.[x.sym]?.gemPrijs ?? null;
        bitvavo.posities.push({ sym: x.sym, naam: vindAsset(x.sym)?.naam || markt[x.sym]?.name || x.sym, aantal: x.aantal, prijs, waarde: prijs ? r2(x.aantal * prijs) : null, gemPrijs: gem, winst: prijs && gem ? prijs / gem - 1 : null, chg24h: chgVan(x.sym), waar: 'Bitvavo' });
      }
      bitvavo.ok = true;
      oud.aankoop = aankoop;
      meld('bitvavo_mijn', true, { aantal: `${bitvavo.posities.length} munten` });
    } catch (e) {
      bitvavo.ok = false; bitvavo.fout = e.message;
      if (oud.bitvavo?.posities) { bitvavo.posities = oud.bitvavo.posities; bitvavo.eur = oud.bitvavo.eur; bitvavo.t = oud.bitvavo.t; }   // laatst bekende stand laten staan
      meld('bitvavo_mijn', false, { melding: e.message });
    }
  }
  const handmatig = (Array.isArray(profiel.handmatig) ? profiel.handmatig : []).filter(h => h?.asset && Number(h.aantal) > 0).map(h => {
    const sym = String(h.asset).toUpperCase(), prijs = prijsVan(sym), gem = Number(h.aankoopprijs) || null;
    return { sym, naam: vindAsset(sym)?.naam || markt[sym]?.name || sym, aantal: Number(h.aantal), prijs, waarde: prijs ? r2(Number(h.aantal) * prijs) : null, gemPrijs: gem, winst: prijs && gem ? prijs / gem - 1 : null, chg24h: chgVan(sym), waar: h.waar || 'broker' };
  });
  const posities = [...bitvavo.posities, ...handmatig].sort((a, b) => (b.waarde || 0) - (a.waarde || 0));
  const belegd = posities.reduce((a, p) => a + (p.waarde || 0), 0);
  // koersen van Bitcoin (de maatstaf) en de spaarpot-munten
  const prijzen = Object.fromEntries([...new Set(['BTC', 'ETH', ...Object.keys(oud.spaarpot?.munten || {})])].map(s => [s, prijsVan(s)]));
  const data = { ...oud, t: nu.toISOString(), bitvavo, handmatig, posities, belegd: r2(belegd), totaal: r2(belegd + (bitvavo.eur || 0)), prijzen };
  await db.zetMijnBezit(data);
  return { data, profiel, markt, bv };
}

// ---------- 2. Advies ----------
const PROFIEL_TEKST = { voorzichtig: 'voorzichtig: liever weinig schommeling, verlies doet pijn', gemiddeld: 'gemiddeld: wat schommeling is prima voor een beter rendement', avontuurlijk: 'avontuurlijk: kan grote schommelingen aan' };

export async function adviesContext({ db, vraag, bezit, profiel, nu = new Date() }) {
  const markt = Object.fromEntries((await db.loadMarket()).map(m => [m.symbol, m]));
  const genoemd = assetsUitVraag(vraag);
  const relevant = [...new Set([...genoemd, ...(bezit.posities || []).map(p => p.sym), 'BTC', 'ETH', 'SPY', 'QQQ', 'GLD'])].slice(0, 16);
  const [staat, traders, rondes, koppen, dag, open, nagekeken, snap, eerder] = await Promise.all([
    db.loadState().catch(() => null), db.loadTraders().catch(() => []), db.recentRounds(10).catch(() => []),
    db.recenteKoppen(new Date(nu - 24 * 3600e3).toISOString()).catch(() => []), db.laatsteDagvoorspelling().catch(() => null),
    db.openVoorspellingen().catch(() => []), db.alleNagekeken().catch(() => []), db.laatsteSnapshot().catch(() => null), db.recenteAdviezen(5).catch(() => []),
  ]);
  const goed = traders.reduce((a, t) => a + (t.goed || 0), 0), fout = traders.reduce((a, t) => a + (t.fout || 0), 0);
  const vsGoed = nagekeken.filter(v => v.uitkomst === 'goed').length;
  const start = Number(staat?.start_value || CONFIG.startKapitaal || 1000);
  const regels = [];
  regels.push(`NU: ${nu.toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam' })} (Nederlandse tijd). Amerikaanse beurs ${beursOpen(nu) ? 'open' : 'dicht'}; crypto handelt altijd.`);
  regels.push(`\nPROFIEL VAN DE BELEGGER:\n- Wil in totaal hoogstens ${profiel.inzet ? eur(profiel.inzet) : '(niet ingevuld)'} beleggen${profiel.maandelijks ? `, en legt elke maand ${eur(profiel.maandelijks)} in` : ''}.\n- Risico: ${PROFIEL_TEKST[profiel.risico] || 'gemiddeld (niet ingevuld)'}.\n- Termijn: ${profiel.horizon || 'niet ingevuld'}.\n- Beleggingservaring: beginner; leg alles in gewone taal uit.${profiel.notitie ? `\n- Zelf erbij gezet: ${String(profiel.notitie).slice(0, 300)}` : ''}`);
  const pos = bezit.posities || [];
  regels.push(`\nECHT BEZIT (${eur(bezit.totaal)} totaal, waarvan ${eur(bezit.bitvavo?.eur || 0)} vrij geld op Bitvavo):\n${pos.length ? pos.map(p => `- ${p.sym} (${p.naam}) bij ${p.waar}: ${+p.aantal.toPrecision(6)} stuks, nu ${p.waarde != null ? eur(p.waarde) : '?'} (${bezit.belegd ? Math.round((p.waarde || 0) / bezit.belegd * 100) : 0}% van belegd)${p.gemPrijs ? `, gemiddeld gekocht voor ${eur(p.gemPrijs)}, nu ${eur(p.prijs)} (${pct(p.winst)})` : ''}, 24u ${pct(p.chg24h)}`).join('\n') : '- nog niets (of Bitvavo niet gekoppeld)'}${bezit.bitvavo?.aan === false ? '\n(Bitvavo is niet gekoppeld: het bezit kan onvolledig zijn.)' : ''}`);
  regels.push(`\nKOERSEN (in euro):\n${relevant.filter(s => markt[s]).map(s => { const m = markt[s]; return `- ${s} ${m.name}: ${eur(Number(m.price))} · 24u ${pct(m.chg24h != null ? Number(m.chg24h) : null)} · 7d ${pct(m.chg7d != null ? Number(m.chg7d) : null)}${m.rsi != null ? ` · RSI ${Math.round(m.rsi)}` : ''}${m.trend ? ` · trend ${m.trend}` : ''} · ${m.kind === 'crypto' ? 'te koop op Bitvavo' : 'via een broker (niet op Bitvavo)'}`; }).join('\n') || '- (geen)'}${genoemd.filter(s => !markt[s]).length ? `\n(Geen koers bekend van: ${genoemd.filter(s => !markt[s]).join(', ')})` : ''}`);
  regels.push(`\nHET PARLEMENT (10 AI-traders die met nepgeld oefenen; zie het als een tweede mening, niet als bewijs):\n- Trefkans van hun stemmen tot nu toe: ${goed + fout ? `${Math.round(goed / (goed + fout) * 100)}% goed van ${goed + fout} beoordeelde stemmen` : 'nog niet genoeg beoordeeld'}.\n- Nepgeld-portefeuille: ${snap ? `${eur(snap.value)} vanaf ${eur(start)} (${pct(snap.value / start - 1)}); gewoon vasthouden had ${eur(snap.bench)} opgeleverd` : 'onbekend'}.\n- Bezit nu: ${Object.keys(staat?.positions || {}).join(', ') || 'niets'}${Object.keys(staat?.shorts || {}).length ? `; short: ${Object.keys(staat.shorts).join(', ')}` : ''}.\n- Laatste besluiten:\n${rondes.filter(r => r.proposal).slice(0, 8).map(r => `  · ${String(r.started_at).slice(0, 10)}: ${r.proposal.actie} €${r.proposal.bedrag} ${r.proposal.asset} → ${r.outcome}${r.votes_for != null ? ` (${r.votes_for} van 10 voor)` : ''}`).join('\n') || '  · (nog geen)'}`);
  if (dag || open.length) regels.push(`\nDAGVOORSPELLING (${nagekeken.length ? `${Math.round(vsGoed / nagekeken.length * 100)}% van ${nagekeken.length} eerdere voorspellingen kwam uit` : 'nog geen uitslagen'}):${dag?.stemming ? `\n- Stemming: ${dag.stemming}` : ''}\n${open.slice(0, 8).map(v => `- ${v.asset} ${v.richting} (${v.kans}% kans, normaal ${v.basiskans ?? '?'}%) tot ${String(v.tot).slice(0, 10)}: ${String(v.reden || '').slice(0, 160)}`).join('\n')}`);
  regels.push(`\nNIEUWS (laatste 24 uur, belangrijkste eerst):\n${koppen.slice(0, 25).map(k => `- ${k.title} (${k.publisher})`).join('\n') || '- (geen)'}`);
  if (eerder.length) regels.push(`\nEERDERE ADVIEZEN AAN DEZE BELEGGER (blijf consequent, of leg uit waarom je nu anders denkt):\n${eerder.map(a => `- ${String(a.t).slice(0, 10)} "${a.vraag}": ${a.antwoord?.kort || '?'}`).join('\n')}`);
  return { tekst: regels.join('\n'), genoemd, markt };
}

export function adviesPrompt(vraag, context, uitvoeren = null) {
  return `Je bent een eerlijke, voorzichtige persoonlijke beleggingscoach voor een Nederlandse beginner. Het gaat om ECHT geld. De belegger voert jouw advies zelf uit: crypto op Bitvavo, aandelen en ETF's bij een broker.

${context}

VRAAG VAN DE BELEGGER: "${vraag}"

REGELS:
- Gebruik alleen de gegevens hierboven. Verzin geen koersen, cijfers of nieuws. Weet je iets niet, zeg dat.
- Pas het advies aan het profiel aan. Volg de verdeling van het plan hieronder; buiten de spaarpot hoogstens ${ECHT.maxPerKans * 100}% in één munt of los aandeel; brede ETF's mogen meer. Raad nooit lenen, hefboom of short gaan aan.${uitvoeren?.plan ? `
- HET PLAN van de belegger op Bitvavo: een spaarpot van ${ECHT.spaarpot * 100}% (Bitcoin minstens de helft, plus hooguit 3 andere grote munten) die in stapjes wordt opgebouwd en 1× per maand bijgesteld, en kansen (hoogstens ${ECHT.actiefDeel * 100}%) waarin het parlement handelt, elk met een verkoopgrens.${ECHT.buffer > 0 ? ` Minstens ${ECHT.buffer * 100}% blijft in euro.` : ''} Houd je advies binnen dat plan; stel je iets anders voor, zeg dan waarom.` : ''}
- 'WACHTEN' of 'NIET DOEN' is vaak het beste advies. Zeg dat gerust.
- Grote bedragen: liever in 2 à 3 delen instappen dan alles tegelijk.
- 'bedrag' is wat de belegger NU doet: precies één order. Bij gespreid instappen zet je alleen het eerste deel in 'bedrag' en beschrijf je het vervolg in 'hoe'.${uitvoeren ? `
- De belegger kan een koop of verkoop van crypto op Bitvavo met één tik laten uitvoeren (een market-order van precies 'bedrag' euro; VERKOPEN = alles van die munt). Grenzen: hoogstens ${eur(uitvoeren.perOrder)} per order en ${eur(uitvoeren.perWeek)} per week. Wees daarom extra precies met bedragen.` : ''}
- Denk aan kosten: Bitvavo rekent ongeveer 0,25% per order; bij een broker vaak een vast bedrag per order.
- Een stop-loss en koersdoel geef je als prijs in euro, passend bij hoe hard de asset normaal schommelt.
- Wees eerlijk over de onzekerheid: 'zekerheid' ligt meestal tussen 50 en 70. Een kans van 55% is maar net beter dan kop of munt.
- Noem wat het parlement vindt of deed, maar volg het niet blind. Hun trefkans staat hierboven.
- Schrijf eenvoudig Nederlands, korte zinnen, geen vakjargon (of leg het kort uit).

Geef ALLEEN JSON:
{"kort": "het antwoord in één zin",
 "acties": [{"actie": "${ACTIES.join('|')}", "asset": "ticker, bijv. ETH", "bedrag": 150, "waar": "Bitvavo|broker", "hoe": "bijv. nu de helft, volgende week de rest", "stopLoss": 2650, "doel": 3300, "termijn": "bijv. enkele weken"}],
 "zekerheid": 58,
 "waarom": ["reden 1", "reden 2", "reden 3"],
 "parlement": "wat het parlement erover vindt of deed",
 "risico": "wat er mis kan gaan en hoeveel je dan ongeveer kwijt bent",
 "fout_als": "wanneer dit advies niet meer klopt",
 "spreiding": "korte opmerking over de verdeling van het bezit (of leeg)"}
Hoogstens 3 acties. Bedrag, stopLoss en doel in euro (getallen, of null als het niet van toepassing is).`;
}

export function controleerAdvies(j, { markt = {} } = {}) {
  if (!j || typeof j !== 'object') throw new Error('geen advies');
  const getal = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
  const acties = (Array.isArray(j.acties) ? j.acties : []).slice(0, 3).map(a => {
    const actie = ACTIES.includes(String(a?.actie || '').toUpperCase()) ? String(a.actie).toUpperCase() : 'WACHTEN';
    const asset = String(a?.asset || '').toUpperCase().replace(/[^A-Z0-9.]/g, '').slice(0, 10);
    const crypto = markt[asset]?.kind === 'crypto' || vindAsset(asset)?.soort === 'crypto';
    const prijs = markt[asset] ? Number(markt[asset].price) : null;
    let stop = getal(a?.stopLoss), doel = getal(a?.doel);
    if (prijs && stop && stop >= prijs * 1.001 && ['KOPEN', 'BIJKOPEN', 'HOUDEN'].includes(actie)) stop = null;   // stop boven de koers kan niet
    if (prijs && doel && doel <= prijs * 0.999 && ['KOPEN', 'BIJKOPEN', 'HOUDEN'].includes(actie)) doel = null;
    return { actie, asset, bedrag: getal(a?.bedrag), waar: crypto ? 'Bitvavo' : (a?.waar === 'Bitvavo' && !markt[asset] ? 'Bitvavo' : 'broker'), hoe: String(a?.hoe || '').slice(0, 200), stopLoss: stop, doel, termijn: String(a?.termijn || '').slice(0, 60), prijsBijAdvies: prijs };
  }).filter(a => a.asset || ['WACHTEN', 'NIET DOEN'].includes(a.actie));
  const z = Math.round(Number(j.zekerheid));
  return {
    kort: String(j.kort || '').slice(0, 300) || 'Geen duidelijk advies.',
    acties, zekerheid: Number.isFinite(z) ? Math.max(1, Math.min(95, z)) : null,
    waarom: (Array.isArray(j.waarom) ? j.waarom : [j.waarom]).filter(Boolean).map(x => String(x).slice(0, 300)).slice(0, 5),
    parlement: String(j.parlement || '').slice(0, 400), risico: String(j.risico || '').slice(0, 400),
    fout_als: String(j.fout_als || '').slice(0, 300), spreiding: String(j.spreiding || '').slice(0, 300),
  };
}

const kopVan = a => {
  const h = a.acties.find(x => !['WACHTEN', 'NIET DOEN', 'HOUDEN'].includes(x.actie)) || a.acties[0];
  return h ? `${h.actie[0] + h.actie.slice(1).toLowerCase()}${h.bedrag && ['KOPEN', 'BIJKOPEN', 'VERKOPEN', 'DEELS VERKOPEN'].includes(h.actie) ? ` €${Math.round(h.bedrag)}` : ''}${h.asset ? ` ${h.asset}` : ''}` : 'Advies';
};

export async function beantwoord({ db, llm, vraag, bezit, profiel, nu = new Date() }) {
  const ctx = await adviesContext({ db, vraag, bezit, profiel, nu });
  const start = llm.verbruik?.usd || 0;
  const uitv = profiel.uitvoeren === true ? { ...grenzen(profiel), plan: magUitvoeren(profiel, bezit) } : null;
  const j = await llm.vraagJson(adviesPrompt(vraag, ctx.tekst, uitv), { maxTokens: 4000, model: ADVIES.model, effort: ADVIES.effort, onderdeel: 'advies' });
  const antwoord = { ...controleerAdvies(j, ctx), kop: null, kostenUsd: r2(((llm.verbruik?.usd || 0) - start) * 1e4) / 1e4 };
  antwoord.kop = kopVan(antwoord);
  return antwoord;
}

// Kosten meetellen in de kostenmeter van de app (net als de dagvoorspelling)
const boekKosten = (db, usd, nu) => boekVers(db, { advies: usd }, nu);

// ---------- 3. De check (elke 5 minuten) ----------
export async function adviesCheck({ db, llm, push, nu = new Date(), uitvoerOpties = {}, ...bezitOpties } = {}) {
  if (!db.laadProfiel) return {};
  const wacht = await db.wachtendeAdviezen();
  const { data: bezit, profiel, markt, bv } = await verversBezit({ db, nu, ...bezitOpties });
  const uit = { beantwoord: [], seintjes: [], orders: [], voorstellen: [] };

  // Eerst: orders die jij goedkeurde (dat is het meest tijdgevoelig)
  try {
    uit.orders = await voerUit({ db, push, bezit, profiel, nu, ...uitvoerOpties });
    if (uit.orders.some(o => o.status === 'uitgevoerd')) await db.zetMijnBezit(bezit);   // aankoopprijzen straks opnieuw uitrekenen
  } catch (e) { log('⚠ uitvoeren mislukt:', e.message); }
  const staat = await db.loadState().catch(() => null);
  const budgetOp = staat?.kosten?.maand === maandCode(nu) && kostenGrenzen(staat.kosten).allesDicht;   // de zittingen stoppen eerder: de laatste euro's zijn voor jou
  // Verkoopgrenzen op Bitvavo in de gaten houden en omhoog schuiven, ernstig nieuws, aankopen nakijken na 7 en 30 dagen
  if (profiel.uitvoeren === true && bezit.bitvavo?.ok) {
    const prijsVan = sym => bezit.posities?.find(p => p.sym === sym)?.prijs ?? bezit.prijzen?.[sym] ?? null;
    try { uit.stops = await naControle({ db, push, nu, prijsVan, ...(uitvoerOpties.status ? { status: uitvoerOpties.status } : {}) }); } catch (e) { log('⚠ nacontrole mislukt:', e.message); }
    try { uit.grenzen = await schuifGrenzen({ db, push, koersen: bv, nu, ...(uitvoerOpties.verplaats ? { verplaats: uitvoerOpties.verplaats, marktInfo: uitvoerOpties.marktInfo } : {}) }); } catch (e) { log('⚠ verkoopgrenzen mislukt:', e.message); }
    try { uit.ernstig = await ernstigNieuws({ db, push, bezit, nieuws: await db.recenteKoppen?.(new Date(nu - 6 * 3600e3).toISOString()).catch(() => []) || [], nu }); } catch (e) { log('⚠ ernstig nieuws mislukt:', e.message); }
  }
  // Echt geld: maatstaf, noodrem, grafiek, weekoverzicht en de spaarpot (kiezen, instapplan, maandcontrole)
  if (magUitvoeren(profiel, bezit)) {   // draait altijd als Uitvoeren aan staat, ook als het AI-budget op is
    try { Object.assign(uit, await echtBijhouden({ db, push, bezit, profiel, nu })); } catch (e) { log('⚠ echt geld bijhouden mislukt:', e.message); }
    // Net een order uitgevoerd? Dan is het saldo van deze check oud: de spaarpot-controles wachten op de volgende check.
    const saldoOud = (uit.orders || []).some(o => o.status === 'uitgevoerd');
    if (profiel.kern !== false && !saldoOud) {
      try {
        const m = kostenMeter(llm);
        if (await kiesSpaarpot({ bezit, llm, markt, bv, budgetOp, nu })) await boekVers(db, m(), nu);
      } catch (e) { log('⚠ spaarpot kiezen mislukt:', e.message); }
      try { uit.kern = await instapCheck({ db, push, bezit, profiel, prijzen: { ...bezit.prijzen, ...Object.fromEntries(Object.entries(bv || {}).map(([k, v]) => [k, v.prijs])) }, nu }); } catch (e) { log('⚠ instapplan mislukt:', e.message); }
      try { uit.kern = [...(uit.kern || []), ...await maandCheck({ db, push, bezit, profiel, prijzen: { ...bezit.prijzen, ...Object.fromEntries(Object.entries(bv || {}).map(([k, v]) => [k, v.prijs])) }, nu })]; } catch (e) { log('⚠ maandcontrole mislukt:', e.message); }
    }
    await db.zetMijnBezit(bezit);
  }

  // Jouw eigen voorstellen (zonder AI, ook als het budget op is): toetsen en bij 'Wacht op jou' zetten
  for (const v of wacht.filter(v => leesEigen(v.vraag))) {
    try {
      const e = await eigenVoorstel({ db, voorstel: leesEigen(v.vraag), adviesId: v.id, bezit, profiel, markt, bv, nu });
      await db.updateAdvies(v.id, { status: 'klaar', behandeld_at: nu.toISOString(), antwoord: { kop: e.kop, kort: e.kort, acties: [], waarom: [], zekerheid: null, eigen: true } });
      if (e.opdracht) uit.voorstellen.push(e.opdracht);
      log(`EIGEN VOORSTEL "${v.vraag}": ${e.kop}`);
      await push?.({ titel: e.opdracht ? `Je voorstel: ${e.kop.replace(/^Klaar: /, '')}` : 'Je voorstel gaat niet door', tekst: e.kort, url: './#home', prio: 4, db });
    } catch (err) {
      log('⚠ eigen voorstel mislukt:', err.message);
      await db.updateAdvies(v.id, { status: 'fout', reden: String(err.message).slice(0, 300), behandeld_at: nu.toISOString() }).catch(() => {});
    }
  }

  // Vragen van jou gaan voor
  const sinds24 = new Date(nu - 24 * 3600e3).toISOString();
  for (const v of wacht.filter(v => !leesEigen(v.vraag)).slice(0, 2)) {
    if (budgetOp) { await db.updateAdvies(v.id, { status: 'geweigerd', reden: 'Het AI-budget van deze maand is op.', behandeld_at: nu.toISOString() }); continue; }
    if (v.soort !== 'seintje' && (await db.adviezenSinds(sinds24, 'vraag')) >= ADVIES.maxVragenPerDag) { await db.updateAdvies(v.id, { status: 'geweigerd', reden: `Maximaal ${ADVIES.maxVragenPerDag} vragen per 24 uur.`, behandeld_at: nu.toISOString() }); continue; }
    await db.updateAdvies(v.id, { status: 'bezig' });
    try {
      const a = await beantwoord({ db, llm, vraag: v.vraag, bezit, profiel, nu });
      await db.updateAdvies(v.id, { status: 'klaar', antwoord: a, behandeld_at: nu.toISOString() });
      await boekKosten(db, a.kostenUsd, nu);
      uit.beantwoord.push({ id: v.id, kop: a.kop });
      let knop = [];
      try { knop = (await maakVoorstellen({ db, advies: v, antwoord: a, bezit, profiel, nu })).filter(o => o.status === 'voorstel'); uit.voorstellen.push(...knop); }
      catch (e) { log('⚠ voorstel maken mislukt:', e.message); }
      log(`ADVIES "${v.vraag}": ${a.kop} (${a.zekerheid ?? '?'}% zeker)`);
      // Een seintje over een trade van het parlement blijft stil als het advies 'wachten' of 'houden' is; een harde daling meldt altijd
      const stil = v.soort === 'seintje' && /^Het parlement/.test(v.vraag) && a.acties.every(x => ['WACHTEN', 'NIET DOEN', 'HOUDEN'].includes(x.actie));
      if (!stil) await push?.({ titel: v.soort === 'seintje' ? `Seintje: ${a.kop}` : `Je advies: ${a.kop}`, tekst: knop.length ? `${a.kort} Tik om uit te voeren of af te wijzen.` : a.kort, url: './#advies', prio: v.soort === 'seintje' ? 4 : 3, db });
    } catch (e) {
      log('⚠ advies mislukt:', e.message);
      await db.updateAdvies(v.id, { status: 'fout', reden: String(e.message).slice(0, 300), behandeld_at: nu.toISOString() }).catch(() => {});
    }
  }
  if (profiel.seintjes === false) return uit;

  // Seintjes (de controles zelf kosten niets)
  const sj = bezit.seintjes?.datum === dagVan(nu) ? bezit.seintjes : { datum: dagVan(nu), n: 0, gemeld: bezit.seintjes?.gemeld || {} };
  const vraagSeintje = async (sleutel, vraag) => {
    if (sj.gemeld[sleutel] || sj.n >= ADVIES.maxSeintjesPerDag || budgetOp) return;
    sj.gemeld[sleutel] = nu.toISOString(); sj.n++;
    await db.insertAdvies({ vraag, soort: 'seintje', status: 'wacht' });
    uit.seintjes.push(sleutel);
  };
  const melding = async (sleutel, titel, tekst) => {
    if (sj.gemeld[sleutel]) return;
    sj.gemeld[sleutel] = nu.toISOString();
    await push?.({ titel, tekst, url: './#advies', prio: 4, db });
    uit.seintjes.push(sleutel);
  };
  const heb = Object.fromEntries((bezit.posities || []).map(p => [p.sym, p]));

  // a. stop-loss of doel uit een eerder KOOP-advies geraakt (op iets wat je nog hebt)
  for (const a of await db.recenteAdviezen(30)) {
    for (const [i, x] of (a.antwoord?.acties || []).entries()) {
      const p = heb[x.asset]; if (!p?.prijs || !['KOPEN', 'BIJKOPEN', 'HOUDEN'].includes(x.actie)) continue;
      if (x.stopLoss && p.prijs <= x.stopLoss) await melding(`stop:${a.id}:${i}`, `Stop-loss geraakt: ${x.asset}`, `${x.asset} staat op ${eur(p.prijs)}, onder de stop-loss van ${eur(x.stopLoss)} uit je advies. Overweeg te verkopen.`);
      if (x.doel && p.prijs >= x.doel) await melding(`doel:${a.id}:${i}`, `Doel bereikt: ${x.asset}`, `${x.asset} staat op ${eur(p.prijs)}, boven het doel van ${eur(x.doel)} uit je advies. Overweeg winst te nemen.`);
    }
  }
  // b. iets wat je bezit zakt hard (24 uur)
  for (const p of bezit.posities || []) {
    if (p.chg24h != null && p.chg24h <= ADVIES.dalingAlarm && (p.waarde || 0) >= 20) await vraagSeintje(`daling:${p.sym}:${dagVan(nu)}`, `${p.sym} is in 24 uur ${pct(p.chg24h)} gezakt en ik heb er ${eur(p.waarde)} van. Wat moet ik doen?`);
  }
  // c. het parlement deed een trade met een grote meerderheid
  const vanaf = bezit.laatsteTradeCheck || new Date(nu - 3600e3).toISOString();
  for (const t of await db.tradesSinds(vanaf).catch(() => [])) {
    if ((t.votes_for || 0) < ADVIES.sterkeMeerderheid || !['KOOP', 'VERKOOP'].includes(t.actie)) continue;
    if (t.actie === 'VERKOOP' && !heb[t.asset]) continue;
    await vraagSeintje(`trade:${t.id ?? t.t}`, t.actie === 'KOOP'
      ? `Het parlement kocht net ${t.asset} met ${t.votes_for} van de 10 stemmen. Is dit ook iets voor mij?`
      : `Het parlement verkocht net ${t.asset} met ${t.votes_for} van de 10 stemmen, en ik heb ook ${t.asset}. Moet ik ook verkopen?`);
  }
  // oude meldingen opruimen (ouder dan 30 dagen)
  for (const [k, t] of Object.entries(sj.gemeld)) if (nu - new Date(t) > 30 * 864e5) delete sj.gemeld[k];
  await db.zetMijnBezit({ ...bezit, seintjes: sj, laatsteTradeCheck: nu.toISOString() });
  return uit;
}
