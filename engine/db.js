import { vapidSleutels } from './webpush.js';
// Opslag in Supabase via de REST-API (geen extra pakketten nodig).
// Voor testen is er een geheugen-versie met precies dezelfde functies.

import { env } from './config.js';

export function maakDb() {
  const url = env('SUPABASE_URL'), key = env('SUPABASE_SERVICE_KEY');
  if (env('DRY_RUN') === '1' || !url || !key) return geheugenDb();
  return supabaseDb(url.replace(/\/$/, ''), key);
}

function supabaseDb(base, key) {
  const headers = { apikey: key, ...(String(key).startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }), 'content-type': 'application/json' };
  async function req(method, path, body, prefer) {
    const r = await fetch(`${base}/rest/v1/${path}`, {
      method, headers: { ...headers, ...(prefer ? { Prefer: prefer } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000),
    });
    const t = await r.text();
    if (!r.ok) throw new Error(`Supabase ${method} ${path.split('?')[0]}: ${r.status} ${t.slice(0, 200)}`);
    return t ? JSON.parse(t) : null;
  }
  // Supabase (PostgREST) eist dat alle rijen in één aanvraag precies dezelfde velden hebben.
  // Daarom groeperen we rijen met dezelfde velden en sturen we elke groep apart (volgorde blijft gelijk).
  const groepen = rows => { const g = []; for (const r of rows) { const k = Object.keys(r).sort().join(','); const laatste = g.at(-1); laatste && laatste.k === k ? laatste.rows.push(r) : g.push({ k, rows: [r] }); } return g; };
  const insert = async (tabel, rows) => { const uit = []; for (const g of groepen(rows)) uit.push(...(await req('POST', tabel, g.rows, 'return=representation'))); return uit; };
  // Upsert: dezelfde sleutel twee keer in één batch weigert Postgres ("cannot affect row a second time").
  // Daarom eerst ontdubbelen (de laatste wint); een lege sleutel wordt null (null botst nooit).
  const ontdubbel = (rows, op) => {
    const gezien = new Map(), zonder = [];
    for (const r0 of rows) {
      const r = r0[op] === '' ? { ...r0, [op]: null } : r0;
      if (r[op] == null) zonder.push(r); else gezien.set(String(r[op]), r);
    }
    return [...gezien.values(), ...zonder];
  };
  const upsert = async (tabel, rows, op) => { const uit = []; for (const g of groepen(ontdubbel(rows, op))) uit.push(...(await req('POST', `${tabel}?on_conflict=${op}`, g.rows, 'resolution=merge-duplicates,return=representation'))); return uit; };
  return {
    soort: 'supabase',
    // De hele toestand staat in één jsonb-kolom 'data': zo past elk nieuw veld (kosten, pot, dividend, ...) er altijd in.
    loadState: async () => { const r = (await req('GET', 'state?id=eq.1&select=*'))[0]; if (!r) return null; return r.data ? { ...r.data, id: 1 } : r; },
    saveState: s => { const { id, updated_at, data, ...rest } = s; const v = vapidSleutels(); if (v) rest.vapidPublic = v.publiek; return upsert('state', [{ id: 1, data: rest, updated_at: new Date().toISOString() }], 'id'); },
    loadTraders: () => req('GET', 'traders?select=*&order=joined_at.asc'),
    // Postgres controleert verplichte velden (naam, rol, ...) vóórdat hij ziet dat de trader al bestaat.
    // Een update met alleen de tellers zou dus mislukken: eerst samenvoegen met de bestaande rij.
    upsertTraders: async rows => {
      if (!rows.length) return [];
      const ids = [...new Set(rows.map(r => r.id))].map(i => `"${String(i).replace(/"/g, '')}"`).join(',');
      const bestaand = new Map((await req('GET', `traders?select=*&id=in.(${encodeURIComponent(ids)})`)).map(r => [r.id, r]));
      return upsert('traders', rows.map(r => ({ ...(bestaand.get(r.id) || {}), ...r })), 'id');
    },
    loadMarket: () => req('GET', 'market?select=*'),
    upsertMarket: rows => upsert('market', rows, 'symbol'),
    recentRounds: n => req('GET', `rounds?select=no,started_at,proposal,outcome,votes_for&status=eq.klaar&order=id.desc&limit=${n}`),
    lastRoundNo: async () => (await req('GET', 'rounds?select=no&order=id.desc&limit=1'))[0]?.no || 0,
    createRound: async row => (await insert('rounds', [row]))[0],
    updateRound: (id, patch) => req('PATCH', `rounds?id=eq.${id}`, patch, 'return=minimal'),
    insertSources: rows => rows.length ? insert('sources', rows) : [],
    insertMessages: rows => rows.length ? insert('messages', rows) : [],
    rondesMetVoorstel: () => req('GET', 'rounds?select=*&status=eq.klaar&proposal=not.is.null&order=id.asc'),
    berichtenVan: (roundId, fase) => req('GET', `messages?select=*&round_id=eq.${roundId}${fase ? `&phase=eq.${fase}` : ''}&order=seq.asc`),
    insertTrade: row => insert('trades', [row]),
    insertSnapshot: row => upsert('snapshots', [row], 't'),   // zelfde tijdstip (uurcheck + zitting) = laatste wint
    insertHeadlines: rows => rows.length ? upsert('headlines', rows, 'url') : [],
    bekendeUrls: async urls => { if (!urls.length) return new Set(); const lijst = urls.map(u => `"${u.replace(/"/g, '')}"`).join(','); return new Set((await req('GET', `headlines?select=url&url=in.(${encodeURIComponent(lijst)})`)).map(r => r.url)); },
    laatsteRondes: () => req('GET', 'rounds?select=id,started_at,spoed,status,aanleiding&order=id.desc&limit=30'),
    insertVoorzitting: row => insert('voorzittingen', [row]),
    pushAbonnementen: () => req('GET', 'push_abonnementen?select=endpoint,p256dh,auth'),
    verwijderAbonnement: endpoint => req('DELETE', `push_abonnementen?endpoint=eq.${encodeURIComponent(endpoint)}`, undefined, 'return=minimal'),
    recenteKoppen: sinds => req('GET', `headlines?select=title,publisher,published_at&published_at=gte.${encodeURIComponent(sinds)}&order=importance.desc,published_at.desc&limit=60`),
    heeftDagvoorspelling: async datum => (await req('GET', `dagvoorspelling?select=datum&datum=eq.${datum}`)).length > 0,
    insertDagvoorspelling: row => insert('dagvoorspelling', [row]),
    insertVoorspellingen: rows => insert('voorspellingen', rows),
    openVoorspellingen: () => req('GET', 'voorspellingen?select=*&uitkomst=is.null'),
    alleNagekeken: () => req('GET', 'voorspellingen?select=uitkomst,basiskans&uitkomst=not.is.null&order=id.desc&limit=500'),
    laatsteDagvoorspelling: () => req('GET', 'dagvoorspelling?select=datum,wedden&order=datum.desc&limit=1').then(r => r?.[0] || null),
    nagekekenVoorspellingen: sinds => req('GET', `voorspellingen?select=asset,richting,kans,reden,uitkomst,verandering&uitkomst=not.is.null&beoordeeld_at=gte.${encodeURIComponent(sinds)}&order=beoordeeld_at.desc&limit=20`),
    updateVoorspelling: (id, patch) => req('PATCH', `voorspellingen?id=eq.${id}`, patch, 'return=minimal'),
    zetLive: data => upsert('live', [{ id: 1, data, updated_at: new Date().toISOString() }], 'id'),
    wachtendeVragen: () => req('GET', 'verzoeken?select=*&status=eq.wacht&order=id.asc&limit=5'),
    vragenGestartSinds: async t => (await req('GET', `verzoeken?select=id,uitkomst&status=in.(gestart,klaar)&behandeld_at=gte.${encodeURIComponent(t)}`)).filter(v => v.uitkomst !== 'GEEN VOORSTEL').length,   // mislukte of lege zittingen tellen niet mee
    updateVraag: (id, patch) => req('PATCH', `verzoeken?id=eq.${id}`, patch, 'return=minimal'),
    // Mijn advies (echt geld): vragen en antwoorden, je profiel en je echte bezit
    wachtendeAdviezen: () => req('GET', 'adviezen?select=*&status=eq.wacht&order=id.asc&limit=5'),
    updateAdvies: (id, patch) => req('PATCH', `adviezen?id=eq.${id}`, patch, 'return=minimal'),
    insertAdvies: row => insert('adviezen', [row]),
    recenteAdviezen: n => req('GET', `adviezen?select=id,t,vraag,soort,antwoord&status=eq.klaar&order=id.desc&limit=${n}`),
    adviezenSinds: async (t, soort) => (await req('GET', `adviezen?select=id&soort=eq.${soort}&status=in.(bezig,klaar)&t=gte.${encodeURIComponent(t)}`)).length,
    laadProfiel: async () => (await req('GET', 'mijn_profiel?id=eq.1&select=data'))[0]?.data || null,
    laadMijnBezit: async () => (await req('GET', 'mijn_bezit?id=eq.1&select=data'))[0]?.data || null,
    zetMijnBezit: data => upsert('mijn_bezit', [{ id: 1, data, updated_at: new Date().toISOString() }], 'id'),
    tradesSinds: t => req('GET', `trades?select=*&t=gt.${encodeURIComponent(t)}&order=t.asc`),
    laatsteSnapshot: async () => (await req('GET', 'snapshots?select=*&order=t.desc&limit=1'))[0] || null,
    // Uitvoeren: voorstellen en orders (alleen na jouw akkoord in de app)
    opdrachtenMetStatus: statussen => req('GET', `opdrachten?select=*&status=in.(${statussen.join(',')})&order=id.asc&limit=50`),
    opdrachtenSinds: t => req('GET', `opdrachten?select=*&t=gte.${encodeURIComponent(t)}&order=id.asc`),
    insertOpdracht: rows => insert('opdrachten', rows),
    updateOpdracht: (id, patch) => req('PATCH', `opdrachten?id=eq.${id}`, patch, 'return=minimal'),
    // De verkenner: elk bekeken idee (ook wat hij tegenhield), na 3 dagen nagekeken
    insertIdeeen: rows => insert('ideeen', rows),
    ideeenTeBeoordelen: tot => req('GET', `ideeen?select=*&goed=is.null&t=lte.${encodeURIComponent(tot)}&order=id.asc&limit=200`),
    updateIdee: (id, patch) => req('PATCH', `ideeen?id=eq.${id}`, patch, 'return=minimal'),
    // Elk besluit met het waarom, en later: was het goed? (fase 2)
    insertBesluit: async row => (await insert('besluiten', [row]))[0],
    updateBesluit: (id, patch) => req('PATCH', `besluiten?id=eq.${id}`, patch, 'return=minimal'),
    besluitenTeVolgen: sinds => req('GET', `besluiten?select=*&t=gte.${encodeURIComponent(sinds)}&klaar=is.false&order=id.asc&limit=500`),
    besluitenNagekeken: sinds => req('GET', `besluiten?select=*&t=gte.${encodeURIComponent(sinds)}&goed=not.is.null&order=id.asc&limit=1000`),
  };
}

export function geheugenDb() {
  const d = { state: null, traders: [], market: [], rounds: [], sources: [], messages: [], trades: [], snapshots: [], headlines: [], voorzittingen: [], verzoeken: [], live: null, liveLog: [], dagvoorspelling: [], voorspellingen: [], adviezen: [], profiel: null, mijnBezit: null, opdrachten: [], ideeen: [], besluiten: [] };
  let rid = 0;
  return {
    soort: 'geheugen', data: d,
    loadState: async () => d.state && structuredClone(d.state),
    saveState: async s => { d.state = structuredClone(s); },
    loadTraders: async () => structuredClone(d.traders),
    upsertTraders: async rows => { for (const r of rows) { const i = d.traders.findIndex(t => t.id === r.id); i >= 0 ? (d.traders[i] = { ...d.traders[i], ...r }) : d.traders.push({ joined_at: new Date().toISOString(), active: true, ...r }); } },
    loadMarket: async () => structuredClone(d.market),
    upsertMarket: async rows => { for (const r of rows) { const i = d.market.findIndex(m => m.symbol === r.symbol); i >= 0 ? (d.market[i] = r) : d.market.push(r); } },
    recentRounds: async n => d.rounds.filter(r => r.status === 'klaar').slice(-n).reverse(),
    lastRoundNo: async () => d.rounds.at(-1)?.no || 0,
    createRound: async row => { const r = { id: ++rid, ...row }; d.rounds.push(r); return r; },
    updateRound: async (id, patch) => { Object.assign(d.rounds.find(r => r.id === id), patch); },
    insertSources: async rows => { d.sources.push(...rows); },
    insertMessages: async rows => { d.messages.push(...rows); },
    rondesMetVoorstel: async () => d.rounds.filter(r => r.status === 'klaar' && r.proposal),
    berichtenVan: async (roundId, fase) => d.messages.filter(m => m.round_id === roundId && (!fase || m.phase === fase)),
    insertTrade: async row => { d.trades.push(row); },
    insertSnapshot: async row => { const i = d.snapshots.findIndex(x => x.t === row.t); i >= 0 ? (d.snapshots[i] = row) : d.snapshots.push(row); },
    insertHeadlines: async rows => { d.headlines.push(...rows); },
    bekendeUrls: async urls => new Set(d.headlines.map(h => h.url).filter(u => urls.includes(u))),
    laatsteRondes: async () => d.rounds.slice(-30).reverse(),
    insertVoorzitting: async row => { d.voorzittingen.push(row); },
    pushAbonnementen: async () => d.push || [],
    verwijderAbonnement: async endpoint => { d.push = (d.push || []).filter(a => a.endpoint !== endpoint); },
    recenteKoppen: async sinds => d.headlines.filter(h => !h.published_at || h.published_at >= sinds),
    heeftDagvoorspelling: async datum => d.dagvoorspelling.some(x => x.datum === datum),
    insertDagvoorspelling: async row => { d.dagvoorspelling.push(row); },
    insertVoorspellingen: async rows => { for (const r of rows) d.voorspellingen.push({ id: d.voorspellingen.length + 1, uitkomst: null, ...r }); },
    openVoorspellingen: async () => d.voorspellingen.filter(v => !v.uitkomst),
    alleNagekeken: async () => d.voorspellingen.filter(v => v.uitkomst),
    laatsteDagvoorspelling: async () => [...(d.dagvoorspelling || [])].sort((a, b) => b.datum.localeCompare(a.datum))[0] || null,
    nagekekenVoorspellingen: async sinds => d.voorspellingen.filter(v => v.uitkomst && (v.beoordeeld_at || '') >= sinds),
    updateVoorspelling: async (id, patch) => { Object.assign(d.voorspellingen.find(v => v.id === id), patch); },
    zetLive: async data => { d.live = data && structuredClone(data); d.liveLog.push(data && (data.fase + (data.bronnenKlaar ? '+bronnen' : ''))); },
    wachtendeVragen: async () => d.verzoeken.filter(v => v.status === 'wacht').sort((a, b) => a.id - b.id),
    vragenGestartSinds: async t => d.verzoeken.filter(v => ['gestart', 'klaar'].includes(v.status) && v.uitkomst !== 'GEEN VOORSTEL' && v.behandeld_at >= t).length,
    updateVraag: async (id, patch) => { Object.assign(d.verzoeken.find(v => v.id === id), patch); },
    wachtendeAdviezen: async () => d.adviezen.filter(v => v.status === 'wacht').sort((a, b) => a.id - b.id),
    updateAdvies: async (id, patch) => { Object.assign(d.adviezen.find(v => v.id === id), patch); },
    insertAdvies: async row => { const r = { id: d.adviezen.length + 1, t: new Date().toISOString(), ...row }; d.adviezen.push(r); return [r]; },
    recenteAdviezen: async n => d.adviezen.filter(a => a.status === 'klaar').sort((a, b) => b.id - a.id).slice(0, n),
    adviezenSinds: async (t, soort) => d.adviezen.filter(a => a.soort === soort && ['bezig', 'klaar'].includes(a.status) && (a.t || '') >= t).length,
    laadProfiel: async () => d.profiel && structuredClone(d.profiel),
    laadMijnBezit: async () => d.mijnBezit && structuredClone(d.mijnBezit),
    zetMijnBezit: async data => { d.mijnBezit = structuredClone(data); },
    tradesSinds: async t => d.trades.filter(x => (x.t || '') > t),
    laatsteSnapshot: async () => d.snapshots.at(-1) || null,
    opdrachtenMetStatus: async statussen => d.opdrachten.filter(o => statussen.includes(o.status)),
    opdrachtenSinds: async t => d.opdrachten.filter(o => (o.t || '') >= t),
    insertOpdracht: async rows => { const uit = rows.map(r => ({ id: d.opdrachten.length + 1, t: new Date().toISOString(), ...r })); for (const r of uit) { r.id = d.opdrachten.length + 1; d.opdrachten.push(r); } return uit; },
    updateOpdracht: async (id, patch) => { Object.assign(d.opdrachten.find(o => o.id === id), patch); },
    insertIdeeen: async rows => { const uit = rows.map(r => ({ id: d.ideeen.length + 1, ...r })); for (const r of uit) { r.id = d.ideeen.length + 1; d.ideeen.push(r); } return uit; },
    ideeenTeBeoordelen: async tot => d.ideeen.filter(x => x.goed == null && x.t <= tot),
    updateIdee: async (id, patch) => { Object.assign(d.ideeen.find(x => x.id === id), patch); },
    insertBesluit: async row => { const r = { id: d.besluiten.length + 1, klaar: false, ...row }; d.besluiten.push(r); return r; },
    updateBesluit: async (id, patch) => { Object.assign(d.besluiten.find(x => x.id === id), patch); },
    besluitenTeVolgen: async sinds => d.besluiten.filter(x => !x.klaar && (x.t || '') >= sinds),
    besluitenNagekeken: async sinds => d.besluiten.filter(x => x.goed != null && (x.t || '') >= sinds),
  };
}
