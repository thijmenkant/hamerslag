// Test: de kostenmeter per onderdeel, de nieuwe maand, de harde stop (€5) en de reserve voor jouw advies (€1).
//   node test/kosten.js
import assert from 'node:assert/strict';
import { geheugenDb } from '../db.js';
import { CONFIG } from '../config.js';
import { kostenVan, boek, grenzen, meter, boekVers, ONDERDELEN } from '../kosten.js';

assert.equal(CONFIG.budgetEur, 5, 'vast budget €5');
assert.equal(CONFIG.adviesReserve, 1);
assert.equal(CONFIG.voorspellerPauze, true, 'voorspeller staat standaard op pauze');

const nu = new Date('2026-12-22T10:00:00Z');

// boeken per onderdeel, onbekend = overig, euro's uitgerekend
const st = { kosten: { maand: '2026-12', usd: 1, eur: 0.93, usdEur: 0.93 } };
boek(st, { debat: 0.5, stemmen: 1.5, raar: 0.1 }, nu);
assert.equal(st.kosten.usd, 3.1);
assert.deepEqual(st.kosten.onderdelen, { debat: 0.5, stemmen: 1.5, overig: 0.1 });
assert.equal(st.kosten.eur, 2.88);
assert.ok(ONDERDELEN.includes('verkenner'));

// nieuwe maand: opnieuw beginnen, koers blijft
const jan = new Date('2027-01-01T00:10:00Z');
kostenVan(st, jan);
assert.deepEqual([st.kosten.maand, st.kosten.usd, st.kosten.eur, st.kosten.usdEur], ['2027-01', 0, 0, 0.93]);
assert.deepEqual(st.kosten.onderdelen, {});

// grenzen: spaarstand vanaf 70% van €4, debatten dicht op €4, alles dicht op €5
assert.deepEqual(grenzen({ eur: 2.7 }), { zittingenDicht: false, allesDicht: false, spaarstand: false });
assert.deepEqual(grenzen({ eur: 2.9 }), { zittingenDicht: false, allesDicht: false, spaarstand: true });
assert.deepEqual(grenzen({ eur: 4 }), { zittingenDicht: true, allesDicht: false, spaarstand: true });
assert.deepEqual(grenzen({ eur: 5 }), { zittingenDicht: true, allesDicht: true, spaarstand: true });

// meter: verschil per onderdeel sinds de start; wat geen label heeft telt als overig
const llm = { verbruik: { usd: 1, per: { debat: 1 } } };
const sinds = meter(llm);
llm.verbruik.usd += 0.3; llm.verbruik.per.debat += 0.1; llm.verbruik.per.stemmen = 0.15;
const d = sinds();
assert.ok(Math.abs(d.debat - 0.1) < 1e-12 && Math.abs(d.stemmen - 0.15) < 1e-12 && Math.abs(d.overig - 0.05) < 1e-12);
assert.deepEqual(meter({ verbruik: { usd: 0 } })(), {}, 'nep-llm zonder verbruik: niets');

// boekVers (advies, voorspeller): vers geladen staat, en bij €5 gaat alles dicht
const db = geheugenDb();
const nov = new Date('2026-11-22T10:00:00Z');
db.data.state = { cash: 1, kosten: { maand: '2026-11', usd: 5, eur: 4.65, usdEur: 0.93, onderdelen: { stemmen: 5 } } };
await boekVers(db, { advies: 0.6 }, nov);
assert.equal(db.data.state.kosten.eur, 5.21);
assert.equal(db.data.state.kosten.onderdelen.advies, 0.6);
assert.equal(db.data.state.kosten.gestopt, true);
assert.equal(await boekVers(db, { advies: 0 }, nov), null, 'niets te boeken: niets opslaan');

// december 2026: nog €5 extra bovenop wat er al uitgegeven was; de spaarstand blijft aan, een eerdere stop gaat eraf
const dec = { kosten: { maand: '2026-12', usd: 28, eur: 26.04, usdEur: 0.93, gestopt: true, zittingenGestopt: true } };
const kd = kostenVan(dec, nu);
assert.equal(kd.extraVanaf, 26.04); assert.equal(kd.budget, 31.04);
assert.equal(kd.gestopt, undefined); assert.equal(kd.zittingenGestopt, undefined);
assert.equal(kd.spaarstand, true);
boek(dec, { debat: 2 }, nu);   // +€1,86
assert.equal(dec.kosten.budget, 31.04, 'het startpunt schuift niet mee');
assert.deepEqual(grenzen(dec.kosten), { zittingenDicht: false, allesDicht: false, spaarstand: true });
boek(dec, { debat: 3.5 }, nu);  // samen €31,16
assert.deepEqual(grenzen(dec.kosten), { zittingenDicht: true, allesDicht: true, spaarstand: true });
const laag = kostenVan({ kosten: { maand: '2026-12', usd: 1, eur: 0.93, usdEur: 0.93 } }, nu);
assert.equal(laag.budget, 10, 'nog onder €5: gewoon €5 + €5');
assert.equal(kostenVan({}, jan).budget, 5, 'januari: weer gewoon €5');

console.log('✓ Kostenmeter: per onderdeel, nieuwe maand, spaarstand, stop debatten op €4, alles op €5');
