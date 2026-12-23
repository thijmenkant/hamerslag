// Test: Hamerslag beheert echt geld (plan: spaarpot 70% + kansen ≤ 30% + geen vaste euro-buffer).
// Signalen, spaarpot kiezen, instapplan (storting €500 en €2.000), maandcontrole, risicobewaker, bedrag per kans,
// verkoopgrens (alleen omhoog), ernstig nieuws, noodrem (−25%), ultieme kans, nooit een order zonder akkoord,
// en een hele zitting die eindigt in een voorstel voor jou (niet in een trade).
//   node test/echtgeld.js
import assert from 'node:assert/strict';
import { geheugenDb } from '../db.js';
import { ECHT } from '../config.js';
import { signalen, risicobewaker, echtBijhouden, stemmenNodigEcht, nlTijd, parlementOpdracht, kansBedrag, grensAfstand, isUltiem } from '../echtgeld.js';
import { standUitBezit, voerUit, koopRuimte } from '../uitvoeren.js';
import { geldigeVerdeling, zetSpaarpot } from '../plan.js';
import { kandidaten, kiesSpaarpot, maakStappen, inlegVan } from '../spaarpot.js';
import { nieuweGrens, schuifGrenzen, ernstigNieuws, isErnstig } from '../verkoopgrens.js';
import { adviesCheck } from '../advies.js';
import { ronde } from '../run.js';

const nu = new Date('2026-12-22T10:00:00Z');   // dinsdag
const na = min => new Date(nu.getTime() + min * 60e3);
const dag = d => na(d * 24 * 60);
const meldingen = [];
const push = async m => { meldingen.push(m); return true; };
const INBRENG = 39.46;   // ADA €39,44 + LUNA2 €0,02: telt als inleg

// ---------- signalen: 4 (de dagvoorspelling telt niet mee zolang de voorspeller op pauze staat) ----------
{
  const markt = { SOL: { symbol: 'SOL', name: 'Solana', rsi: 30, trend: 'dalend', chg7d: -0.08 } };
  const s = signalen({ asset: 'SOL', richting: 'op', markt, angst: { waarde: 18 }, nieuws: [], voorspellingen: [], nu });
  assert.deepEqual(s.map(x => x.id), ['rsi', 'stemming'], 'RSI 30 + extreme angst = 2 signalen om te kopen');
  const s2 = signalen({ asset: 'SOL', richting: 'op', markt: { SOL: { rsi: 50, trend: 'stijgend', chg7d: 0.05 } }, angst: { waarde: 50 }, nieuws: [{ titel: 'Solana ETF approved', belang: 6, tijd: nu.toISOString(), assets: ['SOL'] }], voorspellingen: [{ asset: 'SOL', richting: 'OP', kans: 64, basiskans: 52, tot: na(60 * 48).toISOString() }], nu });
  assert.deepEqual(s2.map(x => x.id), ['trend', 'nieuws'], 'de dagvoorspelling telt niet mee (pauze)');
  const s3 = signalen({ asset: 'SOL', richting: 'neer', markt: { SOL: { rsi: 78 } }, dag: { boven50: false, rsi: 76 }, angst: { waarde: 80 }, nu });
  assert.deepEqual(s3.map(x => x.id), ['trend', 'rsi', 'stemming']);
  assert.equal(nlTijd(new Date('2026-12-27T09:30:00Z')).weekdag, 0); assert.equal(nlTijd(new Date('2026-12-27T09:30:00Z')).uur, 10);
}

// ---------- spaarpot: welke munten mogen erin, en de verdeling klopt altijd met de regels ----------
{
  const markt = {
    BTC: { symbol: 'BTC', kind: 'crypto', rank: 1 }, ETH: { symbol: 'ETH', kind: 'crypto', rank: 2 }, USDT: { symbol: 'USDT', kind: 'crypto', rank: 3 },
    SOL: { symbol: 'SOL', kind: 'crypto', rank: 6 }, SUI: { symbol: 'SUI', kind: 'crypto', rank: 9 }, ADA: { symbol: 'ADA', kind: 'crypto', rank: 10 },
    LINK: { symbol: 'LINK', kind: 'crypto', rank: 14 }, XRP: { symbol: 'XRP', kind: 'crypto', rank: 4 }, SPY: { symbol: 'SPY', kind: 'etf', rank: 1 },
  };
  const bv = { BTC: { volume: 5e7 }, ETH: { volume: 2e7 }, USDT: { volume: 9e7 }, SOL: { volume: 8e6 }, SUI: { volume: 3e6 }, ADA: { volume: 4e6 }, LINK: { volume: 2e6 }, XRP: { volume: 5e5 } };
  const k = kandidaten({ markt, bv, nu }).map(x => x.sym);
  assert.deepEqual(k, ['BTC', 'ETH', 'SOL', 'ADA'], 'geen stablecoin, SUI te jong, LINK buiten de top 10, XRP te weinig handel op Bitvavo');
  // de verdeling: Bitcoin minstens de helft, hooguit 3 andere, elk minstens 10%
  assert.deepEqual(geldigeVerdeling({ BTC: 0.2, ETH: 0.4, SOL: 0.3, ADA: 0.2, DOGE: 0.1 }), { BTC: 0.5, ETH: 0.22, SOL: 0.17, ADA: 0.11 }, 'samen te veel: naar verhouding kleiner, DOGE (4e andere munt) valt af');
  assert.deepEqual(geldigeVerdeling({ BTC: 0.9, ETH: 0.05 }), { BTC: 1 }, 'onder 10%: weg');
  assert.deepEqual(geldigeVerdeling({ BTC: 0.6, ETH: 0.4 }, 500), { BTC: 0.6, ETH: 0.4 }, '€500: ETH-doel €140, groot genoeg');
  assert.deepEqual(geldigeVerdeling({ BTC: 0.8, ETH: 0.2 }, 300), { BTC: 1 }, '€300: ETH-doel €42 (20% van de spaarpot van 70%), te klein om te kopen');
  // kiezen met Haiku: alleen kandidaten, met uitleg; zonder AI blijft de vorige keuze
  const bezit = {};
  const llm = { verbruik: { usd: 0 }, async vraagJson(p) { assert.match(p, /SPAARPOT/); return { munten: { BTC: 0.6, ETH: 0.25, PEPE: 0.15 }, waarom: 'Bitcoin als basis, Ethereum ernaast.', perMunt: { ETH: 'De grootste munt na Bitcoin.' } }; } };
  await kiesSpaarpot({ bezit, llm, markt, bv, nu });
  assert.deepEqual(bezit.spaarpot.munten, { BTC: 0.75, ETH: 0.25 }, 'PEPE is geen kandidaat: valt weg');
  assert.match(bezit.spaarpot.waarom, /Bitcoin als basis/);
  assert.equal(await kiesSpaarpot({ bezit, llm, markt, bv, nu: na(60) }), null, 'maar 1× per maand');
  await kiesSpaarpot({ bezit, llm, markt, bv, budgetOp: true, nu: new Date('2027-01-01T10:00:00Z') });
  assert.deepEqual(bezit.spaarpot.munten, { BTC: 0.75, ETH: 0.25 }, 'budget op: de vorige keuze blijft');
  zetSpaarpot({ BTC: 1 });
}

// ---------- opzet: Bitvavo met een storting ----------
const PRIJS = { BTC: 80000, ETH: 3000, SOL: 100, DOGE: 0.2, ADA: 0.8 };
function opzet({ eur = 3000, posities = [], storting = eur } = {}) {
  const db = geheugenDb();
  db.data.market.push(
    { symbol: 'BTC', name: 'Bitcoin', kind: 'crypto', price: PRIJS.BTC, rank: 1 }, { symbol: 'ETH', name: 'Ethereum', kind: 'crypto', price: PRIJS.ETH, rank: 2 },
    { symbol: 'SOL', name: 'Solana', kind: 'crypto', price: PRIJS.SOL, rank: 6, rsi: 30 }, { symbol: 'DOGE', name: 'Dogecoin', kind: 'crypto', price: PRIJS.DOGE, rank: 9 },
    { symbol: 'SPY', name: 'S&P 500', kind: 'etf', price: 600 });
  db.data.state = { cash: 1000, positions: {}, kosten: { maand: '2026-12', usd: 0, eur: 0, usdEur: 0.93 } };
  db.data.profiel = { inzet: 3000, risico: 'gemiddeld', uitvoeren: true, parlement: true, maxPerOrder: 500, maxPerWeek: 1000 };
  const ref = { db, saldo: [{ sym: 'EUR', aantal: eur, vrij: eur }, ...posities.map(([sym, aantal]) => ({ sym, aantal, vrij: aantal }))], storting };
  return ref;
}
const geplaatst = [], stops = [];
const opties = (ref, extra = {}) => ({
  metBitvavo: true, prijzenBitvavo: async () => Object.fromEntries(Object.entries(PRIJS).map(([k, p]) => [k, { prijs: p, chg24h: 0, volume: 5e6 }])),
  saldo: async () => ref.saldo, geschiedenis: async () => [{ type: 'deposit', receivedCurrency: 'EUR', receivedAmount: String(ref.storting), executedAt: '2026-12-21' }],
  uitvoerOpties: { saldo: async () => ref.saldo, prijzen: async () => Object.fromEntries(Object.entries(PRIJS).map(([k, p]) => [k, { prijs: p }])), marktInfo: async () => ({ status: 'trading', minEur: 5, aantalDecimalen: 6, eurDecimalen: 2, tick: 0.01 }),
    plaats: async o => { geplaatst.push(o); const p = PRIJS[o.markt.split('-')[0]]; return { orderId: 'x' + geplaatst.length, status: 'filled', aantal: o.eur / p, eur: o.eur, gemPrijs: p, kosten: o.eur * 0.0025, kostenMunt: 'EUR' }; },
    stopOrder: async o => { stops.push(o); return { orderId: 'stop' + stops.length, aantal: o.aantal, stop: o.stop }; }, status: async () => ({ status: 'new' }), ...extra },
});
const llmNiets = { verbruik: { usd: 0 }, async vraagJson() { throw new Error('geen AI nodig'); } };
const check = (ref, t) => adviesCheck({ db: ref.db, llm: llmNiets, push, nu: t, ...opties(ref) });
const kern = db => db.data.opdrachten.filter(o => o.soort === 'kern');
const tik = (db, o, t) => Object.assign(o, { status: 'akkoord', akkoord_at: t.toISOString() });
// na een uitgevoerde aankoop: euro eraf, munt erbij (zoals Bitvavo)
const verwerk = (ref, o) => { const e = ref.saldo.find(x => x.sym === 'EUR'); e.aantal -= o.bedrag; e.vrij -= o.bedrag; const m = ref.saldo.find(x => x.sym === o.asset); const n = o.bedrag / PRIJS[o.asset]; if (m) { m.aantal += n; m.vrij += n; } else ref.saldo.push({ sym: o.asset, aantal: n, vrij: n }); };

// ---------- VERPLICHT: storting van €500 → spaarpot €350 (70%) in 2 stapjes binnen een week ----------
{
  assert.deepEqual(maakStappen(350, nu).map(s => [s.bedrag, Math.round((new Date(s.op) - nu) / 864e5)]), [[175, 0], [175, 7]]);
  assert.deepEqual(maakStappen(160, nu).map(s => s.bedrag), [80, 80], '€160: 2 stapjes');
  assert.deepEqual(maakStappen(80, nu).map(s => s.bedrag), [80], '€80: één stapje (2 zou onder €50 zijn)');
  assert.deepEqual(maakStappen(40, nu), [], 'onder €50: geen stapje');
  const ref = opzet({ eur: 500 });
  await check(ref, nu);
  const b = ref.db.data.mijnBezit;
  assert.deepEqual(b.instap.plan.stappen.map(s => s.bedrag), [175, 175]);
  assert.ok(meldingen.some(m => m.titel === 'Instapplan gemaakt' && m.tekst.includes('€350')));
  let k = kern(ref.db);
  assert.deepEqual(k.map(o => [o.asset, o.kant, o.bedrag, o.bron]), [['BTC', 'koop', 175, 'Instapplan 1/2']], 'stapje 1 meteen, als voorstel');
  assert.ok(meldingen.some(m => m.titel === 'Mag ik voor €175 Bitcoin kopen?'));
  // VERPLICHT: nooit een order zonder akkoord. Een dag later: niets geplaatst, het voorstel is verlopen.
  geplaatst.length = 0;
  await check(ref, dag(1));
  assert.equal(geplaatst.length, 0, 'zonder jouw tik geen order');
  assert.equal(k[0].status, 'verlopen');
  await check(ref, dag(1.1));   // verlopen → morgen opnieuw
  assert.equal(kern(ref.db).length, 1, 'niet meteen opnieuw');
  await check(ref, dag(2.2));
  k = kern(ref.db); assert.equal(k.length, 2, 'stapje 1 opnieuw voorgesteld'); assert.equal(k[1].bedrag, 175);
  tik(ref.db, k[1], dag(2.21));
  await check(ref, dag(2.22));
  assert.deepEqual(geplaatst.map(o => [o.markt, o.eur]), [['BTC-EUR', 175]]);
  assert.equal(stops.length, 0, 'de spaarpot krijgt geen verkoopgrens');
  verwerk(ref, k[1]);
  await check(ref, dag(3));
  assert.equal(kern(ref.db).length, 2, 'stapje 2 pas na een week');
  await check(ref, dag(7.1));
  k = kern(ref.db); assert.deepEqual([k[2].bron, k[2].bedrag], ['Instapplan 2/2', 175]);
  // jij zegt nee → dit stapje vervalt, het volgende komt gewoon
  k[2].status = 'afgewezen';
  await check(ref, dag(8));
  assert.equal(ref.db.data.mijnBezit.instap.plan.stappen[1].status, 'overgeslagen');
  await check(ref, dag(14.1));
  assert.ok(ref.db.data.mijnBezit.instap.klaar, 'het plan is klaar (2 stapjes)');
  assert.equal(kern(ref.db).filter(o => /Instapplan/.test(o.bron)).length, 3, 'geen stapje 3');
  assert.equal(kern(ref.db).at(-1).bron, 'Spaarpot bijstellen', 'daarna kijkt de maandcontrole');
  // maatstaf: inleg = €500 storting + je oude crypto (ADA/LUNA2), niet als winst
  assert.equal(inlegVan(ref.db.data.mijnBezit), 500 + INBRENG);
  assert.equal(ref.db.data.mijnBezit.maatstaf.inleg, 500 + INBRENG);
}

// ---------- VERPLICHT: storting van €2.000 → €1.400 (70%) naar de spaarpot in 2 × €700; later €1.500 erbij ----------
{
  const ref = opzet({ eur: 2000 });
  await check(ref, nu);
  const b = ref.db.data.mijnBezit;
  assert.deepEqual(b.instap.plan.stappen.map(s => s.bedrag), [700, 700]);
  assert.deepEqual(kern(ref.db).map(o => [o.asset, o.bedrag]), [['BTC', 700]], 'boven max per order (€500 is ruim), de spaarpot telt daar niet voor');
  // alle stapjes doen
  for (const d of [0, 7]) {
    await check(ref, dag(d + 0.01));
    const o = kern(ref.db).at(-1); tik(ref.db, o, dag(d + 0.02));
    await check(ref, dag(d + 0.03)); verwerk(ref, o);
  }
  assert.deepEqual(kern(ref.db).map(o => o.bedrag), [700, 700]);
  assert.equal(kern(ref.db).filter(o => o.status === 'uitgevoerd').length, 2);
  // nieuwe storting van €1.500: totaal €3.500, spaarpot hoort €2.450 te zijn, zit op €1.400 → €1.050 in 2 stapjes
  ref.storting = 3500; const e = ref.saldo.find(x => x.sym === 'EUR'); e.aantal += 1500; e.vrij += 1500;
  ref.db.data.mijnBezit.aankoop.t = null;   // geschiedenis opnieuw lezen
  await check(ref, dag(30));
  const plan = ref.db.data.mijnBezit.instap.plan;
  assert.equal(plan.storting, 1500); assert.deepEqual(plan.stappen.map(s => s.bedrag), [525, 525]);
  assert.ok(meldingen.some(m => m.titel === 'Storting gezien: €1.500'));
}

// ---------- het tempo verandert (4 stapjes in 3 weken → 2 in 1 week): het lopende plan wordt sneller ----------
{
  const oud = (st2) => ({ t: nu.toISOString(), totaal: 700, stappen: [
    { nr: 1, van: 4, bedrag: 125, status: 'gedaan', pogingen: 0 }, { nr: 2, van: 4, bedrag: 125, status: 'gedaan', pogingen: 0 },
    { nr: 3, van: 4, bedrag: 125, status: st2, pogingen: 0, op: dag(14).toISOString(), opdrachtId: 99 }, { nr: 4, van: 4, bedrag: 125, status: 'wacht', pogingen: 0, op: dag(21).toISOString() }] });
  // €1.000, waarvan €250 Bitcoin: de spaarpot hoort €700 te zijn → €450 in 2 stapjes, het eerste meteen
  const ref = opzet({ eur: 750, posities: [['BTC', 0.003125]], storting: 1000 });
  ref.db.data.mijnBezit = { instap: { inlegGezien: 1000 + INBRENG, planDeel: ECHT.spaarpot, plan: oud('wacht') }, spaarpotCheck: '2026-12', spaarpot: { maand: '2026-12', munten: { BTC: 1 } } };
  meldingen.length = 0;
  await check(ref, nu);
  const ip = ref.db.data.mijnBezit.instap;
  assert.deepEqual(ip.plan.stappen.map(x => [x.bedrag, Math.round((new Date(x.op) - nu) / 864e5)]), [[225, 0], [225, 7]]);
  assert.equal(ip.instapVersie, ECHT.instap.versie);
  assert.ok(meldingen.some(m => m.titel === 'Sneller plan voor je spaarpot' && m.tekst.includes('€450')));
  assert.deepEqual(kern(ref.db).map(o => [o.asset, o.bedrag, o.bron]), [['BTC', 225, 'Instapplan 1/2']], 'het eerste stapje meteen, als voorstel');
  await check(ref, na(10));
  assert.equal(kern(ref.db).length, 1, 'niet nog eens opnieuw plannen');
  // wacht er nog een stapje op jouw tik? dan eerst dat afwachten (anders telt het dubbel)
  const ref2 = opzet({ eur: 750, posities: [['BTC', 0.003125]], storting: 1000 });
  ref2.db.data.opdrachten.push({ id: 99, t: nu.toISOString(), soort: 'kern', asset: 'BTC', markt: 'BTC-EUR', kant: 'koop', bedrag: 125, status: 'voorstel', geldig_tot: na(60).toISOString() });
  ref2.db.data.mijnBezit = { instap: { inlegGezien: 1000 + INBRENG, planDeel: ECHT.spaarpot, plan: oud('voorgesteld') }, spaarpotCheck: '2026-12', spaarpot: { maand: '2026-12', munten: { BTC: 1 } } };
  await check(ref2, nu);
  assert.equal(ref2.db.data.mijnBezit.instap.plan.stappen.length, 4, 'het oude plan blijft tot je getikt hebt');
  assert.equal(ref2.db.data.mijnBezit.instap.instapVersie, undefined);
}

// ---------- maandcontrole: 5 procentpunt afwijking → bijstellen; losse munten → verkoopvoorstel ----------
{
  const ref = opzet({ eur: 1350, posities: [['BTC', 0.031], ['ETH', 0.2], ['ADA', 49.3]], storting: 4350 });   // BTC €2.480, ETH €600, ADA €39,44, euro €1.350 → €4.469
  ref.db.data.mijnBezit = { instap: { inlegGezien: 4350 + INBRENG, planDeel: ECHT.spaarpot }, spaarpotCheck: '2026-12', spaarpot: { maand: '2027-01', munten: { BTC: 1 } } };
  await check(ref, new Date('2027-01-02T10:00:00Z'));
  const bij = kern(ref.db).map(o => [o.asset, o.kant, o.alles ? 'alles' : o.bedrag, o.bron]);
  assert.deepEqual(bij, [['BTC', 'koop', 648, 'Spaarpot bijstellen'], ['ETH', 'verkoop', 'alles', 'Past niet in je plan'], ['ADA', 'verkoop', 'alles', 'Past niet in je plan']],
    'BTC 55,5% → 70% (5 procentpunt of meer): €648 bijkopen; ETH en je oude ADA horen niet in het plan: voorstel om te verkopen (jij beslist)');
  await check(ref, new Date('2027-01-03T10:00:00Z'));
  assert.equal(kern(ref.db).length, 3, 'maar 1× per maand');
}

// ---------- het plan verandert (50% → 70%): meteen een nieuw instapplan voor wat de spaarpot nu tekort komt ----------
{
  const ref = opzet({ eur: 1350, posities: [['BTC', 0.031], ['ETH', 0.2], ['ADA', 49.3]], storting: 4350 });   // BTC €2.480 van €4.469 = 55,5%
  ref.db.data.mijnBezit = { instap: { inlegGezien: 4350 + INBRENG, planDeel: 0.5, plan: { stappen: [] } }, spaarpotCheck: '2027-01', spaarpot: { maand: '2027-01', munten: { BTC: 1 } } };
  meldingen.length = 0;
  await check(ref, new Date('2027-01-02T10:00:00Z'));
  assert.deepEqual(ref.db.data.mijnBezit.instap.plan.stappen.map(s => s.bedrag), [324, 324.61], '70% van €4.469 = €3.128: €648 erbij, in 2 stapjes');
  assert.deepEqual(kern(ref.db).map(o => [o.asset, o.bedrag, o.bron]), [['BTC', 324, 'Instapplan 1/2']]);
  assert.ok(meldingen.some(m => m.titel === 'Nieuw plan: spaarpot 70%'));
  await check(ref, new Date('2027-01-02T10:10:00Z'));
  assert.equal(kern(ref.db).length, 1, 'niet nog eens: het nieuwe plan is onthouden');
}

// ---------- risicobewaker: wat mag in stemming? ----------
{
  const bezit = { bitvavo: { aan: true, ok: true, eur: 1000 }, posities: [{ sym: 'BTC', waar: 'Bitvavo', waarde: 1450 }, { sym: 'SOL', waar: 'Bitvavo', waarde: 450 }] };
  const profiel = { uitvoeren: true, parlement: true, maxPerOrder: 500, maxPerWeek: 1000 };
  const stand = standUitBezit(bezit, profiel);   // totaal €2.900
  const markt = { BTC: { kind: 'crypto', rank: 1 }, ETH: { kind: 'crypto', rank: 2 }, SOL: { kind: 'crypto', rank: 6 }, DOGE: { kind: 'crypto', rank: 9 }, SPY: { kind: 'etf' }, PEPE: { kind: 'crypto', rank: 40 }, KLEIN: { kind: 'crypto', rank: 150 } };
  const koersen = { BTC: { volume: 5e7 }, ETH: { volume: 2e7 }, SOL: { volume: 5e6 }, DOGE: { volume: 3e6 }, PEPE: { volume: 4e5 }, KLEIN: { volume: 2e6 } };
  const sig2 = () => [{ id: 'rsi' }, { id: 'stemming' }], sig1 = () => [{ id: 'rsi' }];
  const bw = (extra = {}) => risicobewaker({ bezit, profiel, stand, markt, opdrachten: [], signaalVan: sig2, bitvavoKoersen: koersen, nu, ...extra });
  assert.match(bw()('KOOP', 'BTC'), /spaarpot/);
  assert.equal(bw()('KOOP', 'ETH'), null, 'Ethereum zit nu niet in de spaarpot: een gewone kans');
  assert.match(bw()('SHORT', 'SOL'), /alleen kopen of verkopen/);
  assert.match(bw()('KOOP', 'SPY'), /alleen crypto/);
  assert.equal(bw()('KOOP', 'DOGE'), null, 'DOGE: 2 signalen, ruimte genoeg');
  assert.match(bw({ signaalVan: sig1 })('KOOP', 'DOGE'), /te weinig signalen \(1 van 4/);
  assert.equal(bw()('KOOP', 'SOL'), null, 'SOL zit op €450 van max €725 (25%): er mag nog bij');
  { const b2 = { ...bezit, posities: [bezit.posities[0], { sym: 'SOL', waar: 'Bitvavo', waarde: 800 }] }, st2 = standUitBezit(b2, profiel);   // totaal €3.250, 25% = €812
    assert.match(risicobewaker({ bezit: b2, profiel, stand: st2, markt, opdrachten: [], signaalVan: sig2, bitvavoKoersen: koersen, nu })('KOOP', 'SOL'), /geen ruimte/, 'SOL €800 van max €812 (25%)'); }
  assert.match(bw()('KOOP', 'KLEIN'), /niet in de top 100/);
  assert.match(bw()('KOOP', 'PEPE'), /te weinig handel/, 'minder dan €1 miljoen per dag op Bitvavo');
  assert.match(bw({ opdrachten: [{ asset: 'DOGE', status: 'uitgevoerd', uitgevoerd_at: na(-60 * 20).toISOString() }] })('KOOP', 'DOGE'), /48 uur/);
  assert.match(bw({ opdrachten: [1, 2, 3].map(i => ({ asset: 'X' + i, soort: 'actief', kant: 'koop', status: 'uitgevoerd', t: na(-60 * 24 * i).toISOString(), uitgevoerd_at: na(-60 * 24 * i).toISOString() })) })('KOOP', 'DOGE'), /3 aankopen deze week/);
  assert.match(bw({ bitvavoKoersen: null, bitvavoMarkten: new Set(['BTC', 'SOL']) })('KOOP', 'DOGE'), /niet op Bitvavo/);
  assert.match(bw()('VERKOOP', 'DOGE'), /geen DOGE in bezit/);
  // de eerste 7 dagen na de aankoop geen verkoopvoorstel op eigen idee
  const koopSol = { asset: 'SOL', kant: 'koop', soort: 'actief', status: 'uitgevoerd', t: na(-60 * 24 * 3).toISOString(), uitgevoerd_at: na(-60 * 24 * 3).toISOString() };
  assert.match(bw({ opdrachten: [koopSol] })('VERKOOP', 'SOL'), /eerste 7 dagen/);
  assert.equal(bw({ opdrachten: [{ ...koopSol, uitgevoerd_at: na(-60 * 24 * 8).toISOString() }] })('VERKOOP', 'SOL'), null, 'na 7 dagen mag het weer');
  assert.match(risicobewaker({ bezit, profiel, stand: { ...stand, noodrem: true }, markt, signaalVan: sig2, nu })('KOOP', 'DOGE'), /noodrem/);
  assert.equal(stemmenNodigEcht({ bedrag: 150, asset: 'DOGE' }, markt), 6);
  assert.equal(stemmenNodigEcht({ bedrag: 250, asset: 'DOGE' }, markt), 7, 'meer dan €200');
  assert.equal(stemmenNodigEcht({ bedrag: 100, asset: 'PEPE' }, markt), 7, 'buiten de top 10');
}

// ---------- bedrag per kans: hooguit 3% verlies bij de verkoopgrens; VERPLICHT: onder €50 overslaan ----------
{
  assert.equal(grensAfstand('SOL', { SOL: { rank: 6 } }), 0.10); assert.equal(grensAfstand('PEPE', { PEPE: { rank: 40 } }), 0.15);
  assert.equal(kansBedrag(3000, 0.10), 900); assert.equal(kansBedrag(3000, 0.15), 600, 'verder weg = kleiner bedrag');
  const db = geheugenDb(), profiel = { maxPerOrder: 500, maxPerWeek: 1000 };
  const markt = { SOL: { rank: 6 }, PEPE: { rank: 40 } };
  const groot = { bitvavo: { eur: 3000 }, posities: [] };
  const o = await parlementOpdracht({ db, voorstel: { actie: 'KOOP', asset: 'PEPE' }, voor: 7, prijs: 1, bezit: groot, profiel, markt, nu });
  assert.deepEqual([o.bedrag, o.stop, o.doel], [500, 0.85, null], 'kleinere munt: €600 volgens de grens (15% lager), maar jouw max per order is €500; geen winstdoel');
  const klein = { bitvavo: { eur: 150 }, posities: [] };   // €150: 3% = €4,50 verlies → €45 (top 10) of €30
  assert.equal(await parlementOpdracht({ db, voorstel: { actie: 'KOOP', asset: 'SOL' }, voor: 8, prijs: 100, bezit: klein, profiel, markt, nu }), null, 'onder €50: overgeslagen');
  assert.equal(db.data.opdrachten.length, 1);
}

// ---------- 70/30/0: geen vaste euro-buffer. Euro mag op (binnen de 30% kansen); een 'ultieme kans' voegt dan niets toe ----------
{
  const stand = { basis: 3000, munt: { BTC: 2100, SOL: 0 }, actief: 500, vrijEur: 400, noodrem: false };
  const g = { perOrder: 500, perWeek: 1000 };
  assert.equal(koopRuimte({ gevraagd: 450, sym: 'ETH', soort: 'actief', g, gekocht: 0, stand }).bedrag, 398, 'de euro mag op (op 0,5% na voor de kosten)');
  assert.equal(koopRuimte({ gevraagd: 450, sym: 'ETH', soort: 'actief', g, gekocht: 0, stand: { ...stand, vrijEur: 1000 } }).bedrag, 400, 'kansen hoogstens 30% (€900), er zit al €500 in');
  assert.equal(isUltiem({ asset: 'ETH', signalenAantal: 4, voor: 9, markt: { ETH: { rank: 2 } }, stand, opdrachten: [], nu }), false, 'zonder euro-buffer geen ultieme kans nodig');
}

// ---------- VERPLICHT: de verkoopgrens schuift mee omhoog, nooit omlaag ----------
{
  assert.deepEqual(nieuweGrens({ stop: 90, hoogste: 100, afstand: 0.10, prijsNu: 105 }), { grens: 94.5, hoogste: 105 });
  assert.equal(nieuweGrens({ stop: 94.5, hoogste: 105, afstand: 0.10, prijsNu: 100 }), null, 'koers zakt: grens blijft staan');
  assert.equal(nieuweGrens({ stop: 94.5, hoogste: 105, afstand: 0.10, prijsNu: 105.5 }), null, 'minder dan 1% hoger: niet verplaatsen');
  const db = geheugenDb();
  db.data.opdrachten.push({ id: 1, t: nu.toISOString(), soort: 'actief', asset: 'SOL', markt: 'SOL-EUR', kant: 'koop', status: 'uitgevoerd', prijs: 100, stop: 90, resultaat: { eur: 450, gemPrijs: 100, afstand: 0.10, hoogste: 100, stopOrder: { orderId: 's1', stop: 90, status: 'open' } } });
  const verplaatst = [];
  const verplaats = async o => { verplaatst.push(o); return { orderId: o.orderId, stop: Math.floor(o.stop * 100) / 100 }; };
  const marktInfo = async () => ({ tick: 0.01 });
  const ga = async prijs => schuifGrenzen({ db, push, koersen: { SOL: { prijs } }, nu, verplaats, marktInfo });
  const r = db.data.opdrachten[0].resultaat;
  await ga(110); assert.equal(db.data.opdrachten[0].resultaat.stopOrder.stop, 99); assert.equal(verplaatst.at(-1).orderId, 's1');
  await ga(104); assert.equal(db.data.opdrachten[0].resultaat.stopOrder.stop, 99, 'koers zakt: de grens gaat NIET omlaag');
  await ga(120); assert.equal(db.data.opdrachten[0].resultaat.stopOrder.stop, 108); assert.equal(db.data.opdrachten[0].resultaat.hoogste, 120);
  await ga(100); assert.equal(db.data.opdrachten[0].resultaat.stopOrder.stop, 108, 'nooit omlaag');
  assert.equal(verplaatst.length, 2); assert.ok(r);
  // Bitvavo geeft een lagere grens terug: niet overnemen
  await schuifGrenzen({ db, push, koersen: { SOL: { prijs: 140 } }, nu, verplaats: async () => ({ stop: 50 }), marktInfo });
  assert.equal(db.data.opdrachten[0].resultaat.stopOrder.stop, 108);
}

// ---------- ernstig nieuws: meteen een verkoopvoorstel, ook in de eerste 7 dagen ----------
{
  assert.equal(isErnstig('Solana network hacked, $200M drained', 'SOL'), 'hacked');
  assert.equal(isErnstig('Solana ETF approved', 'SOL'), null);
  assert.equal(isErnstig('Ethereum exchange hacked', 'SOL'), null, 'gaat niet over SOL');
  const db = geheugenDb();
  db.data.opdrachten.push({ id: 1, t: na(-60 * 24 * 2).toISOString(), soort: 'actief', asset: 'SOL', markt: 'SOL-EUR', kant: 'koop', status: 'uitgevoerd', prijs: 100, resultaat: { stopOrder: { orderId: 's', stop: 90, status: 'open' } } });
  const bezit = { posities: [{ sym: 'SOL', waar: 'Bitvavo', waarde: 430, prijs: 95 }] };
  const nieuws = [{ title: 'Solana network hacked, $200M drained', published_at: na(-30).toISOString() }];
  const uit = await ernstigNieuws({ db, push, bezit, nieuws, nu });
  assert.equal(uit.length, 1); assert.deepEqual([uit[0].asset, uit[0].kant, uit[0].alles, uit[0].bron], ['SOL', 'verkoop', true, 'Ernstig nieuws']);
  assert.ok(meldingen.some(m => m.titel === 'Ernstig nieuws over SOL: verkopen?'));
  assert.equal((await ernstigNieuws({ db, push, bezit, nieuws, nu: na(5) })).length, 0, 'één keer per bericht');
}

// ---------- VERPLICHT: noodrem bij −25% (weer aan boven −20%), met pushmelding; weekoverzicht ----------
{
  const db = geheugenDb();
  const inleg = 3000 + INBRENG;
  const bezit = { bitvavo: { aan: true, ok: true, eur: 300 }, posities: [{ sym: 'BTC', waar: 'Bitvavo', waarde: 1950, prijs: 80000 }], maatstaf: { inleg, units: { BTC: inleg / 80000 } }, aankoop: { inleg: 3000 } };
  const profiel = { uitvoeren: true, parlement: true };
  await echtBijhouden({ db, push, bezit, profiel, nu });   // €2.250 van €3.039 = −26%
  assert.equal(bezit.noodrem.aan, true);
  assert.ok(meldingen.some(m => m.titel.startsWith('Noodrem: er wordt niets meer gekocht')));
  bezit.posities[0].waarde = 2050;   // €2.350 = −22,7%: nog steeds aan
  await echtBijhouden({ db, push, bezit, profiel, nu: na(60) });
  assert.equal(bezit.noodrem.aan, true, 'pas weer aan boven −20%');
  const zondag = new Date('2026-12-27T10:15:00Z');   // 11:15 Nederlandse tijd
  bezit.posities[0].waarde = 2200;   // €2.500 = −17,7%
  await echtBijhouden({ db, push, bezit, profiel, nu: zondag });
  assert.equal(bezit.noodrem.aan, false, 'noodrem eraf boven −20%');
  assert.ok(meldingen.some(m => m.titel === 'Noodrem eraf: er mag weer gekocht worden'));
  const w = meldingen.findLast(m => m.titel.startsWith('Week:')); const weken = meldingen.filter(m => m.titel.startsWith('Week:')).length;
  assert.ok(w && w.titel.includes('€2.500') && !w.tekst.includes('Niets doen') && /trade/.test(w.tekst), 'weekoverzicht op zondag, zonder vergelijking');
  await echtBijhouden({ db, push, bezit, profiel, nu: new Date(zondag.getTime() + 3600e3) });
  assert.equal(meldingen.filter(m => m.titel.startsWith('Week:')).length, weken, 'één weekoverzicht per week');
  // ETH-koers ontbreekt: noodrem en grafiek werken toch (alleen de Bitcoin-koers is nodig)
  const zonderEth = { bitvavo: { aan: true, ok: true, eur: 100 }, posities: [{ sym: 'BTC', waar: 'Bitvavo', waarde: 1000, prijs: 80000 }], prijzen: { BTC: 80000, ETH: null }, aankoop: { inleg: 1000 } };
  const u = await echtBijhouden({ db, push, bezit: zonderEth, profiel, nu });
  assert.ok(u.bench > 0 && zonderEth.grafiek.length === 1);
  // je oude crypto telt als inleg, niet als winst: €500 storting + ADA/LUNA2, €539 waard = 0% winst
  const oud = { bitvavo: { aan: true, ok: true, eur: 500 }, posities: [{ sym: 'ADA', waar: 'Bitvavo', waarde: 39.44, prijs: 0.8 }, { sym: 'LUNA2', waar: 'Bitvavo', waarde: 0.02, prijs: 0.1 }], prijzen: { BTC: 80000 }, aankoop: { inleg: 500 } };
  const u2 = await echtBijhouden({ db, push, bezit: oud, profiel, nu });
  assert.equal(Math.round(u2.resultaat * 1e4), 0, 'geen "+€39,44 winst"');
}

// ---------- een zitting: het parlement handelt met nepgeld (de proef), en vraagt jou: wil je dit ook? ----------
{
  const db = geheugenDb();
  db.data.profiel = { inzet: 3000, uitvoeren: true, parlement: true, maxPerOrder: 500, maxPerWeek: 1000 };
  db.data.mijnBezit = { bitvavo: { aan: true, ok: true, eur: 1350 }, posities: [{ sym: 'BTC', waar: 'Bitvavo', waarde: 1050, prijs: 80000, aantal: 0.013125 }, { sym: 'ETH', waar: 'Bitvavo', waarde: 600, prijs: 3000, aantal: 0.2 }], totaal: 3000, spaarpot: { maand: '2026-12', munten: { BTC: 0.8, ETH: 0.2 } } };   // ETH hoort bij de spaarpot: de kansen zijn nog leeg
  // SOL is hard gezakt: lange geschiedenis die daalt → RSI laag
  db.data.market.push({ symbol: 'SOL', name: 'Solana', kind: 'crypto', price: 100, rank: 6, history: Array.from({ length: 30 }, (_, i) => 130 - i) });
  const bronnen = async () => ({
    usdEur: { koers: 0.93 }, fouten: [],
    koersen: [
      { sym: 'BTC', prijs: 80000, chg24h: 0.01, chg7d: 0.02, tijd: nu.toISOString(), bron: 'CoinGecko', url: 'https://www.coingecko.com', rank: 1 },
      { sym: 'ETH', prijs: 3000, chg24h: 0.01, chg7d: 0.01, tijd: nu.toISOString(), bron: 'CoinGecko', url: 'https://www.coingecko.com', rank: 2 },
      { sym: 'SOL', prijs: 100, chg24h: -0.03, chg7d: -0.12, tijd: nu.toISOString(), bron: 'CoinGecko', url: 'https://www.coingecko.com', rank: 6 },
      { sym: 'AAPL', prijs: 250, chg24h: 0.01, tijd: nu.toISOString(), bron: 'Finnhub', url: 'https://finnhub.io' },
    ],
    nieuws: [], fng: { waarde: 18, label: 'Extreme Fear', tijd: nu.toISOString() },
  });
  let ctxGezien = '';
  const llm = {
    verbruik: { calls: 0, input: 0, output: 0, usd: 0 },
    async vraagJson(prompt) {
      this.verbruik.calls++;
      if (prompt.includes('TAAK 1')) { ctxGezien = prompt; return { voorstellen: [
        { id: 'sven', actie: 'KOOP', asset: 'SOL', bedrag: 120, overtuiging: 8, uitleg: 'SOL hard gezakt, angst extreem [B3].', bronnen: ['B3'], stop: 8, doel: 12 },
        { id: 'lisa', actie: 'KOOP', asset: 'SOL', bedrag: 120, overtuiging: 9, uitleg: 'SOL [B3].', bronnen: ['B3'], stop: 8, doel: 12 },
        { id: 'noor', actie: 'KOOP', asset: 'BTC', bedrag: 100, overtuiging: 6, uitleg: 'BTC [B1].', bronnen: ['B1'] },
        { id: 'femke', actie: 'KOOP', asset: 'AAPL', bedrag: 100, overtuiging: 7, uitleg: 'Apple [B4].', bronnen: ['B4'] },
        { id: 'mark', actie: 'SHORT', asset: 'ETH', bedrag: 100, overtuiging: 7, uitleg: 'ETH [B2].', bronnen: ['B2'] },
      ] }; }
      if (prompt.includes('TAAK VOORZITTER')) return { tekst: 'Ik open het debat. De beraadslaging is gesloten.', woord: [], bronnen: [] };
      if (prompt.includes('TAAK 2')) return { beurten: [] };
      if (prompt.includes('GEHEIME STEMMING')) { const naam = prompt.match(/jij bent (\w+)/)[1].toLowerCase(); return { stem: ['mark', 'joost'].includes(naam) ? 'TEGEN' : 'VOOR', reden: 'Debat.', bronnen: ['B3'] }; }
      return {};
    },
  };
  const r = await ronde({ db, bronnen, llm, beurtPauze: 0, nu, push, extraBronnen: null, dividendData: async () => ({}), bitvavoKoersen: async () => ({ BTC: { prijs: 80000, volume: 5e7 }, ETH: { prijs: 3000, volume: 2e7 }, SOL: { prijs: 100, volume: 5e6 } }) });
  assert.ok(!ctxGezien.includes('ECHTE PORTEFEUILLE'), 'de traders debatteren over het nepgeld');
  assert.equal(r.uitkomst, 'UITGEVOERD');
  assert.equal(db.data.trades.length, 1, 'nepgeld-trade: de proef');
  assert.equal(db.data.trades[0].bedrag, 120);
  // hetzelfde besluit voor je echte geld: SOL is top 10 → verkoopgrens 10% → €900 bij 3% verlies, max 25% = €750, jouw max per order €500; geen winstdoel
  const o = db.data.opdrachten[0];
  assert.equal(o.soort, 'actief'); assert.equal(o.asset, 'SOL'); assert.equal(o.kant, 'koop'); assert.equal(o.bedrag, 500); assert.equal(o.bron, 'Parlement 8/10');
  assert.equal(o.stop, 90); assert.equal(o.doel, null);
  assert.ok(o.signalen.length >= 2);
  assert.ok(meldingen.some(m => /wil je dit ook\?/.test(m.titel) && /koop €500 SOL/.test(m.tekst)));
  assert.ok(db.data.messages.some(m => /Voorgelegd voor je echte geld: koop €500 SOL \(verkoopgrens €90, schuift mee omhoog\)/.test(m.text)));
  // het waarom (fase 2): één besluit voor deze zitting, gekoppeld aan het voorstel voor jou
  const bz = db.data.besluiten.filter(b => b.soort === 'zitting');
  assert.equal(bz.length, 1, 'één besluit per zitting');
  assert.equal(bz[0].uitkomst, 'aangenomen'); assert.equal(bz[0].asset, 'SOL'); assert.equal(bz[0].echt, true); assert.equal(bz[0].opdracht_id, o.id);
  assert.equal(bz[0].stemmen.voor, 8); assert.ok(bz[0].stemmen.beste.voor?.tekst, 'het beste argument voor staat erbij');
  assert.ok(bz[0].redenen.some(r => /Past in je plan/.test(r)));
  // VERPLICHT: zonder jouw tik geen order
  geplaatst.length = 0; stops.length = 0;
  const ref = { saldo: [{ sym: 'EUR', aantal: 1350, vrij: 1350 }, { sym: 'BTC', aantal: 0.013125, vrij: 0.013125 }, { sym: 'ETH', aantal: 0.2, vrij: 0.2 }] };
  await voerUit({ db, push, bezit: db.data.mijnBezit, profiel: db.data.profiel, nu: na(6), ...opties(ref).uitvoerOpties });
  assert.equal(geplaatst.length, 0, 'geen akkoord = geen order');
  // jij tikt → de order + de verkoopgrens op Bitvavo (hoort bij jouw ja)
  Object.assign(o, { status: 'akkoord', akkoord_at: na(7).toISOString() });
  await voerUit({ db, push, bezit: db.data.mijnBezit, profiel: db.data.profiel, nu: na(8), ...opties(ref).uitvoerOpties });
  assert.deepEqual(geplaatst.map(x => [x.markt, x.eur]), [['SOL-EUR', 500]]);
  assert.equal(stops[0].stop, 90); assert.ok(Math.abs(stops[0].aantal - 5) < 1e-9);
  assert.equal(o.resultaat.afstand, 0.1); assert.equal(o.resultaat.hoogste, 100);
  assert.equal(ECHT.spaarpot, 0.70); assert.equal(ECHT.actiefDeel, 0.30); assert.equal(ECHT.buffer, 0); assert.equal(ECHT.maxPerKans, 0.25); assert.equal(ECHT.maxVerliesPerKans, 0.03); assert.deepEqual([ECHT.instap.stappen, ECHT.instap.dagen], [2, 7]); assert.equal(ECHT.maxActieveMunten, 5);
}

console.log('✓ Echt geld: signalen, spaarpot, instapplan (€500 en €2.000), maandcontrole, risicobewaker, bedrag per kans, 70/30/0 zonder buffer, verkoopgrens omhoog, ernstig nieuws, noodrem −25%, wil je dit ook? → order + verkoopgrens');
