// Het plan van je echte geld: welke munten horen in de spaarpot, en met welk deel?
// Hamerslag kiest de munten 1× per maand (spaarpot.js). Deze module houdt de keuze bij, zodat alle regels
// (risicobewaker, koopruimte, uitvoeren) dezelfde verdeling gebruiken. Zonder keuze: alles in Bitcoin.
import { ECHT } from './config.js';

const r2 = v => Math.round(v * 100) / 100;
let verdeling = { BTC: 1 };   // deel van de spaarpot per munt (samen 1)

// Maakt van een voorgestelde verdeling een die altijd aan de regels voldoet:
// Bitcoin minstens de helft, hooguit 3 andere munten, elk minstens 10% van de spaarpot,
// en (als het totaal bekend is) elk groot genoeg om te kunnen kopen (minstens €50).
export function geldigeVerdeling(v, totaal = null) {
  const anders = Object.entries(v || {})
    .map(([s, w]) => [String(s).toUpperCase(), Number(w)])
    .filter(([s, w]) => s !== 'BTC' && Number.isFinite(w) && w >= ECHT.spaarpotMinAndere)
    .filter(([, w]) => !(totaal > 0) || totaal * ECHT.spaarpot * w >= ECHT.minTrade)
    .sort((a, b) => b[1] - a[1])
    .slice(0, ECHT.spaarpotMaxAnder);
  let somAnders = anders.reduce((a, [, w]) => a + w, 0);
  const maxAnders = 1 - ECHT.spaarpotBtcMin;
  const f = somAnders > maxAnders ? maxAnders / somAnders : 1;   // te veel in andere munten: naar verhouding kleiner
  const uit = {};
  for (const [s, w] of anders) uit[s] = r2(w * f);
  somAnders = Object.values(uit).reduce((a, w) => a + w, 0);
  return { BTC: r2(1 - somAnders), ...uit };
}

export function zetSpaarpot(v, totaal = null) { verdeling = geldigeVerdeling(v || { BTC: 1 }, totaal); return verdeling; }
export const spaarpotVerdeling = () => ({ ...verdeling });
export const isKern = sym => sym in verdeling;
export const doelVan = sym => ECHT.spaarpot * (verdeling[sym] || 0);          // doel als deel van je totaal
export const maxVoorMunt = sym => isKern(sym) ? doelVan(sym) : ECHT.maxPerKans;
export const spaarpotTekst = () => Object.entries(verdeling).map(([s, w]) => `${s} ${Math.round(w * ECHT.spaarpot * 100)}%`).join(', ');
