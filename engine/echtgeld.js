// Echt geld: Hamerslag beheert jouw geld op Bitvavo volgens het plan (spaarpot + kansen + euro). Zie config.js (ECHT).
//
// Een kans moet door vijf poorten: minstens 2 van de 4 signalen (trend, RSI, nieuws, angstmeter), de rekensom van de
// verkenner, 6 van de 10 stemmen (7 bij > €200 of een munt buiten de top 10), de risicobewaker (deze code: alle regels,
// gratis en streng) en jouw tik in de app. Het bedrag volgt uit de verkoopgrens: daar verlies je hooguit 3% van je totaal (ECHT.maxVerliesPerKans).
//
// Verder: de maatstaf (alles op dag 1 in Bitcoin en niets meer doen), de noodrem bij 25% verlies,
// een grafiekpunt per uur en elke zondag een weekoverzicht. De spaarpot zelf staat in spaarpot.js.

import { CONFIG, ECHT, ADVIES, vindAsset } from './config.js';
import { standUitBezit, koopRuimte, grenzen, isKern, maakOpdracht, magUitvoeren, gekochtDezeWeek } from './uitvoeren.js';
import { spaarpotVerdeling, spaarpotTekst } from './plan.js';
import { inlegVan } from './spaarpot.js';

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

// ---------- De signalen: trend, RSI, nieuws, angstmeter (+ de dagvoorspelling, alleen als de voorspeller niet op pauze staat) ----------
export const aantalSignalen = () => CONFIG.voorspellerPauze ? 4 : 5;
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
  // 5. dagvoorspelling: minstens 60% en beter dan normaal (zolang de voorspeller op pauze staat telt hij niet mee)
  const v = !CONFIG.voorspellerPauze && voorspellingen.find(x => x.asset === asset && x.richting === (op ? 'OP' : 'NEER') && new Date(x.tot) > nu && x.kans >= 60 && (x.basiskans == null || x.kans > x.basiskans));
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

// Verkoopgrens van een kans: 10% onder de hoogste koers voor een top 10-munt, anders 15%
export const grensAfstand = (asset, markt = {}) => ((markt[asset]?.rank ?? vindAsset(asset)?.rank ?? 999) <= ECHT.topRank ? ECHT.verkoopgrens.top10 : ECHT.verkoopgrens.anders);
// Bedrag per kans: bij de verkoopgrens verlies je hooguit ECHT.maxVerliesPerKans (3%) van je totaal (−10% → groter bedrag dan −15%)
export const kansBedrag = (basis, afstand) => Math.floor(ECHT.maxVerliesPerKans * basis / afstand);

// De context voor het parlement: dezelfde traders, bronnen en bronregel, maar met jouw echte geld en het plan.
export function contextEcht(basisContext, { bezit, profiel, stand, recentOpdrachten = [] }) {
  const i = basisContext.indexOf('\n\nPORTEFEUILLE:'), j = basisContext.indexOf('RECENTE BESLUITEN:');
  if (i < 0 || j < 0) throw new Error('context onverwacht van vorm');
  const kop = basisContext.slice(0, i).replace(/^HET AI-PARLEMENT:[^\n]*/, `HET AI-PARLEMENT: ${basisContext.match(/^HET AI-PARLEMENT: (\d+)/)?.[1] || 10} professionele traders beleggen samen het ECHTE geld van de eigenaar op Bitvavo (alleen crypto tegen euro). Elk besluit gaat als voorstel naar de eigenaar, die zelf op Ja drukt.`);
  const pos = (bezit.posities || []).filter(p => p.waar === 'Bitvavo');
  const regel = p => `- ${p.sym}: ${eur(p.waarde || 0)} (${stand.basis ? Math.round((p.waarde || 0) / stand.basis * 100) : 0}% van totaal)${p.gemPrijs ? `, gekocht voor gemiddeld ${eur(p.gemPrijs)}, resultaat ${pct(p.winst || 0)}` : ''}`;
  const kern = pos.filter(p => isKern(p.sym)), actief = pos.filter(p => !isKern(p.sym));
  const week = recentOpdrachten.filter(o => o.soort === 'actief' && o.kant === 'koop' && ['uitgevoerd', 'bezig', 'akkoord', 'voorstel'].includes(o.status));
  const inleg = inlegVan(bezit);
  const tekst = `

ECHTE PORTEFEUILLE (Bitvavo): totaal ${eur(stand.basis)}, waarvan ${eur(stand.vrijEur)} vrij in euro.${inleg ? ` Ingelegd: ${eur(inleg)} (resultaat ${pct(stand.basis / inleg - 1)}).` : ''}
SPAARPOT (${ECHT.spaarpot * 100}% van het totaal, volgt het plan, NIET door het parlement verhandeld): ${spaarpotTekst()}.
${kern.map(regel).join('\n') || '- nog niets'}
KANSEN (jullie terrein, hoogstens ${ECHT.actiefDeel * 100}% = ${eur(ECHT.actiefDeel * stand.basis)}; nu ${eur(stand.actief)}):
${actief.map(regel).join('\n') || '- nog niets'}
${stand.noodrem ? `\nNOODREM STAAT AAN: de portefeuille staat meer dan ${Math.round(-ECHT.noodrem * 100)}% onder de inleg. Er wordt NIETS gekocht; alleen verkopen of niets doen.\n` : ''}
HET PLAN EN DE REGELS (echt geld${profiel.risico ? `; profiel van de eigenaar: ${profiel.risico}` : ''}):
- Alleen KOOP of VERKOOP van crypto uit de top ${ECHT.kansTop} die op Bitvavo staat met minstens €1 miljoen handel per dag. Geen SHORT, geen DEKKEN, geen aandelen of ETF's, geen dividendpot. De spaarpot-munten (${Object.keys(spaarpotVerdeling()).join(', ')}) niet: die volgen het plan.
- Elke kans krijgt een meeschuivende verkoopgrens: ${ECHT.verkoopgrens.top10 * 100}% onder de hoogste koers sinds aankoop (top 10-munt) of ${ECHT.verkoopgrens.anders * 100}% (kleinere munt). Geen vast winstdoel. Het bedrag volgt daaruit (bij de grens hooguit ${ECHT.maxVerliesPerKans * 100}% verlies op het totaal): nu ± ${eur(kansBedrag(stand.basis, ECHT.verkoopgrens.top10))} voor een top 10-munt, ± ${eur(kansBedrag(stand.basis, ECHT.verkoopgrens.anders))} voor een kleinere. Onder €${ECHT.minTrade}: overslaan.
- Hoogstens ${ECHT.maxPerKans * 100}% van het totaal in één munt, hoogstens ${ECHT.maxActieveMunten} munten tegelijk, hoogstens ${ECHT.maxAankopenPerWeek} aankopen per week (nu ${week.length}), dezelfde munt niet binnen ${ECHT.afkoelUren} uur opnieuw${ECHT.buffer > 0 ? `, altijd ${ECHT.buffer * 100}% in euro` : ''}.
- VERKOOP van een kans: niet in de eerste ${ECHT.verkoopRustDagen} dagen na de aankoop (de verkoopgrens beschermt al), behalve bij ernstig nieuws (hack, delisting, rechtszaak).
- Een voorstel heeft minstens ${ECHT.minSignalen} van deze ${aantalSignalen()} signalen in dezelfde richting nodig, anders wordt het niet in stemming gebracht: (1) trend, (2) RSI onder 35 voor kopen of boven 70 voor verkopen, (3) belangrijk nieuws van de laatste 24 uur over de munt, (4) angstmeter op extreme angst (kopen) of extreme hebzucht (verkopen)${CONFIG.voorspellerPauze ? '' : ', (5) dagvoorspelling van minstens 60% in die richting'}. Noem in je uitleg welke signalen je ziet.
- Stemmen: 6 van de 10 voor, 7 bij meer dan €${ECHT.extraStemBoven} of een munt buiten de top ${ECHT.topRank}.
- Kosten ± 0,25% per order (heen en terug 0,5%): een trade moet dat terugverdienen.
- NIKS doen is vaak het beste besluit. Liever 1 goede trade per week dan elke dag een twijfelachtige.

`;
  return kop + tekst + basisContext.slice(j);
}

// Is dit een ultieme kans? Dan mag hij de helft van de euro-buffer gebruiken (10% → 5%). Alles moet kloppen:
// alle 4 signalen, minstens 8 van de 10 stemmen, een top 10-munt, geen noodrem, en hooguit 1× per 30 dagen.
export function isUltiem({ asset, signalenAantal, voor, markt = {}, stand, opdrachten = [], nu = new Date() }) {
  if (!(ECHT.ultiem.buffer < ECHT.buffer)) return false;   // zonder euro-buffer valt er niets extra te gebruiken
  if (stand.noodrem || signalenAantal < ECHT.ultiem.signalen || !(voor >= ECHT.ultiem.minStemmen)) return false;
  if ((markt[asset]?.rank ?? 999) > ECHT.topRank) return false;
  return !opdrachten.some(o => String(o.bron || '').startsWith('Ultieme kans') && ['voorstel', 'akkoord', 'bezig', 'uitgevoerd'].includes(o.status) && nu - new Date(o.t) < ECHT.ultiem.perDagen * 864e5);
}

// De risicobewaker: mag dit voorstel in stemming? (null = ja, anders de reden). Gebruikt in kiesVoorstel en naarEcht.
// bitvavoKoersen: { SYM: { prijs, volume } } van Bitvavo (volume = handel in euro per 24 uur)
export function risicobewaker({ bezit, profiel, stand, markt, opdrachten = [], signaalVan, bitvavoMarkten = null, bitvavoKoersen = null, nu = new Date() }) {
  const g = grenzen(profiel);
  const sinds = t => nu - new Date(t);
  const opBitvavo = bitvavoKoersen ? new Set(Object.keys(bitvavoKoersen)) : bitvavoMarkten;
  return (actie, asset, _staat, _prijzen, uitPot, bedrag = ECHT.minTrade) => {
    if (!['KOOP', 'VERKOOP'].includes(actie)) return 'met echt geld alleen kopen of verkopen';
    if (uitPot) return 'geen dividendpot bij echt geld';
    const a = vindAsset(asset), m = markt[asset];
    if ((a?.soort || m?.kind) !== 'crypto') return 'alleen crypto (Bitvavo)';
    if (opBitvavo && !opBitvavo.has(asset)) return `${asset} staat niet op Bitvavo`;
    if (isKern(asset)) return `${asset} hoort bij de spaarpot en volgt het plan`;
    if (opdrachten.some(o => o.asset === asset && ['voorstel', 'akkoord', 'bezig'].includes(o.status))) return `er staat al een voorstel voor ${asset} open`;
    if (opdrachten.some(o => o.asset === asset && o.status === 'uitgevoerd' && sinds(o.uitgevoerd_at || o.t) < ECHT.afkoelUren * 3600e3)) return `${asset} is de afgelopen ${ECHT.afkoelUren} uur al verhandeld`;
    if (actie === 'VERKOOP') {
      if (!(stand.munt[asset] > 0)) return `geen ${asset} in bezit`;
      const koop = opdrachten.filter(o => o.asset === asset && o.kant === 'koop' && o.status === 'uitgevoerd').sort((x, y) => new Date(y.uitgevoerd_at || y.t) - new Date(x.uitgevoerd_at || x.t))[0];
      if (koop && sinds(koop.uitgevoerd_at || koop.t) < ECHT.verkoopRustDagen * 864e5) return `${asset} is pas gekocht: de eerste ${ECHT.verkoopRustDagen} dagen alleen verkopen bij ernstig nieuws (de verkoopgrens beschermt al)`;
    }
    if (actie === 'KOOP') {
      if (stand.noodrem) return 'de noodrem staat aan: niets kopen';
      if (!((m?.rank ?? a?.rank ?? 999) <= ECHT.kansTop)) return `${asset} staat niet in de top ${ECHT.kansTop}`;
      const vol = bitvavoKoersen?.[asset]?.volume;
      if (bitvavoKoersen && !(vol >= ECHT.minVolumeEur)) return `te weinig handel in ${asset} op Bitvavo (${eur(vol || 0)} per dag, minstens €1 miljoen)`;
      const actieveMunten = Object.keys(stand.munt).filter(s => !isKern(s) && stand.munt[s] >= 5);
      if (!actieveMunten.includes(asset) && actieveMunten.length >= ECHT.maxActieveMunten) return `al ${ECHT.maxActieveMunten} munten in de kansen`;
      const week = opdrachten.filter(o => o.soort === 'actief' && o.kant === 'koop' && ['uitgevoerd', 'bezig', 'akkoord', 'voorstel'].includes(o.status) && sinds(o.t) < 7 * 864e5).length;
      if (week >= ECHT.maxAankopenPerWeek) return `al ${ECHT.maxAankopenPerWeek} aankopen deze week`;
      const r = koopRuimte({ gevraagd: Math.max(bedrag, ECHT.minTrade), sym: asset, soort: 'actief', g, gekocht: 0, stand, ultiem: true });
      if (r.bedrag < ECHT.minTrade) return `geen ruimte voor €${ECHT.minTrade}: ${r.reden}`;
    }
    const sig = signaalVan(asset, actie === 'KOOP' ? 'op' : 'neer');
    if (sig.length < ECHT.minSignalen) return `te weinig signalen (${sig.length} van ${aantalSignalen()}, minstens ${ECHT.minSignalen} nodig)`;
    return null;
  };
}

// Na een aangenomen stemming: het voorstel voor jou klaarzetten. KOOP: het bedrag volgt uit de verkoopgrens
// (hooguit 3% verlies op je totaal), binnen alle grenzen; onder €50 wordt de kans overgeslagen.
export async function parlementOpdracht({ db, voorstel, voor, prijs, bezit, profiel, roundId, signaalLijst = [], bron = null, markt = {}, ultiem = false, bedrag = null, nu = new Date() }) {
  const stand = standUitBezit(bezit, profiel);
  const rij = { soort: 'actief', bron: bron || `Parlement ${voor}/10`, round_id: roundId, asset: voorstel.asset, prijs };
  if (voorstel.actie === 'KOOP') {
    const afstand = grensAfstand(voorstel.asset, markt);
    const gevraagd = kansBedrag(stand.basis, afstand);
    const r = koopRuimte({ gevraagd, sym: voorstel.asset, soort: 'actief', g: grenzen(profiel), gekocht: 0, stand, ultiem });
    Object.assign(rij, { kant: 'koop', bedrag: Math.floor(r.bedrag), stop: r2(prijs * (1 - afstand)), doel: null, reden: r.reden && r.bedrag < gevraagd ? `Lager dan ${eur(gevraagd)}: ${r.reden}.` : null });
    if (ultiem) rij.bron = `Ultieme kans · ${rij.bron}`;
    if (rij.bedrag < ECHT.minTrade) return null;
  } else {
    const waarde = stand.munt[voorstel.asset] || 0;
    if (!(waarde > 0)) return null;
    const b = bedrag ?? waarde;
    const alles = b >= waarde * 0.95;
    Object.assign(rij, { kant: 'verkoop', alles, bedrag: alles ? r2(waarde) : Math.floor(b) });
  }
  rij.signalen = signaalLijst.map(s => s.tekst);
  return maakOpdracht(db, rij, nu);
}

// ---------- Jouw eigen voorstel (knop "Zelf een voorstel doen" bij Mijn geld) ----------
// De app stuurt een vraag 'Eigen voorstel: koop €100 BTC' of 'Eigen voorstel: verkoop alles SOL'. Geen AI nodig:
// Hamerslag toetst het aan je grenzen en het plan en zet het bij 'Wacht op jou'. Kopen of verkopen gebeurt pas na jouw tik.
export const EIGEN = /^Eigen voorstel: (koop|verkoop) (?:€\s?(\d+(?:[.,]\d+)?)|(alles)) ([A-Z0-9]{2,10})$/i;
export function leesEigen(vraag) {
  const m = EIGEN.exec(String(vraag || '').trim());
  if (!m) return null;
  return { kant: m[1].toLowerCase(), bedrag: m[2] ? Number(m[2].replace(',', '.')) : null, alles: !!m[3], asset: m[4].toUpperCase() };
}
const naam = s => vindAsset(s)?.naam || s;
export async function eigenVoorstel({ db, voorstel, adviesId, bezit, profiel, markt = {}, bv = {}, nu = new Date() }) {
  const v = voorstel, n = naam(v.asset);
  const nee = kort => ({ opdracht: null, kop: 'Gaat niet door', kort });
  if (!magUitvoeren(profiel, bezit)) return nee('Uitvoeren staat uit in Instellingen, of Bitvavo is nu niet bereikbaar.');
  const pos = (bezit.posities || []).find(p => p.sym === v.asset && p.waar === 'Bitvavo');
  const prijs = bv?.[v.asset]?.prijs || pos?.prijs;
  if (!(prijs > 0)) return nee(`${n} staat niet op Bitvavo (of er is nu geen koers).`);
  const stand = standUitBezit(bezit, profiel);
  const rij = { soort: 'advies', bron: 'Jouw voorstel', advies_id: adviesId, actie_nr: 0, asset: v.asset, prijs };
  if (v.kant === 'koop') {
    if (!(v.bedrag > 0)) return nee('Vul een bedrag in.');
    const r = koopRuimte({ gevraagd: v.bedrag, sym: v.asset, soort: 'advies', g: grenzen(profiel), gekocht: await gekochtDezeWeek(db, nu), stand });
    if (r.bedrag < ECHT.minTrade) return nee(`Geen ${eur(ECHT.minTrade)} ruimte: ${r.reden || 'bedrag te klein'}. Onder ${eur(ECHT.minTrade)} kosten de orders naar verhouding te veel.`);
    const kern = isKern(v.asset), afstand = kern ? null : grensAfstand(v.asset, markt);
    Object.assign(rij, { kant: 'koop', bedrag: Math.floor(r.bedrag), stop: kern ? null : r2(prijs * (1 - afstand)), doel: null,
      reden: r.reden && r.bedrag < v.bedrag ? `Verlaagd van ${eur(v.bedrag)}: ${r.reden}.` : null });
  } else {
    const waarde = pos?.waarde || 0;
    if (!(waarde > 0)) return nee(`Je hebt geen ${n} op Bitvavo.`);
    const alles = v.alles || !(v.bedrag > 0) || v.bedrag >= waarde * 0.95;
    Object.assign(rij, { kant: 'verkoop', alles, bedrag: alles ? r2(waarde) : Math.floor(v.bedrag) });
    if (isKern(v.asset)) rij.reden = `Let op: ${n} hoort bij je spaarpot. Verkoop je, dan stelt de maandcontrole hem later weer bij.`;
  }
  const o = await maakOpdracht(db, rij, nu);
  const wat = o.kant === 'koop' ? `koop ${eur(o.bedrag)} ${n}` : o.alles ? `verkoop al je ${n}` : `verkoop ${eur(o.bedrag)} ${n}`;
  return { opdracht: o, kop: `Klaar: ${wat}`, kort: `Je voorstel staat bij Wacht op jou${o.stop ? ` (met een verkoopgrens van ${eur(o.stop)}, die schuift mee omhoog)` : ''}. Tik op Uitvoeren om het echt te doen.${o.reden ? ` ${o.reden}` : ''}` };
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
  // Alleen de koersen van de maatstaf zijn nodig (een ontbrekende andere koers mag de noodrem en de grafiek niet stilleggen)
  if (!(stand.basis > 0) || Object.keys(ECHT.maatstaf).some(s => !(prijzen[s] > 0))) return {};
  const inleg = inlegVan(bezit) > 0 ? inlegVan(bezit) : null;   // stortingen + de crypto die je op dag 1 al had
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
  bezit.plan = { spaarpot: ECHT.spaarpot, kansen: ECHT.actiefDeel, euro: ECHT.buffer };   // voor de app: de verdeling
  bezit.inleg = m.inleg;   // voor de app: je inleg (stortingen + je oude crypto), de basis voor winst en noodrem
  const bench = maatstafWaarde(m, prijzen), resultaat = stand.basis / m.inleg - 1;
  // 2. noodrem
  const nr = bezit.noodrem || { aan: false };
  if (!nr.aan && resultaat <= ECHT.noodrem) {
    bezit.noodrem = { aan: true, t: nu.toISOString() };
    await push?.({ titel: 'Noodrem: er wordt niets meer gekocht', tekst: `Je geld staat ${pct(resultaat)} ten opzichte van je inleg (${eur(stand.basis)} van ${eur(m.inleg)}). Hamerslag koopt niets meer tot het weer boven ${eur(m.inleg * (1 + ECHT.noodremUit))} staat. De verkoopgrenzen blijven gewoon werken.`, url: './#home', prio: 5, db });
  } else if (nr.aan && resultaat > ECHT.noodremUit) {
    bezit.noodrem = { aan: false, t: nu.toISOString() };
    await push?.({ titel: 'Noodrem eraf: er mag weer gekocht worden', tekst: `Je geld staat weer ${pct(resultaat)} ten opzichte van je inleg (${eur(stand.basis)} van ${eur(m.inleg)}). Hamerslag mag weer voorstellen doen.`, url: './#home', prio: 4, db });
  }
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
    await push?.({ titel: `Week: ${eur(stand.basis)} (${pct(resultaat)})`, tekst: `${vorige ? `Deze week ${pct(stand.basis / vorige - 1)}. ` : ''}${deze.length} trade${deze.length === 1 ? '' : 's'}, ${eur(kosten)} kosten.`, url: './#echt', prio: 3, db });
    bezit.weekrapport = { datum: t.datum, waarde: r2(stand.basis) };
  }
  return { bench, resultaat };
}

// ---------- Wil je dit ook? ----------
// De zitting handelt met nepgeld (de proef). Is een KOOP of VERKOOP aangenomen en staat 'parlement' aan in je profiel,
// dan maken we hetzelfde besluit klaar voor je echte geld: binnen je plan (de risicobewaker), met het bedrag volgens
// de verkoopgrens (hooguit 3% verlies op je totaal), en pas na jouw tik. Verkopen gaat naar verhouding.
export async function naarEcht({ db, r, voorstel, voor, stemmers = 10, nepWaarde, restNep = 0, bezit, profiel, markten, signaalVan, bitvavoKoersen, roundId, nu = new Date() }) {
  const stand = standUitBezit(bezit, profiel);
  const opdrachten = await db.opdrachtenSinds(new Date(nu - 8 * 864e5).toISOString()).catch(() => []);
  let koersen = null;
  try { koersen = await bitvavoKoersen?.(); } catch { /* de order controleert het later */ }
  const bewaker = risicobewaker({ bezit, profiel, stand, markt: markten, opdrachten, signaalVan, bitvavoKoersen: koersen, nu });
  const bedrag = r.actie === 'KOOP' ? kansBedrag(stand.basis, grensAfstand(r.asset, markten))
    : (stand.munt[r.asset] || 0) * (restNep > 1 ? r.bedrag / (r.bedrag + restNep) : 1);
  const reden = bewaker(r.actie, r.asset, null, null, false, bedrag);
  if (reden) return { reden, tekst: `Niet voorgelegd voor je echte geld: ${reden}.` };
  const prijs = Number(koersen?.[r.asset]?.prijs) || r.prijs;
  const sig = signaalVan(r.asset, r.actie === 'KOOP' ? 'op' : 'neer');
  const bron = voorstel.regel ? `Trendregel (${stemmers - voor}/${stemmers} tegen)` : `Parlement ${voor}/${stemmers}`;
  const args = { db, voorstel: { ...voorstel, actie: r.actie, asset: r.asset }, bedrag, voor, prijs, bezit, profiel, roundId, signaalLijst: sig, bron, markt: markten, nu };
  let o = await parlementOpdracht(args);
  // Geen ruimte meer boven de euro-buffer? Een ultieme kans mag de helft van de buffer gebruiken.
  if (!o && r.actie === 'KOOP' && isUltiem({ asset: r.asset, signalenAantal: new Set(sig.map(x => x.id)).size, voor: stemmers ? voor * 10 / stemmers : voor, markt: markten, stand, opdrachten, nu }))
    o = await parlementOpdracht({ ...args, ultiem: true });
  if (!o) return { reden: 'geen ruimte binnen het plan', tekst: `Niet voorgelegd voor je echte geld: geen ruimte binnen het plan (of minder dan €${ECHT.minTrade}).` };
  const wat = o.kant === 'koop' ? `koop €${Math.round(o.bedrag)} ${o.asset}` : o.alles ? `verkoop al je ${o.asset}` : `verkoop €${Math.round(o.bedrag)} ${o.asset}`;
  return { opdracht: o, wat, tekst: `Voorgelegd voor je echte geld: ${wat}${o.stop ? ` (verkoopgrens €${o.stop}, schuift mee omhoog)` : ''}. Pas na jouw tik.${o.reden ? ` ${o.reden}` : ''}` };
}
