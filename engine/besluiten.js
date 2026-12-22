// Elk besluit met het waarom (hoofdstuk 6), en later: was het goed? (hoofdstuk 7, het leren gebruikt dit)
//
// Eén rij per besluit in de tabel 'besluiten': elke zitting (aangenomen, afgewezen, gestopt na ronde 1, of door de
// verkenner overgeslagen) en elk voorstel voor je echte geld dat niet uit een zitting kwam (spaarpot, ernstig nieuws).
// De redenen komen uit wat de verkenner en het debat al opleverden: dit kost geen extra AI. De ene korte zin is de
// uitleg die Haiku na een stemming toch al maakt.
//
// Nakijken (gratis, elke zitting): de koers na 7 en na 30 dagen, en voor kopen ook of eerst het doel of eerst de
// verkoopgrens geraakt werd. 'goed' betekent: achteraf de goede keuze (ook voor overslaan of afwijzen).
import { CONFIG, ECHT } from './config.js';

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r2 = v => Math.round(v * 100) / 100;
const r4 = v => Math.round(v * 1e4) / 1e4;
const pc = v => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1).replace('.', ',')}%`;
const eur = v => `€${Math.round(Math.abs(v)).toLocaleString('nl-NL')}`;
export const KOSTEN_PER_KANT = 0.0025;
export const GOED_DREMPEL = 0.02;   // overslaan was fout als de koers daarna 2% of meer de goede kant op ging

// ---------- De rekensom in euro's: gaat het goed / gaat het mis / kosten / gemiddeld per keer ----------
export function rekensom({ bedrag, stop, doel, kans }) {
  if (!(bedrag > 0) || !(stop > 0) || !(doel > 0) || !(kans > 0)) return null;
  const kosten = r2(bedrag * KOSTEN_PER_KANT * 2);
  const goed = r2(bedrag * doel - kosten), mis = r2(-(bedrag * stop + kosten));
  return { bedrag: r2(bedrag), kans: r4(kans), goed, mis, kosten, verwacht: r2(kans * goed + (1 - kans) * mis) };
}

// Het beste argument voor en tegen: van de helper die het vaakst gelijk had (bij gelijke stand: de langste reden)
export function besteArgumenten(stemmen = [], traders = []) {
  const score = id => { const t = traders.find(x => x.id === id) || {}; const n = (t.goed || 0) + (t.fout || 0); return n ? (t.goed || 0) / n : 0.5; };
  const naam = id => traders.find(x => x.id === id)?.name || id;
  const beste = kant => stemmen.filter(s => (s.stem === 'VOOR') === kant && s.reden)
    .sort((a, b) => score(b.id) - score(a.id) || String(b.reden).length - String(a.reden).length)[0];
  const vorm = s => s ? { id: s.id, naam: naam(s.id), tekst: String(s.reden).replace(/\s*\[B\d+\]/g, '').slice(0, 280) } : null;
  return { voor: vorm(beste(true)), tegen: vorm(beste(false)) };
}

// ---------- Een zitting als besluit ----------
// uitkomst: aangenomen | afgewezen | gestopt (na de eerste stemronde al duidelijk) | overgeslagen | geblokkeerd
export function besluitVanZitting({ roundId, nu = new Date(), voorstel = null, kans = null, beste = null, uitkomst, stemmen = [], stemmers = 0, nodig = CONFIG.stemmenNodig, voor = null, gestopt = false, traders = [], uitleg = null, trade = null, echt = null, signalen = [], reden = null, prijs = null, overgeslagenReden = null }) {
  const x = kans || beste;   // de kans van de verkenner (bij overslaan: het beste idee dat hij zag)
  const asset = voorstel?.asset || x?.asset || null, actie = voorstel?.actie || x?.actie || null;
  const redenen = [];
  if (x?.waarom) redenen.push(`Aanleiding: ${x.waarom}.`);
  if (x?.kans != null) redenen.push(`In de afgelopen 2 jaar kwam bij ${x.asset} in ${Math.round(x.kans * 100)} van de 100 vergelijkbare gevallen eerst het doel (${pc(x.doel)}) en pas daarna de verkoopgrens (−${Math.round(x.stop * 100)}%).${x.geleerd ? ` ${x.geleerd}` : ''}`);
  if (x?.nieuwsReden) redenen.push(`Nieuws: ${x.nieuwsReden}.`);
  else if (signalen.length) redenen.push(`Signalen: ${signalen.map(s => s.tekst || s).join(', ')}.`);
  if (echt?.tekst) redenen.push(echt.opdracht ? `Past in je plan: ${echt.wat}, pas na jouw tik.` : echt.tekst);
  const bedrag = echt?.opdracht?.bedrag || trade?.bedrag || voorstel?.bedrag || null;
  const som = x && actie === 'KOOP' ? rekensom({ bedrag, stop: echt?.opdracht?.stop && echt.opdracht.prijs ? 1 - echt.opdracht.stop / echt.opdracht.prijs : x.stop, doel: x.doel, kans: x.kans }) : null;
  const arg = besteArgumenten(stemmen, traders);
  const zin = uitleg?.melding || uitleg?.waarom || reden || standaardReden({ uitkomst, x, voor, stemmers, nodig, overgeslagenReden });
  return {
    t: nu.toISOString(), soort: 'zitting', round_id: roundId, opdracht_id: echt?.opdracht?.id ?? null, asset, actie, uitkomst, echt: !!echt?.opdracht,
    reden: String(zin).slice(0, 300), redenen: redenen.slice(0, 3),
    som, prijs: prijs ?? x?.prijs ?? null, stop: x?.stop ?? null, doel: x?.doel ?? null, kans: x?.kans ?? null, bron: x?.bron || (voorstel ? 'debat' : null),
    stemmen: stemmen.length ? { voor, tegen: stemmen.length - voor, nodig, totaal: stemmers, gestopt, lijst: stemmen.map(s => ({ id: s.id, naam: traders.find(t => t.id === s.id)?.name || s.id, stem: s.stem })), beste: arg } : null,
    signalen: signalen.map(s => s.id || s), uitleg: uitleg ? { verwachting: uitleg.verwachting, plan: uitleg.plan } : null,
  };
}

function standaardReden({ uitkomst, x, voor, stemmers, nodig, overgeslagenReden }) {
  if (overgeslagenReden) return overgeslagenReden;
  if (uitkomst === 'gestopt') return `Na de eerste stemronde was het al duidelijk: ${voor} van ${stemmers} voor, ${nodig} nodig.`;
  if (uitkomst === 'afgewezen') return `Niet genoeg helpers waren overtuigd: ${voor} van ${stemmers} voor, ${nodig} nodig.`;
  if (uitkomst === 'overgeslagen') return x ? `De rekensom was niet goed genoeg: ${x.actie === 'KOOP' ? 'kopen' : 'verkopen'} ${x.asset} levert gemiddeld ${pc(x.ev)} op, na kosten.` : 'De verkenner vond niets wat de moeite waard was.';
  return 'Besloten door het parlement.';
}

// ---------- Een voorstel voor je echte geld dat niet uit een zitting kwam (spaarpot, ernstig nieuws, je eigen vraag) ----------
export function besluitVanOpdracht(o, nu = new Date()) {
  const soort = /instap|spaarpot|plan/i.test(o.bron || '') || o.soort === 'kern' ? 'spaarpot' : /nieuws/i.test(o.bron || '') ? 'nieuws' : o.soort === 'advies' ? 'advies' : 'zitting';
  const redenen = [];
  if (o.reden) redenen.push(o.reden);
  if (soort === 'spaarpot') redenen.push(`Volgens je plan: de spaarpot is ${Math.round(ECHT.spaarpot * 100)}% van je geld, voor maanden tot jaren.`);
  if (soort === 'nieuws') redenen.push('Bij zulk nieuws verkopen we liever meteen dan te wachten op de verkoopgrens.');
  return {
    t: nu.toISOString(), soort, round_id: o.round_id ?? null, opdracht_id: o.id ?? null, asset: o.asset, actie: o.kant === 'koop' ? 'KOOP' : 'VERKOOP',
    uitkomst: o.status === 'geblokkeerd' ? 'geblokkeerd' : 'voorgelegd', echt: true, reden: String(o.reden || o.bron || 'Voorstel voor je echte geld.').slice(0, 300),
    redenen: redenen.slice(0, 3), som: null, prijs: o.prijs ?? null, stop: null, doel: null, kans: null, bron: o.bron || soort, stemmen: null, signalen: [], uitleg: null,
  };
}

let gewaarschuwd = false;
export async function bewaarBesluit(db, rij) {
  if (!db?.insertBesluit || !rij) return null;
  try { return await db.insertBesluit(rij); }
  catch (e) { if (!gewaarschuwd) { gewaarschuwd = true; log('⚠ besluit bewaren mislukt (staat de tabel besluiten in Supabase?):', e.message); } return null; }
}

// ---------- Nakijken: na 7 en 30 dagen, en de weg ernaartoe (eerst doel of eerst verkoopgrens?) ----------
// Was het achteraf goed?  kopen (aangenomen/voorgelegd): de koers steeg meer dan de kosten.
//                         kopen afgewezen/overgeslagen: de koers steeg NIET 2% of meer (anders een gemiste kans).
//                         verkopen: omgekeerd. Spaarpot: geen oordeel (lange termijn).
export function wasGoed(b, r) {
  if (r == null || !b.actie || b.soort === 'spaarpot') return null;
  const gedaan = ['aangenomen', 'voorgelegd'].includes(b.uitkomst);
  const op = b.actie === 'KOOP' ? r : -r;
  return gedaan ? op > KOSTEN_PER_KANT * 2 : op < GOED_DREMPEL;
}

export async function nakijkenBesluiten(db, prijzen, nu = new Date(), { verkopen = [] } = {}) {
  if (!db?.besluitenTeVolgen) return 0;
  let n = 0;
  const rows = await db.besluitenTeVolgen(new Date(nu - 40 * 864e5).toISOString()).catch(() => []);
  for (const b of rows) {
    const p = prijzen[b.asset], dagen = (nu - new Date(b.t)) / 864e5;
    const patch = {};
    if (b.prijs > 0 && p > 0) {
      const r = p / b.prijs - 1;
      // de weg: voor kopen met een doel en verkoopgrens: wat kwam eerst?
      const v = { ...(b.volg || {}) };
      v.hoogste = r4(Math.max(v.hoogste ?? r, r)); v.laagste = r4(Math.min(v.laagste ?? r, r));
      if (b.actie === 'KOOP' && b.doel > 0 && b.stop > 0 && !v.uitkomst && dagen <= 30) { if (r >= b.doel) v.uitkomst = 'doel'; else if (r <= -b.stop) v.uitkomst = 'stop'; }
      // alleen schrijven als er echt iets verandert (doel/grens geraakt, of hoogste/laagste 2 punt verder): scheelt schrijfwerk
      const oud = b.volg || {};
      if (v.uitkomst !== oud.uitkomst || oud.hoogste == null || v.hoogste - oud.hoogste >= 0.02 || oud.laagste - v.laagste >= 0.02) patch.volg = v;
      if (dagen >= 7 && b.na7 == null) { patch.na7 = r4(r); patch.goed7 = wasGoed(b, r); patch.goed = patch.goed7; }
      if (dagen >= 30 && b.na30 == null) { patch.na30 = r4(r); patch.goed30 = wasGoed(b, r); patch.goed = patch.goed30 ?? patch.goed ?? b.goed; }
    }
    // bij verkoop (echt geld): de verkoopgrens of een verkoop sloot de positie
    const vk = b.opdracht_id && verkopen.find(x => x.koopId === b.opdracht_id);
    if (vk && !b.bij_verkoop) patch.bij_verkoop = vk;
    if (dagen >= 30 && (b.na30 != null || patch.na30 != null || !(b.prijs > 0))) patch.klaar = true;
    if (Object.keys(patch).length) { await db.updateBesluit(b.id, patch).catch(() => {}); Object.assign(b, patch); n++; }
  }
  return n;
}

// Verkochte kansen van je echte geld (verkoopgrens geraakt): voor "bij verkoop: was het goed?"
export function verkopenUitOpdrachten(opdrachten = []) {
  return opdrachten.filter(o => o.kant === 'koop' && o.resultaat?.stopOrder?.status === 'uitgevoerd' && o.resultaat.eur > 0)
    .map(o => ({ koopId: o.id, eur: o.resultaat.stopOrder.eur, winst: r2(o.resultaat.stopOrder.eur - o.resultaat.eur), t: o.resultaat.stopOrder.t, tekst: `Verkocht via de verkoopgrens: ${o.resultaat.stopOrder.eur - o.resultaat.eur >= 0 ? '+' : '−'}${eur(o.resultaat.stopOrder.eur - o.resultaat.eur)}` }));
}
