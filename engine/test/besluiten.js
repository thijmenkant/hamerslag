// Test: het waarom (hoofdstuk 6) en het leren (hoofdstuk 7).
// Rekensom, een besluit uit een zitting, nakijken na 7 en 30 dagen, en de grenzen van het leren:
// pas na 30 gevallen, hooguit 10% per week, lessen vervallen na 3 maanden, gewichten 1 = gewoon tellen.
//   node test/besluiten.js
import assert from 'node:assert/strict';
import { geheugenDb } from '../db.js';
import { rekensom, besluitVanZitting, besluitVanOpdracht, wasGoed, nakijkenBesluiten, bewaarBesluit, verkopenUitOpdrachten } from '../besluiten.js';
import { leerStap, bijgesteldeKans, gewogenVoor, lessenContext, weekZinZonderAI, weekZin, weekCode, LEREN } from '../leren.js';

const nu = new Date('2026-12-22T10:00:00Z');
const dag = d => new Date(nu.getTime() + d * 864e5);

// ---------- rekensom in euro's ----------
{
  const s = rekensom({ bedrag: 450, stop: 0.10, doel: 0.20, kans: 0.55 });
  assert.deepEqual(s, { bedrag: 450, kans: 0.55, goed: 87.75, mis: -47.25, kosten: 2.25, verwacht: 27 });
  assert.equal(rekensom({ bedrag: 0, stop: 0.1, doel: 0.2, kans: 0.5 }), null);
}

// ---------- een zitting als besluit ----------
const traders = [{ id: 'a', name: 'Anna', goed: 9, fout: 1 }, { id: 'b', name: 'Bram', goed: 2, fout: 8 }, { id: 'c', name: 'Cas', goed: 5, fout: 5 }];
const stemmen = [{ id: 'a', stem: 'VOOR', reden: 'Trend omhoog [B2]' }, { id: 'b', stem: 'VOOR', reden: 'Lang verhaal waarom dit goed is' }, { id: 'c', stem: 'TEGEN', reden: 'Te duur' }];
{
  const x = { asset: 'SOL', actie: 'KOOP', bron: 'trend', waarom: 'stijgende trend', kans: 0.55, stop: 0.10, doel: 0.20, prijs: 100, ev: 0.04 };
  const b = besluitVanZitting({ roundId: 7, nu, voorstel: { asset: 'SOL', actie: 'KOOP', bedrag: 120 }, kans: x, uitkomst: 'aangenomen', stemmen, stemmers: 3, nodig: 2, voor: 2, traders,
    echt: { opdracht: { id: 3, bedrag: 450, prijs: 100, stop: 90 }, wat: 'koop €450 SOL', tekst: '…' }, signalen: [{ id: 'trend', tekst: 'trend omhoog' }], prijs: 100 });
  assert.equal(b.uitkomst, 'aangenomen'); assert.equal(b.echt, true); assert.equal(b.opdracht_id, 3);
  assert.equal(b.som.bedrag, 450, 'de rekensom gaat over je echte bedrag');
  assert.equal(b.stemmen.beste.voor.naam, 'Anna', 'het beste argument: van de helper die het vaakst gelijk had');
  assert.equal(b.stemmen.beste.voor.tekst, 'Trend omhoog', 'zonder bronnummers');
  assert.equal(b.stemmen.beste.tegen.naam, 'Cas');
  assert.ok(b.redenen.length <= 3 && /55 van de 100/.test(b.redenen[1]));
  assert.deepEqual(b.signalen, ['trend']);
  // gestopt na de eerste stemronde
  const g = besluitVanZitting({ roundId: 8, nu, voorstel: { asset: 'ETH', actie: 'KOOP', bedrag: 100 }, uitkomst: 'gestopt', stemmen, stemmers: 5, nodig: 6, voor: 0, gestopt: true, traders });
  assert.match(g.reden, /eerste stemronde/);
  // overgeslagen door de verkenner (geen debat): het beste idee, met de tekst van de verkenner
  const o = besluitVanZitting({ roundId: 9, nu, beste: { asset: 'BTC', actie: 'KOOP', ev: -0.01, prijs: 80000 }, uitkomst: 'overgeslagen', overgeslagenReden: 'De verkenner vond geen kans.' });
  assert.equal(o.asset, 'BTC'); assert.equal(o.reden, 'De verkenner vond geen kans.'); assert.equal(o.stemmen, null);
  // een spaarpot-voorstel (geen zitting)
  const sp = besluitVanOpdracht({ id: 4, kant: 'koop', asset: 'BTC', bron: 'Instapplan stap 1 van 4', soort: 'kern', prijs: 80000, reden: 'Stap 1' }, nu);
  assert.equal(sp.soort, 'spaarpot'); assert.equal(sp.uitkomst, 'voorgelegd'); assert.equal(sp.actie, 'KOOP');
  // ontbreekt de tabel? dan gaat alles gewoon door
  assert.equal(await bewaarBesluit({ insertBesluit: async () => { throw new Error('relation "besluiten" does not exist'); } }, b), null);
}

// ---------- was het goed? ----------
assert.equal(wasGoed({ actie: 'KOOP', uitkomst: 'aangenomen' }, 0.03), true);
assert.equal(wasGoed({ actie: 'KOOP', uitkomst: 'aangenomen' }, -0.02), false);
assert.equal(wasGoed({ actie: 'KOOP', uitkomst: 'afgewezen' }, 0.05), false, 'afgewezen en het steeg 5%: gemiste kans');
assert.equal(wasGoed({ actie: 'KOOP', uitkomst: 'overgeslagen' }, 0.01), true);
assert.equal(wasGoed({ actie: 'VERKOOP', uitkomst: 'aangenomen' }, -0.04), true);
assert.equal(wasGoed({ actie: 'KOOP', uitkomst: 'voorgelegd', soort: 'spaarpot' }, 0.1), null, 'spaarpot: geen oordeel');

// ---------- nakijken na 7 en 30 dagen, en de weg: eerst doel of eerst verkoopgrens ----------
{
  const db = geheugenDb();
  await db.insertBesluit({ t: nu.toISOString(), soort: 'zitting', asset: 'SOL', actie: 'KOOP', uitkomst: 'aangenomen', prijs: 100, stop: 0.10, doel: 0.20, kans: 0.55, bron: 'trend', opdracht_id: 3 });
  await db.insertBesluit({ t: nu.toISOString(), soort: 'zitting', asset: 'ETH', actie: 'KOOP', uitkomst: 'afgewezen', prijs: 3000 });
  await nakijkenBesluiten(db, { SOL: 95, ETH: 3000 }, dag(2));
  let [sol, eth] = db.data.besluiten;
  assert.equal(sol.na7, undefined, 'na 2 dagen nog geen oordeel');
  assert.equal(sol.volg.laagste, -0.05);
  await nakijkenBesluiten(db, { SOL: 121, ETH: 3200 }, dag(7));
  assert.equal(sol.volg.uitkomst, 'doel', 'eerst het doel geraakt');
  assert.equal(sol.na7, 0.21); assert.equal(sol.goed7, true); assert.equal(sol.goed, true);
  assert.equal(eth.goed7, false, 'afgewezen, en het steeg 6,7%');
  await nakijkenBesluiten(db, { SOL: 85, ETH: 3000 }, dag(30), { verkopen: verkopenUitOpdrachten([{ id: 3, kant: 'koop', resultaat: { eur: 450, stopOrder: { status: 'uitgevoerd', eur: 520, t: dag(20).toISOString() } } }]) });
  assert.equal(sol.volg.uitkomst, 'doel', 'blijft doel: dat kwam eerst');
  assert.equal(sol.na30, -0.15); assert.equal(sol.goed30, false); assert.equal(sol.goed, false, 'na 30 dagen telt het oordeel van 30 dagen');
  assert.equal(sol.bij_verkoop.winst, 70); assert.match(sol.bij_verkoop.tekst, /\+€70/);
  assert.equal(sol.klaar, true); assert.equal(eth.klaar, true);
  assert.equal((await db.besluitenTeVolgen(dag(-40).toISOString())).length, 0, 'klaar = niet meer nakijken');
}

// ---------- leren: grenzen ----------
const maakBesluiten = (n, { kans = 0.6, doelDeel = 0.5, bron = 'trend', t = nu } = {}) => Array.from({ length: n }, (_, i) => ({ t: t.toISOString(), actie: 'KOOP', bron, kans, uitkomst: 'aangenomen', goed: i < n * doelDeel, na7: i < n * doelDeel ? 0.05 : -0.05, volg: { uitkomst: i < n * doelDeel ? 'doel' : 'stop' } }));
{
  // minder dan 30: niets aanpassen
  const t29 = [{ id: 'a', name: 'Anna', goed: 25, fout: 4 }];
  const r = leerStap({ besluiten: maakBesluiten(29), traders: t29, nu });
  assert.deepEqual(r.wijzigingen, []); assert.equal(r.leren.kansFactor, 1); assert.deepEqual(r.leren.gewichten, {}); assert.deepEqual(r.leren.lessen, []);
  assert.match(weekZinZonderAI(r.wijzigingen, r.leren), /29 van de 30/);
  // 30+: bijstellen, maar hooguit 10% per week
  const t = [{ id: 'a', name: 'Anna', goed: 27, fout: 3 }, { id: 'b', name: 'Bram', goed: 6, fout: 24 }];
  const w1 = leerStap({ besluiten: maakBesluiten(40, { kans: 0.6, doelDeel: 0.3 }), traders: t, nu });
  assert.equal(w1.leren.gewichten.a, 1.1, 'Anna: hooguit +10%');
  assert.equal(w1.leren.gewichten.b, 0.9, 'Bram: hooguit −10%');
  assert.equal(w1.leren.kansFactor, 0.9, 'zei 60%, werd 30%: hooguit −10% per week');
  assert.ok(w1.leren.lessen.some(l => l.sleutel === 'KOOP|trend' && l.richting === -1), 'les: kopen na een trend ging vaak mis');
  // dezelfde week nog eens: niets
  assert.deepEqual(leerStap({ leren: w1.leren, besluiten: maakBesluiten(40), traders: t, nu }).wijzigingen, []);
  // een week later: weer hooguit 10%, nooit voorbij de grenzen
  const w2 = leerStap({ leren: w1.leren, besluiten: maakBesluiten(40, { kans: 0.6, doelDeel: 0.3 }), traders: t, nu: dag(7) });
  assert.equal(w2.leren.gewichten.a, 1.21); assert.equal(w2.leren.kansFactor, 0.81);
  let l = w2.leren; for (let w = 2; w < 20; w++) l = leerStap({ leren: l, besluiten: maakBesluiten(40, { kans: 0.6, doelDeel: 0.3 }), traders: t, nu: dag(7 * w) }).leren;
  assert.equal(l.gewichten.a, 1.5, 'stemgewicht nooit boven 1,5'); assert.equal(l.gewichten.b, 0.5, 'nooit onder 0,5'); assert.equal(l.kansFactor, 0.6);
  // lessen vervallen na 3 maanden als ze niet opnieuw kloppen
  const oud = leerStap({ leren: w1.leren, besluiten: [], traders: [], nu: dag(95) });
  assert.equal(oud.leren.lessen.length, 0); assert.ok(oud.wijzigingen.some(w => w.soort === 'vervallen'));
  // nooit vaste regels: alleen gewichten, kansFactor en lessen
  for (const k of Object.keys(w2.leren)) assert.ok(['gewichten', 'kansFactor', 'lessen', 'kansMeting', 'week', 't', 'nagekeken'].includes(k), `onverwacht: ${k}`);
  // de kans van de verkenner bijstellen
  const bk = bijgesteldeKans({ actie: 'KOOP', bron: 'trend', kans: 0.6 }, w1.leren);
  assert.equal(bk.kans, 0.51, '0,6 × 0,9 − 3 punt (les)'); assert.match(bk.uitleg, /iets lager/);
  assert.equal(bijgesteldeKans({ actie: 'KOOP', bron: 'trend', kans: 0.6 }, { kansFactor: 1, lessen: [] }), null);
  assert.match(lessenContext(w1.leren), /WAT HAMERSLAG LEERDE/);
  assert.equal(lessenContext({}), '');
}
// gewogen stemmen: alle gewichten 1 = gewoon tellen
{
  const s = [{ id: 'a', stem: 'VOOR' }, { id: 'b', stem: 'VOOR' }, { id: 'c', stem: 'TEGEN' }, { id: 'd', stem: 'TEGEN' }];
  assert.equal(gewogenVoor(s, {}), 2);
  assert.equal(gewogenVoor(s, { a: 1, b: 1, c: 1, d: 1 }), 2);
  assert.equal(gewogenVoor(s, { a: 1.5, b: 1.5, c: 0.5, d: 0.5 }), 3);
}
// de weekzin: één Haiku-aanroep, onderdeel 'leren'; geen aanroep als er niets veranderde of het budget op is
{
  const calls = [];
  const llm = { vraagJson: async (p, o) => { calls.push(o); return { zin: 'Hamerslag leerde deze week dat Anna vaak gelijk heeft.' }; } };
  const w = [{ soort: 'gewicht', id: 'a', naam: 'Anna', van: 1, naar: 1.1, score: 0.9 }];
  const z = await weekZin({ llm, wijzigingen: w, leren: {} });
  assert.equal(z.tekst, 'dat Anna vaak gelijk heeft.'); assert.equal(calls.length, 1); assert.equal(calls[0].onderdeel, 'leren');
  await weekZin({ llm, wijzigingen: [], leren: {} }); await weekZin({ llm, wijzigingen: w, leren: {}, budgetOp: true });
  assert.equal(calls.length, 1);
}
assert.equal(weekCode(new Date('2026-12-22T10:00:00Z')), '2026-W52');
assert.equal(weekCode(new Date('2027-01-01T10:00:00Z')), '2026-W53');
console.log('✓ besluiten en leren: rekensom, het waarom, nakijken na 7/30 dagen, leren pas na 30, hooguit 10% per week, lessen vervallen');
