import { avatarUrl } from './avatar.js';
import { laad, abonneer, isLive, session, login, bronnenVoorRonde, laadRonde, stelVraag, laadVragen, laadNu, bewaarAbonnement, verwijderAbonnement, laadAdvies, stelAdviesVraag, bewaarProfiel, beslisOpdracht, mfaStand, mfaAanmelden, mfaCode, mfaUit, logout } from './data.js';
import { Speler } from './player.js';

// ---------- helpers ----------
const $ = s => document.querySelector(s);
// Alleen gewone webadressen: een link als 'javascript:...' uit een bron kan dan nooit code uitvoeren
const veiligeUrl = u => /^https?:\/\//i.test(String(u || '')) ? String(u) : '#';
const aangenomen = u => u === 'UITGEVOERD' || u === 'VOORGELEGD';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (v, d = 2) => new Intl.NumberFormat('nl-NL', { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
const prijs = v => { v = Number(v); if (v >= 1) return eur(v); if (v >= 0.01) return eur(v, 4); return '€' + v.toLocaleString('nl-NL', { maximumSignificantDigits: 4, maximumFractionDigits: 10 }); };
const eur = (v, d = 2) => (v < 0 ? '−' : '') + '€' + nf(Math.abs(v), d);
const pct = (v, d = 2) => isFinite(v) ? (v >= 0 ? '+' : '−') + nf(Math.abs(v * 100), d) + '%' : '–';
const tijd = t => new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
const dag = t => new Date(t).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const geleden = t => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'zojuist' : m < 60 ? `${m} min geleden` : m < 1440 ? `${Math.round(m / 60)} uur geleden` : dag(t); };
const COIN = { BTC: ['#FFF1DC', '#B45309'], ETH: ['#EEF0FF', '#4338CA'], SOL: ['#F5EBFF', '#7E22CE'], AAPL: ['#EEF1F5', '#334155'], NVDA: ['#E6F8EE', '#15803D'], TSLA: ['#FFE9EC', '#BE123C'], MSFT: ['#E5F4FD', '#0369A1'], XRP: ['#EEF1F5', '#1F2937'], BNB: ['#FEF7DA', '#A16207'], DOGE: ['#FBF3DE', '#92400E'], AMZN: ['#FFF4E5', '#C2410C'], GOOGL: ['#EAF2FE', '#1D4ED8'], META: ['#E8F0FE', '#1E40AF'], ASML: ['#E6F3FB', '#0C4A6E'] };

// De voorzitter leidt het debat (zelfde gegevens als engine/traders.js)
export const VOORZITTER = { id: 'voorzitter', name: 'Voorzitter Eva', role: 'Voorzitter', look: { bg: '#EEF2FF', skin: '#EBC2A2', hair: '#4B3428', shirt: '#1E1B4B', tie: '#B8862B', look: 'bob', glasses: true, beard: false, kleur: '#818CF8' } };

// Met welk AI-model elke trader stemt (live staat dit in de database)
const MODEL_VAN = { noor: 'sonnet', joost: 'sonnet', mark: 'sonnet', daan: 'sonnet', lisa: 'sonnet', femke: 'sonnet', sven: 'haiku', yara: 'haiku', ruben: 'haiku', sanne: 'haiku' };
const MODEL_NAAM = { haiku: 'Haiku 5.5', sonnet: 'Sonnet 5.5', opus: 'Opus 5.5', fable: 'Fable 5.2' };
const modelVan = t => { const k = t.model || MODEL_VAN[t.id] || 'haiku'; return k === 'opus' || k === 'fable' ? 'sonnet' : k; };   // Opus is gestopt (kosten)

// Gezondheid: draait het parlement nog? (rood als de laatste ronde te lang geleden is of mislukte)
function gezondheid() {
  const k = D.state?.kosten;
  if (k?.gestopt || (k && k.eur >= (k.budget || 5))) return { niveau: 'rood', titel: 'Gepauzeerd: maandbudget op', tekst: `De AI-kosten zijn €${nf(k.eur)} van €${k.budget || 5}. Volgende maand gaat het vanzelf verder.` };
  if (D.demo) return null;
  const r = D.laatste, check = D.voorzittingen?.[0];
  if (!r && !check) return { niveau: 'oranje', titel: 'Nog niets gedraaid', tekst: 'Start in GitHub bij Actions de workflow "Hamerslag uurcheck" met Run workflow.' };
  if (r?.status === 'fout') return { niveau: 'rood', titel: `Zitting ${r.no} is mislukt`, tekst: r.error || 'Onbekende fout. Kijk bij Actions in GitHub.' };
  // De uurcheck draait elk uur, ook als er geen zitting komt
  const t = check?.t || r?.started_at, uur = (Date.now() - new Date(t)) / 3600000;
  if (uur > 2.5) return { niveau: 'rood', titel: 'Het parlement staat stil', tekst: `De laatste uurcheck was ${geleden(t)}. Kijk bij Actions in GitHub of de workflow nog draait.` };
  return null;
}

let D = null;
const speler = new Speler();
window.__speler = speler; // handig voor opnames en debuggen
let traderMap = {};
let prijzen = {};

function bereken() {
  traderMap = Object.fromEntries(D.traders.map(t => [t.id, t]));
  traderMap.voorzitter = VOORZITTER;
  prijzen = Object.fromEntries(D.market.map(m => [m.symbol, Number(m.price)]));
}
const actieveTraders = () => D.traders.filter(t => t.active !== false);
function waarde() {
  let v = Number(D.state?.cash ?? 1000) + Number(D.state?.pot || 0);
  for (const [s, p] of Object.entries(D.state?.positions || {})) v += p.qty * (prijzen[s] || 0);
  for (const s of Object.keys(D.state?.shorts || {})) v += shortWaarde(s);
  return v + wedWaarde();
}
const shortWaarde = s => { const p = D.state?.shorts?.[s]; return p ? Math.max(0, p.inzet + p.qty * (p.instap - (prijzen[s] ?? p.instap))) : 0; };
const wedWaarde = () => { const w = D.state?.wedden; return w ? Number(w.pot || 0) + (w.open || []).reduce((a, x) => a + x.aandelen * (x.prijs ?? x.instap), 0) : 0; };
// Woorden per actie: [kort, voorstel, gedaan, niet gedaan]
const ACTIE = { KOOP: ['Koop', 'Kopen', 'Gekocht', 'Niet gekocht'], VERKOOP: ['Verkoop', 'Verkopen', 'Verkocht', 'Niet verkocht'], SHORT: ['Short', 'Short gaan', 'Short gegaan', 'Niet short gegaan'], DEKKEN: ['Dekken', 'Short sluiten', 'Short gesloten', 'Niet gedekt'] };
const actieW = (a, i) => (ACTIE[a] || ACTIE.KOOP)[i];
// Stop en doel van een positie (zelfde regels als de motor)
function grensVan(p, waardeNu) {
  const res = p.cost > 0 ? waardeNu / p.cost - 1 : 0, piek = Math.max(p.piek ?? res, res), vast = piek >= 0.10;
  return { stop: vast ? Math.max(p.stop ?? -0.08, 0) : (p.stop ?? -0.08), doel: p.doel ?? 0.15, vast };
}
function benchWaarde() {
  const b = D.state?.bench || {}, syms = Object.keys(prijzen);
  if (!syms.length) return 1000;
  return syms.reduce((a, s) => a + (1000 / syms.length) * (b[s] ? prijzen[s] / b[s] : 1), 0) + Number(D.state?.dividend?.bench || 0);
}
const score = t => { const n = (t.goed || 0) + (t.fout || 0); return { n, acc: n ? t.goed / n : null }; };
const opSchopstoel = t => { const { n, acc } = score(t); return n >= 100 && acc < 0.48; };

// ---------- status + breaking ----------
function volgendeRonde() {
  // de uurcheck draait elk heel uur (GitHub kan een paar minuten later starten)
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1, 0, 0);
}
// Vaste zittingen, 7 per dag, Nederlandse tijd (zelfde lijst als ZITTING.uren in engine/config.js)
const ZITTING_UREN = [0, 5, 10, 13, 16, 18, 21];
function volgendeZitting() {
  const uurVan = d => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Amsterdam' }).format(d));
  let t = new Date(); t.setMinutes(0, 0, 0);
  for (let i = 0; i < 25; i++) { t = new Date(t.getTime() + 3600e3); if (ZITTING_UREN.includes(uurVan(t))) return t; }
  return t;
}
const uurNL = d => d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
// Wat een uurcheck besloot, in gewone taal. Oude records (vóór december 2026) komen nog van de voorzitting.
const CHECK = {
  ZITTING: { tag: 'VOOR', kort: 'ZITTING', tekst: 'zitting gehouden' },
  BEWAARD: { tag: 'GEEL', kort: 'OPGESPAARD', tekst: 'opgespaard voor de zitting' },
  GEEN_ZITTING: { tag: 'GEEL', kort: 'GEEN ZITTING', tekst: 'geen zitting' },
  RUSTIG: { tag: 'NIKS', kort: 'RUSTIG', tekst: 'niets bijzonders' },
  OVERGESLAGEN: { tag: 'NIKS', kort: 'OVERGESLAGEN', tekst: 'overgeslagen' },
};
const checkVan = v => CHECK[v?.besluit] || CHECK.RUSTIG;
function tikStatus() {
  if (!D) return;
  const s = speler.s;
  const bezig = D.round?.status === 'bezig' || (D.demo && s.fase !== 'wachten' && s.fase !== 'uitslag');
  $('#status').textContent = bezig ? (s.spoed ? 'Spoedzitting · nu live' : `Zitting ${D.round?.no ?? ''} · nu live`) : `Volgende check om ${String(volgendeRonde().getHours()).padStart(2, '0')}:00`;
}

function renderBreaking() {
  const h = (D.headlines || []).slice();
  const sp = D.round?.spoed;
  if (sp && !h.some(x => x.url === sp.url)) h.unshift({ title: sp.titel, publisher: sp.uitgever, url: sp.url, published_at: sp.tijd || D.round.started_at, importance: 9 });
  else if (sp) h.sort((a, b) => (b.url === sp.url) - (a.url === sp.url));
  if (!h.length) { $('#breaking').innerHTML = ''; return; }
  const top = h[0], hard = (top.importance || 0) >= 3;
  const items = h.slice(0, 8).map(x => `<a href="${esc(veiligeUrl(x.url))}" target="_blank" rel="noopener">${esc(x.title)}<span>${esc(x.publisher)} · ${geleden(x.published_at)}</span></a>`).join('');
  $('#breaking').innerHTML = `<div class="breaking ${hard ? '' : 'calm'}"><span class="lbl">${hard ? '<span class="dot red" style="background:#fff"></span>BELANGRIJK' : 'NIEUWS'}</span><div class="ticker"><div class="ticker-inner">${items}${items}</div></div></div>`;
}

// ---------- grafiek ----------
function lijn(canvas, reeksen, { pad = 6, labels = false } = {}) {
  const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w) return;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  const all = reeksen.flatMap(r => r.data).filter(isFinite);
  if (all.length < 2) return;
  let mx = Math.max(...all), mn = Math.min(...all); const sp = (mx - mn) || 1; mx += sp * .1; mn -= sp * .1;
  const L = labels ? 44 : pad, y = v => pad + (1 - (v - mn) / (mx - mn)) * (h - pad * 2);
  if (labels) {
    g.font = '600 11px Inter, system-ui, sans-serif'; g.fillStyle = '#8A93A8'; g.strokeStyle = '#EEF1F6';
    for (let k = 0; k <= 3; k++) { const v = mn + (mx - mn) * k / 3; g.beginPath(); g.moveTo(L, y(v)); g.lineTo(w, y(v)); g.stroke(); g.fillText('€' + Math.round(v), 0, y(v) + 4); }
  }
  for (const r of reeksen) {
    const n = r.data.length, x = i => L + i / (n - 1) * (w - L - pad);
    if (r.fill) {
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, r.fill); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.beginPath(); r.data.forEach((v, i) => i ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v))); g.lineTo(x(n - 1), h); g.lineTo(x(0), h); g.closePath(); g.fillStyle = gr; g.fill();
    }
    g.setLineDash(r.dash ? [5, 5] : []); g.lineWidth = r.w || 2; g.strokeStyle = r.color; g.lineJoin = 'round';
    g.beginPath(); r.data.forEach((v, i) => i ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v))); g.stroke();
    if (r.glow) { g.shadowColor = r.color; g.shadowBlur = 12; g.stroke(); g.shadowBlur = 0; }
  }
  g.setLineDash([]);
}
const spark = (h, w = 64, hh = 26, upForce = null) => {
  const s = (h || []).slice(-48).map(Number); if (s.length < 2) return '';
  const mx = Math.max(...s), mn = Math.min(...s), r = (mx - mn) || 1;
  const up = upForce ?? (s[s.length - 1] >= s[0]);
  const pts = s.map((v, i) => `${(i / (s.length - 1) * w).toFixed(1)},${(hh - 2 - (v - mn) / r * (hh - 4)).toFixed(1)}`).join(' ');
  return `<svg width="${w}" height="${hh}" viewBox="0 0 ${w} ${hh}" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="${up ? '#059669' : '#E11D48'}" stroke-width="1.8" points="${pts}"/></svg>`;
};

// ---------- HOME ----------
// Welkom: in één zin wat dit is (wegklikbaar, onthouden in deze browser)
const leesOnthoud = k => { try { return localStorage.getItem(k); } catch { return null; } };
const zetOnthoud = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
function welkomKaart() {
  if (leesOnthoud('hs-welkom-weg')) return '';
  return `<div class="welkom" id="welkom"><img src="icon.svg" alt="" width="44" height="44">
    <div><b>Welkom bij Hamerslag${D.demo ? ' <span class="demo-tag">DEMO</span>' : ''}</b>
    <p>Tien AI-helpers lezen het nieuws, debatteren en stemmen. ${echtAan() ? 'Wordt een voorstel aangenomen, dan krijg jij een knop: pas na jouw tik koopt Hamerslag met je echte geld op Bitvavo.' : 'Bij 6 stemmen voor wordt er gehandeld, met nepgeld.'}</p></div>
    <button type="button" class="sluit" id="welkomWeg" aria-label="Welkomstbericht sluiten">×</button></div>`;
}
// Live: alleen zichtbaar als er nu een zitting bezig is
function isBezig(s = speler.s) { return D.round?.status === 'bezig' || (D.demo && s.fase !== 'wachten' && s.fase !== 'uitslag'); }
// Statusbalk bovenaan het homescherm: wat doet de app nu? (rustig, uurcheck, voorzitting, zitting, jouw vraag)
// Tik erop: de voortgang met percentage en welke bronnen er al binnen zijn.
let statusOpen = false;
const liveVers = () => { const L = D.live; return L && L.t && Date.now() - new Date(L.t) < 15 * 60000 ? L : null; };
function stappenDeel(L) {
  const st = L?.stappen || []; if (!st.length) return 0;
  return st.reduce((a, x) => a + (['ok', 'fout', 'uit', 'overgeslagen'].includes(x.status) ? 1 : x.status === 'bezig' ? 0.5 : 0), 0) / st.length;
}
const FASEN = ['Bronnen', 'Voorstellen', 'Debat', 'Stemming', 'Uitslag'];
function voortgang(s = speler.s) {
  const L = liveVers();
  if (isBezig(s)) {
    if (L?.fase === 'zitting' && !L.bronnenKlaar) return { pct: Math.round(stappenDeel(L) * 50), fase: 0 };
    const f = s.fase, n = (s.transcript || []).filter(m => m.phase === 'debat').length;
    if (f === 'analyse') return { pct: 52, fase: 1 };
    if (f === 'voorstel') return { pct: 56, fase: 1 };
    if (f === 'debat') return { pct: Math.min(86, 60 + n * 2), fase: 2 };
    if (f === 'stemming') return { pct: 90 + Math.min(8, Object.keys(s.stemmen || {}).length), fase: 3 };
    if (f === 'uitslag') return { pct: 100, fase: 4 };
    return { pct: 50, fase: 1 };
  }
  if (L?.fase === 'zitting') return { pct: Math.round(stappenDeel(L) * 50), fase: 0 };
  if (L?.fase === 'check') return { pct: Math.round(stappenDeel(L) * 80), fase: null };
  if (L?.fase === 'voorzitting') return { pct: 90, fase: null };
  return null;
}
function statusBalk(s = speler.s) {
  const pls = '<i class="pls"></i>', L = liveVers(), vg = voortgang(s);
  const pijl = vg ? `<span class="rt" data-statusopen>${vg.pct}% ${statusOpen ? '▾' : '▴'}</span>` : '';
  if (isBezig(s) || L?.fase === 'zitting') {
    const naam = s.spoed || L?.spoed ? 'Spoedzitting' : `Zitting ${isBezig(s) ? (D.round?.no ?? '') : ''}`.trim();
    const p = isBezig(s) ? (s.voorstel || D.round?.proposal) : null;
    const wat = p ? `Op tafel: ${actieW(p.actie, 0)} ${eur(p.bedrag, 0)} ${esc(p.asset)} · ${esc(faseTekst(s))}` : `${L?.onderwerp ? esc(L.onderwerp) + ' · ' : ''}${vg?.fase === 0 ? 'bronnen ophalen' : esc(faseTekst(s))}`;
    return `<div class="nb zit" data-statusopen><span class="ic">🔨</span><span class="tx"><b>${pls}${esc(naam)} · nu live</b><span>${wat}</span></span>${pijl}<a class="kijk" href="#zaal">Kijk mee →</a></div>`;
  }
  if (L?.fase === 'voorzitting') return `<div class="nb nvz" data-statusopen><span class="ic">⚖</span><span class="tx"><b>${pls}Voorzitting${L.assets?.length ? ' over ' + esc(L.assets.slice(0, 2).join(' en ')) : ''}</b><span>Eva, Daan en Noor bekijken: ${esc(L.onderwerp || 'wat er het afgelopen uur gebeurde')}</span></span>${pijl}</div>`;
  if (L?.fase === 'check') return `<div class="nb check" data-statusopen><span class="ic">⟳</span><span class="tx"><b>${pls}Uurcheck bezig</b><span>Koersen en nieuws ophalen: is er iets gebeurd?</span></span>${pijl}</div>`;
  const vraag = (D.vragen || []).find(v => v.status === 'wacht' || v.status === 'gestart');
  if (vraag) return `<div class="nb vraag"><span class="ic">?</span><span class="tx"><b>Jouw vraag staat klaar</b><span>"${esc(vraag.vraag)}" · ${esc(vraag.reden || 'start binnen 5 minuten')}</span></span><span class="rt">${/15:30/.test(vraag.reden || '') ? '15:30' : '≤ 5 min'}</span></div>`;
  const vz = (D.voorzittingen || [])[0], volgende = volgendeZitting(), min = Math.max(0, Math.round((volgende - Date.now()) / 60000));
  const vorige = vz ? `laatste check ${tijd(vz.t)}: ${checkVan(vz).tekst}` : 'nog geen check gehad';
  return `<div class="nb rust"><span class="ic">◷</span><span class="tx"><b>Alles rustig</b><span>Volgende zitting om ${uurNL(volgende)} · ${esc(vorige)}</span></span><span class="rt">over ${min >= 60 ? `${Math.floor(min / 60)} u ${min % 60} min` : `${min} min`}</span></div>`;
}
function statusPaneel(s = speler.s) {
  const vg = voortgang(s), L = liveVers();
  if (!statusOpen || !vg) return '';
  const st = L?.stappen || [];
  const TEKST = { ok: a => a || 'binnen', fout: () => 'mislukt', uit: () => 'niet ingesteld', overgeslagen: () => 'niet nodig', bezig: () => 'bezig…', wacht: () => 'wacht' };
  const titel = L?.fase === 'check' ? 'Uurcheck' : L?.fase === 'voorzitting' ? 'Voorzitting' : 'Verloop van de zitting';
  return `<div class="pan">
    <div class="pt"><b>${titel}</b><span class="pc">${vg.pct}%</span></div>
    <div class="pbar"><i style="width:${vg.pct}%"></i></div>
    ${vg.fase != null ? `<div class="fasen">${FASEN.map((f, i) => `<span class="${i < vg.fase ? 'ok' : i === vg.fase ? 'on' : ''}">${i === vg.fase ? '● ' : i < vg.fase ? '✓ ' : ''}${f}</span>`).join('')}</div>` : L?.fase === 'voorzitting' ? '<div class="fasen"><span class="ok">✓ Bronnen</span><span class="on">● Voorzitter beslist</span><span>Zitting?</span></div>' : ''}
    ${st.map(x => `<div class="st ${x.status}"><span class="l">${x.status === 'ok' ? '✓' : x.status === 'fout' ? '!' : ''}</span><span class="n">${esc(x.naam)}<small>${esc(x.bron)}</small></span><span class="a">${esc(TEKST[x.status]?.(x.aantal) || x.status)}</span></div>`).join('') || '<p class="mut" style="font-size:12.5px;margin-top:8px">De bronnen zijn al binnen.</p>'}
    ${isBezig(s) || L?.fase === 'zitting' ? '<a class="btn" href="#zaal" style="margin-top:12px">Kijk mee in de zaal →</a>' : ''}
  </div>`;
}
function toonLive(s) {
  const el = $('#liveKaart'); if (!el) return;
  const html = statusBalk(s) + statusPaneel(s);
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}
// Laatste besluit: wat het parlement het laatst besloot, met de knop naar de zaal
function besluitKaart() {
  const r = D.besluit || (D.round?.status === 'klaar' ? D.round : null);
  if (!r) return '';
  const p = r.proposal, ok = aangenomen(r.outcome);
  const n = actieveTraders().length || 10;
  const actie = p ? actieW(p.actie, ok ? 2 : 3) : 'Geen trade';
  const [bg, fg] = p ? kleurVan(p.asset) : ['#F1F3F8', '#5B6478'];
  const voor = Number(r.votes_for ?? 0);
  return `<div class="card besluit"><div class="card-h"><h2>Laatste besluit</h2><span class="tag ${ok ? 'VOOR' : 'TEGEN'}">${ok ? 'AANGENOMEN' : 'AFGEWEZEN'}</span></div>
    <div class="card-b">
      <div class="bs-rij">${p ? `<div class="ico" style="background:${bg};color:${fg}">${esc(p.asset)}</div>` : ''}
        <div style="flex:1;min-width:0"><div class="bs-wat">${actie}${p ? ` <b>${eur(p.bedrag, 0)} ${esc(p.asset)}</b>` : ''}</div>
        <div class="mut" style="font-size:13px">${voor} van de ${n} stemden voor · ${r.spoed ? 'spoedzitting' : 'zitting ' + esc(r.no)} · ${geleden(r.finished_at || r.started_at)}</div></div></div>
      <div class="votebar" style="margin-top:12px"><i class="v" style="width:${voor / n * 100}%"></i><i class="t" style="width:${(n - voor) / n * 100}%"></i></div>
      <a class="btn" href="#zaal" style="margin-top:14px">Bekijk de zitting <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg></a>
    </div></div>`;
}
// 'Crypto Fear & Greed Index: 32/100 (Fear), gisteren 28' -> 'Stemming op de markt: 32/100 (angstig), gisteren 28'
const STEMMING = { 'Extreme Fear': 'heel angstig', Fear: 'angstig', Neutral: 'neutraal', Greed: 'hebberig', 'Extreme Greed': 'heel hebberig' };
const stemmingTekst = t => String(t || '').replace(/^.*Fear & Greed( Index)?:?\s*/i, 'Stemming op de markt: ').replace(/\((Extreme Fear|Extreme Greed|Fear|Neutral|Greed)\)/, (_, w) => `(${STEMMING[w]})`);


// ---------- MELDINGEN van de app zelf (Web Push) ----------
const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isBeginscherm = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
let meldStand = null;   // 'aan' | 'uit' | 'geblokkeerd' | 'beginscherm' | 'kan-niet'
async function meldingStatus() {
  if (!('serviceWorker' in navigator)) return 'kan-niet';
  if (isIos && !isBeginscherm()) return 'beginscherm';
  if (!('PushManager' in window) || !('Notification' in window)) return isIos ? 'beginscherm' : 'kan-niet';
  if (Notification.permission === 'denied') return 'geblokkeerd';
  try { const reg = await navigator.serviceWorker.ready; return (await reg.pushManager.getSubscription()) ? 'aan' : 'uit'; } catch { return 'uit'; }
}
const sleutelBytes = b => { const s = atob((b + '='.repeat((4 - b.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, c => c.charCodeAt(0)); };
async function meldingenAan() {
  const key = D.state?.vapidPublic;
  if (!key && !D.demo) throw new Error('De meldingen worden ingesteld bij de eerstvolgende uurcheck. Probeer het daarna opnieuw.');
  const toestemming = await Notification.requestPermission();
  if (toestemming !== 'granted') throw new Error(toestemming === 'denied' ? 'Je hebt meldingen geweigerd. Zet ze aan in de instellingen van je telefoon.' : 'Geen toestemming gegeven.');
  const reg = await navigator.serviceWorker.ready;
  if (D.demo) { await reg.showNotification('Hamerslag', { body: 'Voorbeeld: zo ziet een melding eruit.', icon: 'icon-192.png?v=2' }).catch(() => {}); return; }
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: sleutelBytes(key) });
  const j = sub.toJSON();
  await bewaarAbonnement({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, apparaat: navigator.userAgent.slice(0, 160) });
  await reg.showNotification('Meldingen staan aan', { body: 'Je krijgt nu een melding bij elke trade, spoedzitting en als er iets misgaat.', icon: 'icon-192.png?v=2', tag: 'hamerslag-aan' }).catch(() => {});
}
async function meldingenUit() {
  const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
  if (sub) { await verwijderAbonnement(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
}
function meldingenKaart(klein = false) {
  const st = meldStand;
  if (!st) return '';
  if (klein && (st === 'aan' || st === 'kan-niet' || st === 'geblokkeerd' || leesOnthoud('hs-meld-weg'))) return '';
  const UITLEG = {
    aan: 'Meldingen staan aan op dit apparaat.',
    uit: 'Krijg een melding bij elke trade, een spoedzitting, een verkoopgrens die geraakt wordt, en als er iets misgaat.',
    geblokkeerd: 'Meldingen zijn geblokkeerd voor deze app. Zet ze aan bij de instellingen van je telefoon of browser.',
    beginscherm: 'Op de iPhone werken meldingen alleen vanaf je beginscherm: tik in Safari op Deel → Zet op beginscherm, open Hamerslag daar en zet dan de meldingen aan.',
    'kan-niet': 'Deze browser ondersteunt geen meldingen.',
  };
  const knop = st === 'uit' ? '<button type="button" class="btn" data-meld="aan">Zet meldingen aan</button>' : st === 'aan' ? '<button type="button" class="btn licht" data-meld="uit">Zet meldingen uit op dit apparaat</button>' : '';
  if (klein) return `<div class="meld-balk"><span class="ic">🔔</span><span class="tx"><b>Meldingen</b><span>${esc(st === 'beginscherm' ? 'Zet de app op je beginscherm om meldingen te krijgen.' : 'Krijg een melding bij elke trade en spoedzitting.')}</span></span>${st === 'uit' ? '<button type="button" data-meld="aan">Aanzetten</button>' : ''}<button type="button" class="x" data-meld="weg" aria-label="Sluiten">✕</button></div>`;
  return `<div class="card"><div class="card-h"><h2>Meldingen <span class="tag ${st === 'aan' ? 'VOOR' : 'NIKS'}">${st === 'aan' ? 'AAN' : 'UIT'}</span></h2></div><div class="card-b">
    <p class="mut" style="font-size:13px;line-height:1.5;margin-bottom:10px">${UITLEG[st]}</p>${knop}<p class="mut" id="meldMelding" style="font-size:12px;margin-top:8px"></p></div></div>`;
}
async function verversMeldingen() {
  meldStand = await meldingStatus();
  const k = $('#meldKaart'); if (k) k.innerHTML = meldingenKaart();
  const b = $('#meldBalk'); if (b) b.innerHTML = meldingenKaart(true);
}

// ---------- ECHT GELD: het parlement belegt je Bitvavo-geld (elke order pas na jouw tik) ----------
// Zichtbaar zodra Bitvavo gekoppeld is. De kern (Bitcoin) loopt via 'Uitvoeren'; het parlement oefent met nepgeld
// en stuurt aangenomen voorstellen als 'wil je dit ook?' naar jou als dat in je profiel aan staat.
const echtAan = () => !!A?.bezit?.bitvavo?.ok;
const tabVan = () => (location.hash || '#home').slice(1);
// Het plan (de motor zet het in mijn_bezit; dit is de terugval): spaarpot 70%, kansen hoogstens 30%, geen vaste euro-buffer
const plan = () => ({ spaarpot: 0.70, kansen: 0.30, euro: 0, ...(A?.bezit?.plan || {}) });
// De spaarpot: de munten die Hamerslag 1× per maand kiest (zonder keuze: alleen Bitcoin). Doel = deel van je totaal.
const spaarpot = () => { const m = A?.bezit?.spaarpot?.munten || { BTC: 1 }; return Object.fromEntries(Object.entries(m).map(([s, w]) => [s, plan().spaarpot * w])); };
const pp = v => `${Math.round(v * 100)}%`;
function echtStand() {
  const b = A.bezit, pos = (b.posities || []).filter(p => p.waar === 'Bitvavo').sort((x, y) => (y.waarde || 0) - (x.waarde || 0));
  const eurVrij = Number(b.bitvavo?.eur || 0), waarde = eurVrij + pos.reduce((a, p) => a + (p.waarde || 0), 0);
  const koers = s => pos.find(p => p.sym === s)?.prijs ?? b.prijzen?.[s];
  const m = b.maatstaf;
  let bench = null;
  if (m?.units) { bench = 0; for (const [s, n] of Object.entries(m.units)) { if (!(koers(s) > 0)) { bench = null; break; } bench += n * koers(s); } }
  const inleg = Number(b.inleg) > 0 ? Number(b.inleg) : m?.inleg || Number(A.profiel?.inzet) || null;   // stortingen + de crypto die je al had (telt niet als winst)
  return { pos, eurVrij, waarde, bench, inleg, r: inleg ? waarde / inleg - 1 : null, sinds: m?.t || null, noodrem: !!b.noodrem?.aan };
}
const echtSnaps = () => A?.snapshots || A?.bezit?.grafiek || [];   // je echte geld: elk uur een punt in mijn_bezit (de tabel snapshots is het nepgeld)
const openVoorstellen = () => (A?.opdrachten || []).filter(o => o.status === 'voorstel' && new Date(o.geldig_tot) > new Date());
const wachtKaart = (open = openVoorstellen()) => { return open.length ? `<div class="card echt-wacht"><div class="card-h"><h2>Wacht op jou <span class="pill">${open.length}</span></h2><span class="mut" style="font-size:12px">pas na jouw tik koopt Hamerslag</span></div><div class="card-b">${open.map(opdrachtBlok).join('')}</div></div>` : ''; };
const noodremBalk = s => s.noodrem ? `<div class="alarm rood"><b>Noodrem staat aan</b><span>Je geld staat meer dan 25% onder je inleg. Hamerslag koopt niets tot het boven −20% herstelt. De verkoopgrenzen werken gewoon door.</span></div>` : '';
function tekenEchtLijn(c, opties) {
  const s = echtStand(), pts = echtSnaps();
  lijn(c, [
    { data: pts.map(x => Number(x.value)).concat(s.waarde), color: '#F25600', w: 2.4, fill: 'rgba(242,86,0,.12)' },
  ], opties);
}
function echtDelen(s) {
  const sp = spaarpot();
  const som = f => s.pos.filter(p => f(p.sym)).reduce((a, p) => a + (p.waarde || 0), 0);
  return [
    { naam: 'Spaarpot', sub: Object.keys(sp).join(' · '), val: som(x => x in sp), doel: plan().spaarpot, kleur: '#F25600', tekst: `doel ${pp(plan().spaarpot)}`, kern: true },
    { naam: 'Kansen', sub: 'met verkoopgrens', val: som(x => !(x in sp)), doel: plan().kansen, kleur: '#059669', tekst: `max ${pp(plan().kansen)}` },
    { naam: 'Euro', sub: plan().euro > 0 ? 'buffer' : 'nog niet belegd', val: s.eurVrij, doel: plan().euro, kleur: '#94A3B8', tekst: plan().euro > 0 ? `min ${pp(plan().euro)}` : 'geen buffer' },
  ];
}
const verdelingHtml = (s, kort = false) => { const tot = s.waarde || 1; return echtDelen(s).map(d => { const a = d.val / tot; const af = d.kern ? Math.abs(a - d.doel) >= 0.05 : d.naam === 'Euro' ? a < d.doel : a > d.doel; return `<div class="ev-rij"><div class="ev-kop"><b>${d.naam}${kort ? '' : ` <em>${d.sub}</em>`}</b><span>${kort ? '' : `${eur(d.val, 0)} · `}<b class="${af ? 'dn' : ''}">${Math.round(a * 100)}%</b> <em>${d.tekst}</em></span></div><div class="ev-bar"><i style="width:${Math.min(100, a * 100)}%;background:${d.kleur}"></i><u style="left:${d.doel * 100}%"></u></div></div>`; }).join(''); };
// Zelf een voorstel doen (Mijn geld): de app stuurt 'Eigen voorstel: koop €100 BTC'; Hamerslag toetst het binnen ± 5 minuten
// aan je plan en je grenzen en zet het bij 'Wacht op jou'. Pas na jouw tik op Uitvoeren gebeurt het.
const EIGEN = /^Eigen voorstel: /;
let eigenOpen = false;
function eigenMunten(s) {
  const heb = s.pos.map(p => p.sym);
  const top = D.market.filter(m => m.kind === 'crypto').sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999)).slice(0, 25).map(m => m.symbol);
  return [...new Set(['BTC', ...heb, ...top])].filter(x => !['USDT', 'USDC', 'EUR'].includes(x));
}
function eigenKaart(s) {
  const naam = x => D.market.find(m => m.symbol === x)?.name || x;
  const recent = (A.adviezen || []).filter(a => EIGEN.test(a.vraag) && Date.now() - new Date(a.t) < 24 * 3600e3).slice(0, 3);
  const regels = recent.map(a => {
    const tekst = esc(a.vraag.replace(EIGEN, ''));
    if (a.status === 'wacht' || a.status === 'bezig') return `<div class="vr-open"><span class="dot"></span><b>${tekst}</b><span class="mut">wordt gecontroleerd, binnen ± 5 minuten bij Wacht op jou</span></div>`;
    if (a.status === 'klaar' && a.antwoord?.kop?.startsWith('Gaat niet door')) return `<div class="vr-open"><span class="dot red"></span><b>${tekst}</b><span class="mut">gaat niet door: ${esc(a.antwoord.kort)}</span></div>`;
    if (a.status !== 'klaar') return `<div class="vr-open"><span class="dot red"></span><b>${tekst}</b><span class="mut">mislukt: ${esc(a.reden || 'onbekend')}</span></div>`;
    return '';
  }).join('');
  return `<details class="card oma" id="eigenKaart" ${eigenOpen ? 'open' : ''}><summary class="card-h"><h2>Zelf een voorstel doen</h2><span class="mut" style="font-size:13px">bijv. koop Bitcoin ›</span></summary>
    <form class="card-b adv-form oma-form" id="eigenForm" novalidate>
      <fieldset><legend>Wat wil je doen?</legend>
        <label class="adv-keus"><input type="radio" name="kant" value="koop" checked><b>Kopen</b></label>
        <label class="adv-keus"><input type="radio" name="kant" value="verkoop"><b>Verkopen</b></label></fieldset>
      <label>Welke munt? <select name="munt" class="eigen-munt">${eigenMunten(s).map(x => `<option value="${esc(x)}">${esc(naam(x))} (${esc(x)})</option>`).join('')}</select></label>
      <label>Hoeveel euro? <input name="bedrag" type="number" inputmode="decimal" min="50" step="any" placeholder="bijv. 100"></label>
      <label class="adv-check" id="eigenAllesRij" hidden><input type="checkbox" name="alles"> <span><b>Alles verkopen</b> van deze munt</span></label>
      <button class="btn" type="submit">Voorstel versturen</button><span class="adv-klein" id="eigenMeld" role="status"></span>
      <p class="mut adv-klein" style="margin:0">Hamerslag controleert je voorstel binnen ± 5 minuten aan je plan en je grenzen (max per order, max 25% per munt, kansen max 30%, noodrem). Daarna staat het bij <b>Wacht op jou</b>. Pas als jij op <b>Uitvoeren</b> tikt, gebeurt het. Een munt buiten je spaarpot krijgt een verkoopgrens.</p>
      ${regels}
    </form></details>`;
}
function koppelEigen(daarna) {
  const k = $('#eigenKaart'), f = $('#eigenForm'); if (!f) return;
  k.ontoggle = () => { eigenOpen = k.open; };
  const kant = () => f.kant.value;
  f.querySelectorAll('input[name=kant]').forEach(r => r.onchange = () => { $('#eigenAllesRij').hidden = kant() !== 'verkoop'; });
  f.alles.onchange = () => { f.bedrag.disabled = f.alles.checked; };
  f.onsubmit = async e => {
    e.preventDefault();
    const m = $('#eigenMeld'), munt = f.munt.value, alles = kant() === 'verkoop' && f.alles.checked;
    const bedrag = Math.round(Number(String(f.bedrag.value).replace(',', '.')));
    if (!alles && !(bedrag >= 50)) { m.textContent = 'Vul een bedrag in van minstens €50.'; m.className = 'adv-klein dn'; return; }
    const vraag = `Eigen voorstel: ${kant()} ${alles ? 'alles' : '€' + bedrag} ${munt}`;
    m.textContent = 'Versturen…'; m.className = 'adv-klein';
    f.querySelector('button').disabled = true;
    try { await stelAdviesVraag(vraag); A = await laadAdvies(); eigenOpen = true; daarna(); }
    catch (err) { f.querySelector('button').disabled = false; m.textContent = 'Versturen lukte niet: ' + (err.message || ''); m.className = 'adv-klein dn'; }
  };
}
function renderEchtPortefeuille() {
  if (!echtAan()) { $('#v-echt').innerHTML = `<h2 class="pagetitle">Echt geld</h2><div class="card"><div class="card-b"><p>Nog geen Bitvavo gekoppeld. Ga naar <a href="#advies">Mijn advies</a> en vul je profiel in; de sleutel zet je zelf in GitHub (BITVAVO_KEY en BITVAVO_SECRET).</p></div></div>`; return; }
  const s = echtStand(), [heel, cent] = nf(s.waarde).split(',');
  const stopVan = sym => (A.opdrachten || []).find(o => o.asset === sym && o.status === 'uitgevoerd' && o.resultaat?.stopOrder?.status === 'open');
  const historie = (A.opdrachten || []).filter(o => ['uitgevoerd', 'mislukt', 'onzeker', 'geblokkeerd'].includes(o.status)).slice(0, 15);
  $('#v-echt').innerHTML = `
  <h2 class="pagetitle">Mijn geld <span class="mut" style="font-size:14px;font-weight:600">· Bitvavo</span></h2>
  ${noodremBalk(s)}
  ${wachtKaart()}
  ${eigenKaart(s)}
  <div class="grid">
    <div class="col">
      <div class="card hero">
        <span class="eyebrow">Totale waarde · echt geld op Bitvavo</span>
        <div class="money"><span class="cur">€</span><span class="big">${heel}</span><span class="cents">,${cent}</span></div>
        <div class="chips">${s.r != null ? `<span class="chip ${s.r >= 0 ? 'up' : 'dn'}">${eur(s.waarde - s.inleg)} · ${pct(s.r)} op ${eur(s.inleg, 0)} inleg</span>` : ''}</div>
        <canvas id="pfChart" style="height:190px" aria-label="Je geld door de tijd"></canvas>
        
        ${s.sinds ? `<p class="mut adv-klein" style="margin:8px 0 0">Gemeten sinds ${dag(s.sinds)}.</p>` : ''}
      </div>
      <div class="card"><div class="card-h"><h2>Verdeling volgens plan</h2><span class="mut" style="font-size:12px">streepje = doel</span></div>
        <div class="card-b oma">${verdelingHtml(s)}
        <p class="mut adv-klein" style="margin:10px 0 0">De spaarpot wordt één keer per maand bijgesteld als een munt 5 procentpunt of meer afwijkt. Ook dat komt eerst bij jou langs.</p></div></div>
      <div class="card"><div class="card-h"><h2>Het plan</h2></div><div class="card-b adv-uitleg"><ul>
        <li><b>Spaarpot</b> (${pp(plan().spaarpot)}): ${esc(Object.keys(spaarpot()).map(s => `${s} ${Math.round(spaarpot()[s] * 100)}%`).join(', '))}. Bitcoin is altijd minstens de helft. Voor maanden tot jaren, nooit vanzelf verkopen.${A.bezit?.spaarpot?.waarom ? ` <i>${esc(A.bezit.spaarpot.waarom)}</i>` : ''}</li>
        <li><b>Instapplan</b>: nieuw geld gaat in 2 stapjes binnen ± 1 week naar de spaarpot. Elk stapje vraagt Hamerslag eerst aan jou.</li>
        <li><b>Kansen</b> (max ${pp(plan().kansen)}): het parlement oefent met nepgeld. Wordt daar een voorstel aangenomen, dan vraagt Hamerslag jou: <b>wil je dit ook?</b> Max 25% per munt, max 5 tegelijk, max 3 aankopen per week, 48 uur rust per munt, minstens €50.</li>
        <li><b>Verkoopgrens</b> bij elke kans: verkoopt vanzelf als hij 10% (top 10) of 15% onder zijn hoogste koers zakt. Stijgt hij, dan schuift die grens mee. Het bedrag is zo gekozen dat je dan hooguit 3% van je geld verliest.</li>
        <li><b>Noodrem</b> bij −25% op je inleg: niets meer kopen tot boven −20%.</li>
        <li>Elke order pas na <b>jouw tik</b>. Zondag krijg je een weekoverzicht.</li></ul></div></div>
    </div>
    <div class="col">
      <div class="card"><div class="card-h"><h2>Posities</h2><span class="mut" style="font-size:12px">${eur(s.eurVrij, 0)} euro vrij</span></div>
        ${s.pos.map(p => { const [bg, fg] = kleurVan(p.sym); const st = stopVan(p.sym); return `<div class="row"><div class="coin" style="background:${bg};color:${fg}">${esc(p.sym)}</div><div class="nm"><b>${esc(p.naam || p.sym)} ${spaarpot()[p.sym] ? '<span class="tag NIKS">spaarpot</span>' : ''}</b><span>${nf(p.aantal || 0, p.aantal < 1 ? 6 : 3)} stuks${p.gemPrijs ? ` · gekocht ${prijs(p.gemPrijs)}` : ''}${st ? ` · verkoopgrens ${prijs(st.resultaat.stopOrder.stop)} (schuift mee)` : ''}</span></div><div class="px"><b>${eur(p.waarde || 0)}</b>${p.winst != null ? `<span class="${p.winst >= 0 ? 'up' : 'dn'}">${pct(p.winst, 1)}</span>` : ''}</div></div>`; }).join('') || '<div class="card-b mut">Nog niets gekocht: alles staat in euro.</div>'}
      </div>
      <div class="card"><div class="card-h"><h2>Orders</h2><a class="mut" style="font-size:14px" href="#advies">Advies ›</a></div>
        ${historie.map(o => `<div class="row"><span class="tag ${o.kant === 'koop' ? 'KOOP' : 'VERKOOP'}">${o.kant === 'koop' ? 'KOOP' : 'VERKOOP'}</span><div class="nm"><b>${o.alles ? 'alles' : eur(Number(o.resultaat?.eur ?? o.bedrag), 0)} ${esc(o.asset)}</b><span>${dag(o.uitgevoerd_at || o.t)} · ${herkomst(o) || 'advies'}</span></div><span class="mono ${o.status === 'uitgevoerd' ? '' : 'dn'}" style="font-size:12px">${o.status === 'uitgevoerd' ? (o.resultaat?.gemPrijs ? prijs(o.resultaat.gemPrijs) : '✓') : esc(o.status)}</span></div>`).join('') || '<div class="card-b mut">Nog geen orders.</div>'}
      </div>
    </div>
  </div>
  ${bitvavoKostenKaart()}`;
  koppelOpdrachten(() => renderEchtPortefeuille());
  koppelEigen(() => renderEchtPortefeuille());
  requestAnimationFrame(tekenPf);
}

// Kosten bij Bitvavo: apart van de AI-kosten (die staan onder Meer → Bronnen en kosten)
function bitvavoKostenKaart() {
  const maand = new Date(); maand.setDate(1); maand.setHours(0, 0, 0, 0);
  const rijen = (A?.opdrachten || []).filter(o => o.status === 'uitgevoerd').flatMap(o => [{ t: o.uitgevoerd_at || o.t, k: Number(o.resultaat?.kosten || 0) }, ...(o.resultaat?.stopOrder?.status === 'uitgevoerd' ? [{ t: o.resultaat.stopOrder.t || o.t, k: Number(o.resultaat.stopOrder.kosten || 0) }] : [])]);
  const totaal = rijen.reduce((a, r) => a + r.k, 0), dezeMaand = rijen.filter(r => new Date(r.t) >= maand).reduce((a, r) => a + r.k, 0);
  const ai = D?.state?.kosten;
  return `<div class="card oma"><div class="card-h"><h2>Kosten</h2></div><div class="card-b">
    <div class="som"><div><span>Bitvavo deze maand</span><b>${eur(dezeMaand)}</b></div><div><span>Bitvavo totaal</span><b>${eur(totaal)}</b></div><div><span>AI deze maand</span><b>${ai ? eur(ai.eur) : '–'}</b></div></div>
    <p class="mut klein">Bitvavo rekent ± 0,25% per order. De AI heeft een vast budget van €${ai?.budget || 5} per maand; de verdeling per onderdeel staat onder Meer → Bronnen en kosten.</p></div></div>`;
}

// ---------- HOME: overzicht in vakken ----------
const NODIG_STEMMEN = 6;
function stemmenVan(msgs) { return (msgs || []).filter(m => m.phase === 'stem' && m.action?.stem).map(m => ({ id: m.trader_id, stem: m.action.stem, reden: m.text })); }
let vraagBezig = false, logboekOpen = false;
function vraagKaart() {
  const open = (D.vragen || []).filter(v => v.status === 'wacht' || v.status === 'gestart');
  const recent = (D.vragen || []).filter(v => Date.now() - new Date(v.behandeld_at || v.t) < 24 * 3600e3 && ['gestart', 'klaar'].includes(v.status) && v.uitkomst !== 'GEEN VOORSTEL').length;
  const over = Math.max(0, 5 - recent);
  const STATUS = { wacht: 'start binnen 5 minuten', gestart: 'zitting is bezig' };
  return `<div class="card vraag"><div class="card-b">
    <div class="vr-kop"><b>Start een zitting</b><span>Leg een vraag voor aan de zaal</span></div>
    <form class="vr-in" id="vraagForm"><input id="vraagIn" maxlength="300" placeholder="Moeten we in goud investeren?" aria-label="Vraag aan de zaal" autocomplete="off"><button type="submit" ${vraagBezig ? 'disabled' : ''}>${vraagBezig ? 'Versturen…' : 'Start zitting'}</button></form>
    <div class="vr-chips">${[['Goud', 'Moeten we in goud investeren?'], ['Bitcoin', 'Is dit een goed moment voor Bitcoin?'], ['Nvidia', 'Moeten we Nvidia kopen?'], ['Iets verkopen?', 'Moeten we iets verkopen?']].map(([l, q]) => `<button type="button" data-vraagvoorbeeld="${esc(q)}">${l}</button>`).join('')}</div>
    ${open.map(v => `<div class="vr-open"><span class="dot ${v.status === 'gestart' ? 'red' : ''}"></span><b>${esc(v.vraag)}</b><span class="mut">${esc(v.status === 'wacht' && v.reden ? v.reden : STATUS[v.status])}</span></div>`).join('')}
    <div class="vr-voet mut" id="vraagMelding">${over ? `Nog ${over} eigen zitting${over === 1 ? '' : 'en'} vandaag` : 'Je eigen zittingen voor vandaag zijn op'}</div>
  </div></div>`;
}
function tegelsKaart(r, vz) {
  const bezig = isBezig(); if (bezig && D.round) r = D.round;
  const k = (vz?.kansen || [])[0], n = actieveTraders().length || 10, voor = Number(r?.votes_for ?? 0), ok = aangenomen(r?.outcome), p = r?.proposal;
  const vandaag = d => d && new Date(d).toDateString() === new Date().toDateString();
  const zitV = (D.rondes || []).filter(x => vandaag(x.started_at) && x.status !== 'fout').length, chkV = (D.voorzittingen || []).filter(x => vandaag(x.t)).length;
  return `<div class="tegels">
    <a class="tegel" href="#zaal"><span class="eyebrow">${bezig ? 'Nu in de zaal' : 'Laatste zitting'}</span><b>${p ? `${esc(p.asset)} ${actieW(p.actie, 1).toLowerCase()}` : bezig ? 'Debat loopt' : r ? 'Geen voorstel' : 'Nog geen'}</b>${bezig ? '<span class="tag ZIT">LIVE</span>' : r && p && r.votes_for != null ? `<span class="tag ${ok ? 'VOOR' : 'AF'}">${ok ? 'JA' : 'NEE'} · ${voor}–${n - voor}</span>` : r ? `<span class="tag NIKS">${r.status === 'fout' ? 'MISLUKT' : 'GEEN TRADE'}</span>` : ''}</a>
    <div class="tegel"><span class="eyebrow">Uurcheck ${vz ? tijd(vz.t) : ''}</span><b>${k ? `${esc(k.asset)} · kans ${k.score}/10` : vz?.aanleiding?.[0]?.sym ? `${esc(vz.aanleiding[0].sym)} viel op` : vz ? 'Rustig uur' : 'Nog geen'}</b>${vz ? `<span class="tag ${checkVan(vz).tag}">${checkVan(vz).kort}</span>` : ''}</div>
    <div class="tegel"><span class="eyebrow">Volgende zitting</span><b id="tegelCheck">${uurNL(volgendeZitting())}</b><span class="mut" style="font-size:11.5px">7 per dag</span></div>
    <div class="tegel"><span class="eyebrow">Vandaag</span><b>${zitV} zitting${zitV === 1 ? '' : 'en'}</b><span class="mut" style="font-size:11.5px">${chkV} uurcheck${chkV === 1 ? '' : 's'}</span></div>
  </div>`;
}
const uitlegVan = (r, msgs = []) => r?.proposal?.uitleg_kort || (msgs.find(m => m.phase === 'uitleg')?.action) || null;
function uitlegBlok(u, r) {
  if (!u) return '';
  const ok = aangenomen(r.outcome);
  return `<div class="vak uitleg">
    <div class="ul-r"><span class="ul-i">💬</span><div><span class="eyebrow">${ok ? `Waarom ${actieW(r.proposal?.actie, 2).toLowerCase()}` : 'Waarom afgewezen'}</span><p>${esc(u.waarom)}</p></div></div>
    ${u.verwachting ? `<div class="ul-r"><span class="ul-i">🔮</span><div><span class="eyebrow">Verwachting</span><p>${esc(u.verwachting)}</p></div></div>` : ''}
    ${u.plan ? `<div class="ul-r"><span class="ul-i">📌</span><div><span class="eyebrow">Plan</span><p>${esc(u.plan)}</p></div></div>` : ''}
  </div>`;
}
function zittingInhoud(r, msgs, { kort = false } = {}) {
  if (!r) return '';
  const p = r.proposal, ok = aangenomen(r.outcome), n = actieveTraders().length || 10, voor = Number(r.votes_for ?? 0);
  const st = stemmenVan(msgs), naam = id => traderMap[id]?.name || id;
  const sv = st.find(x => x.stem === 'VOOR'), stg = st.find(x => x.stem === 'TEGEN');
  const [bg, fg] = p ? kleurVan(p.asset) : ['#F1F3F8', '#5B6478'];
  const vraag = (r.aanleiding || []).find(a => a.soort === 'vraag');
  const waarom = vraag ? vraag.tekst.replace(/^vraag van de eigenaar: /, 'Jouw vraag: ') : r.spoed ? `Spoednieuws: ${r.spoed.titel}` : (r.aanleiding || []).filter(a => a.soort !== 'agenda').map(a => a.tekst).join(' · ');
  return `<div class="vakken">
      ${uitlegBlok(uitlegVan(r, msgs), r)}
      ${waarom ? `<div class="vak vak-waarom"><span class="eyebrow">Aanleiding</span><p>${esc(waarom)}</p></div>` : ''}
      <div class="vak vak-tafel">${p ? `<div class="ico" style="background:${bg};color:${fg}">${esc(p.asset)}</div>` : ''}<div style="flex:1;min-width:0"><span class="eyebrow">Op tafel</span><div class="zk-wat">${p ? `${actieW(p.actie, 1)} <b>${eur(r.trade?.bedrag ?? p.bedrag, 0)} ${esc(p.asset)}</b>` : 'Geen voorstel'}</div>${!p && r.outcome === 'GEEN VOORSTEL' ? '<div class="mut" style="font-size:12.5px;margin-top:2px">De traders vonden geen trade die nu kon of verstandig was.</div>' : ''}</div>${kort ? '' : uitkomstTag(r)}</div>
      ${r.votes_for != null ? `<div class="vak"><div class="zk-stand"><span class="up">${voor} voor</span><span class="mut">${NODIG_STEMMEN} nodig</span><span class="dn">${n - voor} tegen</span></div><div class="votebar dun"><i class="v" style="width:${voor / n * 100}%"></i><i class="t" style="width:${(n - voor) / n * 100}%"></i></div></div>` : ''}
      ${sv ? `<div class="vak arg v"><span class="eyebrow">Sterkste voor</span><p><b>${esc(naam(sv.id))}</b> ${esc(sv.reden)}</p></div>` : ''}
      ${stg ? `<div class="vak arg t"><span class="eyebrow">Sterkste tegen</span><p><b>${esc(naam(stg.id))}</b> ${esc(stg.reden)}</p></div>` : ''}
      ${r.id && r.status !== 'fout' ? `<button type="button" class="btn licht" data-logdebat="${r.id}">Bekijk het hele debat →</button>` : ''}
    </div>`;
}
function voorzittingenKaart() {
  if (logboekOpen) return `${logboekKaart()}<button type="button" class="btn licht" data-logboek="dicht" style="margin-top:-4px">Logboek inklappen</button>`;
  const lijst = (D.voorzittingen || []).slice(0, 4);
  return `<div class="card"><div class="card-h"><h2>Uurchecks</h2><span class="mut" style="font-size:12px">elk uur · 7 zittingen per dag</span></div>
    <div class="card-b vakken" style="padding-top:6px">${lijst.map(v => {
      const kk = (v.kansen || [])[0], rust = v.besluit === 'RUSTIG', c = checkVan(v);
      const ond = v.aanleiding?.[0]?.tekst?.replace(/^nieuws: /, '') || (v.besluit === 'ZITTING' ? 'Vaste zitting' : 'Niets bewogen, geen nieuw nieuws');
      return `<div class="vak vz-vak"><div class="vz-boven"><span class="mono mut">${wanneer(v.t)}</span><span class="tag ${c.tag}">${c.kort}</span>${kk ? `<span class="score-mini ${kk.score >= 6 ? 'hoog' : ''}">${esc(kk.asset)} ${kk.score}/10</span>` : ''}</div><div class="vz-ond">${esc(ond)}</div>${v.reden && !rust ? `<div class="vz-reden">${esc(v.reden)}</div>` : ''}</div>`;
    }).join('') || '<p class="mut" style="font-size:13px">Na de eerste uurcheck zie je hier wat er elk uur gebeurde.</p>'}
    <button type="button" class="btn licht" data-logboek="open">Hele logboek: alle zittingen en checks →</button></div></div>`;
}

// ---------- UUR VOOR UUR: elke uurcheck, voorzitting en zitting op een tijdlijn ----------
let tlDag = 0, tlOuder = false; const tlOpen = new Set();
const twee = n => String(n).padStart(2, '0');
// Kleuren: groen = gekocht/verkocht, rood = afgewezen, oranje = zitting gestart, geel = voorzitting zonder zitting, grijs = rustig/niets
const tlKleurZit = r => r.status === 'bezig' ? 'live' : aangenomen(r.outcome) ? 'groen' : r.outcome === 'AFGEWEZEN' ? 'rood' : 'grijs';
const tlUitkomst = r => r.status === 'bezig' ? 'nu live' : r.status === 'fout' ? 'mislukt' : aangenomen(r.outcome) ? 'aangenomen' : r.outcome === 'AFGEWEZEN' ? 'afgewezen' : 'geen voorstel';
const tlKleurVz = v => ({ ZITTING: 'oranje', GEEN_ZITTING: 'geel', BEWAARD: 'geel', RUSTIG: 'licht', OVERGESLAGEN: 'grijs' }[v.besluit] || 'licht');
const KLEURRANG = ['live', 'groen', 'rood', 'oranje', 'geel', 'grijs', 'licht'];
function tlVoorzitting(v) {
  const k = (v.kansen || [])[0], open = tlOpen.has('v' + (v.id ?? v.t));
  const oud = (v.kansen || []).length > 0;   // records van vóór december 2026 komen van de voorzitting
  const B = { ZITTING: ['VOOR', oud ? 'Voorzitting · zitting' : 'Uurcheck · vaste zitting'], GEEN_ZITTING: ['GEEL', 'Voorzitting · geen zitting'], BEWAARD: ['GEEL', 'Uurcheck · opgespaard'], RUSTIG: ['NIKS', 'Uurcheck · rustig'], OVERGESLAGEN: ['NIKS', 'Uurcheck'] }[v.besluit] || ['NIKS', v.besluit];
  const ond = v.besluit === 'RUSTIG' ? 'Niets bewogen, geen nieuw nieuws' : v.besluit === 'OVERGESLAGEN' ? (v.reden || '') : (v.aanleiding?.[0]?.tekst || '').replace(/^nieuws: /, '');
  const meer = v.besluit !== 'RUSTIG' && v.besluit !== 'OVERGESLAGEN';
  return `<${meer ? 'button type="button"' : 'div'} class="tl-it tl-vz k-${tlKleurVz(v)}" ${meer ? `data-tlopen="v${v.id ?? v.t}"` : ''}>
    <div class="tl-rij"><span class="mono tl-t">${tijd(v.t)}</span><span class="tl-naam">${B[1].split(' · ')[0]}</span>${B[1].includes(' · ') || v.besluit === 'OVERGESLAGEN' ? `<span class="tl-uit">${v.besluit === 'OVERGESLAGEN' ? 'overgeslagen' : B[1].split(' · ')[1]}</span>` : ''}${meer ? `<span class="tl-pijl">${open ? '▴' : '▾'}</span>` : ''}</div>
    ${ond || k ? `<div class="tl-onder">${ond ? `<div class="tl-ond">${esc(ond)}</div>` : '<span></span>'}${k ? `<span class="score-mini">${esc(k.asset)} ${k.score}/10</span>` : ''}</div>` : ''}
    ${open ? `${(v.aanleiding || []).slice(1, 4).map(a => `<div class="tl-ond">${esc(a.tekst.replace(/^nieuws: /, ''))}</div>`).join('')}
      ${(v.kansen || []).length ? `<div class="tl-kansen">${v.kansen.map(x => `<span class="score-mini ${x.score >= 6 ? 'hoog' : ''}">${esc(x.asset)} ${esc(x.richting?.toLowerCase() || '')} ${x.score}/10</span>`).join('')}<span class="mut">nodig: 6</span></div>` : ''}
      ${v.reden ? `<div class="tl-reden">${oud ? '<b>Eva:</b> ' : ''}${esc(v.reden)}</div>` : ''}` : ''}
  </${meer ? 'button' : 'div'}>`;
}
function tlZitting(r, nieuwste) {
  const p = r.proposal, n = actieveTraders().length || 10, voor = Number(r.votes_for ?? 0), open = nieuwste || tlOpen.has('z' + r.id);
  const msgs = r === D.round || (r.id && r.id === D.round?.id) ? D.messages : [];
  const vraag = (r.aanleiding || []).some(a => a.soort === 'vraag');
  return `<div class="tl-it tl-zit k-${tlKleurZit(r)} ${open ? 'open' : ''}">
    <button type="button" class="tl-rij tl-kop" ${nieuwste ? '' : `data-tlopen="z${r.id}"`}><span class="mono tl-t">${tijd(r.started_at)}</span><span class="tl-naam">${r.spoed ? 'Spoedzitting' : 'Zitting ' + esc(r.no)}</span><span class="tl-uit">${tlUitkomst(r)}</span>${nieuwste ? '' : `<span class="tl-pijl">${open ? '▴' : '▾'}</span>`}</button>
    ${vraag && !open ? `<div class="tl-vraag">Jouw vraag: ${esc((r.aanleiding.find(a => a.soort === 'vraag').tekst || '').replace(/^vraag van de eigenaar: /, ''))}</div>` : ''}
    ${open ? zittingInhoud(r, msgs, { kort: true }) : `<div class="tl-ond"><b>${p ? `${actieW(p.actie, 1)} ${eur(p.bedrag, 0)} ${esc(p.asset)}` : r.status === 'fout' ? 'Technische fout, telde niet mee' : 'Geen voorstel'}</b>${r.votes_for != null ? ` · ${voor} voor, ${n - voor} tegen` : ''}</div>${uitlegVan(r) ? `<div class="tl-waarom">${esc(uitlegVan(r).waarom)}</div>` : ''}`}
  </div>`;
}
function tijdlijnKaart() {
  const begin = new Date(); begin.setHours(0, 0, 0, 0); begin.setDate(begin.getDate() - tlDag);
  const eind = new Date(begin); eind.setDate(eind.getDate() + 1);
  const binnen = t => { const d = new Date(t); return d >= begin && d < eind; };
  const rondes = (D.rondes || []).filter(r => binnen(r.started_at) && (r.status !== 'bezig' || Date.now() - new Date(r.started_at) < 30 * 60000));
  const vzs = (D.voorzittingen || []).filter(v => binnen(v.t));
  const items = [...vzs.map(v => ({ t: v.t, v, html: () => tlVoorzitting(v) })), ...rondes.map(r => ({ t: r.started_at, r }))];
  const nieuwsteZit = tlDag === 0 ? rondes.filter(r => r.status !== 'bezig')[0] : null;
  const perUur = new Map();
  for (const it of items) { const u = new Date(it.t).getHours(); if (!perUur.has(u)) perUur.set(u, []); perUur.get(u).push(it); }
  const uren = [...perUur.keys()];
  const hoogste = tlDag === 0 ? new Date().getHours() : Math.max(...uren, 0), laagste = uren.length ? Math.min(...uren) : hoogste;
  let html = '', ouder = '', nOuder = { zit: 0, chk: 0, uren: 0 };
  const grens = tlDag === 0 ? hoogste - 2 : -1;   // vandaag: het huidige uur en de 2 uur ervoor open
  for (let u = hoogste; u >= laagste; u--) {
    const lijst = (perUur.get(u) || []).sort((a, b) => new Date(b.t) - new Date(a.t));
    const nu = tlDag === 0 && u === new Date().getHours();
    const kleur = lijst.map(it => it.r ? tlKleurZit(it.r) : tlKleurVz(it.v)).sort((a, b) => KLEURRANG.indexOf(a) - KLEURRANG.indexOf(b))[0] || 'leeg';
    const blok = `<div class="tl-uur ${lijst.length ? '' : 'leeg'} u-${kleur}"><div class="tl-label"><b>${twee(u)}:00</b>${nu ? '<span>nu</span>' : ''}</div><div class="tl-items">${lijst.map(it => it.r ? tlZitting(it.r, it.r === nieuwsteZit) : it.html()).join('') || `<div class="tl-geen">${nu ? 'Check volgt om ' + twee(volgendeRonde().getHours()) + ':00' + (volgendeZitting() - volgendeRonde() < 60000 ? ', met zitting' : '') : 'Geen check gedraaid'}</div>`}</div></div>`;
    if (u >= grens) html += blok;
    else { ouder += blok; nOuder.uren++; nOuder.zit += lijst.filter(it => it.r).length; nOuder.chk += lijst.filter(it => !it.r).length; }
  }
  if (ouder) html += `<button type="button" class="tl-ouder" data-tlouder>${tlOuder ? '▴ Inklappen' : `▾ Eerder vandaag · ${nOuder.uren} uur`}<span>${nOuder.zit} zitting${nOuder.zit === 1 ? '' : 'en'} · ${nOuder.chk} check${nOuder.chk === 1 ? '' : 's'}</span></button>${tlOuder ? ouder : ''}`;
  const z = rondes.filter(r => r.status === 'klaar').length, c = vzs.filter(v => v.besluit !== 'OVERGESLAGEN').length;
  return `<div class="card tijdlijn"><div class="card-h"><h2>Uur voor uur</h2><div class="lg-filter">
      <button type="button" data-tldag="1" class="${tlDag === 1 ? 'on' : ''}">Gisteren</button><button type="button" data-tldag="0" class="${tlDag === 0 ? 'on' : ''}">Vandaag</button></div></div>
    <div class="tl-legenda"><span class="lg groen">Gekocht/verkocht</span><span class="lg rood">Afgewezen</span><span class="lg oranje">Zitting gestart</span><span class="lg geel">Opgespaard</span><span class="lg licht">Rustig</span></div>
    <div class="tl-som mut">${c} uurcheck${c === 1 ? '' : 's'} · ${z} zitting${z === 1 ? '' : 'en'} ${tlDag === 0 ? 'vandaag' : 'gisteren'}</div>
    <div class="tl-lijst">${html || '<p class="mut" style="padding:8px 0">Nog niets gebeurd op deze dag.</p>'}</div></div>`;
}
const tekenTijdlijn = () => { const el = $('#tijdlijn'); if (el) el.innerHTML = tijdlijnKaart(); };

function echtKortKaart() {
  const s = echtStand();
  return `${noodremBalk(s)}<div class="card oma"><div class="card-h"><h2>Verdeling</h2><a href="#echt" style="font-size:15px;font-weight:700">Mijn geld ›</a></div><div class="card-b">
    <div class="ek-top"><span><b>${eur(s.waarde)}</b> totaal</span>${s.inleg ? `<span><b class="${s.waarde >= s.inleg ? 'up' : 'dn'}">${s.waarde >= s.inleg ? '+' : ''}${eur(s.waarde - s.inleg)}</b> op ${eur(s.inleg, 0)}</span>` : ''}</div>
    ${verdelingHtml(s, true)}</div></div>`;
}
// Proefcijfers van het nepgeld: AI-kosten, trades, gemiste kansen, voorspeller
const voorspellerPauze = () => { const d = (D.dagen || [])[0]?.datum; return !d || Date.now() - new Date(d) > 2 * 86400e3; };
function nepStatKaart() {
  const k = D.state?.kosten, budget = k?.budget || 5;
  const week = (D.trades || []).filter(t => Date.now() - new Date(t.t) < 7 * 86400e3).length;
  const g = D.ideeen;
  const vak = (waarde, label, cls = '') => `<div class="ns-vak"><b class="${cls}">${waarde}</b><span>${label}</span></div>`;
  return `<div class="card"><div class="card-b ns">
    ${vak(k ? '€' + nf(k.eur) : '–', `AI van €${budget}`, k && (k.spaarstand ?? k.eur >= (budget - (k.reserve ?? 1)) * 0.7) ? 'dn' : '')}
    ${vak(week, `trade${week === 1 ? '' : 's'} deze week`)}
    ${vak(g ? `${g.filter(x => x.goed).length}/${g.length}` : '–', g ? 'gemist, toch goed' : 'gemist: nog niet gemeten')}
  </div>${voorspellerPauze() ? `<div class="ns-pauze">Voorspeller staat op pauze: hij was niet beter dan gewoon de trend volgen.</div>` : ''}</div>`;
}
function renderHome() {
  const g = gezondheid();
  // Home = alleen je echte geld (de oma-test): hoeveel heb ik, wat wacht op mij, wat gebeurde er, wat leerde hij. Nepgeld nooit hier.
  $('#v-home').innerHTML = `<div class="home oma">
  ${g ? `<div class="alarm ${g.niveau}"><b>${esc(g.titel)}</b><span>${esc(g.tekst)}</span></div>` : ''}
  ${welkomKaart()}
  <div id="meldBalk">${meldingenKaart(true)}</div>
  ${echtAan() ? geldHeld() : `<div class="card"><div class="card-b lees">Nog geen Bitvavo gekoppeld. Ga naar <a href="#instellingen">Meer → Instellingen</a>; de sleutel zet je zelf in GitHub (BITVAVO_KEY en BITVAVO_SECRET).</div></div>`}
  ${echtAan() ? wachtKaart() : ''}
  ${echtAan() ? `<span class="sectie">Je plan</span>${echtKortKaart()}` : ''}
  ${laatsteBesluitenKaart()}
  ${leerRegel()}
  </div>`;
  $('#welkomWeg')?.addEventListener('click', () => { zetOnthoud('hs-welkom-weg', '1'); $('#welkom')?.remove(); });
  koppelOpdrachten(() => renderHome());
}
// Het grote getal bovenaan Home: hoeveel heb ik, en gaat het goed?
function geldHeld() {
  const s = echtStand(), w = s.inleg ? s.waarde - s.inleg : null;
  return `${noodremBalk(s)}<a class="card held" href="#echt"><span class="eyebrow">Je geld op Bitvavo</span>
    <b class="held-getal">${eur(s.waarde, 0)}</b>
    ${w != null ? `<span class="held-r ${w >= 0 ? 'up' : 'dn'}">${w >= 0 ? '▲ +' : '▼ '}${eur(w, 0)} (${pct(s.r, 1)}) op je inleg van ${eur(s.inleg, 0)}</span>` : ''}
    ${spark(echtSnaps().map(x => Number(x.value)).concat(s.waarde), 440, 56, (w ?? 0) >= 0)}
    <span class="held-link">Bekijk mijn geld ›</span></a>`;
}
// Meer: alles wat niet in de onderbalk past
function renderMeer() {
  const rij = (href, titel, uitleg) => `<a class="row meer-rij" href="${href}"><div class="nm"><b>${titel}</b><span>${uitleg}</span></div><span class="mut">›</span></a>`;
  const k = D.state?.kosten;
  $('#v-meer').innerHTML = `<h2 class="pagetitle">Meer</h2><div class="card">
    ${rij('#instellingen', 'Instellingen', 'Max per order, risico, Uitvoeren, seintjes')}
    ${rij('#advies', 'Advies vragen', 'Stel een vraag over je eigen geld')}
    ${rij('#besluiten', 'Alle besluiten', 'Elk besluit met het waarom')}
    ${rij('#traders', 'De helpers', 'De 10 AI-helpers: hoe vaak ze gelijk hebben')}
    ${rij('#voorspel', 'Voorspel', voorspellerPauze() ? 'Staat op pauze' : 'De dagvoorspelling')}
    ${rij('#bronnen', 'Bronnen en kosten', k ? `AI deze maand: €${nf(k.eur)} van €${k.budget || 5}` : 'Werken alle bronnen?')}
    ${rij('#zaal', 'De zaal in 3D', 'Kijk mee met het debat')}
  </div>`;
}
function koppelVraag() {
  const f = $('#vraagForm'); if (!f) return;
  f.onsubmit = async e => {
    e.preventDefault();
    const tekst = $('#vraagIn').value.trim(), meld = $('#vraagMelding');
    if (tekst.length < 3) { meld.textContent = 'Typ eerst een vraag, bijvoorbeeld: moeten we in goud investeren?'; meld.style.color = 'var(--red)'; return; }
    vraagBezig = true; f.querySelector('button').disabled = true; f.querySelector('button').textContent = 'Versturen…';
    try {
      await stelVraag(tekst);
      D.vragen = await laadVragen();
      vraagBezig = false; $('#vraagVak').innerHTML = vraagKaart(); koppelVraag();
      $('#vraagMelding').textContent = 'Verstuurd. De zitting start binnen 5 minuten; je ziet hem hier en in de zaal.';
      $('#vraagMelding').style.color = 'var(--up)';
    } catch (err) {
      vraagBezig = false; f.querySelector('button').disabled = false; f.querySelector('button').textContent = 'Start zitting';
      meld.textContent = 'Versturen lukte niet. Probeer het opnieuw.'; meld.style.color = 'var(--red)'; console.error(err);
    }
  };
}

function renderMarkt() {
  const el = $('#marktLijst'); if (!el) return;
  const rows = D.market.slice().sort((a, b) => Math.abs(Number(b.chg24h)) - Math.abs(Number(a.chg24h))).slice(0, 6);
  el.innerHTML = rows.map(m => {
    const [bg, fg] = kleurVan(m.symbol);
    const c = Number(m.chg24h);
    const vers = Date.now() - new Date(m.updated_at) < 45 * 60000;
    return `<div class="row"><div class="coin" style="background:${bg};color:${fg}">${esc(m.symbol)}</div>
      <div class="nm"><b>${esc(m.name)}${vers ? '<span class="lv">LIVE</span>' : ''}</b><span>${esc(m.symbol)} · ${m.kind === 'etf' ? 'ETF' : esc(m.source || '')}</span></div>
      ${spark(m.history, 64, 26, c >= 0)}
      <div class="px"><b>${prijs(m.price)}</b><span class="${c >= 0 ? 'up' : 'dn'}">${pct(c)}</span></div></div>`;
  }).join('');
}

function renderVoorstel(s) {
  const el = $('#voorstelCard'); if (!el) return;
  let p = s.voorstel || D.round?.proposal;
  // na de stemming: het uitgevoerde bedrag (mediaan van de voorstemmers) in plaats van het voorgestelde
  const uitgevoerd = s.uitslag?.bedrag && p && s.uitslag.bedrag !== p.bedrag ? s.uitslag.bedrag : null;
  if (uitgevoerd) p = { ...p, bedrag: uitgevoerd, voorgesteld: p.bedrag };
  if (!p) { el.innerHTML = `<div class="card-h"><h2>Voorstel</h2></div><div class="card-b mut">Er ligt nog geen voorstel op tafel.</div>`; return; }
  const [bg, fg] = kleurVan(p.asset);
  const n = actieveTraders().length || 10;
  const voor = s.fase === 'stemming' || s.fase === 'uitslag' ? s.voor : 0, tegen = s.fase === 'stemming' || s.fase === 'uitslag' ? s.tegen : 0;
  const status = s.uitslag ? (aangenomen(s.uitslag.uitkomst) ? '<span class="tag VOOR">AANGENOMEN</span>' : `<span class="tag TEGEN">${esc(s.uitslag.uitkomst || 'AFGEWEZEN')}</span>`) : `<span class="tag NIKS">${s.fase === 'stemming' ? 'STEMMING' : 'DEBAT LOOPT'}</span>`;
  el.innerHTML = `<div class="card-h"><h2>Voorstel op tafel</h2>${status}</div>
  <div class="card-b">
    <div class="prop"><div class="ico" style="background:${bg};color:${fg}">${esc(p.asset)}</div>
      <div style="flex:1"><span class="tag ${esc(p.actie)}">${esc(p.actie)}</span><div class="amt">${eur(p.bedrag)}</div>${p.voorgesteld ? `<div class="mut" style="font-size:12px">voorgesteld ${eur(p.voorgesteld, 0)}</div>` : ''}</div>
      <div style="text-align:right;font-size:12px" class="mut">ingediend door<br><b style="color:${darken(traderMap[p.door]?.look?.kleur)};font-size:14px">${esc(traderMap[p.door]?.name || '')}</b></div></div>
    <div class="votebar"><i class="v" style="width:${voor / n * 100}%"></i><i class="t" style="width:${tegen / n * 100}%"></i></div>
    <div class="threshold"></div>
    <div class="vlabels"><b class="up">${voor} voor</b><span class="mut">6 nodig · ${n - voor - tegen} open</span><b style="color:#C2410C">${tegen} tegen</b></div>
    ${s.uitslag ? `<p class="mut" style="font-size:13px;margin-top:10px">${esc(s.uitslag.tekst)}</p>` : ''}
  </div>`;
}

// 2D-zaal op het beginscherm
function updateMini(s) {
  const box = $('#zaalMini'); if (!box) return;
  const tr = actieveTraders();
  const w = box.clientWidth || 360, h = 420, cx = w / 2, by = 335, r = Math.min(w * 0.42, 210), ry = Math.min(r * 1.05, 190);
  box.style.height = h + 'px';
  const pos = tr.map((t, i) => { const a = Math.PI - (i / (tr.length - 1)) * Math.PI; return { t, x: cx + r * Math.cos(a), y: by - ry * Math.sin(a) }; });
  pos.push({ t: VOORZITTER, x: cx, y: by - ry * 0.46, vz: true });
  const arcs = `<svg class="arcs" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="M${cx - r - 30} ${by + 20} A ${r + 30} ${ry + 30} 0 0 1 ${cx + r + 30} ${by + 20}" fill="none" stroke="#D5DBE8" stroke-width="1.2"/><path d="M${cx - r + 40} ${by + 20} A ${r - 40} ${ry - 40} 0 0 1 ${cx + r - 40} ${by + 20}" fill="none" stroke="#E4E8F1" stroke-width="1"/><ellipse cx="${cx}" cy="${by + 46}" rx="70" ry="14" fill="#FFF1E8" stroke="#FED7AA"/></svg>`;
  const seats = pos.map(({ t, x, y, vz }) => {
    const st = s.stemmen[t.id]?.stem; const cls = [vz ? 'vz' : '', s.spreker === t.id ? 'spreekt' : '', st === 'VOOR' ? 'voor' : st === 'TEGEN' ? 'tegen' : ''].join(' ');
    return `<div class="seat ${cls}" style="left:${x - 23}px;top:${y - 23}px"><div class="ring"><img src="${avatarUrl(t.look, { size: 64 })}" alt=""></div><span class="nm">${vz ? 'Voorzitter' : esc(t.name)}</span></div>`;
  }).join('');
  const p = s.uitslag?.bedrag && s.voorstel ? { ...s.voorstel, bedrag: s.uitslag.bedrag } : s.voorstel;
  const podium = `<div class="podium"><span class="eyebrow">${s.fase === 'uitslag' ? 'Uitslag' : 'Op tafel'}</span><b>${p ? `${esc(actieW(p.actie, 0))} ${eur(p.bedrag, 0)} ${esc(p.asset)}` : isBezig() ? 'Analyse…' : D.round?.status === 'fout' ? 'Afgebroken' : 'Geen voorstel'}</b>${p && (s.fase === 'stemming' || s.fase === 'uitslag') ? `<span style="font-size:12px"><b class="up" style="display:inline;font-size:12px">${s.voor} voor</b> · <span style="color:#C2410C">${s.tegen} tegen</span></span>` : ''}</div>`;
  let bubble = '';
  const sp = pos.find(q => q.t.id === s.spreker);
  if (sp && s.tekst) {
    const bw = Math.min(250, w - 16), left = Math.max(8, Math.min(w - bw - 8, sp.x - bw / 2));
    const txt = s.tekst.length > 150 ? s.tekst.slice(0, 147) + '…' : s.tekst;
    bubble = `<div class="bubble" id="miniBubble" style="width:${bw}px;left:${left}px;top:0;--tail:${Math.max(14, Math.min(bw - 30, sp.x - left - 9))}px;visibility:hidden"><div class="who" style="color:${darken(sp.t.look?.kleur)}">${sp.vz ? '🔨 ' : ''}${esc(sp.t.name)}</div>${esc(txt)}<div>${bronChips(s.bronnen, false)}</div></div>`;
  }
  box.innerHTML = arcs + seats + podium + bubble;
  const bEl = $('#miniBubble');
  if (bEl && sp) { bEl.style.top = Math.max(-4, sp.y - 23 - 12 - bEl.offsetHeight) + 'px'; bEl.style.visibility = 'visible'; }
  $('#miniFase').textContent = faseTekst(s);
  toonLive(s);
  toonSpoed(s);
  renderVoorstel(s);
  renderArgumenten(s);
}
// Logboek: alle zittingen (standaard) of alles wat er elk uur gebeurde, met de voorzittingen ertussen
let logFilter = 'zittingen', logOpen = null;
const NODIG = 6;
function wanneer(t) {
  const d = new Date(t), nu = new Date(), gist = new Date(nu); gist.setDate(nu.getDate() - 1);
  const zelfde = (a, b) => a.toDateString() === b.toDateString();
  return zelfde(d, nu) ? tijd(t) : zelfde(d, gist) ? `gisteren ${tijd(t)}` : `${d.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })} ${tijd(t)}`;
}
function uitkomstTag(r) {
  if (r.status === 'fout') return '<span class="tag AF">MISLUKT</span>';
  if (r.status === 'bezig') return '<span class="tag ZIT">NU LIVE</span>';
  if (aangenomen(r.outcome)) return '<span class="tag VOOR">AANGENOMEN</span>';
  if (r.outcome === 'AFGEWEZEN') return '<span class="tag AF">AFGEWEZEN</span>';
  return `<span class="tag NIKS">${esc(r.outcome || 'GEEN TRADE')}</span>`;
}
const opTafel = p => p ? `${actieW(p.actie, 1)}: ${esc(p.asset)} voor ${eur(p.bedrag, 0)}` : 'Geen voorstel op tafel';
function logZitting(r, open) {
  const p = r.proposal, n = actieveTraders().length || 10, voor = Number(r.votes_for ?? 0);
  const kop = `<div class="lg-kop"><span class="mono mut">${wanneer(r.started_at)}</span><span class="tag ZIT">${r.spoed ? 'SPOEDZITTING' : 'ZITTING ' + esc(r.no)}</span><span class="lg-rechts">${uitkomstTag(r)}</span></div>`;
  if (!open) return `<button type="button" class="lg-item lg-zit dicht" data-logopen="${r.id}">${kop}
    <div class="lg-rij"><b>${opTafel(p)}</b>${r.votes_for != null ? `<span class="mut">· ${voor} voor, ${n - voor} tegen</span>` : ''}<span class="lg-pijl" aria-hidden="true">⌄</span></div></button>`;
  const waarom = r.spoed ? [`${r.spoed.titel} (${r.spoed.uitgever || 'nieuws'})`] : (r.aanleiding || []).map(a => a.tekst);
  const door = p?.door ? (traderMap[p.door]?.name || p.door) : null;
  return `<div class="lg-item lg-zit">${kop}
    <div class="lg-l">Waarom deze zitting</div><div class="lg-waarom">${waarom.length ? waarom.map(esc).join(' · ') : 'Geen aanleiding opgeslagen'}</div>
    <div class="lg-l">Op tafel</div><div class="lg-tafel">${opTafel(p)}${door ? ` <span class="mut">· voorstel van ${esc(door)}</span>` : ''}</div>
    ${r.votes_for != null ? `<div class="votebar"><i class="v" style="width:${voor / n * 100}%"></i><i class="t" style="width:${(n - voor) / n * 100}%"></i></div>
    <div class="lg-stem"><span>${voor} voor</span><span>${n - voor} tegen · ${NODIG} nodig</span></div>` : ''}
    ${r.status === 'fout' ? `<div class="mut" style="font-size:12.5px">Deze zitting liep vast door een technische fout en telde niet mee.</div>` : ''}
    ${r.status !== 'fout' ? `<button type="button" class="btn" data-logdebat="${r.id}">Bekijk het hele debat →</button>` : ''}
  </div>`;
}
function logCheck(v) {
  if (v.besluit === 'RUSTIG') return `<div class="lg-item lg-rust"><span class="mono mut">${wanneer(v.t)}</span><span class="tag NIKS">RUSTIG</span><span class="mut">Niets bewogen, geen nieuw nieuws</span></div>`;
  const oud = (v.kansen || []).length > 0, c = checkVan(v);
  return `<div class="lg-item lg-check"><div class="lg-kop"><span class="mono mut">${wanneer(v.t)}</span><span class="tag ${c.tag}">${oud ? 'VOORZITTING' : 'UURCHECK'} · ${c.kort}</span></div>
    ${v.aanleiding?.length ? `<div class="lg-l">Onderwerp</div><div class="lg-onderwerp">${v.aanleiding.slice(0, 3).map(a => esc(a.tekst)).join('<br>')}</div>` : ''}
    ${(v.kansen || []).map(k => `<div class="lg-kans"><b>${esc(k.asset)}</b><span class="tag ${['VERKOOP', 'SHORT'].includes(k.richting) ? k.richting : 'KOOP'}">${esc(k.richting)}</span><span class="mut">kans ${k.score}/10 · nodig 6</span><span class="lg-meter"><i style="width:${Math.min(10, k.score) * 10}%" class="${k.score >= 6 ? 'hoog' : ''}"></i></span></div>`).join('')}
    ${v.reden ? `<div class="lg-reden">${oud ? 'Voorzitter Eva: ' : ''}${esc(v.reden)}</div>` : ''}</div>`;
}
function logboekKaart() {
  const rondes = (D.rondes || []).filter(r => r.status !== 'bezig' || Date.now() - new Date(r.started_at) < 30 * 60000);
  const checks = D.voorzittingen || [];
  if (!rondes.length && !checks.length) return '';
  const eerste = rondes[0]?.id;
  const items = logFilter === 'zittingen'
    ? rondes.map(r => ({ t: r.started_at, html: logZitting(r, (logOpen ?? eerste) === r.id) }))
    : [...rondes.map(r => ({ t: r.started_at, html: logZitting(r, (logOpen ?? eerste) === r.id) })), ...checks.map(v => ({ t: v.t, html: logCheck(v) }))].sort((a, b) => new Date(b.t) - new Date(a.t));
  return `<div class="card logboek"><div class="card-h"><h2>Logboek</h2><div class="lg-filter">
      <button type="button" data-logf="zittingen" class="${logFilter === 'zittingen' ? 'on' : ''}">Zittingen</button>
      <button type="button" data-logf="alles" class="${logFilter === 'alles' ? 'on' : ''}">Alles</button></div></div>
    <div class="lg-lijst">${items.map(i => i.html).join('') || '<p class="mut" style="padding:6px 0">Nog geen zittingen. Tik op Alles om de uurchecks te zien.</p>'}</div>
    ${logFilter === 'alles' ? '<p class="mut lg-voet">Elk uur kijkt de app gratis of er iets gebeurt en spaart dat op. 7 keer per dag (00, 05, 10, 13, 16, 18 en 21 uur) is er een vaste, uitgebreide zitting met alles wat er sindsdien opviel. Groot nieuws met 2 bronnen en jouw vragen krijgen direct een zitting.</p>' : ''}
  </div>`;
}
const tekenLogboek = () => { const el = $('#logboek'); if (el) el.innerHTML = voorzittingenKaart(); };
async function bekijkDebat(id) {
  const r = (D.rondes || []).find(x => x.id === id); if (!r) return;
  const { messages, sources } = await laadRonde(id);
  D.round = r; D.messages = messages; D.sources = sources;
  speler.reset(r); speler.eindstand(r, messages);
  location.hash = '#zaal';
}
// Na de stemming: alle argumenten voor en tegen, per trader
function argumentLijst(s) {
  const regels = Object.entries(s.stemmen || {}).map(([id, v]) => {
    const t = traderMap[id] || { name: id, look: {} };
    const debat = s.transcript.filter(m => m.trader_id === id && m.phase === 'debat').at(-1);
    return { id, t, ...v, debat };
  });
  return { voor: regels.filter(r => r.stem === 'VOOR'), tegen: regels.filter(r => r.stem !== 'VOOR') };
}
function argumentRij(r) {
  return `<div class="arg"><img src="${avatarUrl(r.t.look, { size: 64 })}" width="34" height="34" alt=""><div><b style="color:${darken(r.t.look?.kleur)}">${esc(r.t.name)}</b> <span class="modeltag ${modelVan(r.t)}">${MODEL_NAAM[modelVan(r.t)] || ''}</span>${r.stem === 'VOOR' && r.bedrag ? ` <span class="chip" style="font-size:11px;padding:2px 7px">wil €${nf(r.bedrag, 0)}</span>` : ''}<p>${esc(r.reden || '')}</p>${r.debat ? `<small>In het debat: “${esc(r.debat.text.length > 140 ? r.debat.text.slice(0, 137) + '…' : r.debat.text)}”</small>` : ''}<div>${bronChips(r.bronnen)}</div></div></div>`;
}
function renderArgumenten(s) {
  const el = $('#argumentenCard'); if (!el) return;
  const klaar = s.fase === 'uitslag' && Object.keys(s.stemmen || {}).length;
  el.hidden = !klaar; if (!klaar) return;
  const { voor, tegen } = argumentLijst(s);
  el.innerHTML = `<div class="card-h"><h2>Argumenten na de stemming</h2><span class="tag ${aangenomen(s.uitslag?.uitkomst) ? 'VOOR' : 'TEGEN'}">${aangenomen(s.uitslag?.uitkomst) ? 'AANGENOMEN' : esc(s.uitslag?.uitkomst || 'AFGEWEZEN')}</span></div>
    <div class="args"><div class="argkol voor"><h3>Voor <b>${voor.length}</b></h3>${voor.map(argumentRij).join('') || '<p class="mut">Niemand.</p>'}</div>
    <div class="argkol tegen"><h3>Tegen <b>${tegen.length}</b></h3>${tegen.map(argumentRij).join('') || '<p class="mut">Niemand.</p>'}</div></div>`;
}
function toonAanleiding(s) {
  const el = $('#aanleidingBalk'); if (!el) return;
  const a = s.aanleiding || D.round?.aanleiding;
  el.innerHTML = a?.length && !s.spoed ? `<div class="aanleiding"><span class="eyebrow">Waarom deze zitting</span>${a.map(x => `<span class="chip">${esc(x.tekst)}</span>`).join('')}</div>` : '';
}
function toonSpoed(s) {
  toonAanleiding(s);
  const el = $('#spoedBalk'); if (!el) return;
  const pill = $('#livePill');
  if (!s.spoed) { el.innerHTML = ''; if (pill) pill.innerHTML = '<span class="dot red"></span>LIVE'; return; }
  if (pill) { pill.innerHTML = '<span class="dot red"></span>SPOEDZITTING'; pill.style.color = 'var(--red)'; pill.style.borderColor = '#FECDD6'; }
  el.innerHTML = `<a class="spoed" href="${esc(veiligeUrl(s.spoed.url))}" target="_blank" rel="noopener"><span class="lbl">SPOED</span><span><b>${esc(s.spoed.titel)}</b><small>${esc(s.spoed.uitgever || '')} · raakt ${esc((s.spoed.assets || []).map(a => a === 'MARKT' ? 'de hele markt' : a).join(', '))}</small></span></a>`;
}
const faseTekst = s => ({ wachten: 'wacht op de volgende zitting', analyse: 'traders lezen het nieuws', voorstel: `voorstellen (${s.voorstellen.length})`, debat: `debat · beurt ${s.transcript.filter(m => m.trader_id !== 'voorzitter').length}${s.hierna ? ` · hierna ${traderMap[s.hierna]?.name || ''}` : ''}`, stemming: s.voor + s.tegen ? `stemming ${s.voor + s.tegen}/${actieveTraders().length}` : 'leden lopen naar de stemhokjes', uitslag: 'uitslag' }[s.fase] || '');
const darken = c => ({ '#60A5FA': '#1D4ED8', '#FB923C': '#C2410C', '#A78BFA': '#6D28D9', '#FACC15': '#A16207', '#F472B6': '#BE185D', '#22D3EE': '#0E7490', '#4ADE80': '#15803D', '#CBD5E1': '#475569', '#2DD4BF': '#0F766E', '#FB7185': '#BE123C' }[c] || '#C2410C');
const bronChips = (ids = [], dark = true) => ids.map(id => { const s = D.sources?.[id]; return `<button class="src" data-src="${esc(id)}" type="button">${esc(id)}${s ? ' · ' + esc(s.publisher) : ''}</button>`; }).join('');

// ---------- MARKT ----------
let marktFilter = 'alles';
const _bo = 0;
const BEURS_OPEN = () => { const d = new Date(), dag = d.getUTCDay(), m = d.getUTCHours() * 60 + d.getUTCMinutes(); return dag > 0 && dag < 6 && m >= 870 && m <= 1255; };
function nieuwsVoor(m) {
  const w = [m.symbol.toLowerCase(), m.name.toLowerCase().split(' ')[0]];
  return (D.headlines || []).filter(h => w.some(x => new RegExp(`(^|[^a-z])${x}([^a-z]|$)`, 'i').test(h.title)));
}
let marktZoek = '', marktSort = 'groot', marktOpen = null;
function kleurVan(sym) {
  if (COIN[sym]) return COIN[sym];
  let h = 0; for (const c of sym) h = (h * 31 + c.charCodeAt(0)) % 360;
  return [`hsl(${h} 70% 95%)`, `hsl(${h} 55% 32%)`];
}
function renderMarktView() {
  const el = $('#v-markt');
  if (!el.querySelector('#mzoek')) {
    const fg = Object.values(D.sources || {}).find(x => x.kind === 'sentiment');
    el.innerHTML = `
    <h2 class="pagetitle">Markt</h2>
    <div class="chips" style="margin-bottom:12px">
      <span class="chip"><span class="dot" style="${BEURS_OPEN() ? '' : 'background:#8A93A8;animation:none'}"></span>Amerikaanse beurs ${BEURS_OPEN() ? 'open' : 'dicht'}</span>
      <span class="chip">Crypto: altijd open</span>
      ${fg ? `<span class="chip">${esc(stemmingTekst(fg.title))}</span>` : ''}
    </div>
    <input id="mzoek" class="zoek" type="search" placeholder="Zoek munt of aandeel…" aria-label="Zoek munt of aandeel" value="${esc(marktZoek)}">
    <div class="seg" id="mfilter" style="margin:10px 0 8px"></div>
    <div class="catchips" id="mcat"></div>
    <div class="sorts" id="msort"></div>
    <div class="card" id="mlijst"></div>
    <p class="bronvermelding">Cryptokoersen: data provided by <a href="https://www.coingecko.com" target="_blank" rel="noopener">CoinGecko</a>. Aandelen: Finnhub en Financial Modeling Prep.</p>`;
    $('#mzoek').addEventListener('input', e => { marktZoek = e.target.value; tekenMarktLijst(); });
  }
  tekenMarktLijst();
}
function tekenMarktLijst() {
  const past = (m, k) => k === 'alles' || m.kind === k || m.cat === k;
  const tel = k => D.market.filter(m => past(m, k)).length;
  $('#mfilter').innerHTML = [['alles', 'Alles'], ['crypto', 'Crypto'], ['aandeel', 'Aandelen'], ['etf', 'ETF\'s']].map(([k, l]) => `<button type="button" data-markt="${k}" class="${k === marktFilter ? 'on' : ''}">${l}<small> ${tel(k)}</small></button>`).join('')
;
  $('#mcat').innerHTML = `${[['vastgoed', '🏢 Vastgoed'], ['obligatie', '🏛 Obligaties'], ['grondstof', '🛢 Grondstoffen'], ['europa', '🇪🇺 Europa'], ['dividend', '💶 Dividend'], ['staking', '🔒 Staking']].map(([k, l]) => `<button type="button" data-markt="${k}" class="${k === marktFilter ? 'on' : ''}">${l}</button>`).join('')}`;
  $('#msort').innerHTML = [['groot', 'Grootste'], ['stijgers', 'Stijgers'], ['dalers', 'Dalers'], ['bezit', 'In bezit']].map(([k, l]) => `<button type="button" data-msort="${k}" class="${k === marktSort ? 'on' : ''}">${l}</button>`).join('');
  const z = marktZoek.trim().toLowerCase();
  const divRend = s => D.state?.dividend?.rendement?.[s]?.pct || 0, heeftDiv = s => divRend(s) > 0 || (D.state?.dividend?.events || []).some(e => e.sym === s);
  let lijst = D.market.filter(m => marktFilter === 'dividend' ? heeftDiv(m.symbol) : marktFilter === 'staking' ? STAKING[m.symbol] : past(m, marktFilter))
    .filter(m => !z || m.symbol.toLowerCase().includes(z) || m.name.toLowerCase().includes(z));
  const c = m => Number(m.chg24h) || 0;
  const SOORT = { crypto: 0, aandeel: 1, etf: 2 };
  if (marktSort === 'groot') lijst.sort((a, b) => (SOORT[a.kind] ?? 3) - (SOORT[b.kind] ?? 3) || (a.rank ?? 999) - (b.rank ?? 999));
  if (marktSort === 'stijgers') lijst.sort((a, b) => c(b) - c(a));
  if (marktSort === 'dalers') lijst.sort((a, b) => c(a) - c(b));
  if (marktSort === 'bezit') lijst = lijst.filter(m => D.state?.positions?.[m.symbol]);
  const chip = (lbl, v) => isFinite(v) && v !== null ? `<span class="chg ${v >= 0 ? 'up' : 'dn'}"><small>${lbl}</small>${pct(v, 1)}</span>` : '';
  $('#mlijst').innerHTML = lijst.map(m => {
    const [bg, fgc] = kleurVan(m.symbol), p = Number(m.price), ch = c(m), open = marktOpen === m.symbol;
    const pos = D.state?.positions?.[m.symbol], nw = nieuwsVoor(m).slice(0, 2);
    return `<button type="button" class="row mrow" data-mopen="${esc(m.symbol)}" aria-expanded="${open}">
        <div class="coin" style="background:${bg};color:${fgc}">${esc(m.symbol.slice(0, 5))}</div>
        <div class="nm"><b>${esc(m.name)}${pos ? '<span class="lv" style="background:#FFF1E8;color:#C2410C">BEZIT</span>' : ''}</b><span>${m.kind === 'etf' ? 'ETF · ' : m.rank ? '#' + m.rank + ' · ' : ''}${esc(m.symbol)}${CAT_LABEL[m.cat] ? ' · ' + CAT_LABEL[m.cat] : ''}${STAKING[m.symbol] ? ` · staking ${nf(STAKING[m.symbol] * 100, 1)}%` : divRend(m.symbol) ? ` · dividend ${nf(divRend(m.symbol), 1)}%` : ''}</span></div>
        ${spark(m.history, 64, 26, ch >= 0)}
        <div class="px"><b>${prijs(p)}</b><span class="${ch >= 0 ? 'up' : 'dn'}">${pct(ch)}</span></div>
      </button>
      ${open ? `<div class="mdetail">
        <div class="mspark">${spark(m.history, 320, 64, ch >= 0)}</div>
        <div class="mchips">${chip('1u', Number(m.chg1h))}${chip('24u', Number(m.chg24h))}${chip('7d', Number(m.chg7d))}${m.rsi != null ? `<span class="chg"><small>RSI</small>${Math.round(m.rsi)}</span>` : ''}${m.trend ? `<span class="chg"><small>trend</small>${esc(m.trend)}</span>` : ''}</div>
        ${opbrengstInfo(m.symbol)}
        ${pos ? `<div class="mpos">In bezit: <b>${eur(pos.qty * p)}</b> <span class="${pos.qty * p >= pos.cost ? 'up' : 'dn'}">${pct(pos.qty * p / pos.cost - 1, 1)}</span></div>` : ''}
        ${nw.map(n => `<a class="mnews" href="${esc(veiligeUrl(n.url))}" target="_blank" rel="noopener"><span class="tag NIKS">NIEUWS</span>${esc(n.title)}</a>`).join('')}
        <div class="mut" style="font-size:11.5px;margin-top:8px">Bron: ${esc(m.source || '')} · ${geleden(m.updated_at)}</div>
      </div>` : ''}`;
  }).join('') || '<div class="card-b mut">Niets gevonden.</div>';
}
// ---------- dividend en staking ----------
const STAKING = { ETH: 0.025, SOL: 0.055, ADA: 0.022, DOT: 0.10, ATOM: 0.12, AVAX: 0.055, NEAR: 0.06, TRX: 0.035, SUI: 0.025, APT: 0.06, TON: 0.03, POL: 0.025, INJ: 0.08, TIA: 0.08, SEI: 0.04 };
const CAT_LABEL = { vastgoed: 'vastgoed', obligatie: 'obligaties', grondstof: 'grondstof', europa: 'Europa' };
function opbrengstInfo(sym) {
  const d = D.state?.dividend, vandaag = new Date().toISOString().slice(0, 10);
  const e = (d?.events || []).filter(e => e.sym === sym && e.ex >= vandaag).sort((a, b) => a.ex.localeCompare(b.ex))[0];
  const delen = [];
  if (STAKING[sym]) delen.push(`🔒 Staking: ongeveer <b>${nf(STAKING[sym] * 100, 1)}%</b> per jaar zolang het parlement het bezit (schatting, na commissie).`);
  if (e) delen.push(`💶 Volgende ex-dividenddatum <b>${new Date(e.ex).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}</b>: $${e.bedrag} per aandeel, betaald ${new Date(e.pay).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}.`);
  else if (d?.rendement?.[sym]?.pct) delen.push(`💶 Dividendrendement ongeveer <b>${nf(d.rendement[sym].pct, 1)}%</b> per jaar.`);
  return delen.length ? `<div class="mopbr">${delen.join('<br>')}</div>` : '';
}
function extraOpbrengsten() {
  const st = D.state || {}, d = st.dividend || {};
  const ontv = (d.ontvangen || []).slice().reverse(), totDiv = ontv.reduce((a, r) => a + r.eur, 0);
  const stak = Object.entries(st.staking || {}), totStak = stak.reduce((a, [, v]) => a + v, 0);
  return `<div class="card"><div class="card-h"><h2>Extra opbrengsten</h2><span class="chip" style="background:#FFF8E6;border-color:#F5DFA8;color:#8A6418">pot €${nf(st.pot || 0)}</span></div>
    <div class="card-b">
      <div class="stats" style="margin:0 0 6px"><div><b>${eur(totDiv)}</b><span>Dividend ontvangen</span></div><div><b>${eur(totStak)}</b><span>Staking</span></div><div><b>${eur(Number(st.pot || 0))}</b><span>In de pot</span></div></div>
      <p class="mut" style="font-size:12.5px">Dividend komt na 15% belasting apart in de <b>dividendpot</b>. De helpers gebruiken die alleen als het echt moet, met 7 van de 10 stemmen. Staking wordt direct bij de munt opgeteld.</p>
    </div>
    ${ontv.slice(0, 6).map(r => `<div class="row"><div class="coin" style="background:#FFF8E6;color:#8A6418">${esc(r.sym)}</div><div class="nm"><b>Dividend ${esc(r.sym)}</b><span>${new Date(r.datum).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}${r.soort === 'schatting' ? ' · schatting' : ''}</span></div><div class="px"><b class="up">+${eur(r.eur)}</b></div></div>`).join('')}
    ${stak.map(([s, v]) => `<div class="row"><div class="coin" style="background:#EEF0FF;color:#4338CA">${esc(s)}</div><div class="nm"><b>Staking ${esc(s)}</b><span>${nf((STAKING[s] || 0) * 100, 1)}% per jaar</span></div><div class="px"><b class="up">+${eur(v)}</b></div></div>`).join('')}
  </div>`;
}

// ---------- PORTEFEUILLE ----------
let bereik = '1W';
// Automatisch verkopen: een balkje van stop (links) naar doel (rechts), met een stip waar hij nu staat
// Het nepgeld volgt het plan (dezelfde regels als je echte geld)? Dan staat er D.state.plan.
const nepPlan = () => D?.state?.plan?.versie ? D.state.plan : null;
const nepStart = () => Number(D?.state?.start_value) || 1000;
function grensHtml(p, val, s = null) {
  if (nepPlan()) return s && nepPlan().spaarpot?.[s] ? '<span class="tag NIKS">spaarpot</span>' : p.grens ? `<span class="mut" style="font-size:13px;display:block">verkoopgrens ${prijs(p.grens)} (schuift mee omhoog)</span>` : '';
  const g = grensVan(p, val), res = p.cost > 0 ? val / p.cost - 1 : 0, pc = x => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(Math.round(x * 100))}%`;
  const plek = Math.max(0, Math.min(100, (res - g.stop) / (g.doel - g.stop) * 100));
  return `<span class="gb" title="Automatisch verkopen bij ${pc(g.stop)} of ${pc(g.doel)}"><em class="l">${g.vast ? '🔒 ' : ''}${pc(g.stop)}</em><span class="gb-b"><span class="gb-p" style="left:${plek}%"></span></span><em class="r">${pc(g.doel)}</em></span>`;
}
function renderPortefeuille() {
  const v = waarde(), b = benchWaarde(), r = v / nepStart() - 1;
  const [heel, cent] = nf(v).split(',');
  const pos = Object.entries(D.state?.positions || {}).filter(([, p]) => p.qty > 0).map(([s, p]) => ({ s, p, val: p.qty * (prijzen[s] || 0) })).sort((a, b) => b.val - a.val);
  const kleuren = ['#F25600', '#0891B2', '#059669', '#64748B', '#E11D48', '#D97706', '#0369A1'];
  const shorts = Object.entries(D.state?.shorts || {}).map(([s, p]) => ({ s, p, val: shortWaarde(s) }));
  const delen = [{ naam: 'Vrij geld', val: Number(D.state?.cash || 0), kleur: '#CBD2E1' }, ...(D.state?.pot ? [{ naam: 'Dividendpot', val: Number(D.state.pot), kleur: '#B8862B' }] : []), ...(D.state?.wedden ? [{ naam: 'Wedpot', val: wedWaarde(), kleur: '#2563EB' }] : []), ...pos.map((x, i) => ({ naam: x.s, val: x.val, kleur: kleuren[i % kleuren.length] })), ...shorts.map(x => ({ naam: `${x.s} op daling`, val: x.val, kleur: '#334155' }))];
  $('#v-portefeuille').innerHTML = `
  <h2 class="pagetitle">Parlement <span class="mut" style="font-size:14px;font-weight:600">· nepgeld, de proef</span></h2>
  <div class="snel"><a href="#zaal">De zaal in 3D</a><a href="#besluiten">Alle besluiten</a><a href="#traders">De helpers</a></div>
  <div id="liveKaart"></div>
  <div class="home-2">
    <div class="home-kol">
      <div class="card"><div class="card-h"><h2>De zaal <span class="pill" id="livePill" style="padding:3px 8px;font-size:10px"><span class="dot red"></span>LIVE</span></h2><span class="mut" id="miniFase" style="font-size:12px"></span></div>
        <div id="aanleidingBalk"></div>
        <div class="zaal-mini" id="zaalMini"></div>
        <div style="padding:0 16px 16px"><a class="btn" href="#zaal">Stap de 3D-zaal in ›</a></div>
      </div>
      ${leerKaart()}
      <div id="vraagVak">${vraagKaart()}</div>
    </div>
    <div class="home-kol"><div id="tijdlijn">${tijdlijnKaart()}</div></div>
  </div>
  <span class="sectie">Nepgeld · de proef met dezelfde regels</span>
  <div class="ns-los">${nepStatKaart()}</div>
  <div class="grid">
    <div class="col">
      <div class="card hero">
        <span class="eyebrow">Totale waarde · nepgeld</span>
        <div class="money"><span class="cur">€</span><span class="big">${heel}</span><span class="cents">,${cent}</span></div>
        <div class="chips"><span class="chip ${r >= 0 ? 'up' : 'dn'}">${eur(v - nepStart())} · ${pct(r)}</span>${nepPlan() ? `<span class="chip">zelfde regels als je echte geld</span>` : ''}</div>
        <div class="seg" style="margin-top:14px">${['1D', '1W', '1M', 'Alles'].map(k => `<button type="button" data-bereik="${k}" class="${k === bereik ? 'on' : ''}">${k}</button>`).join('')}</div>
        <canvas id="pfChart" style="height:190px" aria-label="Nepgeld door de tijd"></canvas>
        
      </div>
      <div class="card"><div class="card-h"><h2>Verdeling</h2><span class="mut" style="font-size:12px">${nepPlan() ? 'spaarpot 70% · kansen max 30%' : 'max 25% per asset'}</span></div>
        <div class="card-b"><div class="alloc">${delen.filter(d => d.val > 0).map(d => `<i style="width:${d.val / v * 100}%;background:${d.kleur}"></i>`).join('')}</div>
        <div class="legend">${delen.map(d => `<span><i style="background:${d.kleur}"></i>${esc(d.naam)}<b>${Math.round(d.val / v * 100)}%</b></span>`).join('')}</div></div></div>
    </div>
    <div class="col">
      <div class="card"><div class="card-h"><h2>Posities</h2></div>
        ${pos.map(({ s, p, val }) => { const [bg, fg] = kleurVan(s); const res = val / p.cost - 1; return `<div class="row"><div class="coin" style="background:${bg};color:${fg}">${esc(s)}</div><div class="nm"><b>${esc(D.market.find(m => m.symbol === s)?.name || s)}</b><span>${nf(p.qty, p.qty < 1 ? 5 : 3)} stuks · ingelegd ${eur(p.cost)}</span>${grensHtml(p, val, s)}</div><div class="px"><b>${eur(val)}</b><span class="${res >= 0 ? 'up' : 'dn'}">${pct(res, 1)}</span></div></div>`; }).join('')}
        ${shorts.map(({ s, p, val }) => { const [bg, fg] = kleurVan(s); const res = val / p.cost - 1; return `<div class="row"><div class="coin" style="background:${bg};color:${fg}">${esc(s)}</div><div class="nm"><b>${esc(D.market.find(m => m.symbol === s)?.name || s)} <span class="tag SHORT">↘ op daling</span></b><span>ingezet bij ${prijs(p.instap)} · nu ${prijs(prijzen[s])}</span>${grensHtml(p, val, s)}</div><div class="px"><b>${eur(val)}</b><span class="${res >= 0 ? 'up' : 'dn'}">${pct(res, 1)}</span></div></div>`; }).join('')}
        ${!pos.length && !shorts.length ? '<div class="card-b mut">Nog geen posities: alles staat in cash.</div>' : ''}
      </div>
      ${wedKaart()}
      ${nepPlan() ? '' : extraOpbrengsten()}
      <div class="card"><div class="card-h"><h2>Trades met nepgeld</h2></div>
        ${(D.trades || []).slice(0, 12).map(t => `<div class="row"><span class="tag ${esc(t.actie)}">${esc(t.actie)}</span><div class="nm"><b>${eur(Number(t.bedrag))} ${esc(t.asset)}</b><span>${dag(t.t)} · tegen ${prijs(t.prijs)}</span></div><span class="mono" style="font-size:13px">${t.votes_for == null ? 'auto' : `${t.votes_for}/10`}</span></div>`).join('') || '<div class="card-b mut">Nog geen trades.</div>'}
      </div>
    </div>
  </div>`;
  requestAnimationFrame(tekenPf);
  koppelVraag(); toonLive(speler.s); requestAnimationFrame(() => updateMini(speler.s));
}
function tekenPf() {
  const c = $('.view.on #pfChart'); if (!c) return;
  const uren = { '1D': 24, '1W': 168, '1M': 720, Alles: 1e9 }[bereik];
  const grens = Date.now() - uren * 3600000;
  if (tabVan() === 'echt') { const pts = echtSnaps(), oud = A.snapshots; A.snapshots = pts.filter(x => new Date(x.t) >= grens); tekenEchtLijn(c, { labels: true, pad: 10 }); A.snapshots = oud; return; }
  const sinds = nepPlan() && D.state?.started_at ? new Date(D.state.started_at) : null;   // na de herstart: alleen de nieuwe proef
  const s = (D.snapshots || []).filter(x => new Date(x.t) >= grens && (!sinds || new Date(x.t) >= sinds));
  lijn(c, [
    { data: s.map(x => Number(x.value)), color: '#F25600', w: 2.6, fill: 'rgba(242,86,0,.12)' },
  ], { labels: true, pad: 10 });
}

// ---------- TRADERS ----------
function renderTraders() {
  const act = actieveTraders().map(t => ({ t, ...score(t) })).sort((a, b) => (b.acc ?? -1) - (a.acc ?? -1) || b.n - a.n);
  const weg = D.traders.filter(t => t.active === false);
  const top = act.slice(0, 3);
  const podium = [top[1], top[0], top[2]].filter(Boolean).map(x => {
    const plek = act.indexOf(x) + 1, hgt = { 1: 96, 2: 70, 3: 52 }[plek], col = { 1: '#FDE68A', 2: '#E2E8F0', 3: '#FED7AA' }[plek], sz = plek === 1 ? 72 : 58;
    return `<div class="p"><img src="${avatarUrl(x.t.look, { size: 96 })}" width="${sz}" height="${sz}" alt=""><b>${esc(x.t.name)}</b><span class="mono mut">${x.acc == null ? '–' : Math.round(x.acc * 100) + '%'}</span><div class="blk" style="height:${hgt}px;background:${col}">${plek}</div></div>`;
  }).join('');
  const nu = new Date(), wissel = new Date(nu.getFullYear(), nu.getMonth() + 1, 1);
  $('#v-traders').innerHTML = `
  <h2 class="pagetitle">Traders</h2>
  <div class="grid">
    <div class="col">
      <div class="card" style="background:linear-gradient(180deg,#EEF0FF,#fff 75%)"><div class="podium3">${podium}</div></div>
      <div class="card"><div class="card-h"><h2>Maandelijkse wissel</h2><span class="chip">${wissel.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })}</span></div>
        <div class="card-b mut" style="font-size:13.5px">Op de 1e van de maand verlaat de slechtste trader de zaal, als hij minstens 100 beoordeelde stemmen heeft én onder de 48% scoort (slechter dan een muntje opgooien). Stemmen worden na 3 dagen beoordeeld. Een nieuwe trader met een andere stijl neemt zijn plek in.</div>
        ${weg.length ? `<div class="card-b" style="padding-top:0"><span class="eyebrow">Vertrokken</span>${weg.map(t => `<div class="tr" style="padding-left:0;padding-right:0"><img src="${avatarUrl(t.look, { size: 64 })}" width="36" height="36" alt="" style="filter:grayscale(1);opacity:.6"><div class="info"><b>${esc(t.name)}</b><span class="rol">${esc(t.role)}</span><div class="mut" style="font-size:12px">${esc(t.left_reason || '')} · ${t.left_at ? dag(t.left_at) : ''}</div></div></div>`).join('')}</div>` : ''}
      </div>
    </div>
    <div class="col"><div class="card">
      ${act.map((x, i) => { const d = opSchopstoel(x.t); return `<div class="tr ${d ? 'danger' : ''}"><span class="rank">#${i + 1}</span><img src="${avatarUrl(x.t.look, { size: 96 })}" width="46" height="46" alt=""><div class="info"><b style="color:${darken(x.t.look?.kleur)}">${esc(x.t.name)}</b><span class="rol">${esc(x.t.role)}</span> <span class="modeltag ${modelVan(x.t)}">${MODEL_NAAM[modelVan(x.t)]}</span>${d ? '<span class="danger-tag">SCHOPSTOEL</span>' : ''}<div class="bar"><i style="width:${(x.acc ?? 0) * 100}%"></i></div><span class="mut" style="font-size:11.5px">${x.t.goed || 0} goed · ${x.t.fout || 0} fout · ${x.t.bronnen || 0} bronnen gebruikt${x.t.geschrapt ? ` · ${x.t.geschrapt}× geschrapt` : ''}</span></div><span class="score">${x.acc == null ? '–' : Math.round(x.acc * 100) + '%'}</span></div>`; }).join('')}
    </div></div>
  </div>`;
}

// ---------- 3D ZAAL ----------
let zaal = null, zaalLaden = null;
async function openZaal() {
  $('#zaal3d').classList.add('on'); document.body.classList.add('inzaal');
  if (!zaal) {
    zaalLaden ||= import('./zaal3d.js').then(m => m.maakZaal($('#zaal3d'), actieveTraders(), { bubble: $('#bubble3d'), bronChips, voorzitter: VOORZITTER, onCamera: m => document.querySelectorAll('[data-cam]').forEach(x => x.classList.toggle('on', x.dataset.cam === m)) }));
    zaal = await zaalLaden;
    speler.op(s => { zaal.update(s); renderTranscript(s); });
  }
  zaal.start(); zaal.update(speler.s);
  if (!D.demo && D.round?.status !== 'bezig') speler.speel(D.round, D.messages); // herhaling van de laatste ronde
}
function sluitZaal() { $('#zaal3d').classList.remove('on'); document.body.classList.remove('inzaal'); zaal?.stop(); }
function renderTranscript(s) {
  $('#zaalSub').textContent = `${s.spoed ? 'Spoedzitting' : 'Zitting ' + (D.round?.no ?? '')} · ${faseTekst(s)}`;
  $('#zaalLive').innerHTML = `<span class="dot red"></span>${s.spoed ? 'SPOEDZITTING' : 'LIVE'}`;
  $('#zaalLive').classList.toggle('spoedpill', !!s.spoed);
  const lijst = s.fase === 'stemming' || s.fase === 'uitslag'
    ? Object.entries(s.stemmen).map(([id, v]) => ({ trader_id: id, text: v.reden, sources: v.bronnen, stem: v.stem }))
    : s.transcript.slice().reverse();
  $('#sheetTitle').textContent = s.fase === 'stemming' || s.fase === 'uitslag' ? 'Stemmen' : 'Eerder in dit debat';
  const smal = innerWidth < 820, open = $('.sheet').classList.contains('open');
  $('#sheetCount').textContent = s.fase === 'uitslag' && s.uitslag ? s.uitslag.tekst : `${lijst.length} berichten${smal ? (open ? ' · tik om te sluiten' : ' · tik voor alles') : ''}`;
  if (s.fase === 'uitslag' && Object.keys(s.stemmen || {}).length) {
    const { voor, tegen } = argumentLijst(s);
    $('#sheetTitle').textContent = 'Argumenten na de stemming';
    $('#transcript').innerHTML = `<div class="argkol voor"><h3>Voor <b>${voor.length}</b></h3>${voor.map(argumentRij).join('')}</div><div class="argkol tegen"><h3>Tegen <b>${tegen.length}</b></h3>${tegen.map(argumentRij).join('')}</div>`;
    return;
  }
  $('#transcript').innerHTML = lijst.map(m => { const t = traderMap[m.trader_id] || { name: m.trader_id, look: {} }; return `<div class="tline ${m.action?.geschrapt ? 'geschrapt' : ''}"><img src="${avatarUrl(t.look, { size: 64 })}" width="30" height="30" alt=""><div><b style="color:${darken(t.look?.kleur)}">${esc(t.name)}</b>${m.stem ? ` <span class="tag ${esc(m.stem)}">${esc(m.stem)}</span>` : ''} <span>${esc(m.text)}</span>${m.action?.geschrapt && m.action.tekst ? `<del>${esc(m.action.tekst)}</del>` : ''}<div>${bronChips(m.sources)}</div></div></div>`; }).join('') || '<p class="mut" style="font-size:13px;padding:8px 0">De traders analyseren de bronnen…</p>';
}

// ---------- bron-popover ----------
document.addEventListener('click', e => {
  const b = e.target.closest('[data-src]');
  const pop = $('#popover');
  if (b) {
    const s = D.sources?.[b.dataset.src];
    pop.innerHTML = s ? `<div class="eyebrow" style="color:var(--iris)">Bron ${esc(s.id)} · ${esc(s.kind)}</div><p style="margin:6px 0 4px;font-weight:600">${esc(s.title)}</p><p class="mut" style="font-size:12.5px">${esc(s.publisher)} · ${dag(s.published_at)}</p>${s.url ? `<a class="btn ghost" style="margin-top:12px;min-height:42px" href="${esc(veiligeUrl(s.url))}" target="_blank" rel="noopener">Open de bron</a>` : ''}` : `<p>Bron ${esc(b.dataset.src)} niet gevonden.</p>`;
    pop.classList.add('on'); e.stopPropagation(); return;
  }
  if (!e.target.closest('#popover')) pop.classList.remove('on');
  const mf = e.target.closest('[data-markt]');
  if (mf) { marktFilter = mf.dataset.markt; tekenMarktLijst(); return; }
  const ms = e.target.closest('[data-msort]');
  if (ms) { marktSort = ms.dataset.msort; tekenMarktLijst(); return; }
  const mo = e.target.closest('[data-mopen]');
  if (mo) { marktOpen = marktOpen === mo.dataset.mopen ? null : mo.dataset.mopen; tekenMarktLijst(); return; }
  const mk = e.target.closest('[data-meld]');
  if (mk) {
    const wat = mk.dataset.meld;
    if (wat === 'weg') { zetOnthoud('hs-meld-weg', '1'); $('#meldBalk').innerHTML = ''; return; }
    mk.disabled = true; mk.textContent = 'Even geduld…';
    (wat === 'aan' ? meldingenAan() : meldingenUit()).then(verversMeldingen).catch(err => { verversMeldingen().then(() => { const m = $('#meldMelding'); if (m) m.textContent = err.message; else alert(err.message); }); });
    return;
  }
  const so = e.target.closest('[data-statusopen]');
  if (so && !e.target.closest('a.kijk')) { statusOpen = !statusOpen; toonLive(speler.s); return; }
  const to = e.target.closest('[data-tlopen]');
  if (to) { const k = to.dataset.tlopen; tlOpen.has(k) ? tlOpen.delete(k) : tlOpen.add(k); tekenTijdlijn(); return; }
  if (e.target.closest('[data-tlouder]')) { tlOuder = !tlOuder; tekenTijdlijn(); return; }
  const td = e.target.closest('[data-tldag]');
  if (td) { tlDag = Number(td.dataset.tldag); tekenTijdlijn(); return; }
  const vv = e.target.closest('[data-vraagvoorbeeld]');
  if (vv) { const i = $('#vraagIn'); if (i) { i.value = vv.dataset.vraagvoorbeeld; i.focus(); } return; }
  if (e.target.closest('[data-vsoud]')) { vsOud = !vsOud; renderVoorspel(); return; }
  const lb = e.target.closest('[data-logboek]');
  if (lb) { logboekOpen = lb.dataset.logboek === 'open'; const el = $('#logboek'); if (el) el.innerHTML = voorzittingenKaart(); if (logboekOpen) el?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  const lf = e.target.closest('[data-logf]');
  if (lf) { logFilter = lf.dataset.logf; tekenLogboek(); return; }
  const lo = e.target.closest('[data-logopen]');
  if (lo) { logOpen = Number(lo.dataset.logopen); tekenLogboek(); return; }
  const ld = e.target.closest('[data-logdebat]');
  if (ld) { ld.textContent = 'Debat laden…'; bekijkDebat(Number(ld.dataset.logdebat)).catch(err => { ld.textContent = 'Laden mislukt, probeer opnieuw'; console.error(err); }); return; }
  const k = e.target.closest('[data-bereik]');
  if (k) { bereik = k.dataset.bereik; renderPortefeuille(); }
});
$('#btnReplay').onclick = () => speler.speel(D.round, D.messages, { lus: D.demo });
document.querySelectorAll('.sheet .grip, .sheet .hd').forEach(el => el.onclick = () => { $('.sheet').classList.toggle('open'); renderTranscript(speler.s); });
document.querySelectorAll('[data-cam]').forEach(b => b.onclick = () => { zaal?.camera(b.dataset.cam); document.querySelectorAll('[data-cam]').forEach(x => x.classList.toggle('on', x === b)); });

// ---------- HET WAAROM (fase 2): elk besluit met de redenen, de rekensom, de helpers, en achteraf: was het goed? ----------
const UITKOMST = { aangenomen: ['VOOR', 'Aangenomen'], afgewezen: ['TEGEN', 'Afgewezen'], gestopt: ['TEGEN', 'Afgewezen na de eerste stemronde'], overgeslagen: ['NIKS', 'Overgeslagen'], geblokkeerd: ['GEEL', 'Tegengehouden door een regel'], voorgelegd: ['JIJ', 'Aan jou voorgelegd'] };
const besluiten = () => D?.besluiten || [];
const besluitVoorOpdracht = id => besluiten().find(b => b.opdracht_id === id);
const wat = b => `${b.actie === 'VERKOOP' ? 'Verkopen' : 'Kopen'} ${b.asset}`;
function jijZei(b) {
  const o = b.opdracht_id && (A?.opdrachten || []).find(x => x.id === b.opdracht_id);
  if (!o) return b.echt ? 'Voorgelegd voor je echte geld.' : 'Alleen met nepgeld (de proef): niet voor je echte geld.';
  if (o.status === 'uitgevoerd') return `Jij zei ja: ${o.kant === 'koop' ? 'gekocht' : 'verkocht'} voor ${eur(o.resultaat?.eur || o.bedrag)}.`;
  if (o.status === 'afgewezen') return 'Jij zei nee.';
  if (o.status === 'voorstel' && new Date(o.geldig_tot) > new Date()) return 'Wacht op jouw ja of nee.';
  if (['akkoord', 'bezig'].includes(o.status)) return 'Jij zei ja: de order wordt geplaatst.';
  if (o.status === 'geblokkeerd') return `Niet aan jou voorgelegd: ${o.reden || 'buiten je plan'}.`;
  return 'Je reageerde niet op tijd (verlopen).';
}
function besluitRij(b) {
  const [cls, tekst] = UITKOMST[b.uitkomst] || ['NIKS', b.uitkomst];
  const [bg, fg] = kleurVan(b.asset || '?');
  return `<a class="row meer-rij bsl-rij" href="#besluit/${b.id}"><div class="coin" style="background:${bg};color:${fg}">${esc(b.asset || '?')}</div><div class="nm"><b>${esc(wat(b))} <span class="tag ${cls}">${esc(tekst)}</span></b><span>${esc(String(b.reden || '').slice(0, 110))}${String(b.reden || '').length > 110 ? '…' : ''}</span></div><span class="mut">›</span></a>`;
}
// Home: "Hamerslag leerde deze week …" (paarse lamp) en de laatste 3 besluiten
function leerRegel() {
  const z = D?.state?.leren?.samenvatting;
  return z?.tekst ? `<div class="leer-regel"><span class="dot paars"></span><span><b>Hamerslag leerde deze week</b> ${esc(z.tekst)}</span></div>` : '';
}
function laatsteBesluitenKaart() {
  const l = besluiten().slice(0, 3);
  if (!l.length) return '';
  return `<span class="sectie">Wat er laatst gebeurde</span><div class="card">${l.map(besluitRij).join('')}<a class="row meer-rij" href="#besluiten"><div class="nm"><b>Alle besluiten</b><span>Met het waarom, en achteraf: was het goed?</span></div><span class="mut">›</span></a></div>`;
}
// Parlement: wat Hamerslag leerde (max 3) en een link naar alle besluiten
function leerKaart() {
  const l = D?.state?.leren;
  if (!l && !besluiten().length) return '';
  const lessen = (l?.lessen || []).slice(0, 3);
  const n = l?.nagekeken || 0;
  return `<div class="card"><div class="card-h"><h2>Wat Hamerslag leerde</h2><a class="mut" href="#besluiten" style="font-size:14px">Alle besluiten ›</a></div><div class="card-b leer">
    ${l?.samenvatting?.tekst ? `<p class="leer-regel"><span class="dot paars"></span><span>Deze week: ${esc(l.samenvatting.tekst)}</span></p>` : ''}
    ${lessen.length ? `<ul>${lessen.map(x => `<li>${x.richting > 0 ? '👍' : '⚠️'} ${esc(x.tekst)}</li>`).join('')}</ul>` : `<p class="mut">${n < 30 ? `Nog geen lessen: Hamerslag leert pas na 30 nagekeken besluiten (nu ${n}).` : 'Nog geen duidelijke patronen.'}</p>`}
    <p class="mut klein">Hij stelt alleen zijn eigen inschatting bij (hooguit 10% per week). Jouw tik, de noodrem, de verkoopgrens en je plan veranderen nooit.</p>
  </div></div>`;
}
function renderBesluiten() {
  const l = besluiten();
  $('#v-besluiten').innerHTML = `<h2 class="pagetitle">Alle besluiten</h2>
    <p class="mut lees">Elk besluit van Hamerslag, ook wat hij oversloeg. Tik op een besluit voor het waarom.</p>
    ${l.length ? `<div class="card">${l.map(besluitRij).join('')}</div>` : `<div class="card"><div class="card-b mut">${D?.besluiten === null ? 'Nog niet klaar: voer in Supabase supabase/besluiten.sql uit.' : 'Nog geen besluiten. Na de volgende zitting staat hier het eerste.'}</div></div>`}`;
}
function renderBesluit(id) {
  const b = besluiten().find(x => String(x.id) === String(id));
  const el = $('#v-besluiten');
  if (!b) { el.innerHTML = `<h2 class="pagetitle">Waarom dit besluit</h2><div class="card"><div class="card-b mut">Dit besluit is niet (meer) te vinden. <a href="#besluiten">Alle besluiten</a></div></div>`; return; }
  const [cls, tekst] = UITKOMST[b.uitkomst] || ['NIKS', b.uitkomst];
  const s = b.som, st = b.stemmen;
  const nu = koersNu(b.asset), sinds = nu && b.prijs ? nu / b.prijs - 1 : null;
  const blok = (nr, titel, inhoud) => inhoud ? `<div class="card waarom"><div class="card-h"><h2><span class="nr">${nr}</span>${titel}</h2></div><div class="card-b">${inhoud}</div></div>` : '';
  // 1. wat er besloten is
  const een = `<p class="groot"><span class="tag ${cls}">${esc(tekst)}</span></p><p>${esc(b.reden || '')}</p><p class="jij">${esc(jijZei(b))}</p><p class="mut klein">${dag(b.t)}${b.prijs ? ` · koers toen ${prijs(b.prijs)}` : ''}</p>`;
  // 2. waarom
  const twee = (b.redenen || []).length ? `<ul>${b.redenen.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : '';
  // 3. de rekensom
  let drie = '';
  if (s) {
    const keer = Math.round(s.kans * 10);
    drie = `<div class="som"><div><span>Gaat het goed</span><b class="up">+${eur(s.goed, 0)}</b></div><div><span>Gaat het mis</span><b class="dn">${eur(s.mis, 0)}</b></div><div><span>Kosten</span><b>${eur(s.kosten)}</b></div></div>
      <p>Doe je dit 10 keer, dan gaat het ongeveer ${keer} keer goed en ${10 - keer} keer mis. Gemiddeld is dat <b class="${s.verwacht >= 0 ? 'up' : 'dn'}">${s.verwacht >= 0 ? '+' : ''}${eur(s.verwacht)}</b> per keer (bij ${eur(s.bedrag, 0)}).</p>
      <p class="mut klein">Dit is een schatting uit het verleden, geen belofte.</p>`;
  }
  // 4. de helpers
  let vier = '';
  if (st) {
    vier = `<p>${st.voor} van de ${st.totaal} helpers stemden voor, ${st.nodig} nodig.${st.gestopt ? ' Na de eerste stemronde was het al duidelijk; de rest hoefde niet meer te stemmen.' : ''}</p>
      <div class="stembalk">${(st.lijst || []).map(x => `<i class="${x.stem === 'VOOR' ? 'v' : 't'}" title="${esc(x.naam)}: ${x.stem === 'VOOR' ? 'voor' : 'tegen'}"></i>`).join('')}</div>
      ${st.beste?.voor ? `<div class="arg v"><b>Beste argument voor · ${esc(st.beste.voor.naam)}</b><span>${esc(st.beste.voor.tekst)}</span></div>` : ''}
      ${st.beste?.tegen ? `<div class="arg t"><b>Beste argument tegen · ${esc(st.beste.tegen.naam)}</b><span>${esc(st.beste.tegen.tekst)}</span></div>` : ''}`;
  }
  // 5. hoe staat het nu
  const vijf = sinds != null ? `<p>${esc(b.asset)} kost nu ${prijs(nu)}: <b class="${sinds >= 0 ? 'up' : 'dn'}">${pct(sinds, 1)}</b> sinds het besluit.</p>` : '';
  // 6. achteraf
  const gedaan = ['aangenomen', 'voorgelegd'].includes(b.uitkomst);
  const oordeel = g => g == null ? '' : g ? '<span class="tag VOOR">GOEDE KEUZE</span>' : `<span class="tag TEGEN">${gedaan ? 'ACHTERAF NIET GOED' : 'GEMISTE KANS'}</span>`;
  const regels = [];
  if (b.volg?.uitkomst) regels.push(b.volg.uitkomst === 'doel' ? 'Eerst werd het doel geraakt.' : 'Eerst werd de verkoopgrens geraakt.');
  if (b.na7 != null) regels.push(`Na 7 dagen: ${pct(b.na7, 1)} ${oordeel(b.goed7)}`);
  if (b.na30 != null) regels.push(`Na 30 dagen: ${pct(b.na30, 1)} ${oordeel(b.goed30)}`);
  if (b.bij_verkoop?.tekst) regels.push(esc(b.bij_verkoop.tekst));
  const zes = regels.length ? `<ul>${regels.map(r => `<li>${r}</li>`).join('')}</ul>` : `<p class="mut">${b.soort === 'spaarpot' ? 'De spaarpot is voor de lange termijn: die beoordelen we niet na een week.' : 'Hamerslag kijkt dit na na 7 en na 30 dagen. Daar leert hij van.'}</p>`;
  el.innerHTML = `<a class="mut terug" href="#besluiten">‹ Alle besluiten</a><h2 class="pagetitle">Waarom dit besluit</h2><p class="lees"><b>${esc(wat(b))}</b></p>
    ${blok(1, 'Wat er besloten is', een)}${blok(2, 'Waarom', twee)}${blok(3, 'De rekensom', drie)}${blok(4, 'De helpers', vier)}${blok(5, 'Hoe staat het nu', vijf)}${blok(6, 'Achteraf', zes)}`;
}

// ---------- router ----------
// Onderbalk: Home · Mijn geld · Parlement · Markt · Meer (fase 3). Advies en instellingen staan onder Meer. Oude adressen (#portefeuille) blijven werken.
const KNOP_VAN = { home: 'home', echt: 'echt', parlement: 'parlement', portefeuille: 'parlement', zaal: 'parlement', traders: 'parlement', markt: 'markt', advies: 'meer', instellingen: 'meer', meer: 'meer', voorspel: 'meer', bronnen: 'meer' };
function route() {
  const h = tabVan();
  if (h === 'besluiten' || h.startsWith('besluit/')) {   // het waarom: hoort bij het parlement
    document.querySelectorAll('nav.tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === 'parlement'));
    sluitZaal();
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-besluiten'));
    h === 'besluiten' ? renderBesluiten() : renderBesluit(h.split('/')[1]);
    if (!A && h !== 'besluiten') laadAdvies().then(a => { A = a; if (tabVan() === h) renderBesluit(h.split('/')[1]); }).catch(() => {});
    scrollTo(0, 0); return;
  }
  const tab = h in KNOP_VAN ? h : 'home';
  document.querySelectorAll('nav.tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === KNOP_VAN[tab]));
  if (tab === 'zaal') { openZaal(); return; }
  sluitZaal();
  const view = tab === 'parlement' ? 'portefeuille' : tab;
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + view));
  ({ home: renderHome, echt: renderEchtPortefeuille, parlement: renderPortefeuille, portefeuille: renderPortefeuille, markt: renderMarktView, bronnen: renderBronnen, voorspel: renderVoorspel, advies: openAdvies, instellingen: renderInstellingen, meer: renderMeer, traders: renderTraders })[tab]();
  scrollTo(0, 0);
}
addEventListener('hashchange', route);
// Alleen opnieuw tekenen als de breedte verandert: iOS vuurt 'resize' af bij elke scroll (adresbalk in/uit),
// en de hele pagina opnieuw opbouwen tijdens het scrollen liet de onderbalk haperen.
let rt, laatsteBreedte = innerWidth; addEventListener('resize', () => { if (innerWidth === laatsteBreedte) return; laatsteBreedte = innerWidth; clearTimeout(rt); rt = setTimeout(() => { const h = location.hash.slice(1) || 'home'; if (h === 'home') renderHome(); if (['portefeuille', 'parlement', 'echt'].includes(h)) tekenPf(); }, 150); });

// ---------- WEDDENSCHAPPEN (Polymarket, nepgeld) ----------
// Per weddenschap in één oogopslag: waarop het geld staat (JA of NEE), hoeveel, wat het nu waard is,
// wat we krijgen als we gelijk hebben, en een link naar de markt.
const wedLink = x => x.slug ? `https://polymarket.com/market/${encodeURIComponent(x.slug)}` : 'https://polymarket.com';
function wedKaart({ kort = false } = {}) {
  const w = D.state?.wedden; if (!w) return '';
  const open = w.open || [], klaar = w.klaar || [];
  const nuVan = x => x.aandelen * (x.prijs ?? x.instap);
  const ingezet = open.reduce((a, x) => a + x.inzet, 0), nuWaard = open.reduce((a, x) => a + nuVan(x), 0);
  const resultaat = klaar.reduce((a, x) => a + (x.opbrengst || 0) - x.inzet, 0);
  const plus = x => `${x >= 0 ? '+' : '−'}${eur(Math.abs(x))}`;
  const rij = x => {
    const ja = x.uitkomst === 'JA', nu = nuVan(x), winst = nu - x.inzet;
    const onze = ja ? x.onzeKans : 100 - x.onzeKans, markt = ja ? x.marktKans : 100 - x.marktKans;
    return `<div class="wed">
      <div class="wed-kop"><span class="wed-op ${ja ? 'ja' : 'nee'}">${eur(x.inzet, 0)} op ${ja ? 'JA' : 'NEE'}</span>${x.einde ? `<span class="wed-eind">uitslag ${dagNaam(x.einde)}</span>` : ''}</div>
      <b class="wed-vraag">${esc(x.vraag)}</b>
      <div class="wed-cijfers"><span><em>Nu waard</em><b class="${winst >= 0 ? 'up' : 'dn'}">${eur(nu)}</b><small>${plus(winst)}</small></span><span><em>Als het ${ja ? 'ja' : 'nee'} wordt</em><b>${eur(x.aandelen)}</b><small>uitbetaling</small></span><span><em>Kans op ${ja ? 'ja' : 'nee'}</em><b>${onze}%</b><small>markt ${markt}%</small></span></div>
      ${!kort && x.reden ? `<p class="wed-reden">${esc(x.reden)}</p>` : ''}
      <a class="wed-link" href="${esc(wedLink(x))}" target="_blank" rel="noopener">Bekijk op Polymarket ↗</a>
    </div>`;
  };
  return `<div class="card wedkaart"><div class="card-h"><h2>Weddenschappen</h2><span class="mut" style="font-size:12px">Polymarket · nepgeld</span></div><div class="card-b">
    <div class="wed-som"><div><b>${eur(ingezet)}</b><span>ingezet in ${open.length} wed${open.length === 1 ? '' : 'den'}</span></div><div><b class="${nuWaard >= ingezet ? 'up' : 'dn'}">${eur(nuWaard)}</b><span>nu waard</span></div><div><b>${eur(Number(w.pot || 0))}</b><span>nog vrij in de wedpot</span></div></div>
    ${open.map(rij).join('') || '<p class="mut" style="font-size:13px">Nu geen weddenschappen. Het team wedt alleen als het minstens 10 procentpunt anders denkt dan de markt.</p>'}
    ${klaar.length ? `<div class="wed-af-kop"><span>Afgelopen</span><b class="${resultaat >= 0 ? 'up' : 'dn'}">${plus(resultaat)}</b></div>${klaar.slice(0, kort ? 2 : 5).map(x => `<div class="wed-af"><span class="${x.gewonnen ? 'up' : 'dn'}">${x.gewonnen ? '✓' : '✗'}</span><span>${eur(x.inzet, 0)} op ${x.uitkomst === 'JA' ? 'JA' : 'NEE'}: ${esc(x.vraag)}</span><b class="${x.gewonnen ? 'up' : 'dn'}">${plus((x.opbrengst || 0) - x.inzet)}</b></div>`).join('')}` : ''}
  </div></div>`;
}

// ---------- BRONNEN ----------

// ---------- VOORSPEL: dagvoorspelling, wereldthema's, agenda en scorebord ----------
let vsOud = false;
const RICHT = { OP: ['op', 'stijgt', '▲'], NEER: ['neer', 'zakt', '▼'], GELIJK: ['zij', 'blijft ongeveer gelijk', '◆'] };
const dagNaam = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });
const ketenHtml = (k, pijl = '→') => k.map((x, i) => `${i ? `<i>${pijl}</i>` : ''}<span>${esc(x)}</span>`).join('');
const tkChips = (w, v) => [...(w || []).map(x => `<span class="tk w">▲ ${esc(x)}</span>`), ...(v || []).map(x => `<span class="tk v">▼ ${esc(x)}</span>`)].join('');
const ketenTekst = k => (k || []).map(esc).join(' <i>→</i> ');
function themaKaart(t) {
  return `<details class="thema"><summary><b>${esc(t.onderwerp)}</b><span>${esc(t.effect)}</span>${(t.winnaars?.length || t.verliezers?.length) ? `<div class="tks">${tkChips(t.winnaars, t.verliezers)}</div>` : ''}</summary>
    ${t.keten?.length ? `<div class="sc-k">${ketenTekst(t.keten)}</div>` : ''}
    ${t.ingeprijsd || t.tegen ? `<div class="th-check">${t.ingeprijsd ? `<div><em>Al in de koers?</em> ${esc(t.ingeprijsd)}</div>` : ''}${t.tegen ? `<div><em>Wat kan het breken?</em> ${esc(t.tegen)}</div>` : ''}</div>` : ''}
  </details>`;
}
function vooruitKaart(f) {
  return `<details class="vr"><summary>
    <div class="vr-kop"><span class="vr-soort ${f.soort}">${f.soort === 'signaal' ? 'Signaal' : f.datum ? dagNaam(f.datum) : 'Agenda'}</span><b>${esc(f.gebeurtenis)}</b></div>
    <div class="vr-balk">${f.scenarios.map((c, i) => `<i class="s${i}" style="flex:${Math.max(c.kans, 12)}">${c.kans}%</i>`).join('')}</div>
    <div class="vr-leg">${f.scenarios.map((c, i) => `<span class="s${i}">${esc(c.als)}</span>`).join('')}</div></summary>
    ${f.verwachting ? `<div class="vr-verw"><em>Markt verwacht:</em> ${esc(f.verwachting)}</div>` : ''}
    ${f.wedmarkt ? `<div class="vr-verw"><em>Polymarket:</em> ${esc(f.wedmarkt)}</div>` : ''}
    <div class="vr-sc">${f.scenarios.map((c, i) => `<div class="sc s${i}"><b>${esc(c.als)} <span>${c.kans}%</span></b><div class="sc-k">${ketenTekst(c.keten)}</div>${(c.winnaars?.length || c.verliezers?.length) ? `<div class="tks">${tkChips(c.winnaars, c.verliezers)}</div>` : ''}</div>`).join('')}</div>
    ${f.vooraf ? `<div class="vr-verw"><em>Beweegt al vooraf:</em> ${esc(f.vooraf)}</div>` : ''}
  </details>`;
}
function voorspelKaart(v) {
  const [kl, wat, pijl] = RICHT[v.richting] || RICHT.GELIJK;
  const m = (D.market || []).find(x => x.symbol === v.asset), nu = m ? Number(m.price) : null;
  const delta = v.uitkomst ? Number(v.verandering) : nu && v.startprijs ? nu / Number(v.startprijs) - 1 : null;
  const [bg, fg] = kleurVan(v.asset);
  const status = v.uitkomst === 'goed' ? '<span class="vs-uit goed">✓ Uitgekomen</span>' : v.uitkomst === 'fout' ? '<span class="vs-uit fout">✗ Niet uitgekomen</span>'
    : `<span class="vs-uit loopt">Loopt tot ${new Date(v.tot).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric' })} ${tijd(v.tot)}</span>`;
  return `<div class="vs ${kl} ${v.uitkomst || ''}">
    ${v.vooruit ? `<span class="vs-voor">⏩ Vóór de gebeurtenis · ${esc(String(v.thema || '').replace(/^Vooruit: /, ''))}</span>` : ''}
    <div class="vs-r"><div class="ico" style="background:${bg};color:${fg}">${esc(v.asset)}</div><div class="vs-wat"><b>${esc(v.naam || v.asset)} ${wat}</b>${status}</div><div class="kans"><b>${v.kans}%</b><span>${v.basiskans != null ? `normaal ${v.basiskans}%` : 'kans'}</span></div></div>
    <div class="balk"><i style="width:${v.kans}%"></i></div>
    ${v.keten?.length ? `<div class="sc-k">${ketenTekst(v.keten)}</div>` : ''}
    <p>${esc(v.reden)}</p>
    <div class="vs-voet"><div class="bron">${(v.bronnen || []).map(b => `<span>${esc(b)}</span>`).join('')}</div>${delta != null ? `<span class="vs-nu ${delta >= 0 ? 'up' : 'dn'}">${v.uitkomst ? 'eind' : 'nu'} ${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(1).replace('.', ',')}%</span>` : ''}</div>
  </div>`;
}
function renderVoorspel() {
  const dagen = D.dagen || [], alle = D.voorspellingen || [];
  const vandaagNL = new Date(Date.now() + 3600e3).toISOString().slice(0, 10);
  const dag = dagen[0], vanDag = dag ? alle.filter(v => v.datum === dag.datum) : [];
  const klaar = alle.filter(v => v.uitkomst), goed = klaar.filter(v => v.uitkomst === 'goed').length;
  const trefkans = klaar.length ? goed / klaar.length : null, gemKans = klaar.length ? klaar.reduce((a, v) => a + v.kans, 0) / klaar.length / 100 : null;
  const metBasis = klaar.filter(v => v.basiskans != null), basis = metBasis.length ? metBasis.reduce((a, v) => a + v.basiskans, 0) / metBasis.length / 100 : null;
  const ouder = alle.filter(v => !dag || v.datum !== dag.datum);
  const perDag = [...new Set(ouder.map(v => v.datum))];
  // De voorspeller in het debat: gaat vanzelf aan bij 40 nagekeken én 3 punten beter dan de basiskans
  const nB = metBasis.length, trefB = nB ? metBasis.filter(v => v.uitkomst === 'goed').length / nB : 0, aan = nB >= 40 && trefB >= basis + 0.03;
  const debatHtml = `<div class="vs-debat ${aan ? 'aan' : ''}"><div class="vs-debat-r"><b>${aan ? 'Telt mee in het debat' : 'Telt nog niet mee in het debat'}</b><span>${Math.min(nB, 40)} / 40</span></div><div class="vs-voortgang"><i style="width:${Math.min(100, nB / 40 * 100)}%"></i></div><small>${aan ? 'De traders krijgen de voorspelling mee; de inzet schuift mee met de zekerheid.' : 'Vanaf 40 nagekeken voorspellingen, en alleen als hij dan beter scoort dan normaal.'}</small></div>`;
  const wedHtml = wedKaart();
  const scoreHtml = `  <div class="card"><div class="card-h"><h2>Scorebord</h2><span class="mut" style="font-size:12px">${klaar.length} nagekeken</span></div><div class="card-b">
    ${klaar.length ? `<div class="score"><div><b>${goed}/${klaar.length}</b><span>uitgekomen</span></div><div><b>${Math.round(trefkans * 100)}%</b><span>goed</span></div><div><b>${Math.round(gemKans * 100)}%</b><span>verwacht</span></div><div><b>${basis != null ? Math.round(basis * 100) + '%' : '–'}</b><span>normaal</span></div></div>
      <p class="mut vs-oordeel">${trefkans >= gemKans - 0.03 ? (trefkans > 0.55 ? 'De helpers zitten vaker goed dan een gok, en ongeveer zo vaak als ze zelf zeiden.' : 'Zo vaak goed als ze zeiden, maar nog niet beter dan kop of munt.') : 'De traders zijn zekerder dan terecht: ze zitten minder vaak goed dan ze zelf denken.'} ${klaar.length < 20 ? 'Na een paar weken zegt dit pas echt iets.' : ''} ${basis != null ? (trefkans > basis + 0.02 ? 'Ze doen het beter dan normaal (gewoon de trend volgen).' : 'Nog niet beter dan normaal (gewoon de trend volgen).') : ''}</p>`
    : '<p class="mut" style="font-size:13px">Zodra de eerste voorspellingen verlopen, zie je hier hoe vaak de helpers gelijk hadden.</p>'}
    ${debatHtml}
  </div></div>`;
  const eerderHtml = `  ${perDag.length ? `<div class="card"><button type="button" class="tl-ouder" data-vsoud style="margin:12px 16px;width:calc(100% - 32px)">${vsOud ? '▴ Inklappen' : `▾ Eerdere voorspellingen · ${perDag.length} dag${perDag.length === 1 ? '' : 'en'}`}<span>${ouder.filter(v => v.uitkomst === 'goed').length} van ${ouder.filter(v => v.uitkomst).length} uitgekomen</span></button>
    ${vsOud ? `<div class="card-b vs-blok" style="padding-top:0">${perDag.map(d => `<span class="eyebrow">${dagNaam(d)}</span>${ouder.filter(v => v.datum === d).map(voorspelKaart).join('')}`).join('')}</div>` : ''}</div>` : ''}`;
  $('#v-voorspel').innerHTML = `
  <h2 class="pagetitle">Voorspel</h2>
  ${voorspellerPauze() ? '<div class="alarm oranje"><b>De voorspeller staat op pauze</b><span>Hij was niet beter dan gewoon de trend volgen. Er komen geen nieuwe dagvoorspellingen; oude worden nog wel nagekeken.</span></div>' : ''}
  <div class="vs-pagina">
  <div class="vs-kol">
  <div class="card"><div class="card-b vs-blok">
    <div class="dv-kop"><div><h2>Dagvoorspelling</h2><small>${dag ? `${dagNaam(dag.datum)} · gemaakt om ${tijd(dag.t)} · voor de komende 1 tot 7 dagen` : 'Nog geen voorspelling'}</small></div>${dag && dag.datum !== vandaagNL ? '<span class="vb">VAN GISTEREN</span>' : ''}</div>
    ${!dag || dag.datum !== vandaagNL ? `<div class="vs-wacht">De voorspelling van vandaag komt na 14:00, vóór de Amerikaanse beurs opengaat.</div>` : ''}
    ${dag?.stemming ? `<div class="stem"><span style="font-size:20px">🌤️</span><span><b>Stemming:</b> ${esc(dag.stemming)}</span></div>` : ''}
    ${vanDag.map(voorspelKaart).join('')}
  </div></div>
  ${scoreHtml}
  ${wedHtml}
  ${eerderHtml}
  </div>
  <div class="vs-kol">
  ${dag?.vooruit?.length || dag?.agenda?.length ? `<div class="card"><div class="card-h"><h2>Wat komt eraan</h2><span class="mut" style="font-size:12px">tik voor de scenario's</span></div><div class="card-b vs-themas">${(dag.vooruit || []).map(vooruitKaart).join('')}
    ${dag.agenda?.length ? `<div class="ag kort">${dag.agenda.map(a => `<div><b>${dagNaam(a.datum)}</b><span>${esc(a.tekst)}</span></div>`).join('')}</div>` : ''}</div></div>` : ''}
  ${dag?.themas?.length ? `<div class="card"><div class="card-h"><h2>Wat speelt er in de wereld</h2><span class="mut" style="font-size:12px">tik voor de keten</span></div><div class="card-b vs-themas">${dag.themas.map(themaKaart).join('')}</div></div>` : ''}
  </div>
  <p class="mut vs-noot">Alleen voorspellen, niet handelen: zo meten we eerst of het iets oplevert. Kosten: één slimme AI-vraag per dag, ± 5 cent.</p>
  </div>`;
}

// Alle bronnen van Hamerslag, met een lampje: werkt hij nu? De motor schrijft na elke check per bron
// in state.bronStatus: { [id]: { ok, t, melding, aantal } }.
const BRONNEN_LIJST = [
  { groep: 'Koersen', id: 'coingecko', naam: 'CoinGecko', wat: 'Crypto-koersen', sleutel: true, elk: 'uur', url: 'https://www.coingecko.com' },
  { groep: 'Koersen', id: 'bitvavo', naam: 'Bitvavo', wat: 'Controle van de crypto-koersen, en reserve', sleutel: false, elk: 'uur', url: 'https://bitvavo.com' },
  { groep: 'Koersen', id: 'finnhub_koers', naam: 'Finnhub', wat: 'Koersen van aandelen, ETF\'s en goud', sleutel: true, elk: 'uur', url: 'https://finnhub.io' },
  { groep: 'Koersen', id: 'fmp', naam: 'Financial Modeling Prep', wat: 'Reserve voor aandelen en exact dividend', sleutel: true, elk: 'uur', url: 'https://financialmodelingprep.com' },
  { groep: 'Koersen', id: 'frankfurter', naam: 'ECB-wisselkoers', wat: 'Dollar naar euro (via Frankfurter)', sleutel: false, elk: 'uur', url: 'https://www.frankfurter.app' },
  { groep: 'Nieuws', id: 'finnhub_nieuws', naam: 'Finnhub nieuws', wat: 'Algemeen beurs- en cryptonieuws', sleutel: true, elk: 'uur', url: 'https://finnhub.io' },
  { groep: 'Nieuws', id: 'finnhub_bedrijf', naam: 'Nieuws per aandeel', wat: 'Nieuws over wat ze bezitten en wat beweegt (Finnhub)', sleutel: true, elk: 'uur', url: 'https://finnhub.io' },
  { groep: 'Nieuws', id: 'nos', naam: 'NOS', wat: 'Algemeen en economie', sleutel: false, elk: 'uur', url: 'https://nos.nl' },
  { groep: 'Nieuws', id: 'coindesk', naam: 'CoinDesk', wat: 'Cryptonieuws', sleutel: false, elk: 'uur', url: 'https://www.coindesk.com' },
  { groep: 'Officieel en economie', id: 'ecb', naam: 'ECB', wat: 'Persberichten en rentebesluiten', sleutel: false, elk: 'uur', url: 'https://www.ecb.europa.eu' },
  { groep: 'Officieel en economie', id: 'fed', naam: 'Federal Reserve', wat: 'Rentebesluiten van de VS', sleutel: false, elk: 'uur', url: 'https://www.federalreserve.gov' },
  { groep: 'Officieel en economie', id: 'sec', naam: 'SEC EDGAR', wat: 'Officiële meldingen van bedrijven', sleutel: false, elk: 'uur', url: 'https://www.sec.gov/edgar' },
  { groep: 'Officieel en economie', id: 'cijfers', naam: 'Cijferkalender', wat: 'Wie de komende 7 dagen kwartaalcijfers brengt (Finnhub)', sleutel: true, elk: 'uur', url: 'https://finnhub.io' },
  { groep: 'Officieel en economie', id: 'fred', naam: 'FRED', wat: 'Rente, inflatie, werkloosheid en de VIX', sleutel: true, elk: 'uur', url: 'https://fred.stlouisfed.org' },
  { groep: 'Officieel en economie', id: 'feargreed', naam: 'Fear & Greed', wat: 'Stemming op de cryptomarkt', sleutel: false, elk: 'uur', url: 'https://alternative.me/crypto/fear-and-greed-index/' },
  { groep: 'AI', id: 'anthropic', naam: 'Claude (Anthropic)', wat: 'De hersenen van de traders en de voorzitter', sleutel: true, betaald: true, elk: 'zitting', url: 'https://console.anthropic.com' },
];
// Hoe oud mag het laatste goede contact zijn voor een groen lampje?
const MAX_UUR = { '5min': 1, uur: 3, zitting: 11, dag: 50 };   // zitting: grootste gat is 5 uur, met ruimte voor een gemiste
function bronLamp(b, s) {
  if (!s) return { kleur: 'grijs', tekst: 'Nog niet gebruikt' };
  if (s.uit) return { kleur: 'grijs', tekst: s.melding || 'Niet ingesteld' };
  if (s.ok === false && (Date.now() - new Date(s.t)) / 3600e3 > 6) return { kleur: 'grijs', tekst: `Laatste poging ${geleden(s.t)} mislukt, sindsdien niet meer nodig geweest` };
  if (s.ok === false) return { kleur: 'rood', tekst: s.melding || 'Werkt niet' };
  const uur = (Date.now() - new Date(s.t)) / 3600e3;
  if (uur > MAX_UUR[b.elk]) return { kleur: 'oranje', tekst: `Laatst gelukt ${geleden(s.t)}` };
  return { kleur: 'groen', tekst: 'Actief' };
}
// Kostenmeter: wat kost elk onderdeel, en hoeveel is dat van het actief deel van je echte geld?
const ONDERDEEL_NAAM = { verkenner: 'Verkenner', debat: 'Voorstellen en debat', stemmen: 'Stemmen', advies: 'Jouw advies', spaarpot: 'Spaarpot kiezen', uitleg: 'Uitleg', leren: 'Leren', voorspeller: 'Voorspeller', overig: 'Overig' };
function kostenPerOnderdeel(k) {
  const per = Object.entries(k.onderdelen || {}).filter(([, usd]) => usd > 0).sort((a, b) => b[1] - a[1]);
  const koers = k.usdEur || 0.93, max = Math.max(...per.map(([, u]) => u), 1e-9);
  let deel = '';
  if (echtAan()) { const s = echtStand(), actief = echtDelen(s).find(d => d.naam === 'Kansen').val, ruimte = s.waarde * 0.40; deel = `<p class="mut" style="font-size:12px;margin-top:8px">Dat is ${pct(k.eur / ruimte, 1).replace('+', '')} van de ruimte voor je actief deel (30% = ${eur(ruimte, 0)})${actief > 0 ? ` en ${pct(k.eur / actief, 1).replace('+', '')} van wat er nu actief in staat (${eur(actief, 0)})` : ''}.</p>`; }
  return per.length ? `<div class="ko-lijst">${per.map(([o, usd]) => `<div class="ko-rij"><span>${ONDERDEEL_NAAM[o] || esc(o)}</span><i><u style="width:${usd / max * 100}%"></u></i><b>€${nf(usd * koers)}</b></div>`).join('')}</div>${deel}` : deel;
}
function renderBronnen() {
  const st = D.state?.bronStatus || {};
  const rijen = BRONNEN_LIJST.map(b => ({ b, s: st[b.id], l: bronLamp(b, st[b.id]) }));
  const tel = k => rijen.filter(r => r.l.kleur === k).length;
  const leeg = rijen.filter(r => !r.s).length, uit = tel('grijs') - leeg;
  const groepen = [...new Set(BRONNEN_LIJST.map(b => b.groep))];
  const laatst = Object.values(st).map(s => s?.t).filter(Boolean).sort().at(-1);
  const ELK = { '5min': 'elke 5 min', uur: 'elk uur', zitting: 'bij elke zitting (7 per dag)', dag: 'dagelijks' };
  const k = D.state?.kosten, kostPct = k ? Math.min(1, k.eur / (k.budget || 5)) : 0;
  $('#v-bronnen').innerHTML = `
  <h2 class="pagetitle">Bronnen</h2>
  <div id="meldKaart">${meldingenKaart()}</div>
  ${k ? `<div class="card"><div class="card-h"><h2>AI-kosten deze maand</h2><span class="chip ${(k.spaarstand ?? kostPct >= 0.7) ? 'dn' : ''}">${(k.spaarstand ?? kostPct >= 0.7) ? 'spaarstand' : 'normaal'}</span></div>
        <div class="card-b"><div class="kosten"><b>€${nf(k.eur)}</b><span class="mut">van €${k.budget || 5}</span></div>
        <div class="kbar"><i style="width:${kostPct * 100}%;background:${kostPct >= 0.9 ? 'var(--red)' : kostPct >= 0.7 ? 'var(--gold)' : 'var(--iris)'}"></i><s style="left:70%"></s></div>
        ${kostenPerOnderdeel(k)}
        <p class="mut" style="font-size:12px;margin-top:8px">Bij €${(k.budget || 5) - (k.reserve ?? 1)} stoppen de zittingen tot volgende maand; de laatste €${k.reserve ?? 1} blijft over voor jouw adviesvragen. Bij €${k.budget || 5} stopt alles.</p>
        ${D.state?.herhaald?.aantal && D.state.herhaald.maand === new Date().toISOString().slice(0, 7) ? `<p class="mut" style="font-size:12px;margin-top:6px">♻ Deze maand ${D.state.herhaald.aantal} keer een herhaald voorstel overgeslagen (kort geleden al afgewezen, niets veranderd): ± €${nf(D.state.herhaald.aantal * 0.045)} bespaard.</p>` : ''}</div></div>` : ''}
  <div class="card bronsamen"><div class="card-b">
    <div class="bs-top"><div class="bs-groot"><b style="${tel('groen') ? '' : 'color:var(--mut)'}">${tel('groen')}</b><span>van de ${rijen.length} actief</span></div>
    <div class="bs-chips">${tel('rood') ? `<span class="chip dn">${tel('rood')} werkt niet</span>` : ''}${tel('oranje') ? `<span class="chip" style="color:#B45309">${tel('oranje')} lang stil</span>` : ''}${uit ? `<span class="chip">${uit} niet ingesteld</span>` : ''}${leeg ? `<span class="chip">${leeg} nog niet gebruikt</span>` : ''}</div></div>
    <div class="bs-balk">${rijen.map(r => `<i class="${r.l.kleur}"></i>`).join('')}</div>
    <p class="mut" style="font-size:12.5px;margin-top:10px">${laatst ? `Laatste contact ${geleden(laatst)}. ` : 'De lampjes gaan aan na de eerste uurcheck. '}Elk uur controleert de app alle bronnen (de nieuwsreflex kijkt daarnaast elke 5 minuten). 7 keer per dag is er een zitting.</p>
  </div></div>
  <div class="grid"><div class="col">
  ${groepen.map(g => `<div class="card"><div class="card-h"><h2>${esc(g)}</h2></div>
    ${rijen.filter(r => r.b.groep === g).map(({ b, s, l }) => `<a class="bronrij" href="${esc(b.url)}" target="_blank" rel="noopener">
      <span class="lamp ${l.kleur}"></span>
      <div class="br-m"><b>${esc(b.naam)}</b><span>${esc(b.wat)}</span><small>${ELK[b.elk]} · ${b.betaald ? 'betaald uit je tegoed' : b.sleutel ? 'gratis sleutel' : 'geen sleutel'}</small></div>
      <div class="br-s ${l.kleur}"><b>${esc(l.tekst)}</b>${s?.t && l.kleur !== 'grijs' ? `<span>${tijd(s.t)}${s.aantal != null ? ' · ' + s.aantal : ''}</span>` : ''}</div></a>`).join('')}
  </div>`).join('')}
  </div></div>
  <p class="bronvermelding">Cryptokoersen: data provided by <a href="https://www.coingecko.com" target="_blank" rel="noopener">CoinGecko</a>. This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.</p>`;
}

// ---------- MIJN ADVIES (echt geld) ----------
// Vragen stellen, je echte bezit (Bitvavo + broker), je profiel en hoe betrouwbaar het parlement tot nu toe is.
// Uitvoeren: staat het aan in je profiel, dan krijg je bij koop/verkoop van crypto een knop. Pas na jouw tik plaatst de motor de order.
let A = null, advBezig = false, advTimer = null, profielOpen = false;
const ACTIE_KLEUR = { KOPEN: 'up', BIJKOPEN: 'up', VERKOPEN: 'dn', 'DEELS VERKOPEN': 'dn', HOUDEN: '', WACHTEN: '', 'NIET DOEN': '' };
const RISICO = [['voorzichtig', 'Voorzichtig', 'liever weinig schommeling'], ['gemiddeld', 'Gemiddeld', 'wat schommeling is prima'], ['avontuurlijk', 'Avontuurlijk', 'kan grote schommelingen aan']];
const HORIZON = ['minder dan 1 jaar', '1-3 jaar', '3-5 jaar', '5+ jaar'];
const advOpen = () => (A?.adviezen || []).some(a => a.status === 'wacht' || a.status === 'bezig') || (A?.opdrachten || []).some(o => o.status === 'akkoord' || o.status === 'bezig');
const tijdNL = t => new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
const herkomst = o => o.soort === 'kern' ? `${esc(o.bron || 'Spaarpot')} · spaarpot${spaarpot()[o.asset] ? `: doel ${Math.round(spaarpot()[o.asset] * 100)}% van je geld in ${esc(o.asset)}` : ''}` : o.soort === 'actief' ? `${esc(o.bron || 'Parlement')} · kans` : o.bron ? esc(o.bron) : '';
const sigTekst = x => typeof x === 'string' ? x : x?.tekst || '';
const opdrWat = o => o.kant === 'koop' ? `Koop ${eur(o.bedrag, 0)} ${o.asset}` : o.alles ? `Verkoop al je ${o.asset}` : `Verkoop ${eur(o.bedrag, 0)} ${o.asset}`;
function opdrachtBlok(o) {
  if (!o) return '';
  const verlopen = o.status === 'voorstel' && new Date(o.geldig_tot) < new Date();
  const r = o.resultaat || {};
  const regel = (cls, tekst) => `<div class="adv-opdr ${cls}"><div>${tekst}</div></div>`;
  if (o.status === 'voorstel' && !verlopen) return `<div class="adv-opdr open">
    <div><b>${esc(opdrWat(o))}</b>${herkomst(o) ? `<span class="adv-opdr-bron">${herkomst(o)}</span>` : ''}<span>op Bitvavo · market-order · knop geldig tot ${tijdNL(o.geldig_tot)}</span>${o.stop ? `<span>verkoopgrens ${prijs(o.stop)}: verkoopt vanzelf als hij zover zakt; stijgt hij, dan schuift de grens mee (hoort bij je ja)</span>` : ''}${o.signalen?.length ? `<span class="mut">Signalen: ${o.signalen.map(x => esc(sigTekst(x))).join(' · ')}</span>` : ''}${o.reden ? `<span class="mut">${esc(o.reden)}</span>` : ''}${besluitVoorOpdracht(o.id) ? `<a class="waarom-link" href="#besluit/${besluitVoorOpdracht(o.id).id}">Waarom? ›</a>` : ''}</div>
    <div class="adv-opdr-knop"><button type="button" class="nee" data-opdr="${o.id}" data-ja="0">Afwijzen</button><button type="button" class="ja" data-opdr="${o.id}" data-ja="1" data-wat="${esc(opdrWat(o))}">Uitvoeren</button></div></div>`;
  if (verlopen || o.status === 'verlopen') return regel('mut', `${esc(opdrWat(o))}: verlopen. Vraag opnieuw advies als je het nog wilt.`);
  if (o.status === 'vervangen') return regel('mut', `${esc(opdrWat(o))}: vervangen door een nieuwer advies.`);
  if (o.status === 'afgewezen') return regel('mut', `${esc(opdrWat(o))}: afgewezen.`);
  if (o.status === 'akkoord') return regel('wacht', `<span class="dot red"></span><b>${esc(opdrWat(o))}</b>: akkoord. Hamerslag plaatst de order binnen ± 5 à 15 minuten (na een laatste controle).`);
  if (o.status === 'bezig') return regel('wacht', `<span class="dot red"></span><b>${esc(opdrWat(o))}</b>: order wordt nu geplaatst…`);
  if (o.status === 'uitgevoerd') return regel('ok', `✓ <b>${o.kant === 'koop' ? 'Gekocht' : 'Verkocht'}</b>: ${nf(r.aantal || 0, r.aantal < 1 ? 6 : 4)} ${esc(o.asset)} voor ${eur(r.eur || 0)}${r.gemPrijs ? ` (${prijs(r.gemPrijs)} per stuk${r.kosten ? `, kosten ${eur(r.kosten)}` : ''})` : ''} · ${tijdNL(o.uitgevoerd_at || o.t)}${r.stopOrder ? `<br><span class="mut">Verkoopgrens ${r.stopOrder.status === 'uitgevoerd' ? 'is geraakt en verkocht' : r.stopOrder.status === 'geannuleerd' ? 'is weggehaald' : `staat op Bitvavo bij ${prijs(r.stopOrder.stop)}`}</span>` : ''}${r.stopFout ? `<br><span class="dn">Verkoopgrens plaatsen lukte niet: zet hem zelf in Bitvavo.</span>` : ''}`);
  if (o.status === 'onzeker') return regel('fout', `⚠ <b>${esc(opdrWat(o))}</b>: onbekend of dit gelukt is. Kijk in de Bitvavo-app. ${esc(o.reden || '')}`);
  return regel('fout', `<b>${esc(opdrWat(o))}</b>: niet uitgevoerd. ${esc(o.reden || '')}`);
}
const koersNu = sym => prijzen[sym] ?? A?.bezit?.posities?.find(p => p.sym === sym)?.prijs ?? null;
const bitvavoLink = sym => `https://bitvavo.com/nl/${encodeURIComponent(String(sym).toLowerCase())}/koers`;

async function openAdvies() {
  if (!A) { $('#v-advies').innerHTML = '<h2 class="pagetitle">Mijn advies</h2><div class="card"><div class="card-b mut">Laden…</div></div>'; }
  try { A = await laadAdvies(); } catch (e) { console.error(e); if (!A) { $('#v-advies').innerHTML = `<h2 class="pagetitle">Mijn advies</h2><div class="alarm oranje"><b>Mijn advies is nog niet klaar</b>Voer in Supabase de nieuwste versie van supabase/schema.sql uit (SQL Editor → Run). (${esc(e.message)})</div>`; return; } }
  renderAdvies();
  clearTimeout(advTimer);
  const peil = async () => {
    if ((location.hash || '#home') !== '#advies') return;
    if (!document.hidden && !profielOpen) { try { const oud = JSON.stringify([A.adviezen, A.opdrachten]); A = await laadAdvies(); if (JSON.stringify([A.adviezen, A.opdrachten]) !== oud) renderAdvies(); } catch {} }
    advTimer = setTimeout(peil, advOpen() ? 10000 : 60000);
  };
  advTimer = setTimeout(peil, advOpen() ? 10000 : 60000);
}

function adviesActie(x, a, i) {
  const o = (A.opdrachten || []).filter(o => o.advies_id === a?.id && o.actie_nr === i).sort((p, q) => q.id - p.id)[0];
  const nu = koersNu(x.asset), sinds = nu && x.prijsBijAdvies ? nu / x.prijsBijAdvies - 1 : null;
  const waar = x.waar === 'Bitvavo' ? `<a href="${bitvavoLink(x.asset)}" target="_blank" rel="noopener">op Bitvavo ↗</a>` : 'bij je broker';
  return `<div class="adv-actie">
    <div class="adv-a-kop"><span class="adv-badge ${ACTIE_KLEUR[x.actie] ?? ''}">${esc(x.actie)}</span><b>${x.bedrag ? eur(x.bedrag, 0) + ' ' : ''}${esc(x.asset || '')}</b><span class="mut">${x.asset && x.actie !== 'NIET DOEN' ? waar : ''}</span></div>
    ${x.hoe ? `<p>${esc(x.hoe)}${x.termijn ? ` · ${esc(x.termijn)}` : ''}</p>` : ''}
    ${x.stopLoss || x.doel || sinds != null ? `<div class="adv-grenzen">${x.stopLoss ? `<span>Verkoopgrens <b>${prijs(x.stopLoss)}</b></span>` : ''}${x.doel ? `<span>Doel <b>${prijs(x.doel)}</b></span>` : ''}${sinds != null ? `<span>Sinds advies <b class="${sinds >= 0 ? 'up' : 'dn'}">${pct(sinds, 1)}</b></span>` : ''}</div>` : ''}
    ${opdrachtBlok(o)}
  </div>`;
}
function adviesKaart(a, open) {
  const k = a.antwoord, seintje = a.soort === 'seintje';
  const status = a.status === 'wacht' || a.status === 'bezig' ? `<div class="adv-wacht"><span class="dot red"></span>${a.status === 'bezig' ? 'Wordt nu beantwoord…' : 'Staat klaar, antwoord binnen ± 5 minuten'}</div>`
    : a.status !== 'klaar' ? `<div class="adv-wacht dn">${a.status === 'geweigerd' ? 'Niet beantwoord' : 'Mislukt'}: ${esc(a.reden || 'onbekende fout')}</div>` : '';
  if (!k) return `<div class="card adv"><div class="card-b"><div class="adv-vraag">${seintje ? '<span class="adv-sein">Seintje</span>' : ''}<b>${esc(a.vraag)}</b><small>${geleden(a.t)}</small></div>${status}</div></div>`;
  return `<details class="card adv" ${open ? 'open' : ''}><summary class="card-b">
    <div class="adv-vraag">${seintje ? '<span class="adv-sein">Seintje</span>' : ''}<span>${esc(a.vraag)}</span><small>${geleden(a.t)}</small></div>
    <div class="adv-kop"><b>${esc(k.kop || 'Advies')}</b>${k.zekerheid ? `<span class="adv-zeker"><i style="width:${k.zekerheid}%"></i><em>${k.zekerheid}% zeker</em></span>` : ''}</div>
    <p class="adv-kort">${esc(k.kort)}</p>${(A.opdrachten || []).some(o => o.advies_id === a.id && o.status === 'voorstel' && new Date(o.geldig_tot) > new Date()) ? '<span class="adv-sein knop">Wacht op jouw akkoord</span>' : ''}</summary>
    <div class="card-b adv-body">
      ${(k.acties || []).map((x, i) => adviesActie(x, a, i)).join('')}
      ${k.waarom?.length ? `<h4>Waarom</h4><ul>${k.waarom.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
      ${k.parlement ? `<h4>Het parlement</h4><p>${esc(k.parlement)}</p>` : ''}
      ${k.risico ? `<h4>Wat kan er misgaan</h4><p>${esc(k.risico)}</p>` : ''}
      ${k.fout_als ? `<h4>Dit advies klopt niet meer als</h4><p>${esc(k.fout_als)}</p>` : ''}
      ${k.spreiding ? `<h4>Je verdeling</h4><p>${esc(k.spreiding)}</p>` : ''}
    </div></details>`;
}
function bezitKaart() {
  const b = A.bezit, bv = b?.bitvavo;
  const status = !b ? 'Je bezit verschijnt hier binnen 5 minuten na het koppelen.'
    : bv?.aan === false ? 'Bitvavo is niet gekoppeld. Zie de uitleg hieronder, of vul je bezit zelf in bij je profiel.'
    : bv?.ok === false ? `Bitvavo gaf een fout: ${esc(bv.fout || '')}. Je ziet de laatst bekende stand.`
    : `Bitvavo bijgewerkt ${geleden(bv?.t || b.t)}${A.profiel?.uitvoeren ? " · Uitvoeren aan" : " · alleen lezen"}`;
  const pos = b?.posities || [];
  return `<div class="card"><div class="card-h"><h2>Mijn bezit</h2><span class="chip">echt geld</span></div><div class="card-b">
    ${b ? `<div class="adv-tot"><div><b>${eur(b.totaal || 0)}</b><span>totaal</span></div><div><b>${eur(b.belegd || 0)}</b><span>belegd</span></div><div><b>${eur(bv?.eur || 0)}</b><span>vrij op Bitvavo</span></div></div>` : ''}
    ${pos.map(p => { const [bg, fg] = kleurVan(p.sym); return `<div class="adv-pos"><div class="ico" style="background:${bg};color:${fg}">${esc(p.sym)}</div><div class="adv-pos-m"><b>${esc(p.naam || p.sym)}</b><span>${esc(p.waar)} · ${nf(p.aantal, p.aantal < 1 ? 6 : 2)} stuks${p.gemPrijs ? ` · gekocht ${prijs(p.gemPrijs)}` : ''}</span></div><div class="adv-pos-r"><b>${p.waarde != null ? eur(p.waarde) : '–'}</b>${p.winst != null ? `<span class="${p.winst >= 0 ? 'up' : 'dn'}">${pct(p.winst, 1)}</span>` : p.chg24h != null ? `<span class="mut">24u ${pct(p.chg24h, 1)}</span>` : ''}</div></div>`; }).join('') || '<p class="mut" style="font-size:13px">Nog geen bezit bekend.</p>'}
    <p class="mut adv-klein">${status}</p>
  </div></div>`;
}
function betrouwbaarKaart() {
  const goed = D.traders.reduce((a, t) => a + (t.goed || 0), 0), fout = D.traders.reduce((a, t) => a + (t.fout || 0), 0);
  const vs = (D.voorspellingen || []).filter(v => v.uitkomst), vsGoed = vs.filter(v => v.uitkomst === 'goed').length;
  const regel = (naam, g, n, uitleg) => `<div class="adv-betr"><div><b>${naam}</b><span>${uitleg}</span></div><b class="${n >= 20 && g / n >= 0.55 ? 'up' : ''}">${n ? Math.round(g / n * 100) + '%' : '–'}</b></div>`;
  return `<div class="card"><div class="card-h"><h2>Hoe betrouwbaar?</h2></div><div class="card-b">
    ${regel('Stemmen van het parlement', goed, goed + fout, `${goed + fout} stemmen beoordeeld na 3 dagen`)}
    ${regel('Dagvoorspellingen', vsGoed, vs.length, `${vs.length} voorspellingen nagekeken`)}
    <p class="mut adv-klein">50% is kop of munt. Pas na honderden beoordelingen zegt dit echt iets. ${goed + fout < 100 ? 'Nu is het nog te vroeg om er blind op te vertrouwen.' : ''}</p>
  </div></div>`;
}
function profielKaart() {
  // Simpel (oma-test): alleen wat jij echt moet kiezen. De rest (inleg, plan, grenzen) regelt Hamerslag zelf.
  const p = A.profiel || {};
  return `<details class="card" id="profielKaart" ${profielOpen || !p.risico ? 'open' : ''}><summary class="card-h"><h2>Mijn instellingen</h2><span class="mut" style="font-size:14px">${p.risico ? `${esc(p.risico)} · max ${eur(Number(p.maxPerOrder) || 500, 0)} per order` : 'vul dit eerst in'}</span></summary>
    <form class="card-b adv-form oma-form" id="profielForm" novalidate>
      <label>Hoeveel mag één order hoogstens zijn? (€) <input name="maxPerOrder" type="number" inputmode="numeric" min="5" step="any" value="${esc(p.maxPerOrder ?? 500)}"></label>
      <fieldset><legend>Hoeveel risico kun je aan?</legend>${RISICO.map(([k, l, u]) => `<label class="adv-keus"><input type="radio" name="risico" value="${k}" ${(p.risico || 'gemiddeld') === k ? 'checked' : ''}><b>${l}</b><span>${u}</span></label>`).join('')}</fieldset>
      <label class="adv-check"><input type="checkbox" name="uitvoeren" ${p.uitvoeren === true ? 'checked' : ''}> <span><b>Uitvoeren-knop</b>: pas na mijn tik koopt of verkoopt Hamerslag op Bitvavo. Uitzetten = noodstop.</span></label>
      <label class="adv-check"><input type="checkbox" name="parlement" ${p.parlement === true ? 'checked' : ''}> <span><b>Stuur aangenomen voorstellen</b> van het parlement ook naar mij ("wil je dit ook?").</span></label>
      <label class="adv-check"><input type="checkbox" name="seintjes" ${p.seintjes !== false ? 'checked' : ''}> <span><b>Stuur me seintjes</b>: harde daling, verkoopgrens geraakt, ernstig nieuws.</span></label>
      <button class="btn" type="submit">Bewaren</button><span class="adv-klein" id="profielMelding" role="status"></span>
    </form></details>`;
}
function koppelProfiel(naBewaren) {
  const pk = $('#profielKaart'); if (!pk) return; pk.ontoggle = () => { profielOpen = pk.open; };
  $('#profielForm').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, m = $('#profielMelding');
    const max = Math.round(Number(String(f.maxPerOrder.value).replace(',', '.')));
    if (!(max >= 5)) { m.textContent = 'Vul bij "hoogstens per order" een bedrag in van minstens €5.'; m.className = 'adv-klein dn'; return; }
    // de oude velden (inleg, broker-bezit, …) blijven gewoon bewaard
    const data = { ...(A.profiel || {}), risico: f.risico.value || 'gemiddeld', maxPerOrder: max, seintjes: f.seintjes.checked, uitvoeren: f.uitvoeren.checked, parlement: f.parlement.checked };
    if (data.uitvoeren && !A.profiel?.uitvoeren && !confirm('Uitvoeren aanzetten?\n\nJe krijgt dan bij koop- en verkoopadvies voor crypto een knop. Druk je op Uitvoeren, dan koopt of verkoopt Hamerslag met ECHT geld op Bitvavo (binnen je grenzen).')) return;
    if (data.parlement && !A.profiel?.parlement && !confirm('Aangenomen voorstellen ook naar jou sturen?\n\nHet parlement oefent met nepgeld. Wordt een voorstel aangenomen, dan krijg je de vraag "wil je dit ook?". Pas na jouw tik koopt Hamerslag met je echte geld.')) return;
    m.textContent = 'Bewaren…'; m.className = 'adv-klein';
    try { await bewaarProfiel(data); A.profiel = data; profielOpen = false; m.textContent = 'Bewaard.'; m.className = 'adv-klein up'; setTimeout(naBewaren, 900); }
    catch (err) { m.textContent = 'Bewaren lukte niet: ' + (err.message || ''); m.className = 'adv-klein dn'; }
  };
}
// Instellingen: een eigen, simpele pagina (Meer → Instellingen)
async function renderInstellingen() {
  const el = $('#v-instellingen');
  if (!A) { el.innerHTML = '<h2 class="pagetitle">Instellingen</h2><div class="card"><div class="card-b mut">Laden…</div></div>'; try { A = await laadAdvies(); } catch (e) { el.innerHTML = `<h2 class="pagetitle">Instellingen</h2><div class="alarm oranje"><b>Laden lukte niet</b>${esc(e.message)}</div>`; return; } }
  profielOpen = true;
  el.innerHTML = `<h2 class="pagetitle">Instellingen</h2>${profielKaart()}<div id="mfaKaart"></div>`;
  koppelProfiel(renderInstellingen);
  tekenMfa();
}
// Tweestapsverificatie aan/uit (Meer → Instellingen)
async function tekenMfa(stap = null) {
  const el = $('#mfaKaart'); if (!el) return;
  const kaart = inhoud => `<div class="card oma"><div class="card-h"><h2>Inloggen met code-app</h2></div><div class="card-b oma-form">${inhoud}</div></div>`;
  if (!isLive()) { el.innerHTML = kaart('<p class="mut">Werkt alleen in de echte app (niet in de demo).</p>'); return; }
  let m; try { m = await mfaStand(); } catch (e) { el.innerHTML = kaart(`<p class="dn">Kon de stand niet ophalen: ${esc(e.message)}</p>`); return; }
  if (stap) {   // bezig met aanzetten: QR-code laten scannen
    el.innerHTML = kaart(`<p>1. Open je code-app (bijv. Google Authenticator of Microsoft Authenticator) en scan deze code:</p>
      <img src="${esc(stap.qr)}" alt="QR-code voor je code-app" style="width:200px;height:200px;background:#fff;border-radius:12px;align-self:center">
      <p class="mut klein">Lukt scannen niet (je zit op dezelfde telefoon)? Kies in de app "sleutel invoeren" en typ: <b style="word-break:break-all;font-family:var(--mono)">${esc(stap.geheim)}</b></p>
      <label>2. Typ de 6 cijfers die de app nu laat zien <input id="mfaNieuw" inputmode="numeric" autocomplete="one-time-code" maxlength="6" style="font-size:22px;letter-spacing:.3em;text-align:center;min-height:56px;width:100%;margin-top:6px;border-radius:12px;border:1px solid var(--line2)"></label>
      <button class="btn" id="mfaBevestig" type="button">Aanzetten</button><span id="mfaMeld" role="status"></span>`);
    $('#mfaBevestig').onclick = async () => {
      const meld = $('#mfaMeld'); meld.textContent = 'Controleren…'; meld.className = '';
      try { await mfaCode(stap.id, $('#mfaNieuw').value); meld.textContent = 'Aan! Voortaan vraagt Hamerslag bij het inloggen ook om de code.'; meld.className = 'up'; setTimeout(() => tekenMfa(), 1500); }
      catch { meld.textContent = 'Die code klopt niet. Typ de nieuwste code uit de app.'; meld.className = 'dn'; }
    };
    return;
  }
  if (m.stand === 'uit') {
    el.innerHTML = kaart(`<p>Staat <b>uit</b>. Zet het aan: dan heb je naast je wachtwoord ook de 6 cijfers uit een code-app op je telefoon nodig. Zo kan niemand met alleen je wachtwoord bij je geld-knoppen.</p><button class="btn" id="mfaAan" type="button">Code-app instellen</button><span id="mfaMeld" role="status"></span>`);
    $('#mfaAan').onclick = async () => { try { tekenMfa(await mfaAanmelden()); } catch (e) { $('#mfaMeld').textContent = 'Lukte niet: ' + e.message; $('#mfaMeld').className = 'dn'; } };
  } else {
    el.innerHTML = kaart(`<p><span class="tag VOOR">AAN</span> Bij het inloggen vraagt Hamerslag om de code uit je code-app.</p><button class="btn uit" id="mfaWeg" type="button">Uitzetten</button><span id="mfaMeld" role="status"></span>`);
    $('#mfaWeg').onclick = async () => {
      if (!confirm('Code-app uitzetten?\n\nDaarna is alleen je wachtwoord genoeg om in te loggen.')) return;
      try { await mfaUit(m.factor.id); tekenMfa(); } catch (e) { $('#mfaMeld').textContent = 'Lukte niet: ' + e.message; $('#mfaMeld').className = 'dn'; }
    };
  }
}
function renderAdvies() {
  if (!A) return;
  const lijst = A.adviezen || [];
  $('#v-advies').innerHTML = `
  <h2 class="pagetitle">Mijn advies</h2>
  <div class="adv-let"><b>Echt geld, dus let op.</b> Dit is advies van AI, geen erkend financieel adviseur. Beleg alleen geld dat je kunt missen. ${A.profiel?.uitvoeren ? 'Hamerslag plaatst alleen een order als jij op <b>Uitvoeren</b> drukt, binnen je grenzen. Aandelen en ETF\'s doe je zelf bij je broker.' : 'Hamerslag koopt of verkoopt niets zelf: jij beslist in Bitvavo of bij je broker. (Wil je een knop Uitvoeren? Zet het aan in je profiel.)'}</div>
  ${wachtKaart(openVoorstellen().filter(o => !o.advies_id))}
  ${A.opdrachten === null ? '<div class="alarm oranje"><b>Uitvoeren is nog niet klaar</b>Voer in Supabase de nieuwste versie van supabase/schema.sql uit (de tabel opdrachten ontbreekt).</div>' : ''}
  <div class="card vraag"><div class="card-b">
    <div class="vr-kop"><b>Vraag advies</b><span>Over je eigen geld, antwoord binnen ± 5 minuten</span></div>
    <form class="vr-in" id="advForm"><input id="advIn" maxlength="500" placeholder="Ik heb €200, wat zal ik kopen?" aria-label="Vraag voor je advies" autocomplete="off"><button type="submit" ${advBezig ? 'disabled' : ''}>${advBezig ? 'Versturen…' : 'Vraag'}</button></form>
    <div class="vr-chips">${[['€200 beleggen', 'Ik heb €200 om te beleggen. Wat zal ik kopen?'], ['Iets verkopen?', 'Moet ik iets van mijn bezit verkopen?'], ['Bitcoin nu?', 'Is dit een goed moment om Bitcoin te kopen?'], ['Mijn verdeling', 'Is mijn verdeling verstandig, of moet ik iets aanpassen?']].map(([l, q]) => `<button type="button" data-advvoorbeeld="${esc(q)}">${l}</button>`).join('')}</div>
    <div class="vr-voet" id="advMelding">${A.profiel?.risico ? '' : 'Tip: vul eerst je profiel in (hieronder), dan past het advies bij jou.'}</div>
  </div></div>
  <div class="grid"><div class="col">
    ${lijst.length ? lijst.map((a, i) => adviesKaart(a, i === 0)).join('') : '<div class="card"><div class="card-b mut">Nog geen adviezen. Stel hierboven je eerste vraag.</div></div>'}
  </div><div class="col">
    ${bezitKaart()}
    ${betrouwbaarKaart()}
    <a class="card row meer-rij" href="#instellingen"><div class="nm"><b>Mijn instellingen</b><span>Max per order, risico, Uitvoeren, seintjes</span></div><span class="mut">›</span></a>
    ${A.bezit?.bitvavo?.aan ? '' : `<details class="card"><summary class="card-h"><h2>Bitvavo koppelen</h2><span class="mut" style="font-size:12px">API-sleutel</span></summary><div class="card-b adv-uitleg"><ol>
      <li>Open Bitvavo → <b>Instellingen → API</b> → nieuwe sleutel.</li>
      <li>Zet <b>"Inzien"</b> aan, en <b>"Handelen"</b> alleen als je de knop Uitvoeren wilt. <b>"Opnemen" nooit.</b></li>
      <li>Zet de sleutel in GitHub (Settings → Secrets → Actions) als <b>BITVAVO_KEY</b> en het geheim als <b>BITVAVO_SECRET</b>.</li>
      <li>Binnen 5 minuten staat je bezit hier. De controle-taak laat zien of de sleutel mag handelen.</li></ol></div></details>`}
  </div></div>`;
  koppelAdvies();
}
function koppelOpdrachten(daarna) {
  document.querySelectorAll('[data-opdr]').forEach(b => b.onclick = async () => {
    const ja = b.dataset.ja === '1';
    if (ja && !confirm(`${b.dataset.wat} op Bitvavo, met echt geld.\n\nHamerslag controleert de koers en je grenzen nog één keer en plaatst de order binnen ± 5 à 15 minuten. Doorgaan?`)) return;
    b.parentElement.querySelectorAll('button').forEach(x => x.disabled = true);
    try { await beslisOpdracht(Number(b.dataset.opdr), ja); }
    catch (err) { alert(err.message || 'Dat lukte niet.'); }
    try { A = await laadAdvies(); } catch {}
    daarna(ja);
  });
}
function koppelAdvies() {
  document.querySelectorAll('[data-advvoorbeeld]').forEach(b => b.onclick = () => { $('#advIn').value = b.dataset.advvoorbeeld; $('#advIn').focus(); });
  $('#advForm').onsubmit = async e => {
    e.preventDefault();
    const tekst = $('#advIn').value.trim(), meld = $('#advMelding');
    if (tekst.length < 3) { meld.textContent = 'Typ eerst een vraag.'; return; }
    advBezig = true; e.target.querySelector('button').disabled = true;
    try { await stelAdviesVraag(tekst); A = await laadAdvies(); advBezig = false; renderAdvies(); $('#advMelding').textContent = 'Verstuurd. Je krijgt een melding zodra het advies klaar is.'; openAdvies(); }
    catch (err) { advBezig = false; e.target.querySelector('button').disabled = false; meld.textContent = 'Versturen lukte niet. Probeer het opnieuw.'; console.error(err); }
  };
  koppelOpdrachten(ja => { renderAdvies(); if (ja) openAdvies(); });
  koppelProfiel(renderAdvies);
}

// ---------- start ----------
let advTel = 0;
async function start() {
  [D, A] = await Promise.all([laad(), laadAdvies().catch(() => null)]); bereken(); window.__D = D;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(verversMeldingen).catch(() => {});
  $('#demoTag').hidden = !D.demo;
  $('#sub').textContent = `${actieveTraders().length} AI-helpers · ${echtAan() ? 'je crypto-beheerder' : 'nepgeld'}${D.demo ? ' · voorbeelddata' : ''}`;
  renderBreaking();
  speler.op(s => { if (tabVan() === 'parlement') updateMini(s); });
  if (D.demo) speler.speel(D.round, D.messages, { lus: true });
  else if (D.round?.status === 'bezig') speler.speel(D.round, D.messages);
  else speler.eindstand(D.round, D.messages);
  route();
  setInterval(tikStatus, 1000); tikStatus();
  setInterval(() => toonLive(speler.s), 20000);
  const peil = async () => {
    let wacht = 30000;
    if (!D.demo && !document.hidden) {
      try {
        const n = await laadNu();
        if (n) {
          D.live = n.live; D.vragen = n.vragen || D.vragen;
          if (n.nieuweCheck) { D.voorzittingen = n.voorzittingen; if (tabVan() === 'parlement') tekenTijdlijn(); } toonLive(speler.s);
          if (n.live || isBezig()) wacht = 5000;
        }
      } catch {}
      // echt geld: nieuwe voorstellen of uitgevoerde orders meteen op Home en Portefeuille
      if (A && ++advTel % 2 === 0) try {
        const oud = JSON.stringify([A.opdrachten, A.bezit?.t]); A = await laadAdvies();
        const h = location.hash || '#home';
        if (JSON.stringify([A.opdrachten, A.bezit?.t]) !== oud && (h === '#home' || h === '#echt') && !document.querySelector('.adv-opdr button:disabled')) route();
      } catch {}
    }
    setTimeout(peil, wacht);
  };
  setTimeout(peil, 5000);

  let herlaad;
  await abonneer({
    onMessage: async m => {
      if (m.round_id !== D.round?.id) {
        D.round = { id: m.round_id, no: (D.round?.no || 0) + 1, status: 'bezig' };
        D.messages = []; D.sources = await bronnenVoorRonde(m.round_id); speler.reset(D.round);
      }
      D.messages.push(m); speler.voegToe(m);
    },
    onRound: r => {
      if (r.id === D.round?.id) Object.assign(D.round, r);
      if (r.status === 'klaar') { clearTimeout(herlaad); herlaad = setTimeout(async () => { const n = await laad(); Object.assign(D, { ...n, round: D.round, messages: D.messages, sources: D.sources }); bereken(); renderBreaking(); route(); }, 4000); }
    },
    onMarket: m => { const i = D.market.findIndex(x => x.symbol === m.symbol); i >= 0 ? (D.market[i] = m) : D.market.push(m); bereken(); renderMarkt(); if (location.hash === '#markt') renderMarktView(); },
  });
}

// Na het wachtwoord: staat tweestapsverificatie aan, dan eerst de 6 cijfers uit de code-app
async function naInloggen() {
  let m = null;
  try { m = await mfaStand(); } catch (e) { console.error(e); }
  if (m?.stand !== 'nodig') { start(); return; }
  $('#mfa').hidden = false; $('#mfaIn').focus();
  $('#mfaUitlog').onclick = async () => { await logout(); location.reload(); };
  $('#mfaForm').onsubmit = async e => {
    e.preventDefault(); const err = $('#mfaErr'); err.textContent = '';
    const b = e.target.querySelector('button[type=submit]'); b.disabled = true; b.textContent = 'Controleren…';
    try { await mfaCode(m.factor.id, $('#mfaIn').value); $('#mfa').hidden = true; start(); }
    catch (x) { err.textContent = 'Die code klopt niet (of is verlopen). Probeer de nieuwe code.'; $('#mfaIn').value = ''; $('#mfaIn').focus(); }
    b.disabled = false; b.textContent = 'Verder';
  };
}
(async function boot() {
  if (isLive() && !(await session())) {
    $('#login').hidden = false;
    $('#loginForm').onsubmit = async e => {
      e.preventDefault(); $('#loginErr').textContent = '';
      try { await login($('#em').value, $('#pw').value); $('#login').hidden = true; naInloggen(); }
      catch (err) { $('#loginErr').textContent = 'Inloggen mislukt: ' + (err.message || 'controleer je gegevens'); }
    };
    return;
  }
  if (isLive()) { const m = await mfaStand().catch(() => null); if (m?.stand === 'nodig') { naInloggen(); return; } }
  start().catch(e => { console.error(e); $('#status').textContent = 'Fout bij laden'; $('#v-home').classList.add('on'); $('#v-home').innerHTML = `<div class="card"><div class="card-b">Kon de data niet laden: ${esc(e.message)}</div></div>`; });
})();
