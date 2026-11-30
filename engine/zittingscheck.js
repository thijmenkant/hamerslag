// Uurcheck + vaste zittingen. Draait elk uur.
//
// Elk uur (gratis, geen AI):
//   - verse koersen voor de app (Markt, Portefeuille, grafiek) en een lampje per bron (tab Bronnen)
//   - wat valt op? Een koers beweegt flink, een positie zit dicht bij de stop-loss of het winstdoel,
//     de Amerikaanse beurs is net open, er is nieuw nieuws, iets in bezit brengt kwartaalcijfers.
//     Dat wordt opgespaard voor de volgende zitting.
//
// 7 keer per dag (Nederlandse tijd 00, 05, 10, 13, 16, 18 en 21 uur): een vaste, uitgebreide zitting
//   met alles wat er sinds de vorige zitting opviel als aanleiding. Geen voorzitting meer vooraf:
//   dat scheelt elk uur een Sonnet-aanroep.
//
// Stop-loss en winstdoel bewaakt vangnet.js elke 5 minuten. Groot nieuws met 2 bronnen gaat nog steeds
// direct via de nieuwsreflex (spoedzitting), en een vraag uit de app start ook meteen een zitting.

import { bezitVan } from './portfolio.js';
import { CONFIG, ZITTING, SYMS, vindAsset, beursOpen, env } from './config.js';
import { fetchUsdEur, fetchNews, haalKoersen, verwerkNieuws, fetchFearGreed, fetchFmpQuote } from './sources.js';
import { fetchBedrijfsnieuws, fetchSecMeldingen, fetchCijferkalender, fetchMacro } from './extra.js';
import { maakVoortgang } from './voortgang.js';
import { naarMarktRijen, snapshotNu } from './markt.js';
import { bewaarIn, meld, meet, huidig } from './bronstatus.js';
import { maakDb } from './db.js';
import { ronde } from './run.js';

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const pct = v => (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(1).replace('.', ',') + '%';
const nlTijd = d => d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });

// Het blok waarin `nu` valt: vanaf de laatste vaste zittingstijd (Nederlandse tijd). Met 16 en 18 uur: 17:40 → 16:00.
const uurNLvan = d => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Amsterdam' }).format(d));
export function zittingsBlok(nu) {
  const uren = new Set(ZITTING.uren);
  let t = new Date(nu); t.setUTCMinutes(0, 0, 0);
  for (let i = 0; i < 24 && !uren.has(uurNLvan(t)); i++) t = new Date(t.getTime() - 3600e3);
  return t;
}
export function volgendeZitting(nu) {
  const uren = new Set(ZITTING.uren);
  let t = new Date(nu); t.setUTCMinutes(0, 0, 0);
  for (let i = 0; i < 25; i++) { t = new Date(t.getTime() + 3600e3); if (uren.has(uurNLvan(t))) return t; }
  return t;
}
// Telt mee als de vaste zitting van een blok: alles behalve een spoedzitting of een zitting op jouw vraag
export const isVasteZitting = r => !r.spoed && !(r.aanleiding || []).some(a => a.soort === 'vraag');

// Bronnen die alleen bij een zitting nodig zijn, krijgen elk uur een kleine controle (gratis, geen AI).
// Zo laat de tab Bronnen altijd zien of ze het doen, en niet alleen wanneer er toevallig een zitting was.
export async function pingBronnen({ nu = new Date() } = {}) {
  const al = huidig(), stil = p => p.catch(() => null);
  const taken = [];
  if (!al.feargreed) taken.push(stil(meet('feargreed', fetchFearGreed, r => `${r.waarde}/100`)));
  if (!al.fred && env('FRED_KEY')) taken.push(stil(meet('fred', fetchMacro, r => `${r.length} cijfers`)));
  if (!al.fmp && env('FMP_KEY')) taken.push(stil(meet('fmp', () => fetchFmpQuote('AAPL', 1), () => 'koers AAPL')));
  if (!al.sec && env('SEC_CONTACT')) taken.push(stil(meet('sec', () => fetchSecMeldingen(['AAPL'], { nu, uren: 24 }), r => `${r.length} meldingen`)));
  if (!al.finnhub_bedrijf && env('FINNHUB_KEY')) taken.push(stil(meet('finnhub_bedrijf', () => fetchBedrijfsnieuws(['AAPL'], { nu, maxPerAandeel: 1 }), r => `${r.length} berichten`)));
  await Promise.all(taken);
}

async function alleKoersen(bezit = []) {
  const usdEur = (await fetchUsdEur().then(r => { meld('frankfurter', true, { aantal: `$1 = €${r.koers.toFixed(2).replace('.', ',')}` }); return r; }).catch(e => { meld('frankfurter', false, { melding: e.message }); return null; }))?.koers || 0.93;
  const fouten = [];
  const k = await haalKoersen({ usdEur, bezit, fouten });
  fouten.forEach(f => log('⚠', f));
  return k;
}

function drempelVan(sym) {
  const a = vindAsset(sym) || {};
  const D = ZITTING.drempel;
  if (a.soort === 'crypto') return (a.rank ?? 99) <= 10 ? D.cryptoGroot : D.crypto;
  if (a.soort === 'etf') return D[a.cat === 'crypto' ? 'crypto_etf' : a.cat] || D.index;
  return D[a.cat] || D.aandeel;
}

// ---------- stap 1: uurcheck ----------
export function zoekAanleiding({ staat, koersen, nieuws, laatste, nu, bekend = new Set(), cijfers = [] }) {
  const redenen = [];
  const bezit = bezitVan(staat);
  const vorigUur = staat?.laatsteCheck?.prijzen || {}, vorigZitting = staat?.laatsteZitting?.prijzen || {};
  const prijs = Object.fromEntries(koersen.map(k => [k.sym, k.prijs]));
  // Bewegers: hoe ver boven de drempel (1 = precies op de drempel)
  const bewegers = [];
  for (const k of koersen) {
    const [dUur, dZit] = drempelVan(k.sym), f = bezit.includes(k.sym) ? ZITTING.bezitFactor : 1;
    const chUur = vorigUur[k.sym] > 0 ? k.prijs / vorigUur[k.sym] - 1 : (Number.isFinite(k.chg1h) ? k.chg1h : null);
    const chZit = vorigZitting[k.sym] > 0 ? k.prijs / vorigZitting[k.sym] - 1 : null;
    const kracht = Math.max(chUur != null ? Math.abs(chUur) / (dUur * f) : 0, chZit != null ? Math.abs(chZit) / (dZit * f) : 0);
    if (kracht >= 1) bewegers.push({ sym: k.sym, chUur, chZit, kracht, bezit: bezit.includes(k.sym) });
  }
  bewegers.sort((a, b) => b.kracht - a.kracht).slice(0, ZITTING.maxBewegers).forEach(b => {
    const ch = b.chUur != null && Math.abs(b.chUur) * 2 >= Math.abs(b.chZit ?? 0) ? `${pct(b.chUur)} in het afgelopen uur` : `${pct(b.chZit)} sinds de vorige zitting`;
    redenen.push({ soort: 'koers', sym: b.sym, ch: b.chUur ?? b.chZit, tekst: `${vindAsset(b.sym)?.naam || b.sym} (${b.sym}) ${ch}${b.bezit ? ', in bezit' : ''}` });
  });
  // Vangnet dichtbij
  for (const s of bezit) {
    const p = staat.positions?.[s]; if (!p || !(p.cost > 0) || !(prijs[s] > 0)) continue;
    const r = p.qty * prijs[s] / p.cost - 1;
    const dicht = r <= CONFIG.stopLoss + ZITTING.vangnetMarge ? 'stop-loss' : r >= CONFIG.winstDoel - ZITTING.vangnetMarge ? 'winstdoel' : null;
    if (dicht && !(staat.laatsteZitting?.vangnet || []).includes(s)) redenen.push({ soort: 'vangnet', sym: s, tekst: `${s} staat op ${pct(r)}, dicht bij het ${dicht}` });
  }
  // Beurs net open
  if (beursOpen(nu) && staat?.laatsteCheck?.t && !beursOpen(new Date(staat.laatsteCheck.t))) redenen.push({ soort: 'beurs', tekst: 'de Amerikaanse beurs is net open' });
  // Kwartaalcijfers vandaag van iets wat we bezitten (één keer per dag melden)
  const vandaag = nu.toISOString().slice(0, 10);
  for (const c of cijfers) if (c.datum === vandaag && staat?.positions?.[c.sym]?.qty > 0 && staat?.cijfersGemeld?.[c.sym] !== vandaag)
    redenen.push({ soort: 'cijfers', sym: c.sym, tekst: `${vindAsset(c.sym)?.naam || c.sym} (${c.sym}) brengt vandaag kwartaalcijfers${c.uur ? ' ' + c.uur : ''}, in bezit` });
  // Nieuw nieuws over iets wat we volgen (sinds de vorige check)
  const sinds = new Date(staat?.laatsteCheck?.t || laatste?.started_at || 0).getTime();
  const volg = new Set([...bezit, ...SYMS, ...bewegers.map(b => b.sym), 'MARKT']);
  const vers = (nieuws || []).filter(n => new Date(n.tijd).getTime() > sinds && n.belang >= ZITTING.nieuwsBelang && n.assets.some(a => volg.has(a)) && !bekend.has(n.url)).sort((a, b) => b.belang - a.belang);
  vers.slice(0, 3).forEach(n => redenen.push({ soort: 'nieuws', tekst: `nieuws: "${n.titel}" (${n.uitgever})`, nieuws: n }));
  return redenen;
}

// ---------- de uurcheck zelf ----------
// Voor wat we bezitten ook het nieuws per aandeel en officiële SEC-meldingen (die tellen zwaarder mee)
const extraVoorBezit = async (syms, nu) => verwerkNieuws([
  ...(await meet('finnhub_bedrijf', () => fetchBedrijfsnieuws(syms, { nu, maxPerAandeel: 2 }), r => `${r.length} berichten`).catch(() => [])),
  ...(env('SEC_CONTACT') ? await meet('sec', () => fetchSecMeldingen(syms, { nu, uren: 3 }), r => `${r.length} meldingen`).catch(() => []) : []),
], { maxUren: 3, max: 20 });
export async function zittingscheck({ db = maakDb(), koersen = alleKoersen, nieuws = () => fetchNews({ maxUren: 3, max: 60 }), extraNieuws = extraVoorBezit, cijfers = nu => meet('cijfers', () => fetchCijferkalender({ nu, dagen: 7 }), r => `${r.length} deze week`), ping = db.soort === 'supabase' ? pingBronnen : null, start = ronde, nu = new Date(), forceer = env('FORCEER') === '1', inhaal = false } = {}) {
  const staat = (await db.loadState()) || {};
  const rondes = await db.laatsteRondes();
  const laatste = rondes[0];
  // Een zitting die halverwege stopte (runner weg, time-out) blijft anders eeuwig op 'bezig' staan
  for (const r of rondes.filter(r => r.status === 'bezig' && (nu - new Date(r.started_at)) / 60000 > 30)) {
    await db.updateRound(r.id, { status: 'fout', phase: 'fout', error: 'Zitting is halverwege gestopt', finished_at: nu.toISOString() }).catch(() => {});
    r.status = 'fout'; log(`uurcheck: zitting ${r.id} hing nog op 'bezig', afgesloten als mislukt`);
  }
  if (forceer) {
    const a = [{ soort: 'handmatig', tekst: 'handmatig gestart' }];
    log('uurcheck: handmatig gestart, direct een zitting');
    return { gestart: true, aanleiding: a, uitslag: await start({ db, nu, aanleiding: a, uitgebreid: true }) };
  }
  // De externe wekker (hele uur) en GitHub zelf (7 over) starten allebei een check: de tweede slaat over.
  const minCheck = staat.laatsteCheck?.t ? (nu - new Date(staat.laatsteCheck.t)) / 60000 : Infinity;
  if (minCheck >= 0 && minCheck < 20) { log(`uurcheck: ${Math.round(minCheck)} min geleden al gedaan, overgeslagen`); return { gestart: false, reden: 'net gecheckt' }; }
  // Overgeslagen uurchecks komen ook in de tijdlijn van de app (alleen de gewone uurcheck, niet elke inhaalpoging)
  const overgeslagen = async (reden, tekst) => { if (!inhaal) await db.insertVoorzitting?.({ t: nu.toISOString(), aanleiding: [], kansen: [], besluit: 'OVERGESLAGEN', reden: tekst }).catch(() => {}); return { gestart: false, reden }; };
  if (rondes.some(r => r.status === 'bezig' && (nu - new Date(r.started_at)) / 60000 < ZITTING.bezigMaxMin)) { log('uurcheck: er loopt al een zitting'); return overgeslagen('zitting bezig', 'Er liep al een zitting; de check wordt ingehaald zodra die klaar is.'); }
  const minSinds = laatste ? (nu - new Date(laatste.started_at)) / 60000 : Infinity;
  if (minSinds < ZITTING.rustMin) { log(`uurcheck: vorige zitting ${Math.round(minSinds)} min geleden`); return overgeslagen('net een zitting', `Er was net een zitting (${Math.round(minSinds)} min geleden); de check wordt binnen een kwartier ingehaald.`); }

  // De app laat zien wat de motor nu doet (statusbalk): 'uurcheck bezig' met de bronnen
  const vg = maakVoortgang(db, { fase: 'check' }, { stappen: ['crypto', 'aandelen', 'nieuws', 'bedrijf', 'cijfers'] });
  try {
    return await uurcheckStappen();
  } finally { await vg.stop(); }

  async function uurcheckStappen() {
  // Stap 1: bronnen. Eerst het nieuws: na de ronde aandelenkoersen zit Finnhub vaak even aan zijn minuutlimiet.
  let lijst = [];
  try { lijst = await nieuws(); } catch (e) { log('⚠ nieuws ophalen mislukt:', e.message); }
  const k = await koersen(bezitVan(staat));
  // Verse koersen elk uur in de app (Markt en Portefeuille), plus een punt in de grafiek van je portefeuille
  if (k?.length && db.upsertMarket) {
    try {
      const markt = Object.fromEntries((await db.loadMarket()).map(m => [m.symbol, m]));
      await db.upsertMarket(naarMarktRijen(k, markt).rijen);
      await snapshotNu(db, staat, nu);
    } catch (e) { log('⚠ koersen opslaan mislukt:', e.message); }
  }
  const bezit = bezitVan(staat);
  if (bezit.length) { try { lijst = [...lijst, ...await extraNieuws(bezit, nu)]; } catch (e) { log('⚠ bedrijfsnieuws mislukt:', e.message); } }
  let kalender = [];
  try { kalender = (await cijfers(nu)) || []; } catch (e) { log('⚠ cijferkalender mislukt:', e.message); }
  if (ping) { try { await ping({ nu }); } catch (e) { log('⚠ bronnencontrole mislukt:', e.message); } }
  const bekend = await db.bekendeUrls(lijst.map(n => n.url).filter(Boolean)).catch(() => new Set());

  // Stap 2: wat valt op? (koersen, vangnet, beurs open, cijfers, nieuws)
  const redenen = zoekAanleiding({ staat, koersen: k, nieuws: lijst, laatste, nu, bekend, cijfers: kalender });
  for (const r of redenen) if (r.soort === 'cijfers') (staat.cijfersGemeld ||= {})[r.sym] = nu.toISOString().slice(0, 10);
  const vorigeCheck = staat.laatsteCheck;
  staat.laatsteCheck = { t: nu.toISOString(), prijzen: Object.fromEntries(k.map(x => [x.sym, x.prijs])) };
  const zonderNieuws = r => { const { nieuws, ...rest } = r; return { ...rest, t: nu.toISOString() }; };
  // Alleen bewaren als er al een portefeuille is: anders denkt de eerste zitting dat die er al is (zonder geld)
  const bewaar = async () => { bewaarIn(staat); if (db.saveState && staat.cash != null) await db.saveState(staat); };

  // Stap 3: is het tijd voor de vaste zitting van dit blok?
  const blok = zittingsBlok(nu), volgende = volgendeZitting(nu);
  const alGehad = rondes.some(r => isVasteZitting(r) && r.status !== 'bezig' && new Date(r.started_at) >= blok);
  const budgetOp = !!staat.kosten?.gestopt;
  if (alGehad || budgetOp) {
    // Opsparen voor de volgende zitting (dubbele meldingen over hetzelfde onderwerp tellen één keer)
    const op = [...(staat.opgespaard || []), ...redenen.map(zonderNieuws)];
    const gezien = new Set();
    staat.opgespaard = op.reverse().filter(r => { const s = `${r.soort}|${r.sym || r.tekst}`; if (gezien.has(s)) return false; gezien.add(s); return true; }).reverse().slice(-12);
    await bewaar();
    const besluit = redenen.length ? 'BEWAARD' : 'RUSTIG';
    const reden = budgetOp ? 'Het maandbudget voor AI is op: geen zitting tot volgende maand.' : redenen.length ? `Opgespaard voor de zitting van ${nlTijd(volgende)}.` : `Niets bijzonders. Volgende zitting om ${nlTijd(volgende)}.`;
    await db.insertVoorzitting?.({ t: nu.toISOString(), aanleiding: redenen.map(({ nieuws, ...r }) => r), kansen: [], besluit, reden });
    log(`uurcheck: ${redenen.length ? redenen.map(r => r.tekst).join(' · ') : 'rustig'} → ${reden}`);
    return { gestart: false, reden: budgetOp ? 'budget' : redenen.length ? 'opgespaard' : 'rustig', aanleiding: redenen, vorigeCheck, volgende };
  }

  // De vaste zitting: alles wat sinds de vorige zitting opviel + wat er nu speelt
  const aanleiding = [{ soort: 'vast', tekst: `vaste zitting van ${nlTijd(blok)}` }];
  const gezien = new Set();
  for (const r of [...redenen.map(zonderNieuws), ...(staat.opgespaard || []).slice().reverse()]) {
    const s = `${r.soort}|${r.sym || r.tekst}`;
    if (gezien.has(s) || aanleiding.length >= 9) continue;
    gezien.add(s); aanleiding.push(r);
  }
  staat.opgespaard = [];
  await bewaar();
  await db.insertVoorzitting?.({ t: nu.toISOString(), aanleiding: aanleiding.slice(1), kansen: [], besluit: 'ZITTING', reden: `Vaste zitting van ${nlTijd(blok)} (${ZITTING.uren.length} per dag).` });
  log(`uurcheck: vaste zitting van ${nlTijd(blok)} · ${aanleiding.slice(1).map(r => r.tekst).join(' · ') || 'geen bijzonderheden'}`);
  await vg.stop();   // de zitting zet zelf zijn eigen voortgang
  const focus = [...new Set(aanleiding.map(r => r.sym).filter(Boolean))];
  const uitslag = await start({ db, nu, aanleiding, focus, uitgebreid: true });
  return { gestart: true, aanleiding, uitslag };
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  zittingscheck().catch(e => { console.error('Uurcheck mislukt:', e.message); process.exit(1); });
}
