// De meeschuivende verkoopgrens van elke kans, en verkoopvoorstellen bij ernstig nieuws. Alles rekenwerk, geen AI.
//
// Bitvavo heeft geen ingebouwde trailing stop. Daarom staat er een gewone stop-loss-order op Bitvavo (gezet na jouw ja op
// de aankoop), en schuift deze controle (elke ± 5 minuten) hem omhoog: 10% (top 10) of 15% onder de hoogste koers
// sinds de aankoop. Alleen omhoog, nooit omlaag. Verplaatsen gaat in één keer (er is geen moment zonder grens).
import { ADVIES, ECHT, vindAsset, trefwoorden } from './config.js';
import { verplaatsStop as verplaatsEcht, bitvavoMarkt } from './bitvavo.js';
import { maakOpdracht } from './uitvoeren.js';

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const eur = v => `€${Number(v || 0).toLocaleString('nl-NL', { maximumFractionDigits: v >= 100 ? 0 : 2 })}`;

// Waar hoort de grens nu te staan? (null = blijven staan)
export function nieuweGrens({ stop, hoogste, afstand, prijsNu }) {
  const top = Math.max(Number(hoogste) || 0, Number(prijsNu) || 0);
  if (!(top > 0) || !(afstand > 0) || !(stop > 0)) return null;
  const grens = top * (1 - afstand);
  return grens >= stop * (1 + ECHT.grensStap) && grens < prijsNu ? { grens, hoogste: top } : null;
}

export async function schuifGrenzen({ db, push, koersen = {}, nu = new Date(), verplaats = verplaatsEcht, marktInfo = bitvavoMarkt } = {}) {
  if (!db.opdrachtenMetStatus) return [];
  const rows = await db.opdrachtenMetStatus(['uitgevoerd']).catch(() => []);
  const uit = [];
  for (const o of rows) {
    const res = o.resultaat || {}, so = res.stopOrder;
    if (o.kant !== 'koop' || so?.status !== 'open' || !so.orderId) continue;
    const prijsNu = Number(koersen[o.asset]?.prijs);
    if (!(prijsNu > 0)) continue;
    const afstand = res.afstand ?? (o.prijs > 0 && so.stop > 0 ? 1 - so.stop / o.prijs : null);
    const hoogsteOud = Math.max(Number(res.hoogste) || 0, Number(res.gemPrijs) || 0);
    const n = nieuweGrens({ stop: Number(so.stop), hoogste: hoogsteOud, afstand, prijsNu });
    if (!n) {
      if (prijsNu > hoogsteOud) await db.updateOpdracht(o.id, { resultaat: { ...res, hoogste: prijsNu } });   // alleen de hoogste koers bijhouden
      continue;
    }
    try {
      const info = await marktInfo(o.markt);
      const r = await verplaats({ markt: o.markt, orderId: so.orderId, stop: n.grens, info, operatorId: ADVIES.operatorId });
      if (!(r.stop > so.stop)) throw new Error(`Bitvavo gaf een lagere grens terug (${r.stop})`);   // nooit omlaag
      const patch = { resultaat: { ...res, afstand, hoogste: n.hoogste, stopOrder: { ...so, stop: r.stop, verschoven: nu.toISOString() }, grensFouten: 0 } };
      await db.updateOpdracht(o.id, patch);
      uit.push({ id: o.id, asset: o.asset, van: so.stop, naar: r.stop });
      log(`verkoopgrens ${o.asset}: ${eur(so.stop)} → ${eur(r.stop)}`);
    } catch (e) {
      const fouten = (res.grensFouten || 0) + 1;
      await db.updateOpdracht(o.id, { resultaat: { ...res, grensFouten: fouten } }).catch(() => {});
      log(`⚠ verkoopgrens ${o.asset} verschuiven mislukt:`, e.message);
      if (fouten === 3) await push?.({ titel: `Verkoopgrens ${o.asset} schuift niet mee`, tekst: `Het lukt al 3 keer niet om de grens omhoog te zetten (${e.message}). De oude grens van ${eur(so.stop)} staat nog wel. Je kunt hem zelf hoger zetten in de Bitvavo-app.`, url: './#home', prio: 4, db });
    }
  }
  return uit;
}

// ---------- Ernstig nieuws over een kans: meteen een verkoopvoorstel (ook in de eerste 7 dagen) ----------
export const ERNSTIG = ['hack', 'hacked', 'gehackt', 'exploit', 'exploited', 'drained', 'delist', 'delisted', 'delisting', 'lawsuit', 'sued', 'sues', 'rechtszaak', 'aangeklaagd', 'charged', 'fraud', 'fraude', 'insolvent', 'bankrupt', 'bankruptcy', 'faillissement', 'rug pull'];
export function isErnstig(titel, sym) {
  const t = String(titel || '').toLowerCase();
  const a = vindAsset(sym) || { sym, naam: sym };
  const woorden = trefwoorden(a);
  if (!woorden.length) woorden.push(String(sym).toLowerCase());
  const overMunt = woorden.some(w => new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`, 'i').test(t));
  const ernstig = ERNSTIG.find(w => new RegExp(`(^|[^a-z])${w}([^a-z]|$)`, 'i').test(t));
  return overMunt && ernstig ? ernstig : null;
}

export async function ernstigNieuws({ db, push, bezit, nieuws = [], nu = new Date(), maxUren = 6 } = {}) {
  if (!db.opdrachtenMetStatus || !nieuws.length) return [];
  const rows = await db.opdrachtenMetStatus(['uitgevoerd', 'voorstel', 'akkoord', 'bezig']).catch(() => []);
  const kansen = rows.filter(o => o.status === 'uitgevoerd' && o.kant === 'koop' && o.resultaat?.stopOrder?.status === 'open');
  const open = new Set(rows.filter(o => o.status !== 'uitgevoerd').map(o => o.asset));
  const gemeld = bezit.ernstigGemeld ||= {};
  const uit = [];
  for (const sym of new Set(kansen.map(o => o.asset))) {
    const pos = (bezit.posities || []).find(p => p.sym === sym && p.waar === 'Bitvavo');
    if (!pos?.waarde || open.has(sym)) continue;
    const kop = nieuws.find(n => nu - new Date(n.published_at || n.tijd || 0) < maxUren * 3600e3 && isErnstig(n.title || n.titel, sym) && !gemeld[n.url || n.title || n.titel]);
    if (!kop) continue;
    const titel = kop.title || kop.titel, woord = isErnstig(titel, sym);
    gemeld[kop.url || titel] = nu.toISOString();
    const o = await maakOpdracht(db, { soort: 'actief', bron: 'Ernstig nieuws', asset: sym, kant: 'verkoop', alles: true, bedrag: pos.waarde, prijs: pos.prijs, reden: `Ernstig nieuws (${woord}): "${String(titel).slice(0, 140)}". Bij zulk nieuws verkopen we liever meteen dan te wachten op de verkoopgrens.` }, nu);
    uit.push(o);
    await push?.({ titel: `Ernstig nieuws over ${sym}: verkopen?`, tekst: `${String(titel).slice(0, 120)}. Hamerslag stelt voor al je ${sym} (${eur(pos.waarde)}) te verkopen. Tik om ja of nee te zeggen.`, url: './#home', prio: 5, db });
    log(`ernstig nieuws ${sym}: ${titel}`);
  }
  for (const [k, t] of Object.entries(gemeld)) if (nu - new Date(t) > 30 * 864e5) delete gemeld[k];
  return uit;
}
