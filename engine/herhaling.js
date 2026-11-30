// Herhaalde voorstellen overslaan (kostenbesparing zonder iets te missen).
// Een zitting kost pas echt geld als er een voorstel op tafel komt: debat met Eva (Sonnet) en 10 stemmen (ook Opus),
// samen ± 4 à 5 cent. Komt hetzelfde voorstel (zelfde asset, zelfde actie) terug dat kort geleden al is afgewezen,
// en is er sindsdien niets veranderd, dan is opnieuw stemmen betalen voor een besluit dat we al hadden.
// 'Iets veranderd' = de koers bewoog minstens zoveel als de uurdrempel van de uurcheck, of er is nieuw nieuws over die asset.
import { ZITTING, drempelVan } from './config.js';

export const KOSTEN_PER_STEMMING = 0.045;   // euro, schatting uit de weeksimulatie (debat + stemming)

export function isHerhaling(p, staat, { prijzen = {}, nieuws = [], nu = new Date() } = {}) {
  if (!p || p.actie === 'NIKS') return null;
  for (const a of staat?.afgewezen || []) {
    if (a.asset !== p.asset || a.actie !== p.actie) continue;
    const sinds = nu - new Date(a.t);
    if (sinds < 0 || sinds > ZITTING.herhalingUren * 3600e3) continue;
    const nuPrijs = Number(prijzen[p.asset]);
    if (!(a.prijs > 0) || !(nuPrijs > 0)) continue;                        // geen vergelijking mogelijk: gewoon bespreken
    const beweging = nuPrijs / a.prijs - 1;
    if (Math.abs(beweging) >= drempelVan(p.asset)[0]) continue;              // koers flink bewogen: opnieuw bekijken
    if (nieuws.some(n => (n.assets || []).includes(p.asset) && new Date(n.tijd) > new Date(a.t))) continue;   // nieuw nieuws
    return { ...a, beweging };
  }
  return null;
}

export function onthoudAfwijzing(staat, voorstel, prijs, voor, nu = new Date()) {
  if (!voorstel || !(prijs > 0)) return;
  const vers = (staat.afgewezen || []).filter(x => nu - new Date(x.t) < 24 * 3600e3);
  staat.afgewezen = [{ t: nu.toISOString(), asset: voorstel.asset, actie: voorstel.actie, prijs, voor }, ...vers].slice(0, 30);
}

export function telBesparing(staat, aantal, nu = new Date()) {
  if (!aantal) return;
  const maand = nu.toISOString().slice(0, 7);
  if (staat.herhaald?.maand !== maand) staat.herhaald = { maand, aantal: 0 };
  staat.herhaald.aantal += aantal;
}
