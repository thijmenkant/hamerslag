// De verkenner: kijkt vóór elk debat of er een kans is die de moeite waard is. Bijna alles is gewone rekenregels (gratis).
// Alleen het nieuws leest Haiku, en die mag de kans hooguit 15 procentpunt verschuiven, met een reden.
//
// Per kans een rekensom:   verwachte opbrengst = kans × doel − (1 − kans) × stop − handelskosten (2 × 0,25%)
// De kans is NIET "hoe vaak ging hij omhoog" (± 51%: dan komt alles erdoor), maar:
//   hoe vaak raakte deze asset in de afgelopen 2 jaar eerst het doel en pas daarna (of nooit) de stop,
//   op dagen met dezelfde trend als nu. Zo kan niemand een hoge kans verzinnen om door het filter te komen.
// Alleen bij een positieve rekensom start een debat.
import { CONFIG, vindAsset } from './config.js';
import { rsi14 } from './dagdata.js';

export const VERKENNER = {
  combos: [[0.06, 0.12], [0.08, 0.16], [0.10, 0.20], [0.15, 0.30]],   // [stop, doel], doel altijd 2× de stop (zoals het plan): de verkenner kiest de beste
  horizon: 30,          // dagen: doel of stop moet binnen 30 dagen geraakt worden, anders telt het niet mee
  venster: 500,         // ± 2 jaar dagkoersen
  minN: 30,             // minstens 30 vergelijkbare momenten, anders alle dagen
  maxAfwijking: 0.15,   // Haiku mag de kans hooguit 15 procentpunt verschuiven
  kostenPerKant: 0.0025,
  maxKansen: 3,         // hoogstens 3 kansen gaan door naar het debat (de beste op tafel)
  kern: ['BTC', 'ETH'], // in het plan zijn dit vaste posities: geen debat
};

const r4 = v => Math.round(v * 1e4) / 1e4;
const gem = a => a.reduce((s, x) => s + x, 0) / a.length;

// Trend per dag: boven het 50- en 200-daags gemiddelde, en het momentum over 20 dagen
export function trendReeks(c) {
  const uit = new Array(c.length).fill(null);
  let s50 = 0, s200 = 0;
  for (let i = 0; i < c.length; i++) {
    s50 += c[i]; s200 += c[i];
    if (i >= 50) s50 -= c[i - 50];
    if (i >= 200) s200 -= c[i - 200];
    if (i >= 199) uit[i] = { boven50: c[i] > s50 / 50, boven200: c[i] > s200 / 200, mom20: c[i] / c[i - 20] - 1 };
  }
  return uit;
}
export const stijgend = t => !!(t && t.boven50 && t.boven200 && t.mom20 > 0);
export const dalend = t => !!(t && !t.boven50 && t.mom20 < 0);

// Hoe vaak kwam het doel eerder dan de stop (op slotkoersen, binnen de horizon)?
export function doelVoorStop(c, { stop, doel, horizon = VERKENNER.horizon, venster = VERKENNER.venster, filter = null }) {
  let winst = 0, verlies = 0, open = 0;
  for (let i = Math.max(0, c.length - venster - horizon); i < c.length - 1; i++) {
    if (filter && !filter(i)) continue;
    let uitkomst = null;
    for (let j = i + 1; j <= Math.min(i + horizon, c.length - 1); j++) {
      const r = c[j] / c[i] - 1;
      if (r >= doel) { uitkomst = 'w'; break; }
      if (r <= -stop) { uitkomst = 'v'; break; }
    }
    if (uitkomst === 'w') winst++; else if (uitkomst === 'v') verlies++; else if (i + horizon < c.length) open++;
  }
  const n = winst + verlies;
  return { kans: n ? winst / n : null, n, winst, verlies, open };
}

export const rekensom = ({ kans, stop, doel, kosten = VERKENNER.kostenPerKant }) => r4(kans * doel - (1 - kans) * stop - 2 * kosten);

// De beste [stop, doel] voor kopen, met de kans uit het verleden bij dezelfde trend (+ de verschuiving van het nieuws)
export function beoordeelKoop(c, { aanpassing = 0, kosten = VERKENNER.kostenPerKant } = {}) {
  if (!Array.isArray(c) || c.length < 220) return null;
  const tr = trendReeks(c), nu = tr.at(-1);
  const zelfde = i => tr[i] && stijgend(tr[i]) === stijgend(nu) && tr[i].boven200 === nu.boven200;
  let beste = null;
  for (const [stop, doel] of VERKENNER.combos) {
    const alle = doelVoorStop(c, { stop, doel });
    if (alle.kans == null || alle.n < VERKENNER.minN) continue;
    let h = doelVoorStop(c, { stop, doel, filter: zelfde }), vergelijk = 'dezelfde trend';
    // Weinig vergelijkbare momenten? Dan trekken we de kans naar die van alle dagen toe (gewicht 30), tegen toeval.
    if (h.n >= 10) h = { ...h, kans: (h.kans * h.n + alle.kans * VERKENNER.minN) / (h.n + VERKENNER.minN) };
    else { h = alle; vergelijk = 'alle dagen'; }
    const verschuif = Math.max(-VERKENNER.maxAfwijking, Math.min(VERKENNER.maxAfwijking, aanpassing));
    const kans = Math.max(0.01, Math.min(0.99, h.kans + verschuif));
    const ev = rekensom({ kans, stop, doel, kosten });
    if (!beste || ev > beste.ev) beste = { stop, doel, basiskans: r4(h.kans), kans: r4(kans), ev, n: h.n, vergelijk };
  }
  if (!beste) return null;
  return { ...beste, trend: nu, rsi: rsi14(c) };
}

// Houden of verkopen? De rekensom van houden met de stop en het doel van de positie. Is die negatief én is de trend
// gebroken, dan is verkopen de kans (je bespaart het verwachte verlies, min de kosten van één kant).
export function beoordeelVerkoop(c, { stop = 0.10, doel = 0.20, aanpassing = 0, kosten = VERKENNER.kostenPerKant } = {}) {
  if (!Array.isArray(c) || c.length < 220) return null;
  const tr = trendReeks(c), nu = tr.at(-1);
  const zelfde = i => tr[i] && dalend(tr[i]) === dalend(nu);
  const alle = doelVoorStop(c, { stop, doel });
  if (alle.kans == null || alle.n < VERKENNER.minN) return null;
  let h = doelVoorStop(c, { stop, doel, filter: zelfde });
  h = h.n >= 10 ? { ...h, kans: (h.kans * h.n + alle.kans * VERKENNER.minN) / (h.n + VERKENNER.minN) } : alle;
  const kans = Math.max(0.01, Math.min(0.99, h.kans + Math.max(-VERKENNER.maxAfwijking, Math.min(VERKENNER.maxAfwijking, aanpassing))));
  const houden = r4(kans * doel - (1 - kans) * stop);
  return { stop, doel, basiskans: r4(h.kans), kans: r4(kans), houden, ev: r4(-houden - kosten), n: h.n, trend: nu, rsi: rsi14(c) };
}

// Welke ideeën bekijkt de verkenner? Regels, geen AI.
//   trend:      stijgende trend met positief momentum, dag-RSI niet boven 75
//   terugval:   boven het 200-daags gemiddelde maar flink gezakt (dag-RSI onder 35)
//   nieuws:     belangrijk nieuws (belang ≥ 4) van de laatste 24 uur over deze asset
//   trendbreuk: iets in bezit zakt onder het 50-daags gemiddelde met negatief momentum → verkopen?
export function ideeen({ dag, nieuws = [], posities = {}, nu = new Date(), focus = null, kern = [] }) {
  const uit = [];
  const recentNieuws = sym => nieuws.filter(n => (n.belang || 0) >= 4 && (n.assets || []).includes(sym) && nu - new Date(n.tijd) < 24 * 3600e3);
  for (const [sym, c] of Object.entries(dag)) {
    if (focus && !focus.includes(sym)) continue;
    if (!Array.isArray(c) || c.length < 220 || !vindAsset(sym)) continue;
    const tr = trendReeks(c).at(-1), rsi = rsi14(c), heb = posities[sym]?.qty > 0, isKern = kern.includes(sym);
    const n = recentNieuws(sym);
    if (heb && !isKern && dalend(tr)) uit.push({ asset: sym, actie: 'VERKOOP', bron: 'trendbreuk', waarom: 'onder het 50-daags gemiddelde en dalend momentum' });
    if (isKern) continue;
    if (stijgend(tr) && rsi != null && rsi <= 75) uit.push({ asset: sym, actie: 'KOOP', bron: 'trend', waarom: `stijgende trend (boven 50- en 200-daags gemiddelde, momentum ${(tr.mom20 * 100).toFixed(1)}%)` });
    else if (tr.boven200 && rsi != null && rsi < 35) uit.push({ asset: sym, actie: 'KOOP', bron: 'terugval', waarom: `terugval in een stijgende markt (dag-RSI ${Math.round(rsi)})` });
    else if (n.length) uit.push({ asset: sym, actie: 'KOOP', bron: 'nieuws', waarom: `nieuws: ${n[0].titel}` });
  }
  return uit;
}

// Haiku leest het nieuws bij de ideeën en verschuift de kans (max ±15 punten). Alleen als er nieuws is over een idee.
export function nieuwsPrompt(lijst) {
  return `Je bent de verkenner van een beleggingsclub. Hieronder staan ideeën met een kans uit het verleden ("basiskans": hoe vaak het doel eerder kwam dan de stop) en het nieuws van de laatste 24 uur over die asset.
Beoordeel per idee of het nieuws de kans hoger of lager maakt dan de basiskans. Wees zuinig: meestal is het nieuws al in de koers verwerkt, dan is de verschuiving 0.
Regels: verschuiving in procentpunten, tussen -15 en +15. Een reden van hoogstens 20 woorden in gewoon Nederlands. Verzin niets dat niet in het nieuws staat.

${lijst.map(x => `IDEE ${x.asset} (${x.actie === 'KOOP' ? 'kopen' : 'verkopen'}), basiskans ${Math.round(x.basiskans * 100)}%:\n${x.nieuws.map(n => `- ${n.titel} (${n.uitgever || 'onbekend'})`).join('\n')}`).join('\n\n')}

Geef ALLEEN JSON: {"aanpassingen": [{"asset": "SOL", "punten": 5, "reden": "..."}]}`;
}

// Alles bij elkaar: ideeën → rekensom (→ Haiku bij nieuws) → kansen (positief) en tegengehouden (de rest)
export async function verken({ dag, nieuws = [], posities = {}, nu = new Date(), focus = null, kern = [], llm = null, kostenVan = () => VERKENNER.kostenPerKant, magNiet = () => null }) {
  const lijst = ideeen({ dag, nieuws, posities, nu, focus, kern });
  const berekend = [];
  for (const i of lijst) {
    const k = kostenVan(i.asset);
    const pos = posities[i.asset];
    const r = i.actie === 'KOOP' ? beoordeelKoop(dag[i.asset], { kosten: k }) : beoordeelVerkoop(dag[i.asset], { stop: Math.abs(pos?.stop ?? CONFIG.stopLoss), doel: pos?.doel ?? CONFIG.winstDoel, kosten: k });
    if (r) berekend.push({ ...i, ...r, kosten: k, prijs: dag[i.asset].at(-1) });
  }
  // nieuws erbij? Eén Haiku-aanroep voor alle ideeën met nieuws
  const metNieuws = berekend.map(x => ({ ...x, nieuws: nieuws.filter(n => (n.belang || 0) >= 3 && (n.assets || []).includes(x.asset) && nu - new Date(n.tijd) < 24 * 3600e3).slice(0, 4) })).filter(x => x.nieuws.length);
  let aanroep = false;
  if (llm && metNieuws.length) {
    try {
      aanroep = true;
      const j = await llm.vraagJson(nieuwsPrompt(metNieuws), { maxTokens: 600, temperature: 0, onderdeel: 'verkenner', effort: null });
      for (const a of Array.isArray(j?.aanpassingen) ? j.aanpassingen : []) {
        const x = berekend.find(b => b.asset === String(a.asset || '').toUpperCase());
        const punten = Math.max(-15, Math.min(15, Math.round(Number(a.punten) || 0)));
        if (!x || !punten) continue;
        const k = x.kosten;
        const r = x.actie === 'KOOP' ? beoordeelKoop(dag[x.asset], { aanpassing: punten / 100, kosten: k }) : beoordeelVerkoop(dag[x.asset], { stop: x.stop, doel: x.doel, aanpassing: punten / 100, kosten: k });
        if (r) Object.assign(x, r, { nieuwsPunten: punten, nieuwsReden: String(a.reden || '').slice(0, 160) });
      }
    } catch (e) { /* zonder nieuwsweging verder: de rekensom uit het verleden blijft staan */ }
  }
  for (const x of berekend) { const reden = magNiet(x.actie, x.asset); if (reden) x.geblokkeerd = reden; }
  const kansen = berekend.filter(x => x.ev > 0 && !x.geblokkeerd).sort((a, b) => b.ev - a.ev);
  const tegen = berekend.filter(x => !(x.ev > 0) || x.geblokkeerd);
  return { kansen: kansen.slice(0, VERKENNER.maxKansen), meer: kansen.slice(VERKENNER.maxKansen), tegen, bekeken: Object.keys(dag).length, ideeen: lijst.length, aanroep };
}

// Tekst voor het debat en de zaal
const pc = v => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1).replace('.', ',')}%`;
export function somTekst(x) {
  const k = Math.round(x.kans * 100), b = Math.round(x.basiskans * 100);
  const kansDeel = `kans ${k}%${k !== b ? ` (basiskans ${b}%, nieuws ${x.nieuwsPunten > 0 ? '+' : ''}${x.nieuwsPunten} punten: ${x.nieuwsReden})` : ` (uit het verleden, ${x.n} keer bij ${x.vergelijk || 'dezelfde trend'})`}`;
  if (x.actie === 'VERKOOP') return `${x.asset} verkopen: houden levert verwacht ${pc(x.houden)} op (${kansDeel}, doel ${pc(x.doel)}, stop −${Math.round(x.stop * 100)}%). Verkopen scheelt ${pc(x.ev)} na kosten.`;
  return `${x.asset} kopen: ${kansDeel} × doel ${pc(x.doel)} − ${100 - k}% × stop −${Math.round(x.stop * 100)}% − kosten ${(x.kosten * 200).toFixed(1).replace('.', ',')}% = ${pc(x.ev)} verwacht.`;
}
export function verkennerContext(v) {
  return `\n\nDE VERKENNER (rekenregels, geen mening). Alleen kansen met een positieve rekensom komen in debat. De kans is hoe vaak het doel in de afgelopen 2 jaar eerder kwam dan de stop, bij dezelfde trend; het nieuws mag die hooguit 15 punten verschuiven.
${v.kansen.map(x => `- ${somTekst(x)} Waarom bekeken: ${x.waarom}.`).join('\n')}
Niets doen kost ook iets: de gemiste kans. Beoordeel of de rekensom klopt en of er een reden is om ervan af te wijken (nieuws dat de verkenner mist, een te hoog of te laag geschatte kans, de verdeling van de portefeuille). Noem een getal: hoe groot schat jij de kans dat het doel eerder komt dan de stop?`;
}

// ---------- Gemiste kansen: elk bekeken idee bewaren, na 3 dagen nakijken ----------
export const GOED_NA_3 = 0.02;   // "goed" = na 3 dagen minstens 2% de goede kant op (meer dan de kosten heen en terug)
export async function bewaarIdeeen(db, v, { roundId = null, gekozen = null, nu = new Date() } = {}) {
  if (!db?.insertIdeeen || !v) return;
  const rij = (x, status, reden = null) => ({ t: nu.toISOString(), round_id: roundId, asset: x.asset, actie: x.actie, bron: x.bron, status, reden, prijs: x.prijs, stop: x.stop, doel: x.doel, kans: x.kans, basiskans: x.basiskans, ev: x.ev });
  const rows = [
    ...[...v.kansen, ...(v.meer || [])].map(x => rij(x, x === gekozen ? 'debat' : 'tegengehouden', x === gekozen ? null : x.overgeslagen || 'niet de beste kans van deze zitting')),
    ...v.tegen.map(x => rij(x, x.geblokkeerd ? 'geblokkeerd' : 'tegengehouden', x.geblokkeerd || `rekensom ${(x.ev * 100).toFixed(1)}%`)),
  ];
  if (rows.length) await db.insertIdeeen(rows).catch(e => console.log('⚠ ideeën bewaren mislukt (staat de tabel ideeen in Supabase?):', e.message));
}
export async function nakijkenIdeeen(db, prijzen, nu = new Date()) {
  if (!db?.ideeenTeBeoordelen) return 0;
  const open = await db.ideeenTeBeoordelen(new Date(nu - 3 * 864e5).toISOString()).catch(() => []);
  let n = 0;
  for (const x of open) {
    const p = prijzen[x.asset];
    if (!(p > 0) || !(x.prijs > 0)) continue;
    const r = p / x.prijs - 1;
    const goed = x.actie === 'VERKOOP' ? r <= -GOED_NA_3 : r >= GOED_NA_3;
    await db.updateIdee(x.id, { na3_prijs: p, na3_rendement: r4(r), goed, nagekeken_at: nu.toISOString() }).catch(() => {});
    n++;
  }
  return n;
}

// ---------- Kloppen de kansen van de traders? ----------
// Elke stem bevat een kans ("60% dat het doel eerder komt dan de stop"). Elke zitting kijken we bij de koers van nu
// of het doel of de stop geraakt is; na 30 dagen zonder uitkomst valt hij af. Per trader: gemiddeld gezegd vs. werkelijk.
export function onthoudKansen(staat, { stemmen, voorstel, prijs, nu = new Date() }) {
  if (!(prijs > 0) || !['KOOP', 'VERKOOP'].includes(voorstel.actie)) return;
  const stop = Math.abs(voorstel.stop || 8) / 100, doel = Math.abs(voorstel.doel || 15) / 100;
  const nieuw = stemmen.filter(s => Number.isFinite(s.kans)).map(s => ({ t: nu.toISOString(), id: s.id, asset: voorstel.asset, prijs, stop, doel, kans: s.kans }));
  staat.kansenOpen = [...(staat.kansenOpen || []), ...nieuw].slice(-400);
}
export function kalibratieBijwerken(staat, prijzen, nu = new Date()) {
  const blijft = [];
  staat.kalibratie ||= {};
  for (const k of staat.kansenOpen || []) {
    const p = prijzen[k.asset];
    const r = p > 0 ? p / k.prijs - 1 : null;
    const raak = r == null ? null : r >= k.doel ? 1 : r <= -k.stop ? 0 : null;
    if (raak == null && nu - new Date(k.t) < 30 * 864e5) { blijft.push(k); continue; }
    if (raak == null) continue;   // 30 dagen niets geraakt: telt niet mee
    const c = staat.kalibratie[k.id] ||= { n: 0, kans: 0, raak: 0 };
    c.n++; c.kans += k.kans; c.raak += raak;
  }
  staat.kansenOpen = blijft;
  return staat.kalibratie;
}

// Vaste maar wisselende volgorde voor de twee stemrondes (eerlijk verdeeld over de zittingen, en testbaar)
export function schud(lijst, zaad = 1) {
  const a = [...lijst]; let x = (zaad * 2654435761) >>> 0;
  for (let i = a.length - 1; i > 0; i--) { x = (x * 1103515245 + 12345) >>> 0; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
