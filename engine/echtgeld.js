// Echt geld: het parlement belegt jouw geld op Bitvavo, volgens het plan (kern + actief deel + euro-buffer).
//
//   Kern       alleen Bitcoin, 50%. Wordt meteen opgebouwd en 1× per maand bijgesteld (5%-punt afwijking).
//   Actief     hoogstens 30%: hier handelen de traders, in andere munten (elk ≤ 10%, hoogstens 4 tegelijk).
//   Buffer     altijd minstens 10% in euro.
//
// Een voorstel van het parlement moet door vijf poorten: minstens 2 van de 5 signalen (trend, RSI, nieuws, angstmeter,
// dagvoorspelling), een stop en doel (doel ≥ 2× stop), 6 van de 10 stemmen (7 bij > €200 of een munt buiten de top 10),
// de risicobewaker (deze code: alle regels, gratis en streng) en jouw tik in de app.
//
// Verder: de maatstaf (alles op dag 1 in Bitcoin en niets meer doen), de noodrem bij 15% verlies,
// een grafiekpunt per uur en elke zondag een weekoverzicht.

import { CONFIG, ECHT, ADVIES, vindAsset } from './config.js';
import { standUitBezit, koopRuimte, grenzen, isKern, maakOpdracht, magUitvoeren } from './uitvoeren.js';

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const eur = v => `€${Number(v || 0).toLocaleString('nl-NL', { minimumFractionDigits: Math.abs(v) < 100 ? 2 : 0, maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 })}`;
const pct = v => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1).replace('.', ',')}%`;
const r2 = v => Math.round(v * 100) / 100;

export const echtAan = (profiel, bezit) => magUitvoeren(profiel, bezit) && profiel?.parlement === true;

// Nederlandse tijd: datum, weekdag (0 = zondag), uur en maand
export function nlTijd(nu = new Date()) {
  const d = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false, weekday: 'short' }).formatToParts(nu).map(p => [p.type, p.value]));
  return { datum: `${d.year}-${d.month}-${d.day}`, maand: `${d.year}-${d.month}`, uur: Number(d.hour) % 24, weekdag: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(d.weekday) };
}

// ---------- De vijf signalen ----------
// richting 'op' (kopen) of 'neer' (verkopen). Geeft de signalen die meedoen, met een korte uitleg.
export function signalen({ asset, richting, markt = {}, dag = null, angst = null, nieuws = [], voorspellingen = [], nu = new Date() }) {
  const m = markt[asset] || {}, op = richting === 'op', uit = [];
  const chg7 = m.chg7d != null ? Number(m.chg7d) : null;
  // 1. trend: de langere termijn (50-dagen gemiddelde) als we die hebben, anders de korte trend; plus de week
  if (dag?.boven50 != null) { if (op ? dag.boven50 && chg7 > 0 : !dag.boven50) uit.push({ id: 'trend', tekst: op ? 'boven het 50-dagen gemiddelde en de week omhoog' : 'onder het 50-dagen gemiddelde' }); }
  else if (op ? m.trend === 'stijgend' && chg7 > 0 : m.trend === 'dalend' && chg7 < 0) uit.push({ id: 'trend', tekst: op ? 'trend omhoog, de week ook' : 'trend omlaag, de week ook' });
  // 2. koersdruk (RSI)
  const rsi = dag?.rsi ?? (m.rsi != null ? Number(m.rsi) : null);
  if (rsi != null && (op ? rsi < 35 : rsi > 70)) uit.push({ id: 'rsi', tekst: `RSI ${Math.round(rsi)} (${op ? 'hard gezakt' : 'oververhit'})` });
  // 3. belangrijk nieuws over deze munt, laatste 24 uur
  const naam = String(vindAsset(asset)?.naam || m.name || '').toLowerCase();
  const kop = nieuws.find(n => (n.belang || 0) >= 4 && nu - new Date(n.tijd || 0) < 864e5 && ((n.assets || []).includes(asset) || (naam && String(n.titel || '').toLowerCase().includes(naam))));
  if (kop) uit.push({ id: 'nieuws', tekst: `nieuws: ${String(kop.titel).slice(0, 80)}` });
  // 4. angstmeter
  if (angst?.waarde != null && (op ? angst.waarde <= 25 : angst.waarde >= 75)) uit.push({ id: 'stemming', tekst: `angstmeter ${angst.waarde} (${op ? 'extreme angst' : 'extreme hebzucht'})` });
  // 5. dagvoorspelling: minstens 60% en beter dan normaal
  const v = voorspellingen.find(x => x.asset === asset && x.richting === (op ? 'OP' : 'NEER') && new Date(x.tot) > nu && x.kans >= 60 && (x.basiskans == null || x.kans > x.basiskans));
  if (v) uit.push({ id: 'voorspelling', tekst: `dagvoorspelling ${v.kans}% ${op ? 'omhoog' : 'omlaag'}` });
  return uit;
}

// ---------- Je echte bezit als 'staat' (zodat het debat het kan lezen) ----------
export function staatUitBezit(bezit = {}) {
  const positions = {};
  for (const p of (bezit.posities || []).filter(p => p.waar === 'Bitvavo')) positions[p.sym] = { qty: p.aantal, cost: p.gemPrijs ? p.gemPrijs * p.aantal : (p.waarde || 0) };
  return { cash: bezit.bitvavo?.eur || 0, positions, shorts: {}, pot: 0 };
}

export const stemmenNodigEcht = (voorstel, markt = {}) => (voorstel.bedrag > ECHT.extraStemBoven || (markt[voorstel.asset]?.rank ?? 999) > ECHT.topRank) ? 7 : 6;

// De context voor het parlement: dezelfde traders, bronnen en bronregel, maar met jouw echte geld en het plan.
export function contextEcht(basisContext, { bezit, profiel, stand, recentOpdrachten = [] }) {
  const i = basisContext.indexOf('\n\nPORTEFEUILLE:'), j = basisContext.indexOf('RECENTE BESLUITEN:');
  if (i < 0 || j < 0) throw new Error('context onverwacht van vorm');
  const kop = basisContext.slice(0, i).replace(/^HET AI-PARLEMENT:[^\n]*/, `HET AI-PARLEMENT: ${basisContext.match(/^HET AI-PARLEMENT: (\d+)/)?.[1] || 10} professionele traders beleggen samen het ECHTE geld van de eigenaar op Bitvavo (alleen crypto tegen euro). Elk besluit gaat als voorstel naar de eigenaar, die zelf op Uitvoeren drukt.`);
  const pos = (bezit.posities || []).filter(p => p.waar === 'Bitvavo');
  const regel = p => `- ${p.sym}: ${eur(p.waarde || 0)} (${stand.basis ? Math.round((p.waarde || 0) / stand.basis * 100) : 0}% van totaal)${p.gemPrijs ? `, gekocht voor gemiddeld ${eur(p.gemPrijs)}, resultaat ${pct(p.winst || 0)}` : ''}`;
  const kern = pos.filter(p => isKern(p.sym)), actief = pos.filter(p => !isKern(p.sym));
  const g = grenzen(profiel);
  const week = recentOpdrachten.filter(o => o.soort === 'actief' && o.kant === 'koop' && ['uitgevoerd', 'bezig', 'akkoord', 'voorstel'].includes(o.status));
  const tekst = `

ECHTE PORTEFEUILLE (Bitvavo): totaal ${eur(stand.basis)}, waarvan ${eur(stand.vrijEur)} vrij in euro.${bezit.maatstaf ? ` Ingelegd: ${eur(bezit.maatstaf.inleg)} (resultaat ${pct(stand.basis / bezit.maatstaf.inleg - 1)}).` : ''}
KERN (volgt het plan, NIET door het parlement verhandeld): doel Bitcoin ${ECHT.kern.BTC * 100}% en Ethereum ${ECHT.kern.ETH * 100}%.
${kern.map(regel).join('\n') || '- nog niets'}
ACTIEF DEEL (jullie terrein, hoogstens ${ECHT.actiefDeel * 100}% = ${eur(ECHT.actiefDeel * stand.basis)}; nu ${eur(stand.actief)}):
${actief.map(regel).join('\n') || '- nog niets'}
${stand.noodrem ? '\nNOODREM STAAT AAN: de portefeuille staat meer dan 15% onder de inleg. Er wordt NIETS gekocht; alleen verkopen of niets doen.\n' : ''}
HET PLAN EN DE REGELS (echt geld, gemiddeld risico${profiel.risico ? `; profiel van de eigenaar: ${profiel.risico}` : ''}):
- Alleen KOOP of VERKOOP van crypto die op Bitvavo staat. Geen SHORT, geen DEKKEN, geen aandelen of ETF's, geen dividendpot. BTC en ETH niet: die horen bij de kern.
- KOOP: €${ECHT.minTrade} tot ${eur(Math.min(g.perOrder, ECHT.maxAnderMunt * stand.basis))}. Hoogstens ${ECHT.maxAnderMunt * 100}% van het totaal in één munt, hoogstens ${ECHT.maxActieveMunten} munten tegelijk in het actieve deel, hoogstens ${ECHT.maxAankopenPerWeek} aankopen per week (nu ${week.length}), en altijd ${ECHT.buffer * 100}% in euro laten staan.
- Een voorstel heeft minstens ${ECHT.minSignalen} van deze 5 signalen in dezelfde richting nodig, anders wordt het niet in stemming gebracht: (1) trend, (2) RSI onder 35 voor kopen of boven 70 voor verkopen, (3) belangrijk nieuws van de laatste 24 uur over de munt, (4) angstmeter op extreme angst (kopen) of extreme hebzucht (verkopen), (5) dagvoorspelling van minstens 60% in die richting. Noem in je uitleg welke signalen je ziet.${CONFIG.voorspellerPauze ? ' LET OP: de dagvoorspeller staat op pauze, dus signaal (5) bestaat nu niet: het is minstens 2 van de 4.' : ''}
- Bij KOOP: geef "stop" en "doel" in procenten. Het doel is minstens 2× de stop (standaard stop ${ECHT.stop * 100} en doel ${ECHT.doel * 100}). De stop wordt een echte order op Bitvavo.
- Stemmen: 6 van de 10 voor, 7 bij meer dan €${ECHT.extraStemBoven} of een munt buiten de top ${ECHT.topRank}.
- Kosten ± 0,25% per order (heen en terug 0,5%): een trade moet dat terugverdienen. Dezelfde munt niet binnen ${ECHT.afkoelUren} uur opnieuw.
- NIKS doen is vaak het beste besluit. Liever 1 goede trade per week dan elke dag een twijfelachtige.

`;
  return kop + tekst + basisContext.slice(j);
}

// De risicobewaker: mag dit voorstel in stemming? (null = ja, anders de reden). Gebruikt in kiesVoorstel.
export function risicobewaker({ bezit, profiel, stand, markt, opdrachten = [], signaalVan, bitvavoMarkten = null, nu = new Date() }) {
  const g = grenzen(profiel);
  const sinds = t => nu - new Date(t);
  return (actie, asset, _staat, _prijzen, uitPot, bedrag = ECHT.minTrade) => {
    if (!['KOOP', 'VERKOOP'].includes(actie)) return 'met echt geld alleen kopen of verkopen';
    if (uitPot) return 'geen dividendpot bij echt geld';
    const a = vindAsset(asset), m = markt[asset];
    if ((a?.soort || m?.kind) !== 'crypto') return 'alleen crypto (Bitvavo)';
    if (bitvavoMarkten && !bitvavoMarkten.has(asset)) return `${asset} staat niet op Bitvavo`;
    if (isKern(asset)) return `${asset} hoort bij de kern en volgt het plan`;
    if (opdrachten.some(o => o.asset === asset && ['voorstel', 'akkoord', 'bezig'].includes(o.status))) return `er staat al een voorstel voor ${asset} open`;
    if (opdrachten.some(o => o.asset === asset && o.status === 'uitgevoerd' && sinds(o.uitgevoerd_at || o.t) < ECHT.afkoelUren * 3600e3)) return `${asset} is de afgelopen ${ECHT.afkoelUren} uur al verhandeld`;
    if (actie === 'VERKOOP' && !(stand.munt[asset] > 0)) return `geen ${asset} in bezit`;
    if (actie === 'KOOP') {
      if (stand.noodrem) return 'de noodrem staat aan: niets kopen';
      const actieveMunten = Object.keys(stand.munt).filter(s => !isKern(s) && stand.munt[s] >= 5);
      if (!actieveMunten.includes(asset) && actieveMunten.length >= ECHT.maxActieveMunten) return `al ${ECHT.maxActieveMunten} munten in het actieve deel`;
      const week = opdrachten.filter(o => o.soort === 'actief' && o.kant === 'koop' && ['uitgevoerd', 'bezig', 'akkoord', 'voorstel'].includes(o.status) && sinds(o.t) < 7 * 864e5).length;
      if (week >= ECHT.maxAankopenPerWeek) return `al ${ECHT.maxAankopenPerWeek} aankopen deze week`;
      const r = koopRuimte({ gevraagd: Math.max(bedrag, ECHT.minTrade), sym: asset, soort: 'actief', g, gekocht: 0, stand });
      if (r.bedrag < ECHT.minTrade) return `geen ruimte voor €${ECHT.minTrade}: ${r.reden}`;
    }
    const sig = signaalVan(asset, actie === 'KOOP' ? 'op' : 'neer');
    if (sig.length < ECHT.minSignalen) return `te weinig signalen (${sig.length} van ${CONFIG.voorspellerPauze ? 4 : 5}, minstens ${ECHT.minSignalen} nodig)`;
    return null;
  };
}

// Na een aangenomen stemming: het voorstel voor jou klaarzetten (met bedrag binnen de grenzen, stop en doel)
export async function parlementOpdracht({ db, voorstel, bedrag, voor, nodig, prijs, bezit, profiel, roundId, signaalLijst = [], bron = null, nu = new Date() }) {
  const stand = standUitBezit(bezit, profiel);
  const rij = { soort: 'actief', bron: bron || `Parlement ${voor}/10`, round_id: roundId, asset: voorstel.asset, prijs };
  if (voorstel.actie === 'KOOP') {
    const r = koopRuimte({ gevraagd: bedrag, sym: voorstel.asset, soort: 'actief', g: grenzen(profiel), gekocht: 0, stand });
    const stopPct = Math.min(0.25, Math.max(0.03, (voorstel.stop || ECHT.stop * 100) / 100));
    const doelPct = Math.max(2 * stopPct, (voorstel.doel || ECHT.doel * 100) / 100);
    Object.assign(rij, { kant: 'koop', bedrag: Math.floor(r.bedrag), stop: r2(prijs * (1 - stopPct)), doel: r2(prijs * (1 + doelPct)), reden: r.reden && r.bedrag < bedrag ? `Verlaagd van ${eur(bedrag)}: ${r.reden}.` : null });
    if (rij.bedrag < ECHT.minTrade) return null;
  } else {
    const waarde = stand.munt[voorstel.asset] || 0;
    if (!(waarde > 0)) return null;
    const alles = bedrag >= waarde * 0.95;
    Object.assign(rij, { kant: 'verkoop', alles, bedrag: alles ? r2(waarde) : Math.floor(bedrag) });
  }
  rij.signalen = signaalLijst.map(s => s.tekst);
  return maakOpdracht(db, rij, nu);
}

// ---------- De kern: meteen opbouwen, en 1× per maand terug naar de verdeling ----------
export async function kernCheck({ db, push, bezit, profiel, nu = new Date() }) {
  const stand = standUitBezit(bezit, profiel);
  if (!(stand.basis > 0)) return [];
  const t = nlTijd(nu), kern = bezit.kern || {};
  const opdrachten = await db.opdrachtenSinds(new Date(nu - 40 * 864e5).toISOString()).catch(() => []);
  const uit = [];
  for (const [sym, doel] of Object.entries(ECHT.kern)) {
    const pos = (bezit.posities || []).find(p => p.sym === sym && p.waar === 'Bitvavo');
    const prijs = pos?.prijs || bezit.prijzen?.[sym];
    if (!(prijs > 0)) continue;
    if (opdrachten.some(o => o.asset === sym && ['voorstel', 'akkoord', 'bezig'].includes(o.status))) continue;
    const verschil = doel * stand.basis - (stand.munt[sym] || 0);
    const laatste = opdrachten.filter(o => o.asset === sym && o.soort === 'kern').sort((a, b) => b.id - a.id)[0];
    const opbouw = (stand.munt[sym] || 0) < doel * stand.basis * 0.5 && (!laatste || nu - new Date(laatste.t) > 864e5);   // nog niet opgebouwd: elke dag een nieuwe kans
    const maandelijks = kern[`maand${sym}`] !== t.maand && Math.abs(verschil) >= Math.max(ECHT.minTrade, ECHT.herbalanceer * stand.basis);
    if (!opbouw && !maandelijks) { if (kern[`maand${sym}`] !== t.maand) kern[`maand${sym}`] = t.maand; continue; }
    kern[`maand${sym}`] = t.maand;
    if (verschil > 0) {
      const r = koopRuimte({ gevraagd: verschil, sym, soort: 'kern', g: grenzen(profiel), gekocht: 0, stand });
      if (r.bedrag < ECHT.minTrade) continue;
      uit.push(await maakOpdracht(db, { soort: 'kern', bron: opbouw ? 'Kern opbouwen' : 'Kern bijstellen', asset: sym, kant: 'koop', bedrag: Math.floor(r.bedrag), prijs, reden: r.reden && r.bedrag < verschil ? `Minder dan het doel: ${r.reden}.` : null }, nu));
      stand.vrijEur -= r.bedrag; stand.munt[sym] = (stand.munt[sym] || 0) + r.bedrag;
    } else if (-verschil >= ECHT.minTrade) {
      uit.push(await maakOpdracht(db, { soort: 'kern', bron: 'Kern bijstellen', asset: sym, kant: 'verkoop', alles: false, bedrag: Math.floor(-verschil), prijs }, nu));
    }
  }
  bezit.kern = kern;
  if (uit.length) {
    const tekst = uit.map(o => `${o.kant === 'koop' ? 'koop' : 'verkoop'} ${eur(o.bedrag)} ${o.asset}`).join(' en ');
    await push?.({ titel: uit.some(o => o.bron === 'Kern opbouwen') ? 'Kern opbouwen' : 'Kern bijstellen', tekst: `Volgens plan: ${tekst}. Tik om uit te voeren of af te wijzen.`, url: './#advies', prio: 4, db });
    log(`kern: ${tekst}`);
  }
  return uit;
}

// ---------- Maatstaf, noodrem, grafiek en weekoverzicht ----------
export function maatstafWaarde(m, prijzen) {
  if (!m?.units) return null;
  let v = 0;
  for (const [sym, n] of Object.entries(m.units)) { if (!(prijzen[sym] > 0)) return null; v += n * prijzen[sym]; }
  return r2(v);
}

export async function echtBijhouden({ db, push, bezit, profiel, nu = new Date() }) {
  const stand = standUitBezit(bezit, profiel);
  const prijzen = Object.fromEntries((bezit.posities || []).filter(p => p.prijs).map(p => [p.sym, p.prijs]).concat(Object.entries(bezit.prijzen || {})));
  if (!(stand.basis > 0) || !prijzen.BTC || !prijzen.ETH) return {};
  const inleg = Number(bezit.aankoop?.inleg) > 0 ? Number(bezit.aankoop.inleg) : null;
  // 1. maatstaf: op dag 1 alles in Bitcoin (ECHT.maatstaf). Nieuwe stortingen gaan er tegen de koers van dat moment bij.
  let m = bezit.maatstaf;
  // Plan veranderd (bijv. van BTC/ETH naar alleen Bitcoin)? Dan opnieuw beginnen met de nieuwe verdeling.
  const zelfde = m?.units && Object.keys(m.units).sort().join() === Object.keys(ECHT.maatstaf).sort().join();
  if (m && !zelfde) { log('maatstaf: plan veranderd, opnieuw gestart'); m = null; }
  if (!m) {
    const start = inleg || stand.basis;
    m = { t: nu.toISOString(), inleg: r2(start), units: Object.fromEntries(Object.entries(ECHT.maatstaf).map(([s, f]) => [s, start * f / prijzen[s]])) };
    log(`maatstaf gestart: ${eur(start)}`);
  } else if (inleg && Math.abs(inleg - m.inleg) >= 1) {
    const erbij = inleg - m.inleg;
    if (erbij > 0) for (const [s, f] of Object.entries(ECHT.maatstaf)) m.units[s] += erbij * f / prijzen[s];
    else { const f = inleg / m.inleg; for (const s of Object.keys(m.units)) m.units[s] *= f; }
    m.inleg = r2(inleg);
  }
  bezit.maatstaf = m;
  const bench = maatstafWaarde(m, prijzen), resultaat = stand.basis / m.inleg - 1;
  // 2. noodrem
  const nr = bezit.noodrem || { aan: false };
  if (!nr.aan && resultaat <= ECHT.noodrem) {
    bezit.noodrem = { aan: true, t: nu.toISOString() };
    await push?.({ titel: 'Noodrem: er wordt niets meer gekocht', tekst: `Je portefeuille staat ${pct(resultaat)} ten opzichte van je inleg (${eur(stand.basis)} van ${eur(m.inleg)}). Hamerslag koopt niets meer tot het herstelt. Jij beslist: vraag advies in de app.`, url: './#advies', prio: 5, db });
  } else if (nr.aan && resultaat > ECHT.noodremUit) bezit.noodrem = { aan: false, t: nu.toISOString() };
  // 3. grafiekpunt (elk uur)
  if (!bezit.laatsteSnapshot || nu - new Date(bezit.laatsteSnapshot) >= 55 * 60e3) {
    // In je eigen bezit, niet in de tabel snapshots: daar staat de grafiek van het nepgeld (de proef)
    bezit.grafiek = [...(bezit.grafiek || []), { t: nu.toISOString(), value: r2(stand.basis), cash: r2(stand.vrijEur), bench }].slice(-24 * 120);
    bezit.laatsteSnapshot = nu.toISOString();
  }
  // 4. weekoverzicht: zondag vanaf 10 uur
  const t = nlTijd(nu);
  if (t.weekdag === 0 && t.uur >= 10 && bezit.weekrapport?.datum !== t.datum) {
    const sinds = new Date(nu - 7 * 864e5).toISOString();
    const deze = (await db.opdrachtenSinds(sinds).catch(() => [])).filter(o => o.status === 'uitgevoerd');
    const kosten = deze.reduce((a, o) => a + (Number(o.resultaat?.kosten) || 0), 0);
    const vorige = bezit.weekrapport?.waarde;
    const verschil = bench != null ? stand.basis - bench : null;
    await push?.({ titel: `Week: ${eur(stand.basis)} (${pct(resultaat)})`, tekst: `${vorige ? `Deze week ${pct(stand.basis / vorige - 1)}. ` : ''}${verschil != null ? `Niets doen (alles in Bitcoin) had ${eur(bench)} opgeleverd: ${verschil >= 0 ? '+' : '−'}${eur(Math.abs(verschil))} voor het parlement. ` : ''}${deze.length} trade${deze.length === 1 ? '' : 's'}, ${eur(kosten)} kosten.`, url: './#echt', prio: 3, db });
    bezit.weekrapport = { datum: t.datum, waarde: r2(stand.basis) };
  }
  return { bench, resultaat };
}

// ---------- Wil je dit ook? ----------
// De zitting handelt met nepgeld (de proef). Is een KOOP of VERKOOP aangenomen en staat 'parlement' aan in je profiel,
// dan maken we hetzelfde besluit klaar voor je echte geld: naar verhouding (10% van het nepgeld = 10% van je Bitvavo-geld),
// binnen je plan (de risicobewaker) en pas na jouw tik.
export async function naarEcht({ db, r, voorstel, voor, stemmers = 10, nepWaarde, restNep = 0, bezit, profiel, markten, signaalVan, bitvavoKoersen, roundId, nu = new Date() }) {
  const stand = standUitBezit(bezit, profiel);
  const opdrachten = await db.opdrachtenSinds(new Date(nu - 8 * 864e5).toISOString()).catch(() => []);
  let koersen = null;
  try { koersen = await bitvavoKoersen?.(); } catch { /* de order controleert het later */ }
  const bewaker = risicobewaker({ bezit, profiel, stand, markt: markten, opdrachten, signaalVan, bitvavoMarkten: koersen ? new Set(Object.keys(koersen)) : null, nu });
  const bedrag = r.actie === 'KOOP'
    ? Math.round((nepWaarde > 0 ? r.bedrag / nepWaarde : 0) * stand.basis / 5) * 5
    : (stand.munt[r.asset] || 0) * (restNep > 1 ? r.bedrag / (r.bedrag + restNep) : 1);
  const reden = bewaker(r.actie, r.asset, null, null, false, bedrag);
  if (reden) return { reden, tekst: `Niet voorgelegd voor je echte geld: ${reden}.` };
  const prijs = Number(koersen?.[r.asset]?.prijs) || r.prijs;
  const sig = signaalVan(r.asset, r.actie === 'KOOP' ? 'op' : 'neer');
  const bron = voorstel.regel ? `Trendregel (${stemmers - voor}/${stemmers} tegen)` : `Parlement ${voor}/${stemmers}`;
  const o = await parlementOpdracht({ db, voorstel: { ...voorstel, actie: r.actie, asset: r.asset }, bedrag, voor, prijs, bezit, profiel, roundId, signaalLijst: sig, bron, nu });
  if (!o) return { reden: 'geen ruimte binnen het plan', tekst: 'Niet voorgelegd voor je echte geld: geen ruimte binnen het plan.' };
  const wat = o.kant === 'koop' ? `koop €${Math.round(o.bedrag)} ${o.asset}` : o.alles ? `verkoop al je ${o.asset}` : `verkoop €${Math.round(o.bedrag)} ${o.asset}`;
  return { opdracht: o, wat, tekst: `Voorgelegd voor je echte geld: ${wat}${o.stop ? ` (stop-loss €${o.stop}, doel €${o.doel})` : ''}. Pas na jouw tik.${o.reden ? ` ${o.reden}` : ''}` };
}
