// Test: Uitvoeren. Een voorstel wordt pas een order na jouw akkoord, en alleen binnen alle grenzen.
//   node test/uitvoeren.js
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { geheugenDb } from '../db.js';
import { adviesCheck } from '../advies.js';
import { maakVoorstellen, voerUit } from '../uitvoeren.js';
import { plaatsOrder, handtekening } from '../bitvavo.js';

// --- POST /v2/order: body precies zo ondertekend als verstuurd, operatorId en clientOrderId mee ---
let verzoek;
const info = { status: 'trading', minEur: 5, minAantal: 0.0001, aantalDecimalen: 4, eurDecimalen: 2 };
const r0 = await plaatsOrder({ markt: 'ETH-EUR', kant: 'koop', eur: 150.129, info, clientOrderId: 'abc', operatorId: 1001, key: 'k', secret: 's', nu: 1700000000000,
  haal: async (url, o) => { verzoek = { url, ...o }; return { ok: true, json: async () => ({ orderId: 'x1', status: 'filled', filledAmount: '0.05', filledAmountQuote: '150.12', feePaid: '0.37', feeCurrency: 'EUR' }) }; } });
assert.equal(verzoek.url, 'https://api.bitvavo.com/v2/order');
assert.equal(verzoek.method, 'POST');
const body = JSON.parse(verzoek.body);
assert.deepEqual(body, { market: 'ETH-EUR', side: 'buy', orderType: 'market', clientOrderId: 'abc', operatorId: 1001, amountQuote: '150.12' }, 'naar beneden afgerond, nooit meer dan bedoeld');
assert.equal(verzoek.headers['Bitvavo-Access-Signature'], handtekening('s', '1700000000000', 'POST', '/v2/order', verzoek.body));
assert.equal(r0.aantal, 0.05); assert.equal(r0.eur, 150.12); assert.ok(Math.abs(r0.gemPrijs - 3002.4) < 1e-9);
await plaatsOrder({ markt: 'ETH-EUR', kant: 'verkoop', aantal: 0.123456, info, clientOrderId: 'b', operatorId: 1, key: 'k', secret: 's', haal: async (u, o) => { verzoek = o; return { ok: true, json: async () => ({}) }; } });
assert.equal(JSON.parse(verzoek.body).amount, '0.1234'); assert.equal(JSON.parse(verzoek.body).side, 'sell');

// --- opzet ---
const nu = new Date('2026-12-21T10:00:00Z'), na = min => new Date(nu.getTime() + min * 60e3);
function opzet({ uitvoeren = true } = {}) {
  const db = geheugenDb();
  db.data.market.push({ symbol: 'ETH', name: 'Ethereum', kind: 'crypto', price: 3000, chg24h: 0.01 }, { symbol: 'BTC', name: 'Bitcoin', kind: 'crypto', price: 80000, chg24h: 0.01 });
  db.data.state = { kosten: { usd: 0, eur: 0, usdEur: 0.93 } };
  db.data.profiel = { inzet: 2000, risico: 'gemiddeld', uitvoeren, maxPerOrder: 400, maxPerWeek: 600, kern: false };   // de kern heeft een eigen test (echtgeld.js)
  return db;
}
let koers = { ETH: { prijs: 3000 }, BTC: { prijs: 80000 } };
let saldoNu = [{ sym: 'EUR', aantal: 1000, vrij: 1000 }, { sym: 'ETH', aantal: 0.1, vrij: 0.1 }];
const geplaatst = [];
let plaatsFout = null;
const bezitOpties = { metBitvavo: true, prijzenBitvavo: async () => koers, saldo: async () => saldoNu, geschiedenis: async () => [] };
const uitvoerOpties = {
  saldo: async () => saldoNu, prijzen: async () => koers, marktInfo: async () => info,
  plaats: async o => { if (plaatsFout) throw plaatsFout; geplaatst.push(o); const eur = o.eur ?? o.aantal * koers.ETH.prijs; return { orderId: 'id' + geplaatst.length, status: 'filled', aantal: o.aantal ?? eur / 3000, eur, gemPrijs: 3000, kosten: eur * 0.0025 }; },
};
const meldingen = [];
const push = async m => { meldingen.push(m); return true; };
const llmMet = acties => ({ verbruik: { usd: 0 }, async vraagJson() { return { kort: 'Advies.', acties, zekerheid: 60, waarom: ['a'] }; } });
const check = (db, llm, t, extra = {}) => adviesCheck({ db, llm, push, nu: t, uitvoerOpties, ...bezitOpties, ...extra });
const vraag = (db, tekst = 'Wat zal ik kopen?') => db.data.adviezen.push({ id: db.data.adviezen.length + 1, t: nu.toISOString(), vraag: tekst, soort: 'vraag', status: 'wacht' });
const akkoord = (db, id, t) => Object.assign(db.data.opdrachten.find(o => o.id === id), { status: 'akkoord', akkoord_at: t.toISOString() });

// 1. advies 'koop €900 BTC' en 'bijkopen €900 ETH'. Totaal €1.300 (€1.000 euro + €300 ETH).
//    BTC: verlaagd tot max per order (€400). ETH: hoogstens 25% = €325, er zit al €300 in → nog €25.
{
  const db = opzet(); vraag(db);
  const r = await check(db, llmMet([{ actie: 'KOPEN', asset: 'BTC', bedrag: 900 }, { actie: 'BIJKOPEN', asset: 'ETH', bedrag: 900 }, { actie: 'KOPEN', asset: 'SPY', bedrag: 100, waar: 'broker' }]), nu);
  assert.equal(db.data.opdrachten.length, 2, 'alleen crypto op Bitvavo krijgt een knop');
  const [o, oe] = db.data.opdrachten;
  assert.equal(o.status, 'voorstel'); assert.equal(o.kant, 'koop'); assert.equal(o.markt, 'BTC-EUR'); assert.equal(o.soort, 'advies');
  assert.equal(o.bedrag, 400); assert.match(o.reden, /per order/);
  assert.equal(oe.bedrag, 25); assert.match(oe.reden, /25% in ETH \(€325\)/, 'Ethereum is geen spaarpot-munt: max 25%, en er zit al €300 in');
  assert.ok(r.voorstellen.length >= 1);
  oe.status = 'afgewezen';
  assert.ok(meldingen.at(-1).tekst.includes('Tik om uit te voeren'));
  assert.equal(geplaatst.length, 0, 'zonder akkoord gebeurt er niets');

  // nog steeds geen akkoord bij de volgende check: niets
  await check(db, llmMet([]), na(5)); assert.equal(geplaatst.length, 0);
  // akkoord → volgende check plaatst de order
  akkoord(db, o.id, na(6));
  const r2 = await check(db, llmMet([]), na(10));
  assert.equal(geplaatst.length, 1); assert.equal(geplaatst[0].eur, 400); assert.equal(geplaatst[0].kant, 'koop'); assert.equal(geplaatst[0].operatorId, 1001);
  assert.match(geplaatst[0].clientOrderId, /^[0-9a-f-]{36}$/);
  assert.equal(o.status, 'uitgevoerd'); assert.equal(o.resultaat.eur, 400);
  assert.ok(meldingen.some(m => m.titel === 'Gekocht: BTC'));
  assert.equal(r2.orders.length, 1);
  // nooit twee keer
  await check(db, llmMet([]), na(15)); assert.equal(geplaatst.length, 1);
}

// 2. geen voorstel als Uitvoeren uit staat
{
  const db = opzet({ uitvoeren: false }); vraag(db);
  await check(db, llmMet([{ actie: 'KOPEN', asset: 'BTC', bedrag: 100 }]), nu);
  assert.equal(db.data.opdrachten.length, 0);
}

// 3. koers steeg meer dan 3% na het voorstel → niet uitvoeren, wel melding
{
  geplaatst.length = 0;
  const db = opzet(); vraag(db);
  await check(db, llmMet([{ actie: 'KOPEN', asset: 'BTC', bedrag: 100 }]), nu);
  const o = db.data.opdrachten[0]; assert.equal(o.bedrag, 100);
  akkoord(db, o.id, na(2)); koers = { ...koers, BTC: { prijs: 83000 } };
  await check(db, llmMet([]), na(5));
  assert.equal(geplaatst.length, 0); assert.equal(o.status, 'geblokkeerd'); assert.match(o.reden, /steeg 3,8%/);
  assert.equal(o.stop ?? null, null, 'geen stop-loss in het advies = geen stop');
  assert.ok(meldingen.some(m => m.titel === 'Koers te ver bewogen: BTC'));
  koers = { ...koers, BTC: { prijs: 80000 } };
}

// 4. voorstel verloopt na 3 uur; te laat akkoord (check draaide niet) vervalt ook
{
  const db = opzet(); vraag(db);
  await check(db, llmMet([{ actie: 'KOPEN', asset: 'BTC', bedrag: 100 }]), nu);
  await check(db, llmMet([]), na(181));
  assert.equal(db.data.opdrachten[0].status, 'verlopen');
  vraag(db);
  await check(db, llmMet([{ actie: 'KOPEN', asset: 'BTC', bedrag: 100 }]), na(200));
  const o = db.data.opdrachten[1]; akkoord(db, o.id, na(201));
  await check(db, llmMet([]), na(201 + 185));   // een akkoord vervalt na 3 uur
  assert.equal(o.status, 'geblokkeerd'); assert.match(o.reden, /Te laat/);
}

// 5. noodstop: Uitvoeren uitzetten laat een akkoord vervallen
{
  geplaatst.length = 0;
  const db = opzet(); vraag(db);
  await check(db, llmMet([{ actie: 'KOPEN', asset: 'BTC', bedrag: 100 }]), nu);
  const o = db.data.opdrachten[0]; akkoord(db, o.id, na(1));
  db.data.profiel.uitvoeren = false;
  await check(db, llmMet([]), na(5));
  assert.equal(o.status, 'geblokkeerd'); assert.equal(geplaatst.length, 0);
}

// 6. weekgrens: €600 per week. Na €400 is er nog €200 ruimte.
{
  geplaatst.length = 0;
  const db = opzet(); saldoNu = [{ sym: 'EUR', aantal: 1000, vrij: 1000 }];
  db.data.opdrachten.push({ id: 1, t: na(-60 * 24).toISOString(), asset: 'SOL', kant: 'koop', status: 'uitgevoerd', bedrag: 400, resultaat: { eur: 400 } });
  vraag(db);
  await check(db, llmMet([{ actie: 'KOPEN', asset: 'BTC', bedrag: 350 }]), nu);
  const o = db.data.opdrachten[1]; assert.equal(o.bedrag, 200); assert.match(o.reden, /per week/);
}

// 7. verkopen: VERKOPEN = alles (in munten), DEELS VERKOPEN = bedrag in euro
{
  geplaatst.length = 0;
  saldoNu = [{ sym: 'EUR', aantal: 50, vrij: 50 }, { sym: 'ETH', aantal: 0.1, vrij: 0.1 }];
  const db = opzet(); vraag(db);
  await check(db, llmMet([{ actie: 'VERKOPEN', asset: 'ETH', bedrag: null }]), nu);
  const o = db.data.opdrachten[0]; assert.equal(o.kant, 'verkoop'); assert.equal(o.alles, true);
  akkoord(db, o.id, na(1)); await check(db, llmMet([]), na(5));
  assert.equal(geplaatst[0].aantal, 0.1); assert.equal(geplaatst[0].eur, undefined);
  assert.ok(meldingen.some(m => m.titel === 'Verkocht: ETH'));

  const db2 = opzet(); vraag(db2);
  await check(db2, llmMet([{ actie: 'DEELS VERKOPEN', asset: 'ETH', bedrag: 100 }]), nu);
  const o2 = db2.data.opdrachten[0]; assert.equal(o2.alles, false); assert.equal(o2.bedrag, 100);
  akkoord(db2, o2.id, na(1)); await check(db2, llmMet([]), na(5));
  assert.equal(geplaatst[1].eur, 100);
  // niets op Bitvavo → geen verkoopknop
  const db3 = opzet(); vraag(db3);
  await check(db3, llmMet([{ actie: 'VERKOPEN', asset: 'BTC' }]), nu);
  assert.equal(db3.data.opdrachten.length, 0);
}

// 8. Bitvavo weigert (bijv. te weinig saldo) → 'mislukt'; geen antwoord → 'onzeker' + melding om te controleren
{
  saldoNu = [{ sym: 'EUR', aantal: 1000, vrij: 1000 }];
  for (const [fout, status, titel] of [[Object.assign(new Error('Bitvavo 400 (code 216): Insufficient balance'), { status: 400 }), 'mislukt', 'Order mislukt: BTC'], [Object.assign(new Error('Bitvavo niet bereikbaar: timeout'), { geenAntwoord: true }), 'onzeker', 'Controleer Bitvavo: BTC']]) {
    const db = opzet(); vraag(db);
    await check(db, llmMet([{ actie: 'KOPEN', asset: 'BTC', bedrag: 100 }]), nu);
    const o = db.data.opdrachten[0]; akkoord(db, o.id, na(1));
    plaatsFout = fout; await check(db, llmMet([]), na(5)); plaatsFout = null;
    assert.equal(o.status, status); assert.ok(meldingen.some(m => m.titel === titel));
    await check(db, llmMet([]), na(10)); assert.equal(o.status, status, 'nooit automatisch opnieuw proberen');
  }
}

// 9. nieuw advies voor dezelfde munt vervangt het oude voorstel; te weinig geld → geen knop maar uitleg
{
  saldoNu = [{ sym: 'EUR', aantal: 3, vrij: 3 }];
  const db = opzet(); vraag(db);
  await check(db, llmMet([{ actie: 'KOPEN', asset: 'BTC', bedrag: 100 }]), nu);
  assert.equal(db.data.opdrachten[0].status, 'geblokkeerd'); assert.match(db.data.opdrachten[0].reden, /Geen order mogelijk/);
  saldoNu = [{ sym: 'EUR', aantal: 1000, vrij: 1000 }];
  vraag(db); await check(db, llmMet([{ actie: 'KOPEN', asset: 'BTC', bedrag: 100 }]), na(10));
  vraag(db); await check(db, llmMet([{ actie: 'KOPEN', asset: 'BTC', bedrag: 50 }]), na(20));
  assert.equal(db.data.opdrachten[1].status, 'vervangen'); assert.equal(db.data.opdrachten[2].status, 'voorstel');
}

// 10. de prompt kent de grenzen als Uitvoeren aan staat
{
  const db = opzet(); vraag(db); let prompt = '';
  await check(db, { verbruik: { usd: 0 }, async vraagJson(p) { prompt = p; return { kort: 'x', acties: [] }; } }, nu);
  assert.ok(prompt.includes('met één tik laten uitvoeren') && prompt.includes('€400 per order') && prompt.includes('€600 per week'));
  assert.ok(prompt.includes("'bedrag' is wat de belegger NU doet"));
}

// 11. stop-loss: advies met stop → na de aankoop een echte stop-order op Bitvavo; afgegaan → melding; verkopen annuleert de stop
{
  saldoNu = [{ sym: 'EUR', aantal: 1000, vrij: 1000 }];
  const stops = [], geannuleerd = [];
  const opties = { ...uitvoerOpties, stopOrder: async o => { stops.push(o); return { orderId: 'stop-1', aantal: o.aantal, stop: o.stop }; }, annuleer: async o => { geannuleerd.push(o); } };
  const run = (db, llm, t) => adviesCheck({ db, llm, push, nu: t, uitvoerOpties: opties, ...bezitOpties });
  const db = opzet(); vraag(db);
  await run(db, llmMet([{ actie: 'KOPEN', asset: 'BTC', bedrag: 100, stopLoss: 72000, doel: 95000 }]), nu);
  const o = db.data.opdrachten[0]; assert.equal(o.stop, 72000);
  akkoord(db, o.id, na(1));
  await run(db, llmMet([]), na(5));
  assert.equal(stops.length, 1); assert.equal(stops[0].stop, 72000); assert.equal(stops[0].markt, 'BTC-EUR');
  assert.equal(o.resultaat.stopOrder.status, 'open');
  assert.ok(meldingen.some(m => m.titel === 'Gekocht: BTC' && m.tekst.includes('Verkoopgrens staat op')));
  // stop gaat af (Bitvavo meldt 'filled') → melding
  opties.status = async () => ({ status: 'filled', aantal: 0.00125, eur: 89.5, gemPrijs: 71600 });
  await run(db, llmMet([]), na(60));
  assert.ok(meldingen.some(m => m.titel === 'Verkoopgrens geraakt: BTC verkocht'));
  assert.equal(o.resultaat.stopOrder.status, 'uitgevoerd');
  delete opties.status;
  // tweede aankoop met stop, daarna alles verkopen: eerst de stop annuleren
  const db2 = opzet(); vraag(db2);
  await run(db2, llmMet([{ actie: 'KOPEN', asset: 'BTC', bedrag: 100, stopLoss: 72000 }]), nu);
  akkoord(db2, 1, na(1)); await run(db2, llmMet([]), na(5));
  opties.status = async () => ({ status: 'new' });
  saldoNu = [{ sym: 'EUR', aantal: 900, vrij: 900 }, { sym: 'BTC', aantal: 0.00125, vrij: 0.00125 }];
  vraag(db2); await run(db2, llmMet([{ actie: 'VERKOPEN', asset: 'BTC' }]), na(60 * 50));
  const v = db2.data.opdrachten.at(-1); assert.equal(v.kant, 'verkoop');
  akkoord(db2, v.id, na(60 * 50 + 1)); await run(db2, llmMet([]), na(60 * 50 + 5));
  assert.equal(geannuleerd.length, 1, 'stop eerst geannuleerd'); assert.equal(geannuleerd[0].orderId, 'stop-1');
  assert.equal(v.status, 'uitgevoerd');
  assert.equal(db2.data.opdrachten[0].resultaat.stopOrder.status, 'geannuleerd');
}

// ---------- jouw eigen voorstel (knop bij Mijn geld): zonder AI getoetst, daarna pas na jouw tik ----------
{
  koers = { ETH: { prijs: 3000 }, BTC: { prijs: 80000 } };
  saldoNu = [{ sym: 'EUR', aantal: 1000, vrij: 1000 }, { sym: 'ETH', aantal: 0.1, vrij: 0.1 }];   // €1.300
  const db = opzet(); geplaatst.length = 0; meldingen.length = 0;
  const geenAi = { verbruik: { usd: 0 }, async vraagJson() { throw new Error('geen AI nodig'); } };
  for (const vraag of ['Eigen voorstel: koop €300 BTC', 'Eigen voorstel: koop €300 ETH', 'Eigen voorstel: koop €100 SOL', 'Eigen voorstel: verkoop alles ETH'])
    db.data.adviezen.push({ id: db.data.adviezen.length + 1, t: nu.toISOString(), vraag, soort: 'vraag', status: 'wacht' });
  await check(db, geenAi, nu);
  const [btc, eth] = db.data.opdrachten;
  assert.equal(db.data.opdrachten.length, 2, 'BTC kopen en ETH verkopen; de andere twee gaan niet door');
  assert.deepEqual([btc.asset, btc.kant, btc.bedrag, btc.status, btc.bron, btc.stop], ['BTC', 'koop', 300, 'voorstel', 'Jouw voorstel', null], 'spaarpot-munt: geen verkoopgrens');
  assert.deepEqual([eth.asset, eth.kant, eth.alles, eth.status], ['ETH', 'verkoop', true, 'voorstel']);
  const a = db.data.adviezen;
  assert.ok(a.every(x => x.status === 'klaar'));
  assert.match(a[0].antwoord.kop, /Klaar: koop €300 Bitcoin/);
  assert.match(a[1].antwoord.kop, /Gaat niet door/); assert.match(a[1].antwoord.kort, /25% in ETH/);
  assert.match(a[2].antwoord.kort, /niet op Bitvavo/);
  assert.ok(meldingen.some(m => m.titel === 'Je voorstel: koop €300 Bitcoin'));
  assert.equal(geplaatst.length, 0, 'zonder jouw tik geen order');
  // jij tikt op Uitvoeren → bij de volgende check de order
  akkoord(db, btc.id, na(2));
  await check(db, geenAi, na(5));
  assert.deepEqual(geplaatst.map(o => [o.markt, o.eur]), [['BTC-EUR', 300]]);
}

assert.ok(crypto.randomUUID);
console.log('✓ Uitvoeren: voorstel → akkoord → order, grenzen, koerscheck, verlopen, noodstop, fouten');
