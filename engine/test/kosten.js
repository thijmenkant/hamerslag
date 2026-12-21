// Test: de kostenmeter per onderdeel, de nieuwe maand, de harde stop (€20) en de reserve voor jouw advies (€2).
//   node test/kosten.js
import assert from 'node:assert/strict';
import { geheugenDb } from '../db.js';
import { CONFIG } from '../config.js';
import { kostenVan, boek, grenzen, meter, boekVers, ONDERDELEN } from '../kosten.js';

assert.equal(CONFIG.budgetEur, 20, 'standaardbudget €20');
assert.equal(CONFIG.adviesReserve, 2);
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

// grenzen: spaarstand vanaf 70% van €18, zittingen dicht op €18, alles dicht op €20
assert.deepEqual(grenzen({ eur: 12 }), { zittingenDicht: false, allesDicht: false, spaarstand: false });
assert.deepEqual(grenzen({ eur: 13 }), { zittingenDicht: false, allesDicht: false, spaarstand: true });
assert.deepEqual(grenzen({ eur: 18 }), { zittingenDicht: true, allesDicht: false, spaarstand: true });
assert.deepEqual(grenzen({ eur: 20 }), { zittingenDicht: true, allesDicht: true, spaarstand: true });

// meter: verschil per onderdeel sinds de start; wat geen label heeft telt als overig
const llm = { verbruik: { usd: 1, per: { debat: 1 } } };
const sinds = meter(llm);
llm.verbruik.usd += 0.3; llm.verbruik.per.debat += 0.1; llm.verbruik.per.stemmen = 0.15;
const d = sinds();
assert.ok(Math.abs(d.debat - 0.1) < 1e-12 && Math.abs(d.stemmen - 0.15) < 1e-12 && Math.abs(d.overig - 0.05) < 1e-12);
assert.deepEqual(meter({ verbruik: { usd: 0 } })(), {}, 'nep-llm zonder verbruik: niets');

// boekVers (advies, voorspeller): vers geladen staat, en bij €20 gaat alles dicht
const db = geheugenDb();
db.data.state = { cash: 1, kosten: { maand: '2026-12', usd: 21, eur: 19.53, usdEur: 0.93, onderdelen: { stemmen: 21 } } };
await boekVers(db, { advies: 0.6 }, nu);
assert.equal(db.data.state.kosten.eur, 20.09);
assert.equal(db.data.state.kosten.onderdelen.advies, 0.6);
assert.equal(db.data.state.kosten.gestopt, true);
assert.equal(await boekVers(db, { advies: 0 }, nu), null, 'niets te boeken: niets opslaan');

console.log('✓ Kostenmeter: per onderdeel, nieuwe maand, spaarstand, stop zittingen op €18, alles op €20');
