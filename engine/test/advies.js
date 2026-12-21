// Test: Mijn advies (echt geld). Bezit uit Bitvavo + handmatig, een vraag beantwoorden, seintjes en de handtekening.
//   node test/advies.js
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { geheugenDb } from '../db.js';
import { adviesCheck, controleerAdvies, adviesPrompt } from '../advies.js';
import { kostprijzen, handtekening, bitvavoLees } from '../bitvavo.js';

// --- handtekening: precies zoals de Bitvavo-documentatie (tijd + methode + pad + body, hex) ---
const verwacht = crypto.createHmac('sha256', 'geheim').update('1548172481125GET/v2/balance').digest('hex');
assert.equal(handtekening('geheim', '1548172481125', 'GET', '/v2/balance'), verwacht);
let gezien;
await bitvavoLees('/v2/balance', { key: 'k', secret: 'geheim', nu: 1548172481125, haal: async (url, o) => { gezien = { url, h: o.headers }; return { ok: true, json: async () => [] }; } });
assert.equal(gezien.url, 'https://api.bitvavo.com/v2/balance');
assert.equal(gezien.h['Bitvavo-Access-Signature'], verwacht);
assert.equal(gezien.h['Bitvavo-Access-Timestamp'], '1548172481125');

// --- gemiddelde aankoopprijs: 2 aankopen, half verkocht, staking erbij ---
const kp = kostprijzen([
  { executedAt: '2026-01-01', type: 'buy', sentCurrency: 'EUR', sentAmount: '100', receivedCurrency: 'ETH', receivedAmount: '0.05', feesCurrency: 'EUR', feesAmount: '0.25' },
  { executedAt: '2026-02-01', type: 'buy', sentCurrency: 'EUR', sentAmount: '300', receivedCurrency: 'ETH', receivedAmount: '0.1', feesCurrency: 'EUR', feesAmount: '0.75' },
  { executedAt: '2026-03-01', type: 'sell', sentCurrency: 'ETH', sentAmount: '0.075', receivedCurrency: 'EUR', receivedAmount: '250' },
  { executedAt: '2026-04-01', type: 'staking', receivedCurrency: 'ETH', receivedAmount: '0.005' },
]);
assert.ok(Math.abs(kp.ETH.aantal - 0.08) < 1e-9);
assert.ok(Math.abs(kp.ETH.inleg - 200.5) < 1e-6, 'verkoop haalt de helft van de inleg weg');
assert.ok(Math.abs(kp.ETH.gemPrijs - 200.5 / 0.08) < 1e-6);

// --- opzet: markt, parlement, profiel ---
const db = geheugenDb(), nu = new Date('2026-12-21T10:00:00Z');
db.data.market.push(
  { symbol: 'ETH', name: 'Ethereum', kind: 'crypto', price: 3000, chg24h: -0.12, chg7d: -0.05 },
  { symbol: 'BTC', name: 'Bitcoin', kind: 'crypto', price: 80000, chg24h: 0.01 },
  { symbol: 'SPY', name: 'S&P 500', kind: 'etf', price: 600, chg24h: 0.002 },
);
db.data.state = { cash: 500, positions: { BTC: { qty: 0.005, cost: 400 } }, kosten: { maand: '2026-12', usd: 1, eur: 0.93, usdEur: 0.93 } };
db.data.traders.push({ id: 'a', goed: 6, fout: 4 });
db.data.profiel = { inzet: 2000, maandelijks: 100, risico: 'gemiddeld', horizon: '1-3 jaar', handmatig: [{ asset: 'SPY', aantal: 2, aankoopprijs: 550 }] };
db.data.trades.push({ id: 7, t: '2026-12-21T09:50:00Z', actie: 'KOOP', asset: 'BTC', votes_for: 9 });
db.data.adviezen.push({ id: 1, t: nu.toISOString(), vraag: 'Ik heb €300 over, moet ik ETH bijkopen?', soort: 'vraag', status: 'wacht' });

const prompts = [], meldingen = [];
const llm = {
  verbruik: { usd: 0 },
  async vraagJson(p, o) {
    prompts.push({ p, o }); this.verbruik.usd += 0.03;
    return { kort: 'Koop een klein beetje ETH, in twee delen.', acties: [{ actie: 'bijkopen', asset: 'eth', bedrag: 150, waar: 'broker', hoe: 'nu de helft', stopLoss: 2700, doel: 3500 }, { actie: 'GOKKEN', asset: 'DOGE' }], zekerheid: 140, waarom: ['a', 'b'], parlement: 'kocht BTC', risico: 'r', fout_als: 'f' };
  },
};
const push = async m => { meldingen.push(m); return true; };
const bezitOpties = {
  metBitvavo: true,
  prijzenBitvavo: async () => ({ ETH: { prijs: 3000, chg24h: -0.12 }, PEPE: { prijs: 0.00001, chg24h: 0.03 } }),
  saldo: async () => [{ sym: 'EUR', aantal: 312.5 }, { sym: 'ETH', aantal: 0.08 }, { sym: 'PEPE', aantal: 1e6 }],
  geschiedenis: async () => [{ executedAt: '2026-01-01', type: 'buy', sentCurrency: 'EUR', sentAmount: '200', receivedCurrency: 'ETH', receivedAmount: '0.08' }],
};

const r = await adviesCheck({ db, llm, push, nu, ...bezitOpties });

// bezit
const b = db.data.mijnBezit;
assert.equal(b.bitvavo.eur, 312.5);
const eth = b.posities.find(p => p.sym === 'ETH');
assert.equal(eth.waarde, 240); assert.equal(eth.gemPrijs, 2500); assert.ok(Math.abs(eth.winst - 0.2) < 1e-9);
assert.equal(b.posities.find(p => p.sym === 'SPY').waarde, 1200, 'handmatig (broker) telt mee');
assert.equal(b.posities.find(p => p.sym === 'PEPE').waarde, 10, 'munt die niet in onze lijst staat krijgt de Bitvavo-prijs');
assert.equal(b.totaal, 240 + 1200 + 10 + 312.5);

// het advies
assert.equal(r.beantwoord.length, 1);
const a = db.data.adviezen.find(x => x.id === 1);
assert.equal(a.status, 'klaar');
assert.equal(a.antwoord.acties[0].actie, 'BIJKOPEN');
assert.equal(a.antwoord.acties[0].asset, 'ETH');
assert.equal(a.antwoord.acties[0].waar, 'Bitvavo', 'crypto gaat altijd via Bitvavo');
assert.equal(a.antwoord.acties[1].actie, 'WACHTEN', 'onbekende actie wordt WACHTEN');
assert.equal(a.antwoord.zekerheid, 95, 'zekerheid begrensd');
assert.equal(a.antwoord.kop, 'Bijkopen €150 ETH');
assert.equal(prompts[0].o.model, 'claude-sonnet-5-5'); assert.equal(prompts[0].o.effort, 'medium');
const p = prompts[0].p;
for (const stuk of ['€2.000', 'ETH (Ethereum) bij Bitvavo', 'gemiddeld gekocht voor €2.500', 'SPY (S&P 500 ETF) bij broker', '60% goed van 10', 'te koop op Bitvavo', 'via een broker']) assert.ok(p.includes(stuk), `prompt bevat ${stuk}`);
assert.ok(meldingen.some(m => m.titel === 'Je advies: Bijkopen €150 ETH' && m.url === './#advies'));
assert.ok(db.data.state.kosten.eur > 0.93, 'kosten in de kostenmeter');

// seintjes: ETH zakte 12% (je hebt €240) en het parlement kocht BTC met 9 stemmen → 2 seintje-vragen
const seintjes = db.data.adviezen.filter(x => x.soort === 'seintje');
assert.equal(seintjes.length, 2);
assert.ok(seintjes.some(x => x.vraag.includes('ETH is in 24 uur -12,0% gezakt')));
assert.ok(seintjes.some(x => x.vraag.includes('kocht net BTC met 9 van de 10')));
// zelfde situatie 5 minuten later: geen dubbele seintjes; de seintjes worden nu beantwoord
await adviesCheck({ db, llm, push, nu: new Date(nu.getTime() + 300e3), ...bezitOpties });
assert.equal(db.data.adviezen.filter(x => x.soort === 'seintje').length, 2, 'geen dubbele seintjes');
assert.ok(db.data.adviezen.filter(x => x.soort === 'seintje').every(x => x.status === 'klaar'));
assert.ok(meldingen.some(m => m.titel.startsWith('Seintje:')));

// stop-loss uit het advies geraakt → gratis melding (geen AI)
const voor = prompts.length;
bezitOpties.prijzenBitvavo = async () => ({ ETH: { prijs: 2650, chg24h: -0.02 } });
await adviesCheck({ db, llm, push, nu: new Date(nu.getTime() + 600e3), ...bezitOpties });
assert.ok(meldingen.some(m => m.titel === 'Stop-loss geraakt: ETH'));
assert.equal(prompts.length, voor, 'stop-loss-melding kost geen AI');
const n = meldingen.length;
await adviesCheck({ db, llm, push, nu: new Date(nu.getTime() + 900e3), ...bezitOpties });
assert.equal(meldingen.length, n, 'stop-loss maar één keer melden');

// Bitvavo even stuk: laatst bekende stand blijft staan
bezitOpties.saldo = async () => { throw new Error('Bitvavo 403'); };
await adviesCheck({ db, llm, push, nu: new Date(nu.getTime() + 1200e3), ...bezitOpties });
assert.equal(db.data.mijnBezit.bitvavo.ok, false);
assert.ok(db.data.mijnBezit.posities.some(x => x.sym === 'ETH'), 'oude stand blijft zichtbaar');

// seintjes uit: geen nieuwe seintjes
db.data.profiel.seintjes = false;
db.data.trades.push({ id: 8, t: new Date(nu.getTime() + 1300e3).toISOString(), actie: 'KOOP', asset: 'SPY', votes_for: 10 });
await adviesCheck({ db, llm, push, nu: new Date(nu.getTime() + 1500e3), ...bezitOpties });
assert.equal(db.data.adviezen.filter(x => x.soort === 'seintje').length, 2);

// budget op: tot €18 mogen jouw vragen nog (de reserve), bij €20 wordt de vraag netjes geweigerd
db.data.state.kosten.eur = 20;
db.data.adviezen.push({ id: 99, t: nu.toISOString(), vraag: 'nog een vraag', soort: 'vraag', status: 'wacht' });
await adviesCheck({ db, llm, push, nu: new Date(nu.getTime() + 1800e3), ...bezitOpties });
assert.equal(db.data.adviezen.find(x => x.id === 99).status, 'geweigerd');

// controle: stop-loss boven de koers bij kopen wordt weggehaald
const c = controleerAdvies({ acties: [{ actie: 'KOPEN', asset: 'BTC', stopLoss: 90000, doel: 70000 }] }, { markt: { BTC: { price: 80000, kind: 'crypto' } } });
assert.equal(c.acties[0].stopLoss, null); assert.equal(c.acties[0].doel, null);
assert.ok(adviesPrompt('x', 'ctx').includes('Raad nooit lenen, hefboom of short gaan aan'));

if (process.env.TOON) console.log(prompts[0].p);
console.log('✓ Mijn advies: bezit, advies, seintjes, stop-loss-melding, handtekening');
