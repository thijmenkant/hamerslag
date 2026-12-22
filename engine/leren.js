// Hamerslag leert van zichzelf (hoofdstuk 7). Alles rekenwerk; hooguit één korte zin per week met Haiku.
//
// Wat hij zelf mag bijstellen (en verder NIETS: jouw tik, de noodrem, bedragen en percentages, de verdeling, het budget,
// de verkoopgrenzen blijven vast):
//   1. stemgewicht per helper: wie vaker gelijk had, telt iets zwaarder mee bij de stemming
//   2. kans-bijstelling: zegt de verkenner vaak 60% maar gaat het maar 52% goed, dan schaalt hij zijn kansen bij
//   3. lessen: patronen die vaak goed of fout gaan; die schuiven de kans van de verkenner een klein beetje en gaan mee
//      in het debat
// Grenzen: pas na 30 nagekeken gevallen, hooguit 10% aanpassing per week, lessen vervallen na 3 maanden als ze niet
// opnieuw kloppen. Eén keer per week (maandag), op basis van de besluiten en de stemmen die zijn nagekeken.
import { MODELLEN } from './config.js';

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const r2 = v => Math.round(v * 100) / 100;
const r3 = v => Math.round(v * 1000) / 1000;
const klem = (v, a, b) => Math.max(a, Math.min(b, v));

export const LEREN = {
  minGevallen: 30,            // pas bijstellen na 30 nagekeken gevallen
  maxStap: 0.10,              // hooguit 10% per week
  gewicht: [0.5, 1.5],        // stemgewicht blijft tussen 0,5 en 1,5
  kansFactor: [0.6, 1.4],
  lesMin: 8,                  // een patroon telt pas als les na 8 gevallen
  lesGoed: 0.70, lesFout: 0.30,
  lesVerschuiving: 0.03,      // een les schuift de kans van de verkenner hooguit 3 procentpunt
  lesDagen: 90,               // lessen vervallen na 3 maanden als ze niet opnieuw blijken te kloppen
  maxLessen: 3,
};

export const weekCode = nu => { const d = new Date(Date.UTC(nu.getUTCFullYear(), nu.getUTCMonth(), nu.getUTCDate())); const dag = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - dag); const jan1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1)); return `${d.getUTCFullYear()}-W${String(Math.ceil(((d - jan1) / 864e5 + 1) / 7)).padStart(2, '0')}`; };
const stap = (oud, doel, [min, max]) => r3(klem(oud * klem(doel / oud, 1 - LEREN.maxStap, 1 + LEREN.maxStap), min, max));

const BRON_WOORD = { trend: 'een stijgende trend', terugval: 'een terugval in een stijgende markt', nieuws: 'een nieuwsbericht', trendbreuk: 'een trendbreuk', debat: 'een voorstel uit het debat' };
const lesSleutel = b => b.actie && b.bron && b.bron in BRON_WOORD ? `${b.actie}|${b.bron}` : null;
function lesTekst(sleutel, goed, n) {
  const [actie, bron] = sleutel.split('|');
  const wat = `${actie === 'KOOP' ? 'Kopen' : 'Verkopen'} na ${BRON_WOORD[bron]}`;
  return `${wat} ging ${goed} van de ${n} keer ${goed / n >= 0.5 ? 'goed' : 'mis'}.`;
}

// De weekstap. besluiten: nagekeken (goed != null). traders: met goed/fout uit de stemmen.
export function leerStap({ leren = {}, besluiten = [], traders = [], nu = new Date() }) {
  const l = { gewichten: {}, kansFactor: 1, lessen: [], ...leren };
  const week = weekCode(nu);
  if (l.week === week) return { leren: l, wijzigingen: [] };
  const wijzigingen = [];
  // 1. stemgewicht per helper (uit de nagekeken stemmen: goed/fout per trader)
  for (const t of traders) {
    const n = (t.goed || 0) + (t.fout || 0);
    if (n < LEREN.minGevallen) continue;
    const oud = l.gewichten[t.id] ?? 1;
    const nieuw = stap(oud, klem((t.goed || 0) / n / 0.5, ...LEREN.gewicht), LEREN.gewicht);
    if (Math.abs(nieuw - oud) >= 0.005) { l.gewichten[t.id] = nieuw; wijzigingen.push({ soort: 'gewicht', id: t.id, naam: t.name || t.id, van: oud, naar: nieuw, score: r2((t.goed || 0) / n) }); }
  }
  // 2. kans-bijstelling: hoe vaak kwam echt eerst het doel, tegenover wat de verkenner zei?
  const metKans = besluiten.filter(b => b.kans > 0 && ['doel', 'stop'].includes(b.volg?.uitkomst));
  if (metKans.length >= LEREN.minGevallen) {
    const gezegd = metKans.reduce((a, b) => a + Number(b.kans), 0) / metKans.length;
    const echt = metKans.filter(b => b.volg.uitkomst === 'doel').length / metKans.length;
    const oud = l.kansFactor ?? 1, nieuw = stap(oud, klem(echt / gezegd, ...LEREN.kansFactor), LEREN.kansFactor);
    l.kansMeting = { n: metKans.length, gezegd: r3(gezegd), echt: r3(echt), t: nu.toISOString() };
    if (Math.abs(nieuw - oud) >= 0.005) { l.kansFactor = nieuw; wijzigingen.push({ soort: 'kans', van: oud, naar: nieuw, gezegd: r2(gezegd), echt: r2(echt), n: metKans.length }); }
  }
  // 3. lessen (pas als er in totaal 30 nagekeken zijn)
  if (besluiten.length >= LEREN.minGevallen) {
    const groepen = {};
    for (const b of besluiten.filter(b => nu - new Date(b.t) < LEREN.lesDagen * 864e5)) { const k = lesSleutel(b); if (k) (groepen[k] ||= []).push(b); }
    for (const [k, lijst] of Object.entries(groepen)) {
      // 'goed' bij een les = de handeling (kopen/verkopen) pakte goed uit, ook als hij werd overgeslagen
      const uitkomsten = lijst.map(b => b.na7 ?? b.na30).filter(r => r != null);
      if (uitkomsten.length < LEREN.lesMin) continue;
      const [actie] = k.split('|');
      const goed = uitkomsten.filter(r => actie === 'KOOP' ? r > 0.005 : r < -0.005).length, n = uitkomsten.length, deel = goed / n;
      if (deel < LEREN.lesGoed && deel > LEREN.lesFout) continue;
      const oud = l.lessen.find(x => x.sleutel === k);
      const les = { sleutel: k, tekst: lesTekst(k, goed, n), goed, n, richting: deel >= LEREN.lesGoed ? 1 : -1, sinds: oud?.sinds || nu.toISOString(), bevestigd: nu.toISOString() };
      if (!oud) wijzigingen.push({ soort: 'les', tekst: les.tekst });
      l.lessen = [...l.lessen.filter(x => x.sleutel !== k), les];
    }
  }
  // lessen die 3 maanden niet opnieuw klopten vervallen
  const voor = l.lessen.length;
  l.lessen = l.lessen.filter(x => nu - new Date(x.bevestigd) < LEREN.lesDagen * 864e5).sort((a, b) => b.n - a.n);
  if (l.lessen.length < voor) wijzigingen.push({ soort: 'vervallen', aantal: voor - l.lessen.length });
  l.week = week; l.t = nu.toISOString(); l.nagekeken = besluiten.length;
  return { leren: l, wijzigingen };
}

// De kans van de verkenner bijstellen met wat hij leerde (factor + lessen). Geeft de nieuwe kans en een korte uitleg.
export function bijgesteldeKans(x, leren) {
  if (!leren || !(x?.kans > 0)) return null;
  const f = leren.kansFactor ?? 1;
  const les = (leren.lessen || []).find(l => l.sleutel === `${x.actie}|${x.bron}`);
  const schuif = les ? les.richting * LEREN.lesVerschuiving : 0;
  if (f === 1 && !schuif) return null;
  const kans = r3(klem(x.kans * f + schuif, 0.01, 0.99));
  const delen = [];
  if (f !== 1) delen.push(`zijn kansen ${f < 1 ? 'iets lager' : 'iets hoger'} gezet (×${String(f).replace('.', ',')}), omdat het vaker ${f < 1 ? 'tegen' : 'mee'}viel`);
  if (les) delen.push(`les: ${les.tekst.toLowerCase()}`);
  return { kans, uitleg: `Hamerslag heeft ${delen.join('; ')}.` };
}

// Gewogen stemmen: met alle gewichten 1 is dit precies het gewone tellen
export function gewogenVoor(stemmen, gewichten = {}) {
  if (!stemmen.length) return 0;
  const w = s => gewichten[s.id] ?? 1;
  const totaal = stemmen.reduce((a, s) => a + w(s), 0);
  return r2(stemmen.filter(s => s.stem === 'VOOR').reduce((a, s) => a + w(s), 0) * stemmen.length / totaal);
}

// Tekst voor het debat
export const lessenContext = leren => (leren?.lessen || []).length ? `\nWAT HAMERSLAG LEERDE (uit nagekeken besluiten, gebruik het als je het relevant vindt): ${leren.lessen.slice(0, LEREN.maxLessen).map(l => l.tekst).join(' ')}` : '';

// Eén zin voor Home: "Hamerslag leerde deze week …". Met Haiku als het mag, anders gewoon uit de cijfers.
export function weekZinZonderAI(wijzigingen, leren) {
  const les = wijzigingen.find(w => w.soort === 'les');
  if (les) return `dat ${les.tekst.charAt(0).toLowerCase()}${les.tekst.slice(1)}`;
  const k = wijzigingen.find(w => w.soort === 'kans');
  if (k) return `dat zijn kansen ${k.naar < k.van ? 'te hoog' : 'te laag'} waren: hij zei gemiddeld ${Math.round(k.gezegd * 100)}%, het werd ${Math.round(k.echt * 100)}%. Hij stelt ze bij.`;
  const g = wijzigingen.filter(w => w.soort === 'gewicht').sort((a, b) => b.naar - a.naar)[0];
  if (g) return `dat ${g.naam} vaker gelijk heeft (${Math.round(g.score * 100)}%): die stem telt nu iets zwaarder.`;
  const n = leren?.nagekeken || 0;
  return n < LEREN.minGevallen ? `nog niets: er zijn ${n} van de ${LEREN.minGevallen} besluiten nagekeken die nodig zijn om te leren.` : 'niets nieuws: wat hij al wist, klopt nog.';
}

export async function weekZin({ llm, wijzigingen, leren, budgetOp = false }) {
  const zonder = weekZinZonderAI(wijzigingen, leren);
  if (!llm || budgetOp || !wijzigingen.length) return { tekst: zonder, ai: false };
  try {
    const j = await llm.vraagJson(`Schrijf één korte Nederlandse zin (hoogstens 20 woorden) die begint na de woorden "Hamerslag leerde deze week". Simpel, voor iemand zonder verstand van beleggen. Geen getallen achter de komma. Alleen deze feiten:\n${wijzigingen.map(w => JSON.stringify(w)).join('\n')}\nAntwoord als JSON: {"zin": "..."}`, { maxTokens: 120, temperature: 0, model: MODELLEN.haiku.id, onderdeel: 'leren', effort: null });
    const zin = String(j?.zin || '').trim().replace(/^Hamerslag leerde deze week\s*/i, '');
    return zin ? { tekst: zin.slice(0, 200), ai: true } : { tekst: zonder, ai: false };
  } catch (e) { log('⚠ weekzin mislukt:', e.message); return { tekst: zonder, ai: false }; }
}
