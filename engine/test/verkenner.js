// Test: de verkenner (rekensom vóór het debat), de twee stemrondes, de trendregel, gemiste kansen en de kans per trader.
//   node test/verkenner.js
import assert from 'node:assert/strict';
import { geheugenDb } from '../db.js';
import { ronde } from '../run.js';
import { doelVoorStop, rekensom, beoordeelKoop, ideeen, verken, somTekst, nakijkenIdeeen, kalibratieBijwerken, schud, bewaarIdeeen, VERKENNER } from '../verkenner.js';

const nu = new Date('2026-12-22T09:00:00Z');   // 10:00 NL, vaste zitting
const later = (u, t = nu) => new Date(t.getTime() + u * 3600e3);

// ---------- de rekensom en de kans uit het verleden ----------
assert.equal(rekensom({ kans: 0.5, stop: 0.10, doel: 0.20 }), 0.045, '0,5×20 − 0,5×10 − 0,5% kosten = +4,5%');
assert.equal(rekensom({ kans: 0.3, stop: 0.10, doel: 0.20 }), -0.015);
{
  // eerst +12%, dan pas −6%: doel eerst; daarna −6% eerst
  const c = [100, 104, 108, 112.5, 106, 100, 94, 93];
  const h = doelVoorStop(c, { stop: 0.06, doel: 0.12, horizon: 5, venster: 10 });
  assert.equal(h.winst, 1); assert.ok(h.verlies >= 1);
}
// Synthetische koersen: een stijgende trend (dag-RSI 67), een terugval in een stijgende markt, en een dalende markt
const golf = (n, groei, amp = 0.04) => Array.from({ length: n }, (_, i) => 100 * Math.pow(groei, i) * (1 + amp * Math.sin(i / 3)));
const op = golf(396, 1.003);
const neer = golf(400, 0.998);
const dip = golf(400, 1.003).map((c, i, a) => i < 385 ? c : a[384] * (1 - 0.012 * (i - 384)));
{
  const b = beoordeelKoop(op);
  assert.ok(b.ev > 0 && b.kans <= 0.99 && b.doel >= 2 * b.stop - 1e-9, 'stijgende trend: positieve rekensom, doel 2× de stop');
  assert.ok(beoordeelKoop(neer).ev < 0, 'dalende markt: negatief');
  const id = ideeen({ dag: { SOL: op, XRP: neer, DOGE: dip } });
  assert.deepEqual(id.map(i => `${i.actie} ${i.asset} ${i.bron}`).sort(), ['KOOP DOGE terugval', 'KOOP SOL trend']);
  assert.deepEqual(ideeen({ dag: { SOL: op }, posities: {}, kern: ['SOL'] }), [], 'kern: geen debat');
  assert.deepEqual(ideeen({ dag: { XRP: neer }, posities: { XRP: { qty: 1 } } }).map(i => i.bron), ['trendbreuk'], 'in bezit en dalend: verkopen?');
}
// Haiku mag de kans hooguit 15 punten verschuiven (ook als hij 40 zegt), en alleen bij nieuws
{
  let vraag = 0;
  const llm = { verbruik: { usd: 0 }, async vraagJson(p) { vraag++; assert.match(p, /basiskans/); return { aanpassingen: [{ asset: 'XRP', punten: 40, reden: 'Groot goed nieuws.' }] }; } };
  const nieuws = [{ titel: 'XRP wins court case', belang: 5, assets: ['XRP'], tijd: later(-2).toISOString() }];
  const v = await verken({ dag: { XRP: neer }, nieuws, nu, llm });
  const x = v.tegen[0] || v.kansen[0];
  assert.equal(vraag, 1); assert.equal(x.nieuwsPunten, 15, 'afgekapt op 15');
  assert.ok(Math.abs(x.kans - x.basiskans - 0.15) < 0.011 || x.kans === 0.99);
  const v2 = await verken({ dag: { SOL: op }, nieuws: [], nu, llm });
  assert.equal(vraag, 1, 'geen nieuws: geen AI-aanroep');
  assert.equal(v2.kansen[0].asset, 'SOL');
  assert.match(somTekst(v2.kansen[0]), /^SOL kopen: kans \d+% .* = \+\d+,\d% verwacht\.$/);
}

// ---------- hele zittingen ----------
const koers = (sym, prijs, chg7d = 0.03, rank) => ({ sym, prijs, chg24h: 0.01, chg7d, tijd: nu.toISOString(), bron: 'CoinGecko', url: 'https://www.coingecko.com', rank });
const bronnen = (extraNieuws = []) => async () => ({ usdEur: { koers: 0.93 }, fouten: [], nieuws: extraNieuws, fng: { waarde: 18, label: 'Extreme Fear', tijd: nu.toISOString() },
  koersen: [koers('BTC', 80000, 0.02, 1), koers('ETH', 3000, 0.01, 2), koers('SOL', 100, 0.05, 6), koers('XRP', 2, -0.08, 4), koers('DOGE', 0.2, -0.1, 9)] });
const dagVan = map => async ({ radar }) => ({ dag: Object.fromEntries(Object.entries(map).filter(([s]) => radar.includes(s)).map(([s, c]) => [s, c.map((x, i) => ({ d: `d${i}`, c: x }))])), wed: [] });
// Nep-AI: telt aanroepen per onderdeel (zoals de echte), stemt zoals 'stemGedrag' zegt
function nepAI(stemGedrag) {
  const per = {}, gezien = { stem: [], prompts: [] };
  return {
    gezien, verbruik: { calls: 0, input: 0, output: 0, usd: 0, per },
    async vraagJson(deel, o = {}) {
      const prompt = (o.vastDeel || '') + deel;   // het gedeelde (gecachete) deel hoort erbij
      this.verbruik.calls++; this.verbruik.usd += 0.01; per[o.onderdeel || 'overig'] = (per[o.onderdeel || 'overig'] || 0) + 0.01;
      gezien.prompts.push(prompt);
      if (prompt.includes('Je bent de verkenner')) return { aanpassingen: [] };
      if (prompt.includes('TAAK VOORZITTER')) return { tekst: 'Ik open het debat.', woord: [], bronnen: [] };
      if (prompt.includes('TAAK 2')) return { beurten: [] };
      if (prompt.includes('GEHEIME STEMMING')) {
        const id = prompt.match(/jij bent (\w+)/)[1].toLowerCase(); gezien.stem.push(id);
        return { stem: stemGedrag(id, gezien.stem.length), kans: 55, reden: 'De rekensom [B1].', bronnen: ['B1'], bedrag: 100 };
      }
      return {};
    },
  };
}
const meldingen = [];
const push = async m => { meldingen.push(m); return true; };
const zitting = (db, llm, dag, extra = {}) => ronde({ db, bronnen: bronnen(extra.nieuws), llm, beurtPauze: 0, nu: extra.nu || nu, push, uitgebreid: true, extraBronnen: dagVan(dag), dividendData: async () => ({}), verkenner: true, bitvavoKoersen: async () => ({ BTC: { prijs: 80000, volume: 5e7 }, ETH: { prijs: 3000, volume: 2e7 }, SOL: { prijs: 100, volume: 5e6 } }), ...extra.opties });

// 1. Geen kans (alles daalt): de zitting sluit zonder debat en zonder stemmen. Alleen het nieuws over XRP kost één Haiku-aanroep.
{
  const db = geheugenDb(), llm = nepAI(() => 'VOOR');
  const nieuws = [{ titel: 'Ripple announces partnership', uitgever: 'CoinDesk', url: 'https://example.com/x', belang: 4, assets: ['XRP'], tijd: later(-1).toISOString() }];
  const r = await zitting(db, llm, { BTC: neer, ETH: neer, SOL: neer, XRP: neer, DOGE: neer }, { nieuws });
  assert.equal(r.uitkomst, 'GEEN KANS');
  assert.deepEqual(Object.keys(llm.verbruik.per), ['verkenner'], 'geen debat, geen stemmen: alleen de verkenner las het nieuws');
  assert.match(db.data.messages.find(m => m.phase === 'uitslag').text, /De verkenner vond geen kans met een positieve rekensom/);
  const idee = db.data.ideeen.find(i => i.asset === 'XRP');
  assert.equal(idee.status, 'tegengehouden'); assert.equal(idee.bron, 'nieuws'); assert.ok(idee.ev <= 0); assert.equal(idee.goed, undefined);
  assert.ok(db.data.state.kosten.onderdelen.verkenner > 0, 'kostenmeter: verkenner');
  // 3 dagen later nakijken: XRP steeg 5% → het was een goede kans geweest (gemist)
  const n = await nakijkenIdeeen(db, { XRP: idee.prijs * 1.05 }, later(73));
  assert.equal(n, 1); assert.equal(idee.goed, true); assert.equal(idee.na3_rendement, 0.05);
}

// 2. Trendregel: SOL stijgt. De verkenner zet hem op tafel; 0 van de eerste 5 tegen → er kunnen geen 6 tegenstemmen meer komen,
//    dus de andere 5 hoeven niet te stemmen. Nepgeld koopt; staat 'parlement' aan, dan krijg jij de vraag: wil je dit ook?
{
  const db = geheugenDb(), llm = nepAI(() => 'VOOR');
  db.data.profiel = { inzet: 3000, uitvoeren: true, parlement: true, maxPerOrder: 500, maxPerWeek: 1000 };
  db.data.mijnBezit = { bitvavo: { aan: true, ok: true, eur: 1350 }, posities: [{ sym: 'BTC', waar: 'Bitvavo', waarde: 1050, prijs: 80000 }, { sym: 'ETH', waar: 'Bitvavo', waarde: 600, prijs: 3000 }] };
  const r = await zitting(db, llm, { BTC: neer, ETH: neer, SOL: op, XRP: neer });
  assert.equal(r.uitkomst, 'UITGEVOERD');
  assert.equal(llm.gezien.stem.length, 5, 'maar 5 stemmen nodig');
  assert.deepEqual(llm.gezien.stem, schud(db.data.traders.filter(t => t.active !== false), 1).slice(0, 5).map(t => t.id));
  assert.ok(!llm.gezien.prompts.some(p => p.includes('TAAK 1')), 'geen voorstellenronde: de verkenner deed het voorstel');
  assert.ok(llm.gezien.prompts.some(p => p.includes('GEHEIME STEMMING') && p.includes('REGELVOORSTEL') && p.includes('DE REKENSOM VAN DE VERKENNER: SOL kopen')), 'stemmen op de rekensom');
  assert.ok(!llm.gezien.prompts.some(p => p.includes('NIKS is vaak een prima keuze')));
  const zaal = db.data.messages.map(m => m.text).join('\n');
  assert.match(zaal, /De verkenner vond een kans: SOL kopen/);
  assert.match(zaal, /Eerste stemronde \(5 van 10\): 5 voor, 0 tegen\. Er kunnen geen 6 tegenstemmen meer komen/);
  assert.match(zaal, /De trendregel gaat door: 0 van 5 tegen/);
  assert.equal(db.data.trades[0].asset, 'SOL'); assert.equal(db.data.trades[0].bedrag, 100);
  const pos = db.data.state.positions.SOL;
  assert.ok(pos.stop < 0 && pos.doel >= 2 * Math.abs(pos.stop) - 1e-9, 'stop en doel van de verkenner op de positie');
  // echt geld: SOL is top 10, dus verkoopgrens 10%: bij de grens hooguit 1,5% van €3.000 verlies = €450 (= ook max 15% per munt)
  const o = db.data.opdrachten[0];
  // …maar de kansen zijn hoogstens 30% (€900) en er zit al €600 in kansen: dus €300
  assert.deepEqual([o.asset, o.kant, o.bedrag, o.bron, o.stop, o.doel], ['SOL', 'koop', 300, 'Trendregel (0/5 tegen)', 90, null]);
  assert.match(o.reden, /hoogstens 30% \(€900\)/);
  assert.ok(meldingen.some(m => /Gekocht: SOL voor €100 · wil je dit ook\?/.test(m.titel) && /koop €300 SOL/.test(m.tekst)));
  // kosten per onderdeel
  const k = db.data.state.kosten.onderdelen;
  assert.ok(k.debat > 0 && k.stemmen > 0 && !k.verkenner, 'geen nieuws: de verkenner kostte niets');
  // de kans die elke stemmer noemde wordt bewaard en later nagekeken
  assert.equal(db.data.state.kansenOpen.length, 5);
  const kal = kalibratieBijwerken(db.data.state, { SOL: 100 * (1 + pos.doel + 0.01) }, later(48));
  assert.equal(Object.keys(kal).length, 5); assert.deepEqual(Object.values(kal)[0], { n: 1, kans: 0.55, raak: 1 });
  // 24 uur geen heen en weer: verkopen mag nog niet (behalve via de stop-loss)
  const ideeLater = await verken({ dag: { SOL: neer }, posities: db.data.state.positions, nu: later(2), magNiet: (a, s) => (a === 'VERKOOP' && s === 'SOL' ? 'binnen 24 uur gekocht' : null) });
  assert.equal(ideeLater.kansen.length, 0);
}

// 3. Gewoon voorstel (terugval DOGE, geen trendregel): 0 van de eerste 5 voor → stoppen, 5 stemmen.
//    Eén voor → de andere 5 stemmen ook (6 kan nog).
{
  const db = geheugenDb(), llm = nepAI(() => 'TEGEN');
  const r = await zitting(db, llm, { DOGE: dip, BTC: neer });
  assert.equal(r.uitkomst, 'AFGEWEZEN'); assert.equal(llm.gezien.stem.length, 5);
  assert.match(db.data.messages.map(m => m.text).join('\n'), /6 stemmen voor is niet meer haalbaar, dus de andere 5 hoeven niet te stemmen/);
  assert.match(db.data.messages.find(m => m.phase === 'uitslag').text, /Afgewezen: 0 van 5 voor, 6 nodig \(na de eerste stemronde gestopt\)/);

  const db2 = geheugenDb(), llm2 = nepAI((id, n) => n === 1 ? 'VOOR' : 'TEGEN');
  const r2 = await zitting(db2, llm2, { DOGE: dip, BTC: neer });
  assert.equal(r2.uitkomst, 'AFGEWEZEN'); assert.equal(llm2.gezien.stem.length, 10, '1 voor: 6 is nog haalbaar, iedereen stemt');

  // herhaald: een uur later, zelfde koers, geen nieuws → niet opnieuw debatteren
  const llm3 = nepAI(() => 'TEGEN');
  const r3 = await zitting(db2, llm3, { DOGE: dip, BTC: neer }, { nu: later(1) });
  assert.equal(r3.uitkomst, 'GEEN KANS'); assert.equal(llm3.gezien.stem.length, 0);
  assert.ok(db2.data.ideeen.some(i => i.asset === 'DOGE' && /kort geleden al afgewezen/.test(i.reden || '')));
}

// 4. Jouw eigen vraag: geen verkenner, zoals altijd elke trader een voorstel
{
  const db = geheugenDb(), llm = nepAI(() => 'TEGEN');
  await zitting(db, llm, { SOL: op }, { opties: { aanleiding: [{ soort: 'vraag', tekst: 'vraag van de eigenaar: Moeten we SOL kopen?' }] } });
  assert.ok(llm.gezien.prompts.some(p => p.includes('TAAK 1')), 'eigen vraag: voorstellenronde');
  assert.ok(!db.data.ideeen.length);
}

// 5. Bewaren zonder tabel: geen crash
await bewaarIdeeen({ insertIdeeen: async () => { throw new Error('relation "ideeen" does not exist'); } }, { kansen: [], meer: [], tegen: [{ asset: 'X', actie: 'KOOP', ev: -0.01 }] });
assert.ok(VERKENNER.combos.every(([s, d]) => d >= 2 * s));

console.log('✓ Verkenner: rekensom met de kans uit het verleden (max ±15 door nieuws), geen debat zonder kans, trendregel, twee stemrondes, gemiste kansen, kans per trader');
