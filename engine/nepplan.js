// Het nepgeld als denktank met DEZELFDE regels als je echte geld (keuze 2a, december 2026).
//   Start: even groot als je echte inleg. Spaarpot (70%) meteen in de munten van je echte spaarpot, nooit door het
//   parlement verhandeld. Kansen (hoogstens 30%) voor het parlement: alleen crypto, met een meeschuivende verkoopgrens
//   (10% top 10, 15% anders), bedrag zo dat je bij de grens hooguit 1,5% van het totaal verliest, max 15% per munt,
//   max 5 munten, max 3 aankopen per week, 48 uur rust per munt, de eerste 7 dagen niet zelf verkopen, noodrem −25%.
//   Geen short, geen aandelen, geen weddenschappen, geen dividendpot.
// staat.plan = { versie, t, inleg, spaarpot: { BTC: 1, ... } } zet deze regels aan. Zonder staat.plan: de oude regels.
import { ECHT, CONFIG, vindAsset } from './config.js';

export const NEP_HERSTART = '2026-12-23';   // verander dit om het nepgeld nog een keer opnieuw te laten starten
const r2 = v => Math.round(v * 100) / 100;
const eur = v => `€${Math.round(v).toLocaleString('nl-NL')}`;

export const planAan = staat => !!staat?.plan?.versie;
export const isSpaarpot = (staat, sym) => !!staat?.plan?.spaarpot?.[sym];
export const afstandVoor = (asset, rank = null) => ((rank ?? vindAsset(asset)?.rank ?? 999) <= ECHT.topRank ? ECHT.verkoopgrens.top10 : ECHT.verkoopgrens.anders);
export const nepKansBedrag = (totaal, afstand) => Math.floor(ECHT.maxVerliesPerKans * totaal / afstand);

// Waarde van de kansen (alles wat niet in de spaarpot zit)
export function kansenWaarde(staat, prijzen) {
  return Object.entries(staat.positions || {}).filter(([s, p]) => p.qty > 0 && !isSpaarpot(staat, s)).reduce((a, [s, p]) => a + p.qty * (prijzen[s] ?? 0), 0);
}

// Noodrem: −25% op de inleg aan, boven −20% weer uit (onthouden in staat.plan.noodrem)
export function nepNoodrem(staat, totaal) {
  const p = staat.plan; if (!p?.inleg) return false;
  const r = totaal / p.inleg - 1;
  if (!p.noodrem && r <= ECHT.noodrem) p.noodrem = true;
  else if (p.noodrem && r > ECHT.noodremUit) p.noodrem = false;
  return !!p.noodrem;
}

// Mag het parlement dit doen met het nepgeld? (null = ja). Alleen de regels die niet van het bedrag afhangen.
export function planReden(actie, asset, staat, nu = new Date()) {
  if (!['KOOP', 'VERKOOP'].includes(actie)) return 'het plan kent alleen kopen en verkopen (geen short)';
  if (vindAsset(asset)?.soort !== 'crypto') return 'het plan is alleen crypto';
  if (isSpaarpot(staat, asset)) return `${asset} hoort bij de spaarpot: die volgt het plan, het parlement handelt daar niet in`;
  const p = staat.positions?.[asset];
  if (actie === 'VERKOOP' && p?.sinds && nu - new Date(p.sinds) < ECHT.verkoopRustDagen * 864e5) return `${asset} is pas gekocht: de eerste ${ECHT.verkoopRustDagen} dagen beschermt de verkoopgrens al`;
  if (actie === 'KOOP') {
    if (staat.plan.noodrem) return 'de noodrem staat aan: er wordt niets gekocht';
    const log = (staat.plan.aankopen || []).filter(x => nu - new Date(x.t) < 7 * 864e5);
    if (log.length >= ECHT.maxAankopenPerWeek) return `al ${ECHT.maxAankopenPerWeek} aankopen deze week`;
    const zelfde = log.find(x => x.asset === asset && nu - new Date(x.t) < ECHT.afkoelUren * 3600e3);
    if (zelfde) return `${asset} is minder dan ${ECHT.afkoelUren} uur geleden gekocht`;
    const munten = Object.keys(staat.positions || {}).filter(s => staat.positions[s].qty > 0 && !isSpaarpot(staat, s));
    if (!munten.includes(asset) && munten.length >= ECHT.maxActieveMunten) return `al ${ECHT.maxActieveMunten} kansen tegelijk`;
  }
  return null;
}

// Hoeveel mag deze kans hoogstens zijn? (bedrag per kans, max 15% per munt, kansen max 30%)
export function planMaxKoop(asset, staat, prijzen, totaal, afstand) {
  const al = (staat.positions?.[asset]?.qty || 0) * (prijzen[asset] ?? 0);
  return Math.max(0, Math.min(nepKansBedrag(totaal, afstand), ECHT.maxPerKans * totaal - al, ECHT.actiefDeel * totaal - kansenWaarde(staat, prijzen)));
}

// Meeschuivende verkoopgrens: de hoogste koers sinds aankoop bijhouden; geraakt → verkopen (zonder debat)
export function grensGeraakt(p, prijs) {
  if (!(prijs > 0) || !(p.afstand > 0)) return false;
  p.hoogsteKoers = Math.max(p.hoogsteKoers ?? prijs, prijs);
  p.grens = r2(p.hoogsteKoers * (1 - p.afstand) * 1e4) / 1e4;
  return prijs <= p.hoogsteKoers * (1 - p.afstand);
}

// De herstart: alles verkopen tegen de koers van nu, opnieuw beginnen met je echte inleg, spaarpot meteen kopen.
// Geeft de nieuwe staat en de lijst met trades (voor het logboek). De oude stand blijft bewaard in staat.vorige.
export function herstart({ staat, prijzen, inleg, munten = { BTC: 1 }, kosten = 0.0025, nu = new Date() }) {
  const oudWaarde = r2(Number(staat?.cash || 0) + Number(staat?.pot || 0) + Object.entries(staat?.positions || {}).reduce((a, [s, p]) => a + p.qty * (prijzen[s] ?? 0), 0)
    + Object.values(staat?.shorts || {}).reduce((a, p) => a + Number(p.inzet || 0), 0) + Number(staat?.wedden?.pot || 0));
  const trades = [];
  for (const [s, p] of Object.entries(staat?.positions || {})) if (p.qty > 0) trades.push({ actie: 'VERKOOP', asset: s, bedrag: r2(p.qty * (prijzen[s] ?? 0)), prijs: prijzen[s] ?? null, qty: p.qty, fee: 0, reden: 'herstart' });
  for (const [s, p] of Object.entries(staat?.shorts || {})) trades.push({ actie: 'DEKKEN', asset: s, bedrag: r2(p.inzet || 0), prijs: prijzen[s] ?? null, qty: p.qty, fee: 0, reden: 'herstart' });
  const start = r2(inleg > 0 ? inleg : CONFIG.startKapitaal);
  const geldig = Object.entries(munten).filter(([s, w]) => w > 0 && prijzen[s] > 0);
  const som = geldig.reduce((a, [, w]) => a + w, 0) || 1;
  // alles van de motor blijft (kosten, leren, kalibratie, afwijzingen, ...); alleen de portefeuille begint opnieuw
  const nieuw = {
    ...(staat || {}), id: 1, cash: start, positions: {}, shorts: {}, pot: 0, wedden: null, dividend: null, staking: null, laatsteActie: {}, pending: [],
    start_value: start, started_at: nu.toISOString(), bench: { ...prijzen },
    plan: { versie: NEP_HERSTART, t: nu.toISOString(), inleg: start, spaarpot: Object.fromEntries(geldig.map(([s, w]) => [s, r2(w / som)])), aankopen: [], noodrem: false },
    vorige: { t: nu.toISOString(), waarde: oudWaarde, start: Number(staat?.start_value || CONFIG.startKapitaal), sinds: staat?.started_at || null },
  };
  for (const [s, w] of geldig) {
    const bedrag = r2(start * ECHT.spaarpot * w / som), fee = r2(bedrag * kosten), qty = (bedrag - fee) / prijzen[s];
    nieuw.positions[s] = { qty, cost: bedrag, sinds: nu.toISOString(), spaarpot: true };
    nieuw.cash = r2(nieuw.cash - bedrag);
    trades.push({ actie: 'KOOP', asset: s, bedrag, prijs: prijzen[s], qty, fee, reden: 'spaarpot' });
  }
  const tekst = `Het nepgeld is opnieuw gestart met dezelfde regels als je echte geld: ${eur(start)} (je inleg). Spaarpot ${Math.round(ECHT.spaarpot * 100)}% meteen gekocht (${geldig.map(([s, w]) => `${s} ${Math.round(w / som * 100)}%`).join(', ')}), ${eur(nieuw.cash)} voor kansen. De oude proef stond op ${eur(oudWaarde)}.`;
  return { staat: nieuw, trades, tekst };
}
