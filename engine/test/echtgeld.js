// Test: het parlement belegt echt geld (plan: kern + actief deel + buffer). Signalen, risicobewaker, kern,
// maatstaf, noodrem, weekoverzicht, en een hele zitting die eindigt in een voorstel voor jou (niet in een trade).
//   node test/echtgeld.js
import assert from 'node:assert/strict';
import { geheugenDb } from '../db.js';
import { signalen, risicobewaker, kernCheck, echtBijhouden, stemmenNodigEcht, nlTijd } from '../echtgeld.js';
import { standUitBezit, voerUit } from '../uitvoeren.js';
import { adviesCheck } from '../advies.js';
import { ronde } from '../run.js';

const nu = new Date('2026-12-22T10:00:00Z');   // dinsdag
const na = min => new Date(nu.getTime() + min * 60e3);
const meldingen = [];
const push = async m => { meldingen.push(m); return true; };

// ---------- signalen ----------
{
  const markt = { SOL: { symbol: 'SOL', name: 'Solana', rsi: 30, trend: 'dalend', chg7d: -0.08 } };
  const s = signalen({ asset: 'SOL', richting: 'op', markt, angst: { waarde: 18 }, nieuws: [], voorspellingen: [], nu });
  assert.deepEqual(s.map(x => x.id), ['rsi', 'stemming'], 'RSI 30 + extreme angst = 2 signalen om te kopen');
  const s2 = signalen({ asset: 'SOL', richting: 'op', markt: { SOL: { rsi: 50, trend: 'stijgend', chg7d: 0.05 } }, angst: { waarde: 50 }, nieuws: [{ titel: 'Solana ETF approved', belang: 6, tijd: nu.toISOString(), assets: ['SOL'] }], voorspellingen: [{ asset: 'SOL', richting: 'OP', kans: 64, basiskans: 52, tot: na(60 * 48).toISOString() }], nu });
  assert.deepEqual(s2.map(x => x.id), ['trend', 'nieuws', 'voorspelling']);
  const s3 = signalen({ asset: 'SOL', richting: 'neer', markt: { SOL: { rsi: 78 } }, dag: { boven50: false, rsi: 76 }, angst: { waarde: 80 }, nu });
  assert.deepEqual(s3.map(x => x.id), ['trend', 'rsi', 'stemming']);
  assert.equal(nlTijd(new Date('2026-12-27T09:30:00Z')).weekdag, 0); assert.equal(nlTijd(new Date('2026-12-27T09:30:00Z')).uur, 10);
}

// ---------- opzet: €3.000 op Bitvavo, plan aan ----------
const PRIJS = { BTC: 80000, ETH: 3000, SOL: 100, DOGE: 0.2 };
function opzet({ eur = 3000, posities = [] } = {}) {
  const db = geheugenDb();
  db.data.market.push(
    { symbol: 'BTC', name: 'Bitcoin', kind: 'crypto', price: PRIJS.BTC, rank: 1 }, { symbol: 'ETH', name: 'Ethereum', kind: 'crypto', price: PRIJS.ETH, rank: 2 },
    { symbol: 'SOL', name: 'Solana', kind: 'crypto', price: PRIJS.SOL, rank: 6, rsi: 30 }, { symbol: 'DOGE', name: 'Dogecoin', kind: 'crypto', price: PRIJS.DOGE, rank: 9 },
    { symbol: 'SPY', name: 'S&P 500', kind: 'etf', price: 600 });
  db.data.state = { cash: 1000, positions: {}, kosten: { maand: '2026-12', usd: 0, eur: 0, usdEur: 0.93 } };
  db.data.profiel = { inzet: 3000, risico: 'gemiddeld', uitvoeren: true, parlement: true, maxPerOrder: 500, maxPerWeek: 1000 };
  const saldo = [{ sym: 'EUR', aantal: eur, vrij: eur }, ...posities.map(([sym, aantal]) => ({ sym, aantal, vrij: aantal }))];
  return { db, saldo };
}
const opties = (saldoRef, extra = {}) => ({
  metBitvavo: true, prijzenBitvavo: async () => Object.fromEntries(Object.entries(PRIJS).map(([k, p]) => [k, { prijs: p, chg24h: 0 }])),
  saldo: async () => saldoRef.saldo, geschiedenis: async () => [{ type: 'deposit', receivedCurrency: 'EUR', receivedAmount: '3000', executedAt: '2026-12-21' }],
  uitvoerOpties: { saldo: async () => saldoRef.saldo, prijzen: async () => Object.fromEntries(Object.entries(PRIJS).map(([k, p]) => [k, { prijs: p }])), marktInfo: async () => ({ status: 'trading', minEur: 5, aantalDecimalen: 6, eurDecimalen: 2, tick: 1 }),
    plaats: async o => { geplaatst.push(o); return { orderId: 'x', status: 'filled', aantal: o.eur / PRIJS[o.markt.split('-')[0]], eur: o.eur, gemPrijs: PRIJS[o.markt.split('-')[0]], kosten: o.eur * 0.0025, kostenMunt: 'EUR' }; },
    stopOrder: async o => { stops.push(o); return { orderId: 'stop', aantal: o.aantal, stop: o.stop }; }, status: async () => ({ status: 'new' }), ...extra },
});
const geplaatst = [], stops = [];
const llmNiets = { verbruik: { usd: 0 }, async vraagJson() { throw new Error('geen AI nodig'); } };

// ---------- kern: alleen Bitcoin, meteen opbouwen (50% = €1.500), ook boven max per order; geen Ethereum ----------
{
  const ref = opzet();
  const { db } = ref;
  const r = await adviesCheck({ db, llm: llmNiets, push, nu, ...opties(ref) });
  const kern = db.data.opdrachten.filter(o => o.soort === 'kern');
  assert.deepEqual(kern.map(o => [o.asset, o.kant, o.bedrag]), [['BTC', 'koop', 1500]]);
  assert.equal(r.kern.length, 1);
  assert.ok(meldingen.some(m => m.titel === 'Kern opbouwen' && m.tekst.includes('koop €1.500 BTC')));
  // maatstaf gestart op de inleg uit de geschiedenis (€3.000), grafiekpunt gezet
  const b = db.data.mijnBezit;
  assert.equal(b.maatstaf.inleg, 3000); assert.ok(Math.abs(b.maatstaf.units.BTC - 3000 / 80000) < 1e-12); assert.deepEqual(Object.keys(b.maatstaf.units), ['BTC'], 'maatstaf = alles in Bitcoin');
  assert.equal(b.grafiek.length, 1); assert.equal(b.grafiek[0].value, 3000); assert.equal(b.grafiek[0].bench, 3000);
  assert.equal(db.data.snapshots.length, 0, 'de grafiek van je echte geld staat apart (snapshots = nepgeld)');
  // 5 minuten later: geen dubbele voorstellen
  await adviesCheck({ db, llm: llmNiets, push, nu: na(5), ...opties(ref) });
  assert.equal(db.data.opdrachten.length, 1);
  // jij tikt → €1.500 BTC wordt gekocht (kern telt niet mee voor max €500 per order)
  for (const o of kern) Object.assign(o, { status: 'akkoord', akkoord_at: na(6).toISOString() });
  await adviesCheck({ db, llm: llmNiets, push, nu: na(10), ...opties(ref) });
  assert.deepEqual(geplaatst.map(o => [o.markt, o.eur]), [['BTC-EUR', 1500]]);
  assert.equal(stops.length, 0, 'de kern krijgt geen stop-loss');
  // de maand erna: BTC is hard gestegen (55% van het totaal) → bijstellen = deels verkopen
  const ref2 = opzet({ eur: 1350, posities: [['BTC', 0.03], ['ETH', 0.2]] });   // BTC €2.400, ETH €600, euro €1.350 → totaal €4.350
  ref2.db.data.mijnBezit = { kern: { maandBTC: '2026-12', maandETH: '2026-12' } };
  await adviesCheck({ db: ref2.db, llm: llmNiets, push, nu: new Date('2027-01-02T10:00:00Z'), ...opties(ref2) });
  const bij = ref2.db.data.opdrachten.filter(o => o.soort === 'kern');
  assert.deepEqual(bij.map(o => [o.asset, o.kant, o.bedrag]), [['BTC', 'verkoop', 225]], 'BTC (55%) terug naar 50%; ETH hoort niet meer bij de kern → geen voorstel');
}

// ---------- risicobewaker: wat mag in stemming? ----------
{
  const bezit = { bitvavo: { aan: true, ok: true, eur: 1000 }, posities: [{ sym: 'BTC', waar: 'Bitvavo', waarde: 1650 }, { sym: 'SOL', waar: 'Bitvavo', waarde: 250 }] };
  const profiel = { uitvoeren: true, parlement: true, maxPerOrder: 500, maxPerWeek: 1000 };
  const stand = standUitBezit(bezit, profiel);   // totaal €2.900
  const markt = { BTC: { kind: 'crypto' }, ETH: { kind: 'crypto', rank: 2 }, SOL: { kind: 'crypto' }, DOGE: { kind: 'crypto', rank: 9 }, SPY: { kind: 'etf' }, PEPE: { kind: 'crypto', rank: 40 } };
  const sig2 = () => [{ id: 'rsi' }, { id: 'stemming' }], sig1 = () => [{ id: 'rsi' }];
  const bw = (extra = {}) => risicobewaker({ bezit, profiel, stand, markt, opdrachten: [], signaalVan: sig2, nu, ...extra });
  assert.match(bw()('KOOP', 'BTC'), /kern/);
  assert.equal(bw()('KOOP', 'ETH'), null, 'Ethereum is geen kern meer: een gewone munt in het actief deel');
  assert.match(bw()('SHORT', 'SOL'), /alleen kopen of verkopen/);
  assert.match(bw()('KOOP', 'SPY'), /alleen crypto/);
  assert.equal(bw()('KOOP', 'DOGE'), null, 'DOGE: 2 signalen, ruimte genoeg');
  assert.match(bw({ signaalVan: sig1 })('KOOP', 'DOGE'), /te weinig signalen \(1 van 4/);
  assert.match(bw()('KOOP', 'SOL'), /geen ruimte/, 'SOL zit al op €250 van max €290 (10%)');
  assert.match(bw({ opdrachten: [{ asset: 'DOGE', status: 'uitgevoerd', uitgevoerd_at: na(-60 * 20).toISOString() }] })('KOOP', 'DOGE'), /48 uur/);
  assert.match(bw({ opdrachten: [1, 2, 3].map(i => ({ asset: 'X' + i, soort: 'actief', kant: 'koop', status: 'uitgevoerd', t: na(-60 * 24 * i).toISOString(), uitgevoerd_at: na(-60 * 24 * i).toISOString() })) })('KOOP', 'DOGE'), /3 aankopen deze week/);
  assert.match(bw({ bitvavoMarkten: new Set(['BTC', 'SOL']) })('KOOP', 'DOGE'), /niet op Bitvavo/);
  assert.match(bw()('VERKOOP', 'DOGE'), /geen DOGE in bezit/);
  assert.match(risicobewaker({ bezit, profiel, stand: { ...stand, noodrem: true }, markt, signaalVan: sig2, nu })('KOOP', 'DOGE'), /noodrem/);
  assert.equal(stemmenNodigEcht({ bedrag: 150, asset: 'DOGE' }, markt), 6);
  assert.equal(stemmenNodigEcht({ bedrag: 250, asset: 'DOGE' }, markt), 7, 'meer dan €200');
  assert.equal(stemmenNodigEcht({ bedrag: 100, asset: 'PEPE' }, markt), 7, 'buiten de top 10');
}

// ---------- noodrem en weekoverzicht ----------
{
  const db = geheugenDb();
  const bezit = { bitvavo: { aan: true, ok: true, eur: 300 }, posities: [{ sym: 'BTC', waar: 'Bitvavo', waarde: 2200, prijs: 80000 }, { sym: 'ETH', waar: 'Bitvavo', prijs: 3000, waarde: 0 }], maatstaf: { inleg: 3000, units: { BTC: 0.0375 } }, aankoop: { inleg: 3000 } };
  const profiel = { uitvoeren: true, parlement: true };
  await echtBijhouden({ db, push, bezit, profiel, nu });   // €2.500 van €3.000 = −16,7%
  assert.equal(bezit.noodrem.aan, true);
  assert.ok(meldingen.some(m => m.titel.startsWith('Noodrem')));
  const zondag = new Date('2026-12-27T10:15:00Z');   // 11:15 Nederlandse tijd
  bezit.posities[0].waarde = 2900;                  // herstel: €3.200 (+6,7%)
  await echtBijhouden({ db, push, bezit, profiel, nu: zondag });
  assert.equal(bezit.noodrem.aan, false, 'noodrem gaat er weer af bij herstel');
  const w = meldingen.find(m => m.titel.startsWith('Week:'));
  assert.ok(w && w.titel.includes('€3.200') && w.tekst.includes('Niets doen'), 'weekoverzicht op zondag');
  const n = meldingen.length;
  await echtBijhouden({ db, push, bezit, profiel, nu: new Date(zondag.getTime() + 3600e3) });
  assert.equal(meldingen.filter(m => m.titel.startsWith('Week:')).length, 1, 'één weekoverzicht per week');
  assert.ok(meldingen.length >= n);
}

// ---------- een zitting: het parlement handelt met nepgeld (de proef), en vraagt jou: wil je dit ook? ----------
{
  const db = geheugenDb();
  db.data.profiel = { inzet: 3000, uitvoeren: true, parlement: true, maxPerOrder: 500, maxPerWeek: 1000 };
  db.data.mijnBezit = { bitvavo: { aan: true, ok: true, eur: 1350 }, posities: [{ sym: 'BTC', waar: 'Bitvavo', waarde: 1050, prijs: 80000, aantal: 0.013125 }, { sym: 'ETH', waar: 'Bitvavo', waarde: 600, prijs: 3000, aantal: 0.2 }], totaal: 3000 };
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
  const r = await ronde({ db, bronnen, llm, beurtPauze: 0, nu, push, extraBronnen: null, dividendData: async () => ({}), bitvavoKoersen: async () => ({ BTC: {}, ETH: {}, SOL: {} }) });
  assert.ok(!ctxGezien.includes('ECHTE PORTEFEUILLE'), 'de traders debatteren over het nepgeld');
  assert.equal(r.uitkomst, 'UITGEVOERD');
  assert.equal(db.data.trades.length, 1, 'nepgeld-trade: de proef');
  assert.equal(db.data.trades[0].bedrag, 120);
  assert.equal(db.data.snapshots.length, 1, 'nepgeld-grafiekpunt');
  // hetzelfde besluit voor je echte geld: 12% van het nepgeld = 12% van €3.000 = €360, maar SOL mag max 10% (€300)
  const o = db.data.opdrachten[0];
  assert.equal(o.soort, 'actief'); assert.equal(o.asset, 'SOL'); assert.equal(o.kant, 'koop'); assert.equal(o.bedrag, 300); assert.equal(o.bron, 'Parlement 8/10');
  assert.match(o.reden, /Verlaagd van €360/);
  assert.equal(o.stop, 92); assert.equal(o.doel, 116, 'doel minstens 2× de stop (8% → 16%)');
  assert.ok(o.signalen.length >= 2);
  assert.ok(meldingen.some(m => /wil je dit ook\?/.test(m.titel) && m.url === './#advies' && /koop €300 SOL/.test(m.tekst)));
  assert.ok(db.data.messages.some(m => /Voorgelegd voor je echte geld: koop €300 SOL \(stop-loss €92, doel €116\)/.test(m.text)));
  // jij tikt → de order + een echte stop-loss op Bitvavo
  Object.assign(o, { status: 'akkoord', akkoord_at: na(2).toISOString() });
  const ref = { saldo: [{ sym: 'EUR', aantal: 1350, vrij: 1350 }, { sym: 'BTC', aantal: 0.013125, vrij: 0.013125 }, { sym: 'ETH', aantal: 0.2, vrij: 0.2 }] };
  geplaatst.length = 0; stops.length = 0;
  await voerUit({ db, push, bezit: db.data.mijnBezit, profiel: db.data.profiel, nu: na(6), ...opties(ref).uitvoerOpties });
  assert.deepEqual(geplaatst.map(x => [x.markt, x.eur]), [['SOL-EUR', 300]]);
  assert.equal(stops[0].stop, 92); assert.ok(Math.abs(stops[0].aantal - 3) < 1e-9);
}

console.log('✓ Echt geld: signalen, risicobewaker, kern, maatstaf, noodrem, weekoverzicht, zitting (nepgeld) → wil je dit ook? → order + stop-loss');
