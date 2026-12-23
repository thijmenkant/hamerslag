import { maakVoortgang } from './voortgang.js';
import { maakUitleg, simpelNieuws } from './uitleg.js';
import { naarMarktRijen } from './markt.js';
import { bewaarIn } from './bronstatus.js';
// Eén zitting van Hamerslag. Wordt gestart door de uurcheck (zittingscheck.js, 7 vaste, uitgebreide zittingen per dag) of de nieuwsreflex.
//   node run.js            → echte ronde (met sleutels uit de omgeving)
//   DRY_RUN=1 node run.js  → oefenronde zonder internet en zonder database

import { kostenVan, grenzen as kostenGrenzen, boek as boekKostenIn, meter as kostenMeter } from './kosten.js';
import { CONFIG, ECHT, SYMS, RADAR_MAX, ZITTING, vindAsset, env, MODELLEN, START_MODEL } from './config.js';
import { fetchDagkoersen, dagIndicatoren, dagRegel } from './dagdata.js';
import { fetchWedmarkten } from './wedmarkt.js';
import { isHerhaling, onthoudAfwijzing, telBesparing } from './herhaling.js';
import { push as pushEcht } from './push.js';
import { START_TRADERS } from './traders.js';
import { verzamelBronnen, maakPakket } from './sources.js';
import { vangnetTekst } from './vangnet.js';
import { voorspellerStatus, voorspelBronnen, zekerheidFactor } from './voorspel.js';
import { indicatoren, nieuweStaat, waarde, benchWaarde, beoordeel, voerUit, magHandelen, wisselTeSnel, maandCode, round2, vangnetten, bezitVan, kostenVoor } from './portfolio.js';
import { context, pitchPrompt, radarVan, stemPrompt, stemPromptEnkel, controleerVoorstellen, kiesVoorstel, controleerDebat, controleerStemmen, bedragUitStemmen, cijferCheck, controlePrompt, verwerkControle, debatVast, debatDeelPrompt, evaPrompt, controleerEva } from './debate.js';
import { kiesVertrekker, nieuweTraderPrompt, maakNieuweTrader, isNieuweMaand } from './rotation.js';
import { maakDb } from './db.js';
import { haalDividendData, verwerkDividend, verwerkStaking, dividendInfo } from './dividend.js';
import * as llmEcht from './llm.js';
import { echtAan, signalen, naarEcht } from './echtgeld.js';
import { verken, verkennerContext, somTekst, bewaarIdeeen, nakijkenIdeeen, onthoudKansen, kalibratieBijwerken, schud, VERKENNER } from './verkenner.js';
import { fetchBitvavo } from './sources.js';
import { besluitVanZitting, bewaarBesluit, nakijkenBesluiten, verkopenUitOpdrachten } from './besluiten.js';
import { leerStap, weekZin, bijgesteldeKans, gewogenVoor, lessenContext, weekCode } from './leren.js';
import { rekensom as vkRekensom } from './verkenner.js';
import { NEP_HERSTART, herstart as herstartNep, planAan, nepKansBedrag, afstandVoor } from './nepplan.js';
import { inlegVan } from './spaarpot.js';

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function ronde({ db = maakDb(), bronnen = verzamelBronnen, llm = llmEcht, beurtPauze = Number(env('TURN_DELAY_MS', 2500)), nu = new Date(), spoed = null, push = pushEcht, dividendData = haalDividendData, aanleiding = null, agenda = null, focus = [], uitgebreid = false, extraBronnen = haalExtraBronnen, bitvavoKoersen = fetchBitvavo, verkenner = env('VERKENNER', 'ja') !== 'nee' } = {}) {
  const U = ZITTING.uitgebreid;
  log(`Hamerslag ${spoed ? 'SPOEDZITTING' : uitgebreid ? 'vaste zitting (uitgebreid)' : 'ronde'} start (opslag: ${db.soort}, model: ${CONFIG.model})`);

  // 1. Traders en markt laden
  let traders = await db.loadTraders();
  if (!traders.length) {
    await db.upsertTraders(START_TRADERS.map(t => ({ ...t, active: true, goed: 0, fout: 0, voor: 0, tegen: 0, bronnen: 0 })));
    traders = await db.loadTraders();
    log('10 starttraders aangemaakt');
  }
  const markt = Object.fromEntries((await db.loadMarket()).map(m => [m.symbol, m]));
  // De zitting handelt altijd met nepgeld: dat is de eerlijke proef. Staat in je profiel 'parlement' aan (en Bitvavo gekoppeld),
  // dan krijg jij een aangenomen voorstel óók als knop voor je echte geld: 'Wil je dit ook?'. Pas na jouw tik gebeurt er iets.
  const profiel = (await db.laadProfiel?.().catch(() => null)) || {};
  const bezitEcht = (await db.laadMijnBezit?.().catch(() => null)) || {};
  const naarJou = echtAan(profiel, bezitEcht);

  // 2. Bronnen ophalen (met live voortgang voor de statusbalk in de app)
  const vraagA = aanleiding?.find(a => a.soort === 'vraag');
  const vg = maakVoortgang(db, { fase: 'zitting', spoed: !!spoed, onderwerp: vraagA ? vraagA.tekst.replace(/^vraag van de eigenaar: /, 'Jouw vraag: ') : spoed ? spoed.titel : (aanleiding || []).filter(a => a.soort !== 'agenda').map(a => a.tekst).join(' · ') });
  const ruw = await bronnen({ bezit: bezitVan(await db.loadState()), focus: [...(agenda || []).map(k => k.asset), ...(spoed?.assets || []), ...focus], nu, ...(uitgebreid ? { maxNieuws: U.nieuws } : {}) });
  ruw.fouten.forEach(f => log('⚠ bron mislukt:', f));
  if (spoed && !ruw.nieuws.some(n => n.url === spoed.url)) ruw.nieuws.unshift(spoed);
  if (!ruw.koersen.length) { await vg.stop(); throw new Error('Geen enkele koers opgehaald, ronde afgebroken.'); }
  vg.bronnenKlaar();
  const prijzen = { ...Object.fromEntries(Object.values(markt).map(m => [m.symbol, Number(m.price)])), ...Object.fromEntries(ruw.koersen.map(k => [k.sym, k.prijs])) };

  // Koersgeschiedenis bijwerken (1 punt per ronde) en indicatoren berekenen
  const { rijen: marktRows, ind } = naarMarktRijen(ruw.koersen, markt);
  await db.upsertMarket(marktRows);
  const radar = kiesRadar(ruw, await db.loadState(), spoed, agenda, { focus, max: uitgebreid ? U.radar : RADAR_MAX });
  const pakket = maakPakket(ruw, ind, radar);
  // Vaste zitting: ook de langere termijn (echte dagkoersen) en wat wedmarkten verwachten
  // De verkenner kijkt bij elke vaste zitting en spoedzitting eerst of er een kans is (niet bij jouw eigen vraag)
  const vraagA0 = aanleiding?.find(a => a.soort === 'vraag');
  const metVerkenner = !!(verkenner && extraBronnen && !vraagA0);
  const dagInd = {}, dagCloses = {};
  if ((uitgebreid || metVerkenner) && extraBronnen) {
    try {
      const lijst = spoed ? [...new Set([...(spoed.assets || []).filter(a => a !== 'MARKT'), ...radar])].slice(0, 8) : radar.slice(0, uitgebreid ? U.dagkoersen : 8);
      const ex = await extraBronnen({ radar: lijst, nu });
      for (const [sym, reeks] of Object.entries(ex.dag || {})) {
        dagCloses[sym] = reeks.map(x => x.c);
        dagInd[sym] = dagIndicatoren(reeks);
        if (!uitgebreid) continue;
        const regel = dagRegel(dagInd[sym]); if (!regel) continue;
        const a = vindAsset(sym) || {}, crypto = a.soort === 'crypto';
        pakket.push({ id: `B${pakket.length + 1}`, kind: 'dagkoers', publisher: crypto ? 'Bitvavo (dagkoersen)' : 'Yahoo Finance (dagkoersen)', title: `${a.naam || sym} (${sym}) op de langere termijn: ${regel}`, url: crypto ? `https://bitvavo.com/nl/markets/${sym}-EUR` : `https://finance.yahoo.com/quote/${sym}`, published_at: `${reeks.at(-1).d}T21:00:00Z`, data: { sym } });
      }
      for (const w of uitgebreid ? (ex.wed || []).slice(0, U.wedmarkten) : []) {
        pakket.push({ id: `B${pakket.length + 1}`, kind: 'wedmarkt', publisher: 'Polymarket', title: `Wedmarkt: ${w.vraag}: ${w.kans}% kans${w.einde ? ` (loopt tot ${w.einde})` : ''}`, url: w.slug ? `https://polymarket.com/market/${w.slug}` : 'https://polymarket.com', published_at: nu.toISOString(), data: { kans: w.kans, einde: w.einde } });
      }
    } catch (e) { log('⚠ extra bronnen (dagkoersen, wedmarkten) mislukt:', e.message); }
  }
  // De voorspeller als bron in het debat, maar alleen als hij zich bewezen heeft
  let voorspeller = { aan: false }, openVoorspellingen = [];
  try {
    if (db.alleNagekeken) {
      voorspeller = voorspellerStatus(await db.alleNagekeken());
      if (voorspeller.aan) { openVoorspellingen = await db.openVoorspellingen(); pakket.push(...voorspelBronnen(openVoorspellingen, pakket.length + 1, nu)); }
    }
  } catch (e) { log('⚠ voorspeller-status mislukt:', e.message); }
  log(`bronnenpakket: ${pakket.length} bronnen (${ruw.nieuws.length} nieuws), radar: ${radar.join(' ')}`);

  // 3. Portefeuille laden, oude stemmen beoordelen
  let staat = await db.loadState();
  if (!staat) { staat = nieuweStaat(prijzen); log('nieuwe portefeuille met €1.000 nepgeld'); }
  // 3a. Nepgeld opnieuw starten met dezelfde regels als je echte geld (eenmalig per NEP_HERSTART; jouw keuze 2a)
  const inlegEcht = inlegVan(bezitEcht);
  if (staat.plan?.versie !== NEP_HERSTART && inlegEcht > 0) {
    const munten = bezitEcht.spaarpot?.munten || { BTC: 1 };
    if (Object.keys(munten).every(s => prijzen[s] > 0)) {
      const h = herstartNep({ staat, prijzen, inleg: inlegEcht, munten, nu });
      staat = h.staat;
      for (const t of h.trades) await db.insertTrade({ round_id: null, t: nu.toISOString(), actie: t.actie, asset: t.asset, bedrag: t.bedrag, prijs: t.prijs, qty: t.qty, fee: t.fee, votes_for: null });
      bewaarIn(staat); await db.saveState(staat);
      log(`nepgeld opnieuw gestart: ${h.tekst}`);
      await push({ titel: 'Nepgeld opnieuw gestart', tekst: h.tekst, url: './#parlement', prio: 3 });
    } else log('⚠ nepgeld-herstart wacht: geen koers voor de spaarpot-munten');
  }
  for (const s of SYMS) if (!staat.bench?.[s] && prijzen[s]) (staat.bench ||= {})[s] = prijzen[s];

  // 3b. Kostenmeter: debatten stoppen op budget − reserve (de rest is voor jouw adviesvragen), spaarstand vanaf 70% daarvan.
  //     Is het budget op, dan draait de zitting zonder AI door: vangnetten en de verkenner (rekenregels) wel, debat niet.
  const kst = kostenVan(staat, nu, ruw.usdEur?.koers);
  const grens = kostenGrenzen(kst);
  const budgetOp = grens.zittingenDicht;
  if (budgetOp) {
    if (!kst.zittingenGestopt) { kst.zittingenGestopt = true; await push({ titel: 'Debatten gepauzeerd: AI-budget op', tekst: `Het AI-budget van €${kst.budget} is bijna op. Er komen geen debatten meer tot volgende maand. De verkenner, de verkoopgrenzen, de noodrem en je spaarpot werken gewoon door.`, prio: 5 }); }
    if (grens.allesDicht) kst.gestopt = true;
    if (!metVerkenner) {   // jouw eigen vraag aan het parlement heeft een debat nodig: dat kan nu niet
      bewaarIn(staat); await db.saveState(staat);
      log(`budget op: €${kst.eur.toFixed(2)} van €${kst.budget - CONFIG.adviesReserve}, geen debat`);
      await vg.stop();
      return { uitkomst: 'BUDGET' };
    }
    log(`budget op: €${kst.eur.toFixed(2)}, zitting zonder AI (alleen vangnetten en de verkenner)`);
  }
  const spaarstand = grens.spaarstand;

  // 3c. Dividend en staking: extra opbrengsten naast koerswinst (niet met het plan: je echte Bitvavo-geld krijgt die ook niet)
  const plan = planAan(staat);
  if (!plan) try { const dd = await dividendData(staat, nu); (dd?.fouten || []).forEach(f => log('⚠ dividend:', f)); }
  catch (e) { log('⚠ dividenddata mislukt:', e.message); }
  const stakingEur = plan ? 0 : verwerkStaking(staat, prijzen, nu);
  const dividendBetaald = plan ? [] : verwerkDividend(staat, prijzen, ruw.usdEur?.koers || staat.kosten.usdEur || 0.93, nu);
  if (stakingEur > 0.005) log(`staking: +€${stakingEur.toFixed(3)}`);
  for (const d of dividendBetaald) { log(`dividend ${d.sym}: +€${d.eur}`); await push({ titel: `Dividend ontvangen: €${d.eur.toFixed(2).replace('.', ',')}`, tekst: `Van ${d.sym}. Het staat in de dividendpot.`, prio: 3 }); }
  for (const d of plan ? [] : dividendInfo(staat, radar, nu)) {
    pakket.push({ id: `B${pakket.length + 1}`, kind: 'dividend', publisher: d.soort === 'exact' ? 'Financial Modeling Prep' : 'Finnhub (schatting)', title: d.tekst, url: d.soort === 'exact' ? `https://financialmodelingprep.com/financial-summary/${d.sym}` : `https://finnhub.io/quote/${d.sym}`, published_at: nu.toISOString(), data: { sym: d.sym } });
  }
  const sindsStart = kostenMeter(llm);
  let geboekt = false;   // één keer boeken, ook als er na het boeken nog iets misgaat
  const boekKosten = async () => {
    if (geboekt) return; geboekt = true;
    boekKostenIn(staat, sindsStart(), nu);
    if (!staat.kosten.gemeld70 && kostenGrenzen(staat.kosten).spaarstand) {
      staat.kosten.gemeld70 = true;
      await push({ titel: 'Hamerslag gaat zuiniger', tekst: `Het AI-budget voor deze maand is bijna op. De traders denken nu goedkoper na.`, prio: 4 });
    }
  };
  const stats = {};
  const beoordeeld = beoordeel(staat, prijzen, stats, nu.getTime());
  if (beoordeeld.length) log(`${beoordeeld.length} eerdere besluiten beoordeeld`);
  kalibratieBijwerken(staat, prijzen, nu);   // kloppen de kansen die de traders noemden?
  try { const n = await nakijkenIdeeen(db, prijzen, nu); if (n) log(`${n} ideeën van de verkenner nagekeken (na 3 dagen)`); } catch (e) { log('⚠ ideeën nakijken mislukt:', e.message); }
  try { const verkopen = db.opdrachtenMetStatus ? verkopenUitOpdrachten(await db.opdrachtenMetStatus(['uitgevoerd']).catch(() => [])) : []; const n = await nakijkenBesluiten(db, prijzen, nu, { verkopen }); if (n) log(`${n} besluiten nagekeken (na 7 en 30 dagen)`); } catch (e) { log('⚠ besluiten nakijken mislukt:', e.message); }
  // 3d. Leren (hoofdstuk 7): één keer per week, alleen rekenwerk, hooguit één korte Haiku-zin
  if (staat.leren?.week !== weekCode(nu) && db.besluitenNagekeken) {
    try {
      const nagekeken = await db.besluitenNagekeken(new Date(nu - 90 * 864e5).toISOString());
      const { leren, wijzigingen } = leerStap({ leren: staat.leren, besluiten: nagekeken, traders: traders.filter(t => t.active), nu });
      const zin = await weekZin({ llm, wijzigingen, leren, budgetOp });
      staat.leren = { ...leren, samenvatting: { week: leren.week, tekst: zin.tekst, ai: zin.ai, wijzigingen: wijzigingen.length, t: nu.toISOString() } };
      log(`leren: ${nagekeken.length} nagekeken, ${wijzigingen.length} wijziging(en) · Hamerslag leerde deze week ${zin.tekst}`);
    } catch (e) { log('⚠ leren mislukt:', e.message); }
  }

  // 4. Maandelijkse wissel
  let actief = traders.filter(t => t.active);
  const wissel = [];
  if (isNieuweMaand(staat, nu) && !budgetOp) {
    const merged = actief.map(t => ({ ...t, goed: (t.goed || 0) + (stats[t.id]?.goed || 0), fout: (t.fout || 0) + (stats[t.id]?.fout || 0) }));
    const weg = kiesVertrekker(merged);
    if (weg) {
      const raw = await llm.vraagJson(nieuweTraderPrompt({ ...weg.t, score: weg.score }, actief.filter(t => t.id !== weg.t.id)), { maxTokens: 500, onderdeel: 'overig' });
      const nieuw = maakNieuweTrader(raw, traders.map(t => t.id), weg.t.model || START_MODEL[weg.t.id] || 'haiku');
      await db.upsertTraders([{ id: weg.t.id, active: false, left_at: nu.toISOString(), left_reason: `Score ${Math.round(weg.score * 100)}% na ${weg.n} beoordelingen` }, nieuw]);
      actief = [...actief.filter(t => t.id !== weg.t.id), nieuw];
      wissel.push(`${weg.t.name} verlaat de zaal (${Math.round(weg.score * 100)}%). Welkom ${nieuw.name}, ${nieuw.role}!`);
      await push({ titel: 'Nieuwe trader in de zaal', tekst: `${weg.t.name} scoorde het slechtst en vertrekt. ${nieuw.name} neemt het over.`, prio: 3 });
      log('maandwissel:', wissel[0]);
    }
    staat.last_rotation = maandCode(nu);
  }

  // 5. Ronde aanmaken
  const no = (await db.lastRoundNo()) + 1;
  const round = await db.createRound({ no, started_at: nu.toISOString(), status: 'bezig', phase: 'analyse', spoed: spoed ? { titel: spoed.titel, url: spoed.url, uitgever: spoed.uitgever, tijd: spoed.tijd, assets: spoed.assets, belang: spoed.belang } : null, aanleiding: aanleiding?.length || agenda?.length ? [...(aanleiding || []), ...(vraagA ? [] : agenda || []).map(k => ({ soort: 'agenda', tekst: `kans: ${k.asset} ${k.richting.toLowerCase()} (${k.score}/10)` }))] : null });
  await db.insertSources(pakket.map(b => ({ round_id: round.id, ...b })));
  await db.insertHeadlines(ruw.nieuws.filter(n => n.url).map(n => ({ round_id: round.id, title: n.titel, publisher: n.uitgever, url: n.url, published_at: n.tijd, category: n.categorie, importance: n.belang })));
  let seq = 0;
  const msg = (phase, extra) => ({ round_id: round.id, seq: ++seq, phase, created_at: new Date().toISOString(), sources: [], ...extra });
  // Vangnetten eerst: stop-loss en winstdoel (zonder debat)
  for (const v of vangnetten(staat, prijzen, nu)) {
    await db.insertTrade({ round_id: round.id, t: nu.toISOString(), actie: v.actie, asset: v.asset, bedrag: v.bedrag, prijs: v.prijs, qty: v.qty, fee: v.fee, votes_for: null });
    const vt = vangnetTekst(v);
    await db.insertMessages([msg('systeem', { text: vt.systeem, action: { vangnet: v.reden, asset: v.asset, soort: v.soort } })]);
    log(`vangnet ${v.reden}: ${v.asset} (${v.soort})`);
    await push({ titel: vt.titel, tekst: vt.tekst, prio: 4 });
  }
  if (spoed && !budgetOp) {
    const zin = await simpelNieuws(llm, spoed.titel);
    await push({ titel: `Spoedzitting${spoed.assets?.[0] && spoed.assets[0] !== 'MARKT' ? ` over ${spoed.assets[0]}` : ''}`, tekst: `${zin || 'Er is belangrijk nieuws.'} De traders kijken nu of we iets moeten doen.`, prio: 4 });
  }
  await db.insertMessages([
    ...(spoed ? [msg('systeem', { text: `SPOEDZITTING: ${spoed.titel}`, action: { spoed: true, titel: spoed.titel, url: spoed.url, uitgever: spoed.uitgever, assets: spoed.assets } })] : []),
    msg('systeem', { text: `Ronde ${no} geopend. ${pakket.length} bronnen geladen.` }),
    ...(round.aanleiding?.length ? [msg('systeem', { text: `Aanleiding: ${round.aanleiding.map(a => a.tekst).join(' · ')}`, action: { aanleiding: round.aanleiding } })] : []),
    ...wissel.map(w => msg('systeem', { text: w })),
    ...dividendBetaald.map(d => msg('systeem', { text: `Dividend ontvangen: €${d.eur.toFixed(2)} van ${d.sym} (na 15% belasting), apart gezet in de dividendpot.`, action: { dividend: d } })),
  ]);

  const recent = (await db.recentRounds(4)).map(r => `ronde ${r.no}: ${r.proposal ? `${r.proposal.actie} €${r.proposal.bedrag} ${r.proposal.asset}` : 'geen voorstel'} → ${r.outcome}${r.votes_for != null ? ` (${r.votes_for} voor)` : ''}`);
  const spoedBron = spoed && pakket.find(b => b.url === spoed.url);
  const markten = Object.fromEntries(marktRows.map(m => [m.symbol, m]));
  const signaalVan = (asset, richting, voorspellingen = []) => signalen({ asset, richting, markt: markten, dag: dagInd[asset], angst: ruw.fng, nieuws: ruw.nieuws, voorspellingen, nu });
  // Het plan (nepgeld met dezelfde regels als je echte geld): minstens 2 van de 4 signalen in dezelfde richting
  const weinigSignalen = (actie, asset) => plan && ['KOOP', 'VERKOOP'].includes(actie) && new Set(signaalVan(asset, actie === 'KOOP' ? 'op' : 'neer').map(x => x.id)).size < ECHT.minSignalen ? `minder dan ${ECHT.minSignalen} van de 4 signalen` : null;
  const maakCtx = arg => context(arg);
  const ctx = maakCtx({ traders: actief, pakket, staat, prijzen, recent }) + (spoedBron ? `\n\nSPOEDZITTING: deze ronde is extra ingelast vanwege net binnengekomen nieuws: [${spoedBron.id}] ${spoedBron.title} (${spoedBron.publisher}). Het raakt: ${spoed.assets.includes('MARKT') ? 'de hele markt' : spoed.assets.join(', ')}. Bespreek eerst wat dit nieuws betekent: is het goed of slecht nieuws, overdrijft de markt, zit het al in de koers? Kopen, verkopen of niks doen is allemaal mogelijk.` : '');
  const vraag = aanleiding?.find(a => a.soort === 'vraag');
  const ctxAanleiding = (vraag ? `\n\nDEZE ZITTING IS AANGEVRAAGD DOOR DE EIGENAAR met de vraag: "${vraag.tekst.replace(/^vraag van de eigenaar: /, '')}". Beantwoord die vraag als parlement: doe een voorstel dat de vraag beantwoordt (kopen, verkopen of bewust niets doen). Zeg het eerlijk als de bronnen te weinig houvast geven.` : aanleiding?.length ? `\n\nAANLEIDING VAN DEZE ZITTING: ${aanleiding.map(a => a.tekst).join('; ')}.` : '')
    + (agenda?.length && !vraag ? `\nAGENDA VAN DE VOORZITTING (kansen die de voorzitter en de agendacommissie zagen, nog géén besluit): ${agenda.map(k => `${k.asset} ${k.richting} (score ${k.score}/10): ${k.waarom}`).join('; ')}. Bespreek deze kansen eerst, maar beoordeel ze zelf kritisch.` : '');
  const bronTeller = {};
  const telBronnen = (id, lijst) => { bronTeller[id] = (bronTeller[id] || 0) + lijst.length; };


  try {
    // 6. Voorstellen. Met de verkenner: eerst de rekensom (gratis), alleen bij een positieve rekensom een debat.
    //    Bij jouw eigen vraag: zoals altijd, elke trader doet een voorstel.
    await db.updateRound(round.id, { phase: 'voorstel' });
    let voorstellen = [], vk = null, vkCtx = '', vkKans = null;
    const herhaald = new Map();
    let voorstel = null, geenTekst = null;
    if (metVerkenner) {
      const nepWaarde = waarde(staat, prijzen);
      vk = await verken({ dag: dagCloses, nieuws: ruw.nieuws, posities: staat.positions || {}, nu, focus: spoed ? (spoed.assets || []).filter(a => a !== 'MARKT').length ? spoed.assets : null : null,
        kern: plan ? Object.keys(staat.plan.spaarpot || {}) : [], llm: budgetOp ? null : llm,
        kostenVan: a => vindAsset(a)?.soort === 'crypto' ? VERKENNER.kostenPerKant : kostenVoor(a),
        magNiet: (actie, asset) => magHandelen(actie, asset, staat, prijzen, nu) || wisselTeSnel(staat, actie, asset, nu) || weinigSignalen(actie, asset) });
      // Wat hij leerde: de kansen van de verkenner iets bijstellen (factor + lessen). Valt de rekensom dan negatief uit, dan vervalt de kans.
      for (const k of [...vk.kansen, ...vk.meer]) {
        const b = k.actie === 'KOOP' && bijgesteldeKans(k, staat.leren);
        if (b) { k.kansVoorLeren = k.kans; k.kans = b.kans; k.geleerd = b.uitleg; k.ev = vkRekensom({ kans: b.kans, stop: k.stop, doel: k.doel, kosten: k.kosten ?? VERKENNER.kostenPerKant }); }
      }
      for (const lijst of ['kansen', 'meer']) { const weg = vk[lijst].filter(k => !(k.ev > 0)); if (weg.length) { vk[lijst] = vk[lijst].filter(k => k.ev > 0); vk.tegen.push(...weg); } }
      // herhaald? (kort geleden afgewezen, niets veranderd) → de volgende kans
      const kies = [...vk.kansen, ...vk.meer];
      let x = null;
      for (const k of kies) {
        const h = spoed ? null : isHerhaling({ actie: k.actie, asset: k.asset }, staat, { prijzen, nieuws: ruw.nieuws, nu });
        if (h) { herhaald.set(`${k.actie}|${k.asset}`, { p: k, h }); k.overgeslagen = 'kort geleden al afgewezen, niets veranderd'; continue; }
        x = k; break;
      }
      vkKans = x;
      await bewaarIdeeen(db, vk, { roundId: round.id, gekozen: x, nu });
      log(`verkenner: ${vk.bekeken} bekeken, ${vk.ideeen} ideeën, ${vk.kansen.length + vk.meer.length} met positieve rekensom${x ? ` → ${x.actie} ${x.asset} (${(x.ev * 100).toFixed(1)}%)` : ''}`);
      if (x && budgetOp) {
        geenTekst = `De verkenner vond een kans (${somTekst(x)}), maar het AI-budget van deze maand is op: geen debat. De kans wordt over 3 dagen nagekeken. De verkoopgrenzen, de noodrem en je spaarpot werken gewoon door.`;
      } else if (x) {
        const bron = { id: `B${pakket.length + 1}`, kind: 'verkenner', publisher: 'De verkenner (rekenregels)', title: somTekst(x), url: vindAsset(x.asset)?.soort === 'crypto' ? `https://bitvavo.com/nl/markets/${x.asset}-EUR` : `https://finance.yahoo.com/quote/${x.asset}`, published_at: nu.toISOString(), data: { sym: x.asset, ev: x.ev, kans: x.kans } };
        pakket.push(bron);
        await db.insertSources([{ round_id: round.id, ...bron }]);
        const bedrag = x.actie === 'KOOP' && plan ? nepKansBedrag(nepWaarde, afstandVoor(x.asset, markten[x.asset]?.rank)) : x.actie === 'KOOP' ? Math.max(vindAsset(x.asset)?.soort === 'crypto' ? CONFIG.minTrade : CONFIG.minTradeAandeel, Math.round(nepWaarde * 0.10 / 5) * 5) : Math.round((staat.positions?.[x.asset]?.qty || 0) * prijzen[x.asset]);
        voorstel = { actie: x.actie, asset: x.asset, bedrag, door: 'verkenner', steun: [], stop: Math.round(x.stop * 100), doel: Math.round(x.doel * 100), regel: ['trend', 'trendbreuk'].includes(x.bron), som: `${somTekst(x)} [${bron.id}]`, verkenner: { bron: x.bron, kans: x.kans, basiskans: x.basiskans, ev: x.ev } };
        vkCtx = verkennerContext({ kansen: [x] }) + ` Bron van de rekensom: [${bron.id}].` + lessenContext(staat.leren);
        await db.insertMessages([msg('voorzitter', { trader_id: 'voorzitter', text: `De verkenner vond een kans: ${somTekst(x)} Aanleiding: ${x.waarom}.${voorstel.regel ? ` Dit volgt de trendregel: het wordt uitgevoerd tenzij ${CONFIG.stemmenNodig} leden tegen stemmen.` : ''}`, sources: [bron.id], action: { verkenner: voorstel.verkenner } })]);
      } else {
        const beste = [...vk.tegen].filter(t => !t.geblokkeerd).sort((a, b) => b.ev - a.ev)[0];
        geenTekst = `De verkenner vond geen kans met een positieve rekensom (${vk.bekeken} assets bekeken, ${vk.ideeen} idee${vk.ideeen === 1 ? '' : 'ën'}${beste ? `; het beste: ${beste.actie === 'KOOP' ? 'kopen' : 'verkopen'} ${beste.asset}, ${(beste.ev * 100).toFixed(1).replace('.', ',')}%` : ''}). Geen debat en geen stemming: dat scheelt kosten. Alles wat is tegengehouden wordt over 3 dagen nagekeken.`;
        if (herhaald.size) geenTekst = `De verkenner vond alleen kansen die kort geleden al zijn afgewezen, en er is sindsdien niets veranderd. Geen debat.`;
      }
    } else {
      voorstellen = controleerVoorstellen(await llm.vraagJson(pitchPrompt(ctx + ctxAanleiding, radarVan(pakket)), { maxTokens: 2500, onderdeel: 'debat' }), actief, pakket);
      voorstellen.forEach(p => telBronnen(p.id, p.bronnen));
      await db.insertMessages(voorstellen.map(p => msg('voorstel', { trader_id: p.id, text: p.uitleg, sources: p.bronnen, action: { actie: p.actie, asset: p.asset, bedrag: p.bedrag, overtuiging: p.overtuiging, geweigerd: p.geweigerd } })));
      // Herhaald voorstel? Kort geleden al afgewezen en sindsdien niets veranderd: niet opnieuw debatteren en stemmen.
      // Een ander voorstel krijgt dan gewoon de kans. Bij een spoedzitting of jouw vraag slaan we nooit over.
      const kandidaten = spoed || vraagA ? voorstellen : voorstellen.filter(p => {
        const h = isHerhaling(p, staat, { prijzen, nieuws: ruw.nieuws, nu });
        if (h) herhaald.set(`${p.actie}|${p.asset}`, { p, h });
        return !h;
      });
      voorstel = kiesVoorstel(kandidaten, staat, (a, s, _st, _pr, uitPot) => magHandelen(a, s, staat, prijzen, nu, uitPot) || wisselTeSnel(staat, a, s, nu) || weinigSignalen(a, s), prijzen);
    }
    if (herhaald.size) {
      const regels = [...herhaald.values()].map(({ p, h }) => `${actieWoord(p.actie)} ${p.asset} (om ${new Date(h.t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })} afgewezen${h.voor != null ? ` met ${h.voor} stemmen voor` : ''}; koers sindsdien ${h.beweging >= 0 ? '+' : '−'}${Math.abs(h.beweging * 100).toFixed(1).replace('.', ',')}%, geen nieuw nieuws)`);
      await db.insertMessages([msg('voorzitter', { trader_id: 'voorzitter', text: `Niet opnieuw besproken, want er is niets veranderd: ${regels.join('; ')}.`, action: { herhaald: [...herhaald.values()].map(({ p, h }) => ({ actie: p.actie, asset: p.asset, afgewezen: h.t })) } })]);
      log(`herhaald voorstel overgeslagen: ${[...herhaald.keys()].join(', ')}`);
      if (!voorstel) telBesparing(staat, 1, nu);
    }

    let uitkomst = 'GEEN VOORSTEL', voor = null, trade = null, tradeMelding = null, uitleg = null;
    const bes = { kans: vkKans, stemmen: [], stemmers: 0, nodig: CONFIG.stemmenNodig, gestopt: false, echt: null, signalen: [] };   // voor het besluit (het waarom)
    if (!voorstel) {
      if (vk) uitkomst = budgetOp ? 'BUDGET' : 'GEEN KANS';
      await db.insertMessages([msg('uitslag', { trader_id: 'voorzitter', text: geenTekst || (herhaald.size ? 'Geen nieuw voorstel: wat op tafel kwam, is kort geleden al afgewezen en er is sindsdien niets veranderd. Het parlement doet deze ronde niets.' : 'Geen geldig koop- of verkoopvoorstel. Het parlement doet deze ronde niets.'), action: { ...(herhaald.size ? { herhaald: true } : {}), ...(vk ? { verkenner: { bekeken: vk.bekeken, ideeen: vk.ideeen, kansen: 0 } } : {}) } })]);
    } else {
      await db.updateRound(round.id, { phase: 'debat', proposal: voorstel });
      await db.insertMessages([msg('systeem', { text: `Op tafel: ${voorstel.actie} €${voorstel.bedrag} ${voorstel.asset}`, action: voorstel })]);

      // 7. Debat in delen: de traders (Haiku) en Voorzitter Eva (Haiku, eigen aanroep) reageren echt op elkaar.
      //    Eva opent → traders → Eva grijpt in → traders → Eva grijpt in → traders → Eva sluit af.
      //    Elk deel gaat eerst door de bronnencheck en komt dan live in de zaal.
      const vastDebat = debatVast(ctx + ctxAanleiding + vkCtx, voorstellen, voorstel, actief);
      const toegestaan = [maakCtx({ traders: actief, pakket: [], staat, prijzen, recent: [] }) + vkCtx, ...voorstellen.map(p => p.bedrag), voorstel.bedrag];
      const evaModel = MODELLEN.haiku.id;   // Eva leidt alleen het debat; Haiku kan dat prima en is 20× goedkoper dan Sonnet
      const goedeBeurten = [];                       // alles wat in de zaal gezegd is (zonder geschrapte bijdragen)
      const PER_DEEL = uitgebreid ? U.debatDelen : [4, 4, 3], DELEN = PER_DEEL.length, MAX_BEURTEN = PER_DEEL.reduce((a, b) => a + b, 0);
      let traderBeurten = 0, geweigerd = 0, geschrapt = 0;
      const naamVan = id => actief.find(t => t.id === id)?.name || id;
      const zegEva = async moment => {
        let b = null;
        try { b = controleerEva(await llm.vraagJson(evaPrompt(goedeBeurten, actief, { moment }), { maxTokens: 700, temperature: 0.5, vastDeel: vastDebat, model: evaModel, onderdeel: 'debat' }), actief, pakket); }
        catch (e) { log('⚠ voorzitter mislukt:', e.message); }
        if (!b && moment !== 'ingreep') b = { id: 'voorzitter', tekst: moment === 'open' ? `Ik open het debat over ${voorstel.actie} €${voorstel.bedrag} ${voorstel.asset}. ${naamVan(voorstel.door)}, u heeft het woord.` : 'Ik dank de leden. De beraadslaging is gesloten.', bronnen: [], emotie: 'zeker', woord: moment === 'open' ? [voorstel.door] : [] };
        if (!b) return [];
        goedeBeurten.push(b);
        await db.insertMessages([msg('debat', { trader_id: 'voorzitter', text: b.tekst, sources: b.bronnen, action: { emotie: b.emotie, woord: b.woord } })]);
        if (beurtPauze) await sleep(beurtPauze);
        return b.woord;
      };
      let woord = await zegEva('open');
      for (let deel = 1; deel <= DELEN && traderBeurten < MAX_BEURTEN; deel++) {
        let lijst = [];
        try {
          const r = controleerDebat(await llm.vraagJson(debatDeelPrompt(goedeBeurten, actief, { deel, delen: DELEN, woord, aantal: PER_DEEL[deel - 1] }), { maxTokens: 1500, vastDeel: vastDebat, onderdeel: 'debat' }), actief, pakket);
          geweigerd += r.geweigerd; lijst = r.beurten.filter(b => b.id !== 'voorzitter');
        } catch (e) { log(`⚠ debatdeel ${deel} mislukt:`, e.message); }
        if (lijst.length && goedeBeurten.at(-1)?.id === lijst[0].id) { lijst.shift(); geweigerd++; }   // niemand twee keer achter elkaar
        lijst = lijst.slice(0, MAX_BEURTEN - traderBeurten);
        // Strengere bronnencheck: eerst de cijfers, daarna een onafhankelijke controleur
        for (const b of lijst) { const c = cijferCheck(b.tekst, b.bronnen, pakket, toegestaan); if (!c.ok) b.geschrapt = c.reden; }
        const teChecken = lijst.filter(b => !b.geschrapt);
        if (teChecken.length) {
          try {
            verwerkControle(await llm.vraagJson(controlePrompt(teChecken, pakket, actief), { maxTokens: 900, temperature: 0, onderdeel: 'debat' }), teChecken)
              .forEach((o, i) => { if (!o.ok) teChecken[i].geschrapt = o.reden; });
          } catch (e) { log('⚠ bronnencontroleur mislukt, alleen cijfercheck gebruikt:', e.message); }
        }
        for (const b of lijst) {
          if (b.geschrapt) {
            geschrapt++;
            (stats[b.id] ||= { goed: 0, fout: 0 }).geschrapt = (stats[b.id].geschrapt || 0) + 1;
            await db.insertMessages([msg('voorzitter', { trader_id: 'voorzitter', text: `De bijdrage van ${naamVan(b.id)} is geschrapt: ${b.geschrapt}.`, sources: b.bronnen, action: { geschrapt: b.id, tekst: b.tekst } })]);
          } else {
            telBronnen(b.id, b.bronnen); goedeBeurten.push(b); traderBeurten++;
            await db.insertMessages([msg('debat', { trader_id: b.id, text: b.tekst, sources: b.bronnen, action: { emotie: b.emotie } })]);
          }
          if (beurtPauze) await sleep(beurtPauze);
        }
        woord = deel < DELEN ? await zegEva('ingreep') : [];
      }
      await zegEva('slot');
      if (geweigerd) log(`${geweigerd} debatbeurten geweigerd (geen geldige bron of dubbele spreker)`);
      if (geschrapt) log(`${geschrapt} debatbeurten geschrapt door de bronnencheck`);

      // 8. Stemming (de voorzitter stuurt iedereen naar zijn stemhokje)
      await db.updateRound(round.id, { phase: 'stemming' });
      await db.insertMessages([msg('voorzitter', { trader_id: 'voorzitter', text: `De beraadslaging is gesloten. We stemmen geheim over ${voorstel.actie} €${voorstel.bedrag} ${voorstel.asset}. Ik verzoek de leden naar hun stemhokje te gaan.`, action: { fase: 'stemming' } })]);
      // Blind: elke trader stemt in een eigen aanroep (gedeeld deel wordt gecachet)
      // Compact: alleen de bronnen die in het debat genoemd zijn + de koers van de asset op tafel (scheelt kosten)
      const genoemd = new Set(goedeBeurten.flatMap(x => x.bronnen));
      const subset = pakket.filter(x => genoemd.has(x.id) || (x.kind === 'koers' && x.data.sym === voorstel.asset));
      const ctxStem = maakCtx({ traders: actief, pakket: subset, staat, prijzen, recent: [] });
      const vast = stemPromptEnkel(ctxStem, voorstel, goedeBeurten, actief, { name: '', role: '', style: '' }).split('TAAK 3')[0];
      // Elke trader stemt met zijn eigen model. Opus en Fable stemmen met Sonnet (kosten); in de spaarstand stemt Sonnet met Haiku.
      const modelVan = t => { let k = t.model || START_MODEL[t.id] || 'haiku'; if (k === 'opus' || k === 'fable') k = 'sonnet'; if (spaarstand && k === 'sonnet') k = 'haiku'; return k; };
      const stemVan = t => llm.vraagJson(stemPromptEnkel(ctxStem, voorstel, goedeBeurten, actief, t).slice(vast.length), { maxTokens: 700, vastDeel: vast, model: MODELLEN[modelVan(t)].id, onderdeel: 'stemmen' })
        .then(r => ({ ...r, id: t.id })).catch(e => { log(`⚠ stem ${t.id} (${modelVan(t)}) mislukt: ${e.message}`); return { id: t.id }; });
      // Twee rondes: eerst stemmen er 5 (elke zitting een andere groep). Kan de uitslag niet meer veranderen, dan stopt het daar.
      //   gewoon voorstel: 0 van 5 voor → 6 van 10 is onhaalbaar.   regelvoorstel (trend): 0 van 5 tegen → 6 tegen is onhaalbaar.
      const nodig = voorstel.uitPot ? CONFIG.potStemmen : CONFIG.stemmenNodig;
      const volgorde = schud(actief, no), eerste = volgorde.slice(0, 5), tweede = volgorde.slice(5);
      let losse = await Promise.all(eerste.map(stemVan));
      let stemmers = eerste;
      const telVoor = l => controleerStemmen({ stemmen: l }, stemmers, pakket).filter(x => x.stem === 'VOOR').length;
      const voor1 = telVoor(losse), tegen1 = eerste.length - voor1;
      const klaarNa1 = tweede.length && (voorstel.regel ? tegen1 + tweede.length < CONFIG.stemmenNodig : voor1 + tweede.length < nodig);
      if (klaarNa1) {
        await db.insertMessages([msg('voorzitter', { trader_id: 'voorzitter', text: `Eerste stemronde (${eerste.length} van ${actief.length}): ${voor1} voor, ${tegen1} tegen. ${voorstel.regel ? `Er kunnen geen ${CONFIG.stemmenNodig} tegenstemmen meer komen` : `${nodig} stemmen voor is niet meer haalbaar`}, dus de andere ${tweede.length} hoeven niet te stemmen.`, action: { stemronde: 1, voor: voor1, tegen: tegen1, gestopt: true } })]);
      } else if (tweede.length) {
        losse = [...losse, ...(await Promise.all(tweede.map(stemVan)))];
        stemmers = actief;
      }
      const stemmen = controleerStemmen({ stemmen: losse }, stemmers, pakket);
      stemmen.forEach(s => telBronnen(s.id, s.bronnen));
      await db.insertMessages(stemmen.map(s => msg('stem', { trader_id: s.id, text: s.reden, sources: s.bronnen, action: { stem: s.stem, geweigerd: s.geweigerd, bedrag: s.bedrag, kans: s.kans, model: modelVan(actief.find(t => t.id === s.id) || {}) } })));
      voor = stemmen.filter(s => s.stem === 'VOOR').length;
      const tegen = stemmen.length - voor;
      for (const s of stemmen) { const st = stats[s.id] ||= { goed: 0, fout: 0 }; st.voor = (st.voor || 0) + (s.stem === 'VOOR'); st.tegen = (st.tegen || 0) + (s.stem !== 'VOOR'); }
      (staat.pending ||= []).push({ t: nu.toISOString(), asset: voorstel.asset, actie: voorstel.actie, prijs: prijzen[voorstel.asset], votes: stemmen.map(s => ({ id: s.id, stem: s.stem })) });
      onthoudKansen(staat, { stemmen, voorstel, prijs: prijzen[voorstel.asset], nu });
      // Stemgewicht (geleerd): wie vaker gelijk had telt iets zwaarder. Met alle gewichten 1 is dit gewoon tellen.
      const gVoor = gewogenVoor(stemmen, staat.leren?.gewichten), gTegen = stemmen.length - gVoor;
      if (gVoor !== voor) log(`gewogen stemmen: ${voor} voor wordt ${gVoor}`);
      const aangenomen = voorstel.regel ? gTegen < CONFIG.stemmenNodig : gVoor >= nodig;
      Object.assign(bes, { stemmen, stemmers: stemmers.length, nodig, gestopt: !!klaarNa1 });

      // 9. Uitslag
      if (aangenomen) {
        // Het bedrag bepalen de voorstemmers samen: het middelste bedrag (mediaan) van wat zij verstandig vinden
        const bp = bedragUitStemmen(stemmen, voorstel);
        const zeker = voorspeller.aan ? zekerheidFactor(voorstel, openVoorspellingen.find(v => v.asset === voorstel.asset && new Date(v.tot) > nu)) : { factor: 1 };
        const uitTeVoeren = { ...voorstel, rank: markten[voorstel.asset]?.rank, bedrag: plan && voorstel.actie === 'KOOP' ? nepKansBedrag(waarde(staat, prijzen), afstandVoor(voorstel.asset, markten[voorstel.asset]?.rank)) : ['KOOP', 'SHORT'].includes(voorstel.actie) ? Math.round(bp.bedrag * zeker.factor / 5) * 5 : voorstel.bedrag };   // het plan: het bedrag volgt uit de verkoopgrens, net als bij je echte geld
        if (zeker.uitleg) await db.insertMessages([msg('systeem', { text: `Inzet naar zekerheid: ${zeker.uitleg} (€${bp.bedrag} → €${uitTeVoeren.bedrag}).`, action: { zekerheid: zeker.factor } })]);
        const r = voerUit(uitTeVoeren, staat, prijzen, nu);
        if (r.ok) {
          uitkomst = 'UITGEVOERD'; trade = r;
          await db.insertTrade({ round_id: round.id, t: nu.toISOString(), actie: r.actie, asset: r.asset, bedrag: r.bedrag, prijs: r.prijs, qty: r.qty, fee: r.fee, votes_for: voor });
          await db.insertMessages([msg('uitslag', { trader_id: 'voorzitter', text: `${voorstel.regel ? `De trendregel gaat door: ${tegen} van ${stemmers.length} tegen (${CONFIG.stemmenNodig} nodig om af te wijken).` : `Aangenomen met ${voor} van ${stemmers.length}.`} ${r.actie} €${r.bedrag} ${r.asset} uitgevoerd${plan && voorstel.actie === 'KOOP' ? ` (bedrag volgens het plan: bij de verkoopgrens hooguit ${String(ECHT.maxVerliesPerKans * 100).replace('.', ',')}% verlies)` : ''}${!plan && bp.bron === 'stemmers' && ['KOOP', 'SHORT'].includes(voorstel.actie) ? ` (bedrag: het middelste van de voorstemmers, die zaten tussen €${bp.spreiding[0]} en €${bp.spreiding[1]})` : ''}${r.opgehoogd ? `, opgehoogd naar het minimum vanwege de vaste kosten` : ''}.`, action: { uitkomst, voor, bedrag: r.bedrag, voorgesteld: voorstel.bedrag } })]);
          tradeMelding = { titel: `${{ KOOP: 'Gekocht', VERKOOP: 'Verkocht', SHORT: 'Short gegaan', DEKKEN: 'Short gesloten' }[r.actie] || r.actie}: ${r.asset} voor €${Math.round(r.bedrag)}`, tekst: `${voor} van de ${stemmen.length} traders stemden voor.`, prio: 4 };
          // Echt geld: wil je dit ook? Alleen crypto op Bitvavo, binnen je plan (de risicobewaker), pas na jouw tik.
          if (naarJou && ['KOOP', 'VERKOOP'].includes(r.actie)) {
            try {
              const o = bes.echt = await naarEcht({ db, r, voorstel, voor, stemmen, nepWaarde: waarde(staat, prijzen), restNep: (staat.positions?.[r.asset]?.qty || 0) * prijzen[r.asset], stemmers: stemmers.length, bezit: bezitEcht, profiel, markten, signaalVan, bitvavoKoersen, roundId: round.id, nu });
              await db.insertMessages([msg('systeem', { text: o.tekst, action: { echt: o.opdracht ? { opdracht: o.opdracht.id, bedrag: o.opdracht.bedrag } : { reden: o.reden } } })]);
              if (o.opdracht) {
                trade = { ...trade, naarJou: o.opdracht.id };
                tradeMelding = { ...tradeMelding, titel: `${tradeMelding.titel} · wil je dit ook?`, tekst: `${tradeMelding.tekst} Met je echte geld: ${o.wat}. Tik om uit te voeren of af te wijzen.`, url: './#advies' };
              }
            } catch (e) { log('⚠ voorstel voor echt geld mislukt:', e.message); }
          }
        } else {
          uitkomst = 'HUISREGEL';
          await db.insertMessages([msg('uitslag', { trader_id: 'voorzitter', text: `Aangenomen met ${voor} stemmen, maar geblokkeerd: ${r.reden}.`, action: { uitkomst, voor } })]);
        }
      } else {
        uitkomst = 'AFGEWEZEN';
        onthoudAfwijzing(staat, voorstel, prijzen[voorstel.asset], voor, nu);
        await db.insertMessages([msg('uitslag', { trader_id: 'voorzitter', text: voorstel.regel ? `Afgewezen: ${tegen} van ${stemmen.length} stemden tegen de trendregel (${CONFIG.stemmenNodig} nodig om af te wijken).` : `Afgewezen: ${voor} van ${stemmen.length} voor, ${nodig} nodig${voorstel.uitPot ? ' (geld uit de dividendpot)' : ''}${stemmers.length < actief.length ? ` (na de eerste stemronde gestopt)` : ''}.`, action: { uitkomst, voor, tegen, regel: !!voorstel.regel } })]);
      }
      // 9b. Uitleg in gewone taal: waarom, en wat verwachten we (komt in de app en in de melding)
      if (stemmen?.length) {
        uitleg = await maakUitleg(llm, { voorstel: trade ? { ...voorstel, bedrag: trade.bedrag } : voorstel, uitkomst, voor, nodig, totaal: actief.length, stemmen, naamVan,
          koers: marktRows.find(k => k.symbol === voorstel.asset), aanleiding, vraag: vraagA?.tekst?.replace(/^vraag van de eigenaar: /, '') });
        if (uitleg) {
          await db.insertMessages([msg('uitleg', { trader_id: 'voorzitter', text: uitleg.waarom, action: uitleg })]);
          await db.updateRound(round.id, { proposal: { ...voorstel, uitleg_kort: uitleg } });
          if (tradeMelding && uitleg.melding) tradeMelding = { ...tradeMelding, tekst: uitleg.melding + (trade?.voorgelegd ? ' Tik om uit te voeren of af te wijzen.' : '') };
        }
      }
      if (tradeMelding) await push({ ...tradeMelding, db });

    }

    // 9c. Het besluit met het waarom (hoofdstuk 6): gratis, uit wat de verkenner en de stemming al opleverden
    if (vk || voorstel) {
      const bUit = { UITGEVOERD: 'aangenomen', HUISREGEL: 'geblokkeerd', AFGEWEZEN: bes.gestopt ? 'gestopt' : 'afgewezen' }[uitkomst] || 'overgeslagen';
      const ding = voorstel || bes.kans || (vk ? [...vk.tegen].filter(t => !t.geblokkeerd).sort((a, b) => b.ev - a.ev)[0] : null);
      const sig = ding ? signaalVan(ding.asset, ding.actie === 'VERKOOP' ? 'neer' : 'op') : [];
      const rij = besluitVanZitting({ roundId: round.id, nu, voorstel, kans: bes.kans, beste: bes.kans ? null : ding, uitkomst: bUit, stemmen: bes.stemmen, stemmers: bes.stemmers, nodig: bes.nodig, voor, gestopt: bes.gestopt,
        traders: actief, uitleg, trade, echt: bes.echt, signalen: sig, prijs: ding ? prijzen[ding.asset] ?? ding.prijs ?? null : null,
        overgeslagenReden: bUit === 'overgeslagen' ? geenTekst : null });
      if (rij.asset) await bewaarBesluit(db, rij);
    }

    // 10. Opslaan (met de koersen van nu, zodat de zittingscheck kan zien wat er sindsdien bewoog)
    await boekKosten();
    staat.laatsteZitting = { t: nu.toISOString(), prijzen: { ...prijzen }, vangnet: Object.entries(staat.positions || {}).filter(([s, p]) => { const r = p.qty * (prijzen[s] || 0) / p.cost - 1; return p.cost > 0 && (r <= CONFIG.stopLoss + 0.02 || r >= CONFIG.winstDoel - 0.02); }).map(([s]) => s) };
    const v = waarde(staat, prijzen), b = benchWaarde(staat, prijzen);
    bewaarIn(staat); await db.saveState(staat);
    await db.insertSnapshot({ t: nu.toISOString(), value: round2(v), cash: round2(staat.cash), bench: round2(b) });
    await db.upsertTraders(actief.map(t => ({
      id: t.id, goed: (t.goed || 0) + (stats[t.id]?.goed || 0), fout: (t.fout || 0) + (stats[t.id]?.fout || 0),
      voor: (t.voor || 0) + (stats[t.id]?.voor || 0), tegen: (t.tegen || 0) + (stats[t.id]?.tegen || 0), bronnen: (t.bronnen || 0) + (bronTeller[t.id] || 0),
      geschrapt: (t.geschrapt || 0) + (stats[t.id]?.geschrapt || 0),
    })));
    await db.updateRound(round.id, { status: 'klaar', phase: 'klaar', outcome: uitkomst, votes_for: voor, trade, finished_at: new Date().toISOString() });
    log(`ronde ${no} klaar: ${uitkomst}${voor != null ? ` (${voor} voor)` : ''} · waarde €${v.toFixed(2)} · vasthouden €${b.toFixed(2)} · AI-calls ${llm.verbruik.calls}, tokens in ${llm.verbruik.input} uit ${llm.verbruik.output}`);
    await vg.stop();
    return { no, uitkomst, voor, waarde: v, bench: b, trade, uitleg };
  } catch (e) {
    await vg.stop();
    await db.updateRound(round.id, { status: 'fout', phase: 'fout', error: String(e.message).slice(0, 500), finished_at: new Date().toISOString() });
    await boekKosten().catch(() => {});
    bewaarIn(staat); await db.saveState(staat);
    await push({ titel: 'Zitting mislukt', tekst: 'Er ging iets mis. Bij de volgende check probeert Hamerslag het opnieuw.', prio: 5 });
    throw e;
  }
}

const fin = v => (Number.isFinite(v) ? v : null);
const actieWoord = a => ({ KOOP: 'kopen', VERKOOP: 'verkopen', SHORT: 'short gaan op', DEKKEN: 'short sluiten op' }[a] || String(a).toLowerCase());

// Extra bronnen voor een vaste zitting (gratis, geen sleutel): echte dagkoersen en wedmarkten
export async function haalExtraBronnen({ radar, nu }) {
  const [dag, wed] = await Promise.all([
    fetchDagkoersen(radar.map(sym => ({ symbol: sym, kind: vindAsset(sym)?.soort === 'crypto' ? 'crypto' : 'aandeel' }))).catch(() => ({})),
    fetchWedmarkten({ nu }).catch(() => []),
  ]);
  return { dag, wed };
}

// De radar: welke assets krijgen de traders deze ronde te zien? (max RADAR_MAX)
// 1. wat we bezitten, 2. assets uit het spoednieuws en het nieuws, 3. grootste bewegers, 4. de grote namen.
export function kiesRadar(ruw, staat, spoed, agenda = null, { focus = [], max = RADAR_MAX } = {}) {
  const beschikbaar = new Set(ruw.koersen.map(k => k.sym));
  const lijst = [];
  const voeg = s => { if (beschikbaar.has(s) && !lijst.includes(s) && lijst.length < max) lijst.push(s); };
  (agenda || []).map(k => k.asset).forEach(voeg);
  focus.forEach(voeg);
  bezitVan(staat).forEach(voeg);
  (spoed?.assets || []).forEach(voeg);
  ruw.nieuws.slice().sort((a, b) => b.belang - a.belang).flatMap(n => n.assets || []).forEach(voeg);
  (ruw.cijfers || []).filter(c => (new Date(c.datum) - Date.now()) < 2 * 864e5).forEach(c => voeg(c.sym));   // cijfers binnen 2 dagen
  const bewegers = ruw.koersen.filter(k => Number.isFinite(k.chg24h)).sort((a, b) => Math.abs(b.chg24h) - Math.abs(a.chg24h));
  bewegers.slice(0, 8).forEach(k => voeg(k.sym));
  ['BTC', 'ETH', 'SPY', 'QQQ', 'GLD', 'SOL', 'NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMZN', 'GOOGL', 'META', 'XRP', 'ASML'].forEach(voeg);
  bewegers.forEach(k => voeg(k.sym));
  return lijst;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  ronde().catch(e => { console.error('Ronde mislukt:', e.message); process.exit(1); });
}
