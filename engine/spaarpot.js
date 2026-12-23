// De spaarpot (50% van je totaal): welke munten, het instapplan en de maandcontrole.
//
//   1. Kiezen (1× per maand): eerst gratis op regels (top 10, minstens 4 jaar oud, ≥ €1 miljoen handel per dag op
//      Bitvavo, geen stablecoins), dan één korte vraag aan Haiku: welke hooguit 3 naast Bitcoin, en waarom (gewone woorden).
//      Bitcoin is altijd minstens de helft. Geen AI-budget of geen antwoord: de vorige keuze blijft (eerst: alleen Bitcoin).
//   2. Instapplan: nieuw geld gaat in 2 stapjes binnen ± 1 week naar de spaarpot. Elk stapje koopt de munt die
//      het verst onder zijn doel zit, en is een voorstel met jouw tik.
//   3. Maandcontrole: wijkt een munt 5 procentpunt of meer af, dan een voorstel om bij te stellen. Losse munten die niet
//      in het plan passen (bijv. oude crypto) krijgen een verkoopvoorstel. Nooit automatisch verkopen.
import { ECHT, LANCERING, STABLES, MODELLEN, vindAsset } from './config.js';
import { geldigeVerdeling, spaarpotVerdeling, isKern, doelVan } from './plan.js';
import { standUitBezit, koopRuimte, grenzen, maakOpdracht } from './uitvoeren.js';

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const eur = v => `€${Number(v || 0).toLocaleString('nl-NL', { minimumFractionDigits: 0, maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 })}`;
const r2 = v => Math.round(v * 100) / 100;
const naam = sym => vindAsset(sym)?.naam || sym;
const maandVan = nu => new Date(nu).toISOString().slice(0, 7);
const OPEN = ['voorstel', 'akkoord', 'bezig'];

// ---------- 1. Kiezen ----------
export function jarenOud(sym, nu = new Date()) {
  const l = LANCERING[sym];
  return l ? (nu - new Date(`${l}-01T00:00:00Z`)) / (365.25 * 864e5) : null;
}

// Welke munten mogen in de spaarpot? markt: rijen uit de markttabel (rank, chg7d), bv: Bitvavo-tickers (volume in euro)
export function kandidaten({ markt = {}, bv = {}, nu = new Date() }) {
  const uit = [];
  for (const m of Object.values(markt)) {
    const sym = m.symbol;
    if (m.kind !== 'crypto' || !(m.rank <= ECHT.spaarpotTop)) continue;
    if (STABLES.has(String(sym).toLowerCase()) || STABLES.has(String(vindAsset(sym)?.cg || '').toLowerCase())) continue;
    const jaren = jarenOud(sym, nu);
    if (!(jaren >= ECHT.spaarpotMinJaren)) continue;
    const volume = bv[sym]?.volume || 0;
    if (volume < ECHT.minVolumeEur) continue;
    uit.push({ sym, naam: m.name || naam(sym), rank: m.rank, jaren: Math.floor(jaren), volume: Math.round(volume), chg7d: m.chg7d != null ? Number(m.chg7d) : null, trend: m.trend || null });
  }
  if (!uit.some(k => k.sym === 'BTC')) uit.unshift({ sym: 'BTC', naam: 'Bitcoin', rank: 1, jaren: Math.floor(jarenOud('BTC', nu)), volume: Math.round(bv.BTC?.volume || 0) });
  return uit.sort((a, b) => a.rank - b.rank);
}

export function kiesPrompt(lijst, vorige) {
  return `Je beheert de SPAARPOT van een particuliere belegger: ${Math.round(ECHT.spaarpot * 100)}% van zijn crypto-geld op Bitvavo, voor maanden tot jaren, zonder verkopen op korte termijn.
Regels: Bitcoin is minstens de helft van de spaarpot. Daarnaast hooguit 3 andere munten uit deze lijst (die voldoen al aan: top 10, minstens 4 jaar oud, goed verhandelbaar, geen stablecoin). Een andere munt krijgt minstens 10% van de spaarpot. Alleen Bitcoin mag ook.
Denk logisch na: spreiding helpt alleen als een munt een eigen, blijvende reden van bestaan heeft. Wissel niet zonder duidelijke reden: elke wissel kost handelskosten.

KANDIDATEN:
${lijst.map(k => `- ${k.sym} (${k.naam}): #${k.rank} op marktwaarde, ${k.jaren} jaar oud, €${(k.volume / 1e6).toFixed(1)} mln handel per dag op Bitvavo${k.chg7d != null ? `, week ${(k.chg7d * 100).toFixed(1)}%` : ''}`).join('\n')}

VORIGE KEUZE: ${vorige ? Object.entries(vorige).map(([s, w]) => `${s} ${Math.round(w * 100)}%`).join(', ') : 'nog geen (nu alleen Bitcoin)'}

Antwoord ALLEEN met JSON, in gewone Nederlandse woorden die iedereen snapt (geen vakjargon):
{"munten": {"BTC": 0.6, "...": 0.2}, "waarom": "één of twee zinnen over de keuze als geheel", "perMunt": {"BTC": "één korte zin", "...": "één korte zin"}}`;
}

// 1× per maand (of als er nog geen keuze is). Kost één Haiku-vraag.
export async function kiesSpaarpot({ bezit, llm, markt, bv, budgetOp = false, nu = new Date() }) {
  const sp = bezit.spaarpot;
  if (sp?.maand === maandVan(nu)) return null;
  const lijst = kandidaten({ markt, bv, nu });
  let keuze = null;
  if (llm && !budgetOp && lijst.length > 1) {
    try {
      const j = await llm.vraagJson(kiesPrompt(lijst, sp?.munten), { maxTokens: 600, temperature: 0, model: MODELLEN.haiku.id, onderdeel: 'spaarpot', effort: null });
      const toegestaan = new Set(lijst.map(k => k.sym));
      const munten = Object.fromEntries(Object.entries(j?.munten || {}).map(([s, w]) => [String(s).toUpperCase(), Number(w)]).filter(([s]) => toegestaan.has(s)));
      const perMunt = Object.fromEntries(Object.entries(j?.perMunt || {}).map(([s, t]) => [String(s).toUpperCase(), String(t).slice(0, 200)]));
      keuze = { munten: geldigeVerdeling(munten), waarom: String(j?.waarom || '').slice(0, 400), perMunt };
    } catch (e) { log('⚠ spaarpot kiezen mislukt:', e.message); }
  }
  if (!keuze) {
    // Geen AI: de vorige keuze blijft, maar alleen munten die nog aan de regels voldoen
    const nogGoed = Object.fromEntries(Object.entries(sp?.munten || { BTC: 1 }).filter(([s]) => s === 'BTC' || lijst.some(k => k.sym === s)));
    keuze = { munten: geldigeVerdeling(nogGoed), waarom: sp?.waarom || 'Alleen Bitcoin: de oudste en meest verhandelde munt.', perMunt: sp?.perMunt || {} };
  }
  bezit.spaarpot = { ...keuze, maand: maandVan(nu), t: nu.toISOString(), kandidaten: lijst.map(k => k.sym) };
  log(`spaarpot: ${Object.entries(keuze.munten).map(([s, w]) => `${s} ${Math.round(w * 100)}%`).join(', ')}`);
  return bezit.spaarpot;
}

// ---------- 2. Instapplan ----------
// Je inleg: stortingen in euro min opnames, plus de crypto die je op dag 1 al had (telt als inleg, niet als winst)
export const inbrengTotaal = () => Object.values(ECHT.inbreng || {}).reduce((a, b) => a + b, 0);
export function inlegVan(bezit) {
  const n = Number(bezit.aankoop?.inleg);
  return Number.isFinite(n) && bezit.aankoop?.inleg != null ? r2(n + inbrengTotaal()) : null;
}

// Hoeveel moet er nog bij in de spaarpot? (doel − wat er nu in zit)
export function spaarpotTekort(stand) {
  const nu = Object.keys(spaarpotVerdeling()).reduce((a, s) => a + (stand.munt[s] || 0), 0);
  return r2(Math.max(0, ECHT.spaarpot * stand.basis - nu));
}

// Een bedrag verdelen in stapjes (nu 2 binnen ± 1 week, ECHT.instap; elk stapje minstens €50)
export function maakStappen(totaal, nu = new Date()) {
  const { stappen, minStappen, dagen } = ECHT.instap;
  let n = stappen;
  while (n > 1 && totaal / n < ECHT.minTrade) n--;
  if (n > 1 && n < minStappen && totaal / minStappen >= ECHT.minTrade) n = minStappen;
  if (totaal < ECHT.minTrade) return [];
  const per = Math.floor(totaal / n);
  return Array.from({ length: n }, (_, i) => ({
    nr: i + 1, van: n,
    op: new Date(nu.getTime() + (n > 1 ? Math.round(i * dagen / (n - 1)) : 0) * 864e5).toISOString(),
    bedrag: i < n - 1 ? per : r2(totaal - per * (n - 1)),
    status: 'wacht', pogingen: 0,
  }));
}

// Welke spaarpot-munt zit het verst onder zijn doel (in euro)?
export function verstOnderDoel(stand) {
  return Object.keys(spaarpotVerdeling())
    .map(s => ({ sym: s, tekort: doelVan(s) * stand.basis - (stand.munt[s] || 0) }))
    .sort((a, b) => b.tekort - a.tekort)[0];
}

export async function instapCheck({ db, push, bezit, profiel, prijzen = {}, nu = new Date() }) {
  const stand = standUitBezit(bezit, profiel);
  if (!(stand.basis > 0)) return [];
  const ip = bezit.instap ||= {};
  const inleg = inlegVan(bezit) ?? stand.basis;
  const uit = [];
  const opdrachten = await db.opdrachtenSinds(new Date(nu - 40 * 864e5).toISOString()).catch(() => []);

  // a. Nieuw geld gezien (of de allereerste keer)? Dan een (nieuw) plan voor alles wat de spaarpot nog tekort komt.
  const eerste = ip.inlegGezien == null;
  const erbij = eerste ? null : r2(inleg - ip.inlegGezien);
  const herzien = !eerste && ip.planDeel !== ECHT.spaarpot;   // de verdeling van het plan is veranderd (bijv. 50% → 70%)
  ip.planDeel = ECHT.spaarpot;
  // Het tempo van het instapplan is veranderd (bijv. 4 stapjes in 3 weken → 2 in 1 week): opnieuw plannen,
  // maar pas als er geen stapje meer op jouw tik wacht (anders zou dat bedrag dubbel tellen).
  const wachtOpJou = ip.plan?.stappen?.some(x => x.status === 'voorgesteld');
  const sneller = !eerste && !herzien && ip.instapVersie !== ECHT.instap.versie && !wachtOpJou && !!ip.plan;
  if (eerste || erbij >= ECHT.minTrade || herzien || sneller) {
    const tekort = spaarpotTekort(stand);
    const stappen = maakStappen(tekort, nu);
    ip.inlegGezien = inleg;
    ip.instapVersie = ECHT.instap.versie;
    if (stappen.length) {
      ip.plan = { t: nu.toISOString(), totaal: tekort, storting: erbij, stappen };
      const tekst = `${stappen.length} stapje${stappen.length === 1 ? '' : 's'} van ± ${eur(stappen[0].bedrag)} over ± ${ECHT.instap.dagen} dagen`;
      log(`instapplan: ${eur(tekort)} naar de spaarpot in ${tekst}`);
      await push?.({ titel: erbij >= ECHT.minTrade ? `Storting gezien: ${eur(erbij)}` : herzien ? `Nieuw plan: spaarpot ${Math.round(ECHT.spaarpot * 100)}%` : sneller ? 'Sneller plan voor je spaarpot' : 'Instapplan gemaakt', tekst: `${eur(tekort)} gaat naar je spaarpot in ${tekst}. Elk stapje vraag ik eerst aan jou.`, url: './#home', prio: 3, db });
    }
  } else if (inleg < ip.inlegGezien) ip.inlegGezien = inleg;   // geld opgenomen: alleen bijhouden

  const plan = ip.plan;
  if (!plan?.stappen?.length) return uit;
  // b. Hoe liep het voorgestelde stapje af?
  for (const st of plan.stappen.filter(x => x.status === 'voorgesteld')) {
    const o = opdrachten.find(x => x.id === st.opdrachtId);
    if (!o || OPEN.includes(o.status) || o.status === 'akkoord') continue;
    if (o.status === 'uitgevoerd') st.status = 'gedaan';
    else if (o.status === 'afgewezen') st.status = 'overgeslagen';   // jij zei nee: dit stapje vervalt (de maandcontrole kijkt later opnieuw)
    else if (++st.pogingen >= ECHT.instap.maxPogingen) st.status = 'overgeslagen';
    else { st.status = 'wacht'; st.op = new Date(nu.getTime() + ECHT.instap.opnieuwUren * 3600e3).toISOString(); }   // verlopen of geblokkeerd: morgen opnieuw
  }
  if (plan.stappen.some(x => x.status === 'voorgesteld')) return uit;   // één stapje tegelijk
  // c. Is het volgende stapje aan de beurt?
  const st = plan.stappen.find(x => x.status === 'wacht' && new Date(x.op) <= nu);
  if (!st) { if (plan.stappen.every(x => ['gedaan', 'overgeslagen'].includes(x.status))) ip.klaar = plan.t; return uit; }
  if (stand.noodrem) return uit;   // de noodrem staat aan: wachten (het stapje blijft staan)
  const doel = verstOnderDoel(stand);
  if (!doel || doel.tekort < ECHT.minTrade) { st.status = 'overgeslagen'; return uit; }   // de spaarpot is al vol
  if (opdrachten.some(o => o.asset === doel.sym && OPEN.includes(o.status))) return uit;
  const prijs = prijzen[doel.sym] || (bezit.posities || []).find(p => p.sym === doel.sym)?.prijs;
  if (!(prijs > 0)) return uit;
  const r = koopRuimte({ gevraagd: Math.min(st.bedrag, Math.max(ECHT.minTrade, doel.tekort)), sym: doel.sym, soort: 'kern', g: grenzen(profiel), gekocht: 0, stand });
  if (r.bedrag < ECHT.minTrade) { st.op = new Date(nu.getTime() + ECHT.instap.opnieuwUren * 3600e3).toISOString(); return uit; }   // nu geen ruimte: morgen opnieuw
  const o = await maakOpdracht(db, {
    soort: 'kern', bron: `Instapplan ${st.nr}/${st.van}`, asset: doel.sym, kant: 'koop', bedrag: Math.floor(r.bedrag), prijs,
    reden: `Stapje ${st.nr} van ${st.van} van je instapplan. ${naam(doel.sym)} zit het verst onder zijn doel in je spaarpot.${r.reden && r.bedrag < st.bedrag ? ` Minder dan gepland: ${r.reden}.` : ''}`,
  }, nu);
  st.status = 'voorgesteld'; st.opdrachtId = o.id;
  uit.push(o);
  await push?.({ titel: `Mag ik voor ${eur(o.bedrag)} ${naam(doel.sym)} kopen?`, tekst: `Stapje ${st.nr} van ${st.van} van je instapplan, voor je spaarpot. Tik om ja of nee te zeggen.`, url: './#home', prio: 4, db });
  return uit;
}

// ---------- 3. Maandcontrole ----------
// Kans-munten (met een verkoopgrens) en munten met een open voorstel laten we hier met rust.
export async function maandCheck({ db, push, bezit, profiel, prijzen = {}, minEur = 5, nu = new Date() }) {
  const stand = standUitBezit(bezit, profiel);
  if (!(stand.basis > 0)) return [];
  const maand = maandVan(nu);
  if (bezit.spaarpotCheck === maand) return [];
  const ip = bezit.instap;
  if (ip?.plan?.stappen?.some(x => ['wacht', 'voorgesteld'].includes(x.status))) return [];   // het instapplan loopt nog
  bezit.spaarpotCheck = maand;
  const opdrachten = await db.opdrachtenSinds(new Date(nu - 400 * 864e5).toISOString()).catch(() => []);
  const kansMunten = new Set(opdrachten.filter(o => o.status === 'uitgevoerd' && o.resultaat?.stopOrder?.status === 'open').map(o => o.asset));
  const open = new Set(opdrachten.filter(o => OPEN.includes(o.status)).map(o => o.asset));
  const prijsVan = s => prijzen[s] || (bezit.posities || []).find(p => p.sym === s)?.prijs;
  const uit = [];
  // a. Spaarpot-munten: 5 procentpunt of meer van het doel af?
  for (const sym of Object.keys(spaarpotVerdeling())) {
    if (open.has(sym) || !(prijsVan(sym) > 0)) continue;
    const verschil = doelVan(sym) * stand.basis - (stand.munt[sym] || 0);
    if (Math.abs(verschil) < Math.max(ECHT.minTrade, ECHT.herbalanceer * stand.basis)) continue;
    const reden = `Maandcontrole: ${naam(sym)} hoort ${Math.round(doelVan(sym) * 100)}% van je geld te zijn en is nu ${Math.round((stand.munt[sym] || 0) / stand.basis * 100)}%.`;
    if (verschil > 0) {
      const r = koopRuimte({ gevraagd: verschil, sym, soort: 'kern', g: grenzen(profiel), gekocht: 0, stand });
      if (r.bedrag < ECHT.minTrade) continue;
      uit.push(await maakOpdracht(db, { soort: 'kern', bron: 'Spaarpot bijstellen', asset: sym, kant: 'koop', bedrag: Math.floor(r.bedrag), prijs: prijsVan(sym), reden }, nu));
      stand.vrijEur -= r.bedrag; stand.munt[sym] = (stand.munt[sym] || 0) + r.bedrag;
    } else uit.push(await maakOpdracht(db, { soort: 'kern', bron: 'Spaarpot bijstellen', asset: sym, kant: 'verkoop', alles: false, bedrag: Math.floor(-verschil), prijs: prijsVan(sym), reden }, nu));
  }
  // b. Losse munten: niet in de spaarpot en geen kans (bijv. crypto die je al had, of een munt die uit de spaarpot ging)
  for (const p of (bezit.posities || []).filter(p => p.waar === 'Bitvavo')) {
    if (isKern(p.sym) || kansMunten.has(p.sym) || open.has(p.sym) || !((p.waarde || 0) >= minEur)) continue;
    uit.push(await maakOpdracht(db, { soort: 'kern', bron: 'Past niet in je plan', asset: p.sym, kant: 'verkoop', alles: true, bedrag: r2(p.waarde), prijs: p.prijs, reden: `${naam(p.sym)} zit niet in je spaarpot en is geen kans met een verkoopgrens. Verkopen maakt het geld vrij voor je plan.` }, nu));
  }
  if (uit.length) {
    const tekst = uit.map(o => `${o.kant === 'koop' ? 'koop' : 'verkoop'} ${o.alles ? 'al je' : eur(o.bedrag)} ${o.asset}`).join(', ');
    await push?.({ titel: 'Maandcontrole spaarpot', tekst: `Voorstel: ${tekst}. Tik om ja of nee te zeggen.`, url: './#home', prio: 4, db });
    log(`maandcontrole: ${tekst}`);
  }
  return uit;
}
