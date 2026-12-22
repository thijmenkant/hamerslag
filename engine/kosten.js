// Kostenmeter: wat kost de AI deze maand, per onderdeel? Eén plek voor zittingen, advies en de voorspeller.
// Harde stop: debatten stoppen op budget − reserve (standaard €4 van €5), zodat de laatste euro's
// overblijven voor je eigen adviesvragen. Bij het volle budget stopt alles.
import { CONFIG } from './config.js';

export const ONDERDELEN = ['verkenner', 'debat', 'stemmen', 'advies', 'spaarpot', 'uitleg', 'leren', 'voorspeller', 'overig'];
export const ONDERDEEL_NAAM = { verkenner: 'Verkenner', debat: 'Voorstellen en debat', stemmen: 'Stemmen', advies: 'Jouw advies', spaarpot: 'Spaarpot kiezen', uitleg: 'Uitleg', leren: 'Leren', voorspeller: 'Voorspeller', overig: 'Overig' };

export const maandCode = nu => new Date(nu).toISOString().slice(0, 7);
const r2 = v => Math.round(v * 100) / 100;

// Zorgt dat staat.kosten bestaat en bij deze maand hoort (nieuwe maand = opnieuw beginnen).
export function kostenVan(staat, nu = new Date(), usdEur) {
  const maand = maandCode(nu);
  if (staat.kosten?.maand !== maand) staat.kosten = { maand, usd: 0, eur: 0, usdEur: staat.kosten?.usdEur };
  const k = staat.kosten;
  if (usdEur) k.usdEur = usdEur;
  k.usdEur ||= 0.93;
  // Eenmalig extra (CONFIG.extraBudget): telt vanaf wat er al uitgegeven was toen het erbij kwam.
  const extra = CONFIG.extraBudget?.[maand] || 0;
  if (extra && k.extraVanaf == null) k.extraVanaf = Math.max(CONFIG.budgetEur, k.eur || 0);
  k.budget = extra ? r2(k.extraVanaf + extra) : CONFIG.budgetEur;
  k.reserve = CONFIG.adviesReserve;
  k.onderdelen ||= {};
  const g = grenzen(k);
  k.spaarstand = g.spaarstand;
  if (!g.allesDicht) delete k.gestopt;                  // extra budget erbij: dan draait alles weer
  if (!g.zittingenDicht) delete k.zittingenGestopt;
  return k;
}

// Boek dollars per onderdeel: { debat: 0.01, stemmen: 0.02 }
export function boek(staat, per, nu = new Date()) {
  const k = kostenVan(staat, nu);
  for (const [o, usd] of Object.entries(per || {})) {
    if (!(usd > 0)) continue;
    const naam = ONDERDELEN.includes(o) ? o : 'overig';
    k.onderdelen[naam] = (k.onderdelen[naam] || 0) + usd;
    k.usd = (k.usd || 0) + usd;
  }
  k.eur = r2(k.usd * k.usdEur);
  k.spaarstand = grenzen(k).spaarstand;
  for (const o of Object.keys(k.onderdelen)) k.onderdelen[o] = Math.round(k.onderdelen[o] * 1e6) / 1e6;
  return k;
}


// Wat mag er nog? De spaarstand rekent altijd met het vaste budget: extra geld maakt hem niet minder zuinig.
export function grenzen(k) {
  const eur = k?.eur || 0, budget = k?.budget || CONFIG.budgetEur, reserve = CONFIG.adviesReserve;
  return {
    zittingenDicht: eur >= budget - reserve,
    allesDicht: eur >= budget,
    spaarstand: eur >= (CONFIG.budgetEur - reserve) * CONFIG.spaarstandVanaf,
  };
}

// Meet wat er sinds nu bij kwam, per onderdeel. Werkt ook met een nep-llm zonder 'per' (dan: overig).
export function meter(llm) {
  const v = () => llm?.verbruik || {};
  const start = { usd: v().usd || 0, per: { ...(v().per || {}) } };
  return () => {
    const nu = v(), uit = {};
    let som = 0;
    for (const [o, usd] of Object.entries(nu.per || {})) { const d = usd - (start.per[o] || 0); if (d > 0) { uit[o] = d; som += d; } }
    const rest = (nu.usd || 0) - start.usd - som;
    if (rest > 1e-9) uit.overig = (uit.overig || 0) + rest;
    return uit;
  };
}

// Boek in een vers geladen staat (advies, voorspeller), zodat een zitting die tegelijk loopt niets overschrijft.
export async function boekVers(db, per, nu = new Date()) {
  if (!db?.loadState || !db.saveState || !Object.values(per || {}).some(x => x > 0)) return null;
  const st = await db.loadState().catch(() => null);
  if (!st) return null;
  const k = boek(st, per, nu);
  if (grenzen(k).allesDicht) k.gestopt = true;
  await db.saveState(st);
  return k;
}
