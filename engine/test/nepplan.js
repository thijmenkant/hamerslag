// Test: het nepgeld opnieuw starten met dezelfde regels als je echte geld (plan 70/30/0).
// Herstart (alles verkopen, spaarpot meteen kopen), alleen crypto, geen short, spaarpot niet verhandelen,
// bedrag per kans (3% verlies bij de verkoopgrens), max 25% per munt, kansen max 30%, 3 aankopen per week,
// 48 uur rust, 7 dagen niet zelf verkopen, verkoopgrens schuift mee (nooit omlaag), noodrem −25%.
//   node test/nepplan.js
import assert from 'node:assert/strict';
import { herstart, planReden, NEP_HERSTART, nepNoodrem, kansenWaarde } from '../nepplan.js';
import { voerUit, vangnetten, waarde, magHandelen } from '../portfolio.js';
import { context } from '../debate.js';

const nu = new Date('2026-12-23T10:00:00Z');
const na = uur => new Date(nu.getTime() + uur * 3600e3);
const prijzen = { BTC: 80000, ETH: 3000, SOL: 100, XRP: 2, AAPL: 250, DOGE: 0.3 };

// ---------- de herstart ----------
const oud = { id: 1, cash: 300, positions: { ETH: { qty: 0.1, cost: 280 }, AAPL: { qty: 1, cost: 240 } }, shorts: { SOL: { qty: 1, inzet: 100, instap: 100 } }, pot: 12, wedden: { pot: 50, open: [] },
  start_value: 1000, started_at: '2026-11-01T00:00:00Z', kosten: { maand: '2026-12', eur: 2.1 }, leren: { week: '2026-W52' }, kalibratie: { x: 1 } };
const h = herstart({ staat: oud, prijzen, inleg: 4039.46, munten: { BTC: 0.8, ETH: 0.2 }, nu });
const s = h.staat;
assert.equal(s.plan.versie, NEP_HERSTART);
assert.equal(s.start_value, 4039.46, 'even groot als je echte inleg');
assert.deepEqual(Object.keys(s.positions), ['BTC', 'ETH']);
assert.equal(s.positions.BTC.cost, 2262.1, '70% × 80% van €4.039,46');
assert.equal(s.positions.ETH.cost, 565.52, '70% × 20%');
assert.equal(s.cash, 1211.84, '30% blijft over voor kansen');
assert.deepEqual(s.shorts, {}); assert.equal(s.pot, 0); assert.equal(s.wedden, null);
assert.equal(s.kosten.eur, 2.1, 'de kostenmeter blijft'); assert.equal(s.leren.week, '2026-W52', 'het leren blijft');
assert.equal(s.vorige.waarde, 300 + 12 + 300 + 250 + 100 + 50, 'de oude stand wordt bewaard');
assert.deepEqual(h.trades.map(t => [t.actie, t.asset]), [['VERKOOP', 'ETH'], ['VERKOOP', 'AAPL'], ['DEKKEN', 'SOL'], ['KOOP', 'BTC'], ['KOOP', 'ETH']], 'de lijst met trades');
assert.match(h.tekst, /opnieuw gestart.*€4\.039.*BTC 80%, ETH 20%/);

// ---------- regels ----------
assert.match(magHandelen('SHORT', 'SOL', s, prijzen, nu), /alleen kopen en verkopen/);
assert.match(magHandelen('KOOP', 'AAPL', s, prijzen, nu), /alleen crypto/);
assert.match(magHandelen('VERKOOP', 'BTC', s, prijzen, nu), /spaarpot/);
assert.match(magHandelen('KOOP', 'ETH', s, prijzen, nu), /spaarpot/, 'ook niet bijkopen: de spaarpot volgt het plan');
assert.equal(magHandelen('KOOP', 'SOL', s, prijzen, nu), null);

// bedrag per kans: top 10 → verkoopgrens 10% → 3% × totaal / 10% = 30%, maar hoogstens 25% per munt
const totaal = waarde(s, prijzen);
let r = voerUit({ actie: 'KOOP', asset: 'SOL', bedrag: 2000, rank: 6 }, s, prijzen, nu);
assert.ok(r.ok); assert.ok(Math.abs(r.bedrag - 0.25 * totaal) < 5, `SOL ± 25% van het totaal (${r.bedrag})`);
assert.equal(s.positions.SOL.afstand, 0.10); assert.equal(s.positions.SOL.grens, 90); assert.equal(s.positions.SOL.doel, null);
// kleinere munt: 3% / 15% = 20%, maar de kansen mogen samen hoogstens 30%: alleen wat er nog over is
const tot2 = waarde(s, prijzen), over = 0.30 * tot2 - kansenWaarde(s, prijzen);
r = voerUit({ actie: 'KOOP', asset: 'DOGE', bedrag: 2000, rank: 40 }, s, prijzen, na(1));
assert.ok(r.ok); assert.ok(r.bedrag < Math.floor(0.03 * tot2 / 0.15) && Math.abs(r.bedrag - over) < 5, `DOGE: de rest van de 30% (${r.bedrag})`);
assert.equal(s.positions.DOGE.afstand, 0.15);
// 48 uur rust en 3 aankopen per week
assert.match(magHandelen('KOOP', 'SOL', s, prijzen, na(2)), /48 uur/);
assert.match(magHandelen('KOOP', 'XRP', s, prijzen, na(3)), /cash|ruimte/, 'de kansen (30%) zitten vol');
s.plan.aankopen.push({ asset: 'XRP', t: na(3).toISOString() });   // een derde aankoop deze week
assert.match(magHandelen('KOOP', 'SOL', s, prijzen, na(60)), /3 aankopen deze week/);
// de eerste 7 dagen niet zelf verkopen (de verkoopgrens werkt wel)
assert.match(magHandelen('VERKOOP', 'SOL', s, prijzen, na(24)), /eerste 7 dagen/);
assert.equal(magHandelen('VERKOOP', 'SOL', s, prijzen, na(24 * 8)), null);
// kansen hoogstens 30%
assert.ok(kansenWaarde(s, prijzen) <= 0.30 * waarde(s, prijzen) + 1e-6);

// ---------- de verkoopgrens schuift mee omhoog, nooit omlaag; de spaarpot heeft er geen ----------
{
  const p = { ...prijzen };
  p.SOL = 120; vangnetten(s, p, na(30)); assert.equal(s.positions.SOL.grens, 108, '120 − 10%');
  p.SOL = 110; vangnetten(s, p, na(31)); assert.equal(s.positions.SOL.grens, 108, 'niet omlaag');
  p.BTC = 40000; p.ETH = 1500;   // de spaarpot halveert: geen verkoopgrens, nooit vanzelf verkopen
  p.SOL = 107; const uit = vangnetten(s, p, na(32));
  assert.deepEqual(uit.map(v => [v.asset, v.reden]), [['SOL', 'verkoopgrens']]);
  assert.ok(!s.positions.SOL && s.positions.BTC && s.positions.ETH);
}

// ---------- noodrem: −25% aan, boven −20% weer uit ----------
{
  const n = herstart({ staat: {}, prijzen, inleg: 1000, nu }).staat;
  assert.equal(nepNoodrem(n, 740), true); assert.match(planReden('KOOP', 'SOL', n, nu), /noodrem/);
  assert.equal(nepNoodrem(n, 780), true, '−22%: blijft aan');
  assert.equal(nepNoodrem(n, 820), false, '−18%: weer uit');
}

// ---------- de traders krijgen het plan te zien ----------
{
  const ctx = context({ traders: [{ id: 'a', name: 'A', role: 'r', style: 's' }], pakket: [], staat: s, prijzen, recent: [] });
  assert.match(ctx, /PRECIES dezelfde regels/); assert.match(ctx, /SPAARPOT, niet verhandelen/); assert.ok(!/SHORT GAAN \(inzetten op een daling\) MAG/.test(ctx));
  assert.ok(ctx.includes('\n\nPORTEFEUILLE') || ctx.includes('PORTEFEUILLE ('), 'het stuk PORTEFEUILLE blijft herkenbaar');
}

// ---------- zonder plan: de oude regels (niets veranderd) ----------
{
  const los = { cash: 1000, positions: {} };
  assert.equal(magHandelen('SHORT', 'SOL', los, prijzen, nu), null);
}
console.log('✓ Nepgeld met het plan: herstart, alleen crypto, spaarpot niet verhandelen, bedrag per kans, 48 uur rust, 3 per week, 7 dagen rust, verkoopgrens omhoog, noodrem');
