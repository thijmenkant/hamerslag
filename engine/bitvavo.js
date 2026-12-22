// Jouw echte Bitvavo-account. Lezen: saldo en aankopen. Handelen: ALLEEN een order die jij in de app
// met 'Uitvoeren' goedkeurde (zie uitvoeren.js). Hamerslag kan nooit geld of munten opnemen.
// Sleutel in Bitvavo (Instellingen → API): "Inzien" aan, "Handelen" alleen als je Uitvoeren wilt, "Opnemen" ALTIJD uit.
// Zet hem als geheim BITVAVO_KEY en BITVAVO_SECRET in GitHub.
import crypto from 'node:crypto';
import { env } from './config.js';

const BASIS = 'https://api.bitvavo.com';

export const heeftBitvavo = () => !!(env('BITVAVO_KEY') && env('BITVAVO_SECRET'));

// Handtekening volgens de Bitvavo-documentatie: HMAC-SHA256 (hex) over tijd + methode + pad (met /v2 en eventuele ?query) + body
export function handtekening(secret, tijd, methode, pad, body = '') {
  return crypto.createHmac('sha256', secret).update(`${tijd}${methode}${pad}${body}`).digest('hex');
}

// Fout van Bitvavo zelf (er kwam een antwoord): .status en .code. Kwam er geen antwoord (time-out, netwerk), dan .geenAntwoord.
export class BitvavoFout extends Error {}

export async function bitvavoVerzoek(methode, pad, body, { key = env('BITVAVO_KEY'), secret = env('BITVAVO_SECRET'), haal = globalThis.fetch, nu = Date.now() } = {}) {
  if (!key || !secret) throw new BitvavoFout('geen BITVAVO_KEY/BITVAVO_SECRET');
  const tijd = String(nu), tekst = body === undefined ? '' : JSON.stringify(body);   // precies dezelfde tekst ondertekenen als versturen
  let r;
  try {
    r = await haal(BASIS + pad, {
      method: methode,
      headers: { 'Bitvavo-Access-Key': key, 'Bitvavo-Access-Timestamp': tijd, 'Bitvavo-Access-Signature': handtekening(secret, tijd, methode, pad, tekst), 'Bitvavo-Access-Window': '20000', ...(tekst ? { 'content-type': 'application/json' } : {}) },
      body: tekst || undefined,
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) { const f = new BitvavoFout(`Bitvavo niet bereikbaar: ${e.message}`); f.geenAntwoord = true; throw f; }
  const j = await r.json().catch(() => null);
  if (!r.ok) { const f = new BitvavoFout(`Bitvavo ${r.status}${j?.errorCode ? ` (code ${j.errorCode})` : ''}: ${String(j?.error || 'onbekende fout').slice(0, 160)}`); f.status = r.status; f.code = j?.errorCode; throw f; }
  return j;
}
export const bitvavoLees = (pad, opts) => bitvavoVerzoek('GET', pad, undefined, opts);

// Marktgegevens (openbaar): minimum per order, decimalen, of er gehandeld wordt
export async function bitvavoMarkt(markt, { haal = globalThis.fetch } = {}) {
  const r = await haal(`${BASIS}/v2/markets?market=${encodeURIComponent(markt)}`, { signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => null);
  const m = Array.isArray(j) ? j[0] : j;
  if (!r.ok || !m?.market) throw new BitvavoFout(`Bitvavo kent markt ${markt} niet`);
  return { markt: m.market, status: m.status, minEur: Number(m.minOrderInQuoteAsset || 5), minAantal: Number(m.minOrderInBaseAsset || 0), aantalDecimalen: Number(m.quantityDecimals ?? 8), eurDecimalen: Number(m.notionalDecimals ?? 2), tick: Number(m.tickSize || 0) || null };
}

// Naar beneden afronden op n decimalen (nooit meer kopen/verkopen dan bedoeld), als tekst zoals Bitvavo wil
export const omlaag = (v, n) => { const f = 10 ** n; return (Math.floor(Number(v) * f + 1e-9) / f).toFixed(n); };

// Een market-order. Kopen: eur (bedrag in euro). Verkopen: eur, of aantal (munten, bijv. alles).
// clientOrderId (UUID) maakt dubbel plaatsen onmogelijk; operatorId is verplicht bij Bitvavo.
export async function plaatsOrder({ markt, kant, eur, aantal, info, clientOrderId, operatorId, ...opts }) {
  const body = { market: markt, side: kant === 'koop' ? 'buy' : 'sell', orderType: 'market', clientOrderId, operatorId };
  if (aantal != null) body.amount = omlaag(aantal, info.aantalDecimalen);
  else body.amountQuote = omlaag(eur, info.eurDecimalen);
  const j = await bitvavoVerzoek('POST', '/v2/order', body, opts);
  const gevuld = Number(j?.filledAmount || 0), gevuldEur = Number(j?.filledAmountQuote || 0);
  return { orderId: j?.orderId, status: j?.status, aantal: gevuld, eur: gevuldEur, gemPrijs: gevuld > 0 ? gevuldEur / gevuld : null, kosten: Number(j?.feePaid || 0), kostenMunt: j?.feeCurrency || null, verstuurd: body };
}

// Saldo per munt: [{ sym, aantal, vrij, inOrder }]. EUR is je vrije geld op Bitvavo.
export async function bitvavoSaldo(opts = {}) {
  const j = await bitvavoLees('/v2/balance', opts);
  if (!Array.isArray(j)) throw new Error('Bitvavo: onverwacht antwoord op saldo');
  return j.map(b => ({ sym: String(b.symbol || '').toUpperCase(), aantal: Number(b.available || 0) + Number(b.inOrder || 0), vrij: Number(b.available || 0), inOrder: Number(b.inOrder || 0) }))
    .filter(b => b.sym && b.aantal > 0);
}

// Gemiddelde aankoopprijs per munt, uit je transactiegeschiedenis (kopen, verkopen, staking).
// Methode: gemiddelde kostprijs. Verkopen verlagen het aantal en de inleg naar rato; staking komt erbij voor €0.
// Lukt het niet (andere velden, te veel pagina's), dan gewoon geen aankoopprijs: het advies werkt ook zonder.
export function kostprijzen(items) {
  const per = {};
  const eur = c => String(c || '').toUpperCase() === 'EUR';
  const sorted = [...items].sort((a, b) => String(a.executedAt || '').localeCompare(String(b.executedAt || '')));
  for (const it of sorted) {
    const type = String(it.type || '').toLowerCase();
    const ontvangen = String(it.receivedCurrency || '').toUpperCase(), verstuurd = String(it.sentCurrency || '').toUpperCase();
    const fee = eur(it.feesCurrency) ? Number(it.feesAmount || 0) : 0;
    if ((type === 'buy' || type === 'convert_buy') && eur(verstuurd) && ontvangen) {
      const p = per[ontvangen] ||= { aantal: 0, inleg: 0 };
      p.aantal += Number(it.receivedAmount || 0); p.inleg += Number(it.sentAmount || 0) + fee;
    } else if ((type === 'sell' || type === 'convert_sell') && eur(ontvangen) && verstuurd && per[verstuurd]?.aantal > 0) {
      const p = per[verstuurd], deel = Math.min(1, Number(it.sentAmount || 0) / p.aantal);
      p.aantal -= p.aantal * deel; p.inleg -= p.inleg * deel;
    } else if (type.includes('staking') && ontvangen && !eur(ontvangen)) {
      const p = per[ontvangen] ||= { aantal: 0, inleg: 0 };
      p.aantal += Number(it.receivedAmount || 0);
    }
  }
  return Object.fromEntries(Object.entries(per).filter(([, p]) => p.aantal > 0 && p.inleg > 0).map(([s, p]) => [s, { gemPrijs: p.inleg / p.aantal, aantal: p.aantal, inleg: p.inleg }]));
}

export async function bitvavoGeschiedenis({ maxPaginas = 10, ...opts } = {}) {
  const items = [];
  for (let page = 1; page <= maxPaginas; page++) {
    const j = await bitvavoLees(`/v2/account/history?page=${page}&maxItems=100`, opts);
    items.push(...(j?.items || []));
    if (!j?.totalPages || page >= j.totalPages) break;
  }
  return items;
}

// Prijs naar beneden afronden op de tickSize van de markt (een stop iets lager is veiliger dan iets hoger)
export function opTick(prijs, tick) {
  if (!tick) return String(Number(prijs.toPrecision(5)));
  const n = Math.max(0, -Math.floor(Math.log10(tick) + 1e-9));
  return (Math.floor(prijs / tick + 1e-9) * tick).toFixed(n);
}

// Echte stop-loss-order op Bitvavo: verkoopt vanzelf (market) als de koers op of onder 'stop' komt.
// Zo werkt de stop ook als GitHub of jij even niet reageert.
export async function plaatsStopLoss({ markt, aantal, stop, info, clientOrderId, operatorId, ...opts }) {
  const body = { market: markt, side: 'sell', orderType: 'stopLoss', amount: omlaag(aantal, info.aantalDecimalen), triggerAmount: opTick(stop, info.tick), triggerType: 'price', triggerReference: 'lastTrade', clientOrderId, operatorId };
  const j = await bitvavoVerzoek('POST', '/v2/order', body, opts);
  return { orderId: j?.orderId, status: j?.status, aantal: Number(body.amount), stop: Number(body.triggerAmount) };
}

// De verkoopgrens van een open stop-loss-order verplaatsen (zonder hem eerst weg te halen: er is geen moment zonder grens).
// Bitvavo: PUT /v2/order met market, orderId, operatorId en de nieuwe triggerAmount (alleen zolang hij nog niet is afgegaan).
export async function verplaatsStop({ markt, orderId, stop, info, operatorId, ...opts }) {
  const body = { market: markt, orderId, operatorId, triggerAmount: opTick(stop, info?.tick) };
  const j = await bitvavoVerzoek('PUT', '/v2/order', body, opts);
  return { orderId: j?.orderId || orderId, status: j?.status, stop: Number(body.triggerAmount) };
}

// Status van een order opvragen (bijv. is de stop-loss afgegaan?)
export async function orderStatus({ markt, orderId, ...opts }) {
  const j = await bitvavoLees(`/v2/order?market=${encodeURIComponent(markt)}&orderId=${encodeURIComponent(orderId)}`, opts);
  const gevuld = Number(j?.filledAmount || 0), gevuldEur = Number(j?.filledAmountQuote || 0);
  return { status: j?.status, aantal: gevuld, eur: gevuldEur, gemPrijs: gevuld > 0 ? gevuldEur / gevuld : null, kosten: Number(j?.feePaid || 0) };
}

// Een open order annuleren (bijv. de stop-loss voordat we zelf alles verkopen)
export async function annuleerOrder({ markt, orderId, operatorId, ...opts }) {
  return bitvavoVerzoek('DELETE', `/v2/order?market=${encodeURIComponent(markt)}&orderId=${encodeURIComponent(orderId)}&operatorId=${operatorId}`, undefined, opts);
}

// Stortingen en opnames in euro (voor je netto inleg: waar meten we winst en verlies tegen af?)
export function nettoInleg(items) {
  let n = 0, gezien = false;
  for (const it of items) {
    const type = String(it.type || '').toLowerCase();
    if (type === 'deposit' && String(it.receivedCurrency || '').toUpperCase() === 'EUR') { n += Number(it.receivedAmount || 0); gezien = true; }
    if (type === 'withdrawal' && String(it.sentCurrency || '').toUpperCase() === 'EUR') { n -= Number(it.sentAmount || 0); gezien = true; }
  }
  return gezien ? Math.round(n * 100) / 100 : null;
}
