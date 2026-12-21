// Jouw echte Bitvavo-account uitlezen (ALLEEN LEZEN). Hamerslag koopt of verkoopt nooit iets met echt geld.
// Maak in Bitvavo (Instellingen → API) een sleutel met alleen het vinkje "Inzien" (View access),
// en zet hem als geheim BITVAVO_KEY en BITVAVO_SECRET in GitHub.
import crypto from 'node:crypto';
import { env } from './config.js';

const BASIS = 'https://api.bitvavo.com';

export const heeftBitvavo = () => !!(env('BITVAVO_KEY') && env('BITVAVO_SECRET'));

// Handtekening volgens de Bitvavo-documentatie: HMAC-SHA256 (hex) over tijd + methode + pad (met /v2 en eventuele ?query) + body
export function handtekening(secret, tijd, methode, pad, body = '') {
  return crypto.createHmac('sha256', secret).update(`${tijd}${methode}${pad}${body}`).digest('hex');
}

export async function bitvavoLees(pad, { key = env('BITVAVO_KEY'), secret = env('BITVAVO_SECRET'), haal = globalThis.fetch, nu = Date.now() } = {}) {
  if (!key || !secret) throw new Error('geen BITVAVO_KEY/BITVAVO_SECRET');
  const tijd = String(nu);
  const r = await haal(BASIS + pad, {
    method: 'GET',
    headers: { 'Bitvavo-Access-Key': key, 'Bitvavo-Access-Timestamp': tijd, 'Bitvavo-Access-Signature': handtekening(secret, tijd, 'GET', pad), 'Bitvavo-Access-Window': '20000' },
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`Bitvavo ${r.status}${j?.errorCode ? ` (code ${j.errorCode})` : ''}: ${String(j?.error || 'onbekende fout').slice(0, 160)}`);
  return j;
}

// Saldo per munt: [{ sym, aantal, inOrder }]. EUR is je vrije geld op Bitvavo.
export async function bitvavoSaldo(opts = {}) {
  const j = await bitvavoLees('/v2/balance', opts);
  if (!Array.isArray(j)) throw new Error('Bitvavo: onverwacht antwoord op saldo');
  return j.map(b => ({ sym: String(b.symbol || '').toUpperCase(), aantal: Number(b.available || 0) + Number(b.inOrder || 0), inOrder: Number(b.inOrder || 0) }))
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
