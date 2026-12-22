// Voorbeelddata voor de demo-modus (als er nog geen Supabase gekoppeld is).
// De drie nieuwskoppen zijn echte koppen van 23 november 2026; alle koersen,
// scores en de portefeuille zijn voorbeeldwaarden.

export const DEMO_TRADERS = [
  ['daan', 'Daan', 'Risicomanager', { bg: '#DBEAFE', skin: '#F1C7A5', hair: '#9CA3AF', shirt: '#1E40AF', tie: '#1E3A8A', look: 'short', glasses: true, beard: false, kleur: '#60A5FA' }, 41, 23, 'Voorzichtig en gedisciplineerd. Eerst het vangnet, dan pas winst.'],
  ['sven', 'Sven', 'Momentumtrader', { bg: '#FFEDD5', skin: '#F5CBA7', hair: '#EAB308', shirt: '#EA580C', tie: '', look: 'spiky', glasses: false, beard: false, kleur: '#FB923C' }, 14, 20, 'Agressief. Rijdt mee op wat stijgt en dumpt wat zwak is.'],
  ['lisa', 'Lisa', 'Technisch analist', { bg: '#EDE9FE', skin: '#E8B896', hair: '#7C4A2D', shirt: '#6D28D9', tie: '', look: 'long', glasses: true, beard: false, kleur: '#A78BFA' }, 36, 23, 'Alleen grafieken en signalen, geen verhalen.'],
  ['mark', 'Mark', 'Advocaat v.d. duivel', { bg: '#FEF9C3', skin: '#F2C9A0', hair: '#1F2937', shirt: '#111827', tie: '#B91C1C', look: 'slick', glasses: false, beard: false, kleur: '#FACC15' }, 22, 28, 'Valt altijd het populairste idee aan.'],
  ['yara', 'Yara', 'Contrarian', { bg: '#FCE7F3', skin: '#8D5A3B', hair: '#1C1917', shirt: '#DB2777', tie: '', look: 'curly', glasses: false, beard: false, kleur: '#F472B6' }, 23, 26, 'Koopt bij paniek, verkoopt bij euforie.'],
  ['ruben', 'Ruben', 'Crypto-specialist', { bg: '#CFFAFE', skin: '#D9A27A', hair: '#0E7490', shirt: '#0891B2', tie: '', look: 'beanie', glasses: false, beard: false, kleur: '#22D3EE' }, 33, 27, 'Kent BTC, ETH en SOL van binnen en buiten.'],
  ['femke', 'Femke', 'Aandelenanalist', { bg: '#DCFCE7', skin: '#F6D1B5', hair: '#D4A72C', shirt: '#15803D', tie: '', look: 'bun', glasses: false, beard: false, kleur: '#4ADE80' }, 26, 24, 'Omzet, winst en waardering. Crypto vindt ze speculatief.'],
  ['joost', 'Joost', 'Macro-econoom', { bg: '#E2E8F0', skin: '#E0AC85', hair: '#6B7280', shirt: '#334155', tie: '#0F766E', look: 'bald', glasses: true, beard: true, kleur: '#CBD5E1' }, 32, 23, 'Rente, inflatie, geopolitiek en het grote plaatje.'],
  ['noor', 'Noor', 'Quant', { bg: '#CCFBF1', skin: '#C68863', hair: '#111827', shirt: '#0F766E', tie: '', look: 'bob', glasses: true, beard: false, kleur: '#2DD4BF' }, 40, 19, 'Rekent alles uit, kosten incluis.'],
  ['sanne', 'Sanne', 'Sentiment-analist', { bg: '#FFE4E6', skin: '#F3C6A8', hair: '#C2410C', shirt: '#E11D48', tie: '', look: 'ponytail', glasses: false, beard: false, kleur: '#FB7185' }, 27, 27, 'Leest angst, hype en het nieuws.'],
].map(([id, name, role, look, goed, fout, style], i) => ({ id, name, role, look, goed, fout, voor: 30 + i, tegen: 20 - i, bronnen: 40 + i * 3, style, active: true, joined_at: '2026-11-01T00:00:00Z' }));

// Deterministische "random" zodat de demo er elke keer hetzelfde uitziet
function rng(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
function pad(eind, n, vol, seed, trend = 0) {
  const r = rng(seed); const x = [0];
  for (let i = 1; i < n; i++) x.push(x[i - 1] + (r() - 0.5) * vol * 2 + trend);
  const off = Math.log(eind) - x[n - 1];
  return x.map(v => Number(Math.exp(v + off).toPrecision(6)));
}

const NU = Date.now();
const M = [
  ['BTC', 'Bitcoin', 'crypto', 56912, 0.002, 0.0099, -0.043, 0.004, 11, 1],
  ['ETH', 'Ethereum', 'crypto', 1599.4, -0.001, 0.0118, -0.061, 0.006, 12, 2],
  ['XRP', 'XRP', 'crypto', 0.981, 0.003, 0.0221, -0.031, 0.009, 18, 3],
  ['BNB', 'BNB', 'crypto', 548.2, 0.001, 0.0064, -0.012, 0.005, 19, 4],
  ['SOL', 'Solana', 'crypto', 67.1, 0.004, 0.0313, 0.021, 0.008, 13, 5],
  ['DOGE', 'Dogecoin', 'crypto', 0.1521, -0.002, -0.0145, -0.072, 0.011, 20, 6],
  ['AAPL', 'Apple', 'aandeel', 249.1, 0, 0.0032, 0.012, 0.003, 14, 1],
  ['MSFT', 'Microsoft', 'aandeel', 354.9, 0, 0.0041, 0.009, 0.003, 17, 2],
  ['NVDA', 'Nvidia', 'aandeel', 159.8, 0, -0.0084, -0.035, 0.006, 15, 3],
  ['AMZN', 'Amazon', 'aandeel', 196.4, 0, 0.0058, 0.017, 0.004, 21, 4],
  ['GOOGL', 'Alphabet (Google)', 'aandeel', 281.3, 0, 0.0112, 0.026, 0.004, 22, 5],
  ['META', 'Meta', 'aandeel', 562.7, 0, -0.0067, -0.019, 0.005, 23, 6],
  ['TSLA', 'Tesla', 'aandeel', 341.9, 0, -0.0192, -0.048, 0.007, 16, 7],
  ['ASML', 'ASML', 'aandeel', 705.2, 0, -0.0123, -0.041, 0.006, 24, 11],
  ['ADA', 'Cardano', 'crypto', 0.62, -0.0044, 0.0222, 0.0206, 0.01, 30, 7],
  ['TRX', 'TRON', 'crypto', 0.24, -0.0039, 0.0059, 0.0259, 0.01, 31, 8],
  ['LINK', 'Chainlink', 'crypto', 13.8, 0.0004, -0.0336, 0.0061, 0.01, 32, 9],
  ['AVAX', 'Avalanche', 'crypto', 17.9, -0.0029, 0.0233, 0.0021, 0.01, 33, 10],
  ['XLM', 'Stellar', 'crypto', 0.27, 0.0006, -0.0326, -0.0694, 0.01, 34, 11],
  ['SUI', 'Sui', 'crypto', 2.41, 0.0004, -0.0241, 0.0645, 0.01, 35, 12],
  ['HBAR', 'Hedera', 'crypto', 0.17, -0.0030, 0.0224, 0.0380, 0.01, 36, 13],
  ['TON', 'Toncoin', 'crypto', 2.9, 0.0022, 0.0189, -0.0785, 0.01, 37, 14],
  ['SHIB', 'Shiba Inu', 'crypto', 1.18e-05, -0.0020, -0.0110, -0.0041, 0.01, 38, 15],
  ['LTC', 'Litecoin', 'crypto', 84.5, -0.0048, -0.0101, 0.0777, 0.01, 39, 16],
  ['DOT', 'Polkadot', 'crypto', 3.6, 0.0007, -0.0420, 0.0568, 0.01, 40, 17],
  ['BCH', 'Bitcoin Cash', 'crypto', 410, -0.0046, 0.0413, 0.0598, 0.01, 41, 18],
  ['UNI', 'Uniswap', 'crypto', 7.1, 0.0033, -0.0034, -0.0169, 0.01, 42, 19],
  ['PEPE', 'Pepe', 'crypto', 9.2e-06, -0.0048, -0.0305, 0.0019, 0.01, 43, 20],
  ['NEAR', 'NEAR Protocol', 'crypto', 2.45, -0.0042, 0.0436, 0.0269, 0.01, 44, 21],
  ['APT', 'Aptos', 'crypto', 4.6, -0.0005, -0.0099, 0.0165, 0.01, 45, 22],
  ['ICP', 'Internet Computer', 'crypto', 4.9, -0.0019, 0.0002, -0.0303, 0.01, 46, 23],
  ['ETC', 'Ethereum Classic', 'crypto', 15.2, 0.0027, 0.0219, 0.0791, 0.01, 47, 24],
  ['XMR', 'Monero', 'crypto', 295, -0.0041, 0.0444, -0.0026, 0.01, 48, 25],
  ['CRO', 'Cronos', 'crypto', 0.11, -0.0039, 0.0057, -0.0419, 0.01, 49, 26],
  ['RENDER', 'Render', 'crypto', 3.4, -0.0027, 0.0342, -0.0401, 0.01, 50, 27],
  ['KAS', 'Kaspa', 'crypto', 0.07, 0.0049, -0.0025, 0.0715, 0.01, 51, 28],
  ['ARB', 'Arbitrum', 'crypto', 0.36, 0.0029, -0.0264, 0.0322, 0.01, 52, 29],
  ['OP', 'Optimism', 'crypto', 0.62, 0.0041, 0.0321, 0.0586, 0.01, 53, 30],
  ['ATOM', 'Cosmos Hub', 'crypto', 3.9, -0.0047, 0.0302, -0.0580, 0.01, 54, 31],
  ['FIL', 'Filecoin', 'crypto', 2.3, -0.0010, 0.0363, 0.0529, 0.01, 55, 32],
  ['ALGO', 'Algorand', 'crypto', 0.19, -0.0018, 0.0108, 0.0384, 0.01, 56, 33],
  ['VET', 'VeChain', 'crypto', 0.022, -0.0009, 0.0169, 0.0399, 0.01, 57, 34],
  ['INJ', 'Injective', 'crypto', 11.4, 0.0025, -0.0090, -0.0559, 0.01, 58, 35],
  ['TAO', 'Bittensor', 'crypto', 305, -0.0016, 0.0119, -0.0347, 0.01, 59, 36],
  ['AAVE', 'Aave', 'crypto', 212, 0.0026, 0.0116, -0.0087, 0.01, 60, 37],
  ['HYPE', 'Hyperliquid', 'crypto', 31.5, 0.0028, -0.0171, -0.0493, 0.01, 61, 38],
  ['ONDO', 'Ondo', 'crypto', 0.78, -0.0045, -0.0082, -0.0654, 0.01, 62, 39],
  ['MNT', 'Mantle', 'crypto', 0.92, -0.0032, -0.0289, 0.0178, 0.01, 63, 40],
  ['AVGO', 'Broadcom', 'aandeel', 305, 0, 0.0004, 0.0163, 0.005, 80, 8],
  ['AMD', 'AMD', 'aandeel', 178, 0, -0.0099, 0.0467, 0.005, 81, 9],
  ['TSM', 'TSMC', 'aandeel', 236, 0, 0.0106, -0.0383, 0.005, 82, 10],
  ['NFLX', 'Netflix', 'aandeel', 1050, 0, 0.0131, 0.0171, 0.005, 83, 11],
  ['ORCL', 'Oracle', 'aandeel', 212, 0, -0.0084, 0.0292, 0.005, 84, 12],
  ['CRM', 'Salesforce', 'aandeel', 241, 0, -0.0139, 0.0464, 0.005, 85, 13],
  ['ADBE', 'Adobe', 'aandeel', 318, 0, -0.0034, 0.0407, 0.005, 86, 14],
  ['INTC', 'Intel', 'aandeel', 31, 0, -0.0149, -0.0228, 0.005, 87, 15],
  ['QCOM', 'Qualcomm', 'aandeel', 149, 0, -0.0064, 0.0170, 0.005, 88, 16],
  ['ARM', 'Arm Holdings', 'aandeel', 131, 0, 0.0181, -0.0405, 0.005, 89, 17],
  ['PLTR', 'Palantir', 'aandeel', 157, 0, 0.0258, -0.0307, 0.005, 90, 18],
  ['SHOP', 'Shopify', 'aandeel', 128, 0, -0.0037, -0.0233, 0.005, 91, 19],
  ['UBER', 'Uber', 'aandeel', 82, 0, 0.0124, -0.0142, 0.005, 92, 20],
  ['ABNB', 'Airbnb', 'aandeel', 113, 0, 0.0085, -0.0130, 0.005, 93, 21],
  ['SPOT', 'Spotify', 'aandeel', 560, 0, 0.0210, 0.0184, 0.005, 94, 22],
  ['PYPL', 'PayPal', 'aandeel', 61, 0, -0.0181, 0.0382, 0.005, 95, 23],
  ['COIN', 'Coinbase', 'aandeel', 241, 0, 0.0084, -0.0053, 0.005, 96, 24],
  ['MSTR', 'Strategy (MicroStrategy)', 'aandeel', 268, 0, -0.0107, -0.0219, 0.005, 97, 25],
  ['HOOD', 'Robinhood', 'aandeel', 104, 0, 0.0002, -0.0329, 0.005, 98, 26],
  ['V', 'Visa', 'aandeel', 305, 0, 0.0015, 0.0044, 0.005, 99, 27],
  ['MA', 'Mastercard', 'aandeel', 505, 0, -0.0168, 0.0045, 0.005, 100, 28],
  ['JPM', 'JPMorgan Chase', 'aandeel', 269, 0, 0.0069, -0.0428, 0.005, 101, 29],
  ['GS', 'Goldman Sachs', 'aandeel', 694, 0, 0.0258, -0.0142, 0.005, 102, 30],
  ['BAC', 'Bank of America', 'aandeel', 44, 0, 0.0023, 0.0313, 0.005, 103, 31],
  ['BRK.B', 'Berkshire Hathaway', 'aandeel', 447, 0, -0.0120, 0.0084, 0.005, 104, 32],
  ['WMT', 'Walmart', 'aandeel', 91, 0, 0.0037, 0.0367, 0.005, 105, 33],
  ['COST', 'Costco', 'aandeel', 842, 0, 0.0042, 0.0215, 0.005, 106, 34],
  ['KO', 'Coca-Cola', 'aandeel', 63, 0, -0.0165, 0.0203, 0.005, 107, 35],
  ['PEP', 'PepsiCo', 'aandeel', 132, 0, -0.0076, 0.0464, 0.005, 108, 36],
  ['MCD', 'McDonald\'s', 'aandeel', 268, 0, -0.0203, 0.0358, 0.005, 109, 37],
  ['NKE', 'Nike', 'aandeel', 58, 0, 0.0006, 0.0091, 0.005, 110, 38],
  ['DIS', 'Disney', 'aandeel', 103, 0, 0.0259, 0.0296, 0.005, 111, 39],
  ['LLY', 'Eli Lilly', 'aandeel', 832, 0, -0.0012, -0.0185, 0.005, 112, 40],
  ['NVO', 'Novo Nordisk', 'aandeel', 44, 0, -0.0207, 0.0106, 0.005, 113, 41],
  ['JNJ', 'Johnson & Johnson', 'aandeel', 176, 0, 0.0050, 0.0147, 0.005, 114, 42],
  ['PFE', 'Pfizer', 'aandeel', 23, 0, 0.0203, 0.0189, 0.005, 115, 43],
  ['XOM', 'ExxonMobil', 'aandeel', 104, 0, -0.0180, 0.0132, 0.005, 116, 44],
  ['BA', 'Boeing', 'aandeel', 190, 0, -0.0119, -0.0077, 0.005, 117, 45],
  ['SHEL', 'Shell', 'aandeel', 63, 0, -0.0026, -0.0051, 0.005, 118, 46],
  ['ING', 'ING Groep', 'aandeel', 21, 0, -0.0173, -0.0314, 0.005, 119, 47],
  ['O', 'Realty Income', 'aandeel', 53, 0, 0.0031, 0.0102, 0.004, 120, 49],
  ['PLD', 'Prologis', 'aandeel', 104, 0, -0.0042, 0.0061, 0.004, 121, 50],
  ['PHG', 'Philips', 'aandeel', 24, 0, 0.0084, 0.0157, 0.005, 122, 51],
  ['UL', 'Unilever', 'aandeel', 56, 0, -0.0021, 0.0043, 0.004, 123, 52],
  ['SAP', 'SAP', 'aandeel', 241, 0, 0.0113, -0.0092, 0.005, 124, 53],
  ['TTE', 'TotalEnergies', 'aandeel', 55, 0, 0.0136, -0.0118, 0.005, 125, 54],
  ['SPY', 'S&P 500 ETF', 'etf', 596, 0, 0.0076, -0.0197, 0.003, 140, 1],
  ['QQQ', 'Nasdaq-100 ETF', 'etf', 517, 0, -0.0107, -0.0069, 0.003, 141, 2],
  ['VTI', 'Totale VS-markt ETF', 'etf', 293, 0, 0.0098, -0.0271, 0.003, 142, 3],
  ['IWM', 'Russell 2000 (small caps)', 'etf', 212, 0, 0.0031, 0.0048, 0.003, 143, 4],
  ['DIA', 'Dow Jones ETF', 'etf', 428, 0, 0.0100, -0.0062, 0.003, 144, 5],
  ['VEA', 'Ontwikkelde markten ETF', 'etf', 52, 0, -0.0019, -0.0082, 0.003, 145, 6],
  ['EEM', 'Opkomende markten ETF', 'etf', 46, 0, 0.0022, -0.0013, 0.003, 146, 7],
  ['GLD', 'Goud ETF', 'etf', 356, 0, -0.0053, 0.0140, 0.003, 147, 8],
  ['SLV', 'Zilver ETF', 'etf', 41, 0, -0.0044, -0.0121, 0.003, 148, 9],
  ['TLT', 'VS-staatsobligaties 20+ jaar', 'etf', 83, 0, -0.0023, -0.0098, 0.003, 149, 10],
  ['SMH', 'Chipbedrijven ETF', 'etf', 262, 0, 0.0010, 0.0061, 0.003, 150, 11],
  ['XLK', 'Tech-sector ETF', 'etf', 245, 0, 0.0087, -0.0040, 0.003, 151, 12],
  ['XLE', 'Energie-sector ETF', 'etf', 82, 0, 0.0140, -0.0138, 0.003, 152, 13],
  ['XLF', 'Financiële sector ETF', 'etf', 48, 0, -0.0075, 0.0058, 0.003, 153, 14],
  ['ARKK', 'ARK Innovation ETF', 'etf', 66, 0, 0.0006, 0.0265, 0.003, 154, 15],
  ['IBIT', 'iShares Bitcoin ETF', 'etf', 48.9, 0, -0.0013, 0.0064, 0.003, 155, 16],
  ['ETHA', 'iShares Ethereum ETF', 'etf', 16.4, 0, -0.0140, 0.0169, 0.003, 156, 17],
  ['VNQ', 'Vastgoed VS ETF', 'etf', 84, 0, 0.0025, 0.0081, 0.003, 157, 18],
  ['XLRE', 'Vastgoedsector ETF', 'etf', 38, 0, 0.0019, 0.0066, 0.003, 158, 19],
  ['BND', 'Totale obligatiemarkt VS', 'etf', 67, 0, 0.0007, 0.0021, 0.001, 159, 20],
  ['IEF', 'VS-staatsobligaties 7-10 jaar', 'etf', 88, 0, 0.0011, 0.0034, 0.001, 160, 21],
  ['SHY', 'VS-staatsobligaties 1-3 jaar', 'etf', 76, 0, 0.0002, 0.0009, 0.0005, 161, 22],
  ['LQD', 'Bedrijfsobligaties ETF', 'etf', 101, 0, 0.0009, 0.0027, 0.001, 162, 23],
  ['USO', 'Olie ETF', 'etf', 69, 0, 0.0211, -0.0254, 0.006, 163, 24],
  ['UNG', 'Aardgas ETF', 'etf', 15, 0, -0.0312, 0.0418, 0.008, 164, 25],
  ['DBA', 'Landbouw ETF', 'etf', 24, 0, 0.0043, 0.0122, 0.003, 165, 26],
  ['CPER', 'Koper ETF', 'etf', 27, 0, 0.0089, 0.0201, 0.004, 166, 27],
  ['EWN', 'Nederland ETF (MSCI Netherlands)', 'etf', 45, 0, 0.0064, -0.0051, 0.003, 167, 28],
  ['VGK', 'Europa ETF', 'etf', 63, 0, 0.0052, -0.0037, 0.003, 168, 29],
  ['EZU', 'Eurozone ETF', 'etf', 49, 0, 0.0058, -0.0042, 0.003, 169, 30],
  ['FEZ', 'Euro Stoxx 50 ETF', 'etf', 50, 0, 0.0061, -0.0048, 0.003, 170, 31],
  ['EWG', 'Duitsland ETF', 'etf', 34, 0, 0.0071, -0.0063, 0.003, 171, 32],
];
const CAT = { O: 'vastgoed', PLD: 'vastgoed', VNQ: 'vastgoed', XLRE: 'vastgoed', BND: 'obligatie', IEF: 'obligatie', SHY: 'obligatie', LQD: 'obligatie', TLT: 'obligatie', USO: 'grondstof', UNG: 'grondstof', DBA: 'grondstof', CPER: 'grondstof', GLD: 'grondstof', SLV: 'grondstof', EWN: 'europa', VGK: 'europa', EZU: 'europa', FEZ: 'europa', EWG: 'europa', ASML: 'europa', NVO: 'europa', SHEL: 'europa', ING: 'europa', PHG: 'europa', UL: 'europa', SAP: 'europa', TTE: 'europa' };
export const DEMO_MARKET = M.map(([symbol, name, kind, price, chg1h, chg24h, chg7d, vol, seed, rank]) => ({
  symbol, name, kind, cat: CAT[symbol] || (kind === 'crypto' ? 'crypto' : null), price, rank, chg1h, chg24h, chg7d, source: kind === 'crypto' ? 'CoinGecko' : 'Finnhub',
  updated_at: new Date(NU - 4 * 60000).toISOString(), history: pad(price, 96, vol, seed, -chg7d / 200), trend: chg24h > 0 ? 'stijgend' : 'dalend', rsi: 32 + (seed * 7) % 40,
}));

const ok = (min, aantal) => ({ ok: true, t: new Date(NU - min * 60000).toISOString(), aantal });
export const DEMO_STATE = {
  bronStatus: {
    coingecko: ok(14, '40 munten'), bitvavo: ok(14, 'prijzen kloppen'), finnhub_koers: ok(14, '86 koersen'), fmp: ok(300, 'dividend'), frankfurter: ok(14, '$1 = €0,93'),
    finnhub_nieuws: ok(3, '38 berichten'), finnhub_bedrijf: ok(16, '9 berichten'), nos: ok(3, '24 berichten'), coindesk: ok(3, '25 berichten'),
    ecb: ok(3, '15 berichten'), fed: ok(3, '20 berichten'), sec: { uit: true, melding: 'Zet SEC_CONTACT' }, cijfers: ok(16, '6 deze week'),
    fred: ok(16, '7 cijfers'), feargreed: ok(16, '32/100'), anthropic: ok(9, '41 aanroepen'),
  },
  cash: 612.4, start_value: 1000,
  kosten: { maand: new Date().toISOString().slice(0, 7), usd: 5.16, eur: 4.8, usdEur: 0.93, budget: 20, reserve: 2, onderdelen: { verkenner: 0.41, debat: 2.05, stemmen: 1.62, advies: 0.74, uitleg: 0.22, overig: 0.12 } },
  pot: 1.84,
  staking: { ETH: 0.0312, SOL: 0.0118 },
  dividend: {
    dekking: { NVDA: 'fmp', AAPL: 'fmp', O: 'schatting' },
    events: [{ sym: 'NVDA', ex: '2026-12-04', pay: '2026-12-26', bedrag: 0.01 }, { sym: 'AAPL', ex: '2026-11-10', pay: '2026-11-13', bedrag: 0.26 }, { sym: 'MSFT', ex: '2026-11-19', pay: '2026-12-11', bedrag: 0.91 }],
    rendement: { O: { pct: 5.6 }, VNQ: { pct: 3.9 }, BND: { pct: 3.7 }, IEF: { pct: 3.4 }, SHY: { pct: 3.9 }, LQD: { pct: 4.4 }, KO: { pct: 2.9 }, PEP: { pct: 3.6 }, JNJ: { pct: 3.0 }, XOM: { pct: 3.4 }, SHEL: { pct: 3.9 }, ING: { pct: 6.2 }, UL: { pct: 3.2 }, TTE: { pct: 5.4 }, EWN: { pct: 1.9 }, VGK: { pct: 3.1 } },
    ontvangen: [{ sym: 'NVDA', eur: 0.01, datum: '2026-10-02', soort: 'exact' }, { sym: 'SPY', eur: 1.12, datum: '2026-10-31', soort: 'exact' }, { sym: 'BND', eur: 0.71, datum: '2026-11-03', soort: 'exact' }],
    bench: 2.31, benchStaking: {},
  },
  positions: { ETH: { qty: 0.0985, cost: 150, piek: 0.12 }, BTC: { qty: 0.00221, cost: 121.1, stop: -0.06, doel: 0.25 }, NVDA: { qty: 0.59, cost: 96.1 }, SOL: { qty: 0.86, cost: 53.8 } },
  shorts: { TSLA: { qty: 0.21, inzet: 74.7, cost: 75, instap: 362, sinds: new Date(NU - 2 * 86400000).toISOString() } },
  wedden: { pot: 70, start: 100, open: [
    { id: '1', slug: 'fed-decision-in-december', vraag: 'Verlaagt de Fed de rente in december?', uitkomst: 'NEE', onzeKans: 15, marktKans: 30, inzet: 10, instap: 0.70, prijs: 0.76, aandelen: 14.14, reden: 'De inflatie blijft hoog; de Fed wacht.', einde: '2026-12-09' },
    { id: '2', slug: 'israel-iran-ceasefire', vraag: 'Bestand tussen Israël en Iran voor 31 december?', uitkomst: 'JA', onzeKans: 45, marktKans: 28, inzet: 20, instap: 0.28, prijs: 0.25, aandelen: 70.7, reden: 'Onderhandelingen lopen al via Qatar.', einde: '2026-12-31' }],
    klaar: [{ id: '0', vraag: 'Bitcoin boven $60.000 op 20 november?', uitkomst: 'NEE', inzet: 10, opbrengst: 13.4, gewonnen: true, klaar: new Date(NU - 5 * 86400000).toISOString() }] },
  bench: { BTC: 58150, ETH: 1650, SOL: 64.2, AAPL: 241, NVDA: 162, TSLA: 352, MSFT: 349, XRP: 1.01, BNB: 551, DOGE: 0.163, AMZN: 193, GOOGL: 274, META: 571, ASML: 731 },
  started_at: new Date(NU - 7 * 86400000).toISOString(),
};

const v = pad(1047.7, 336, 0.0016, 21, 0.00013), b = pad(1021, 336, 0.0012, 22, 0.00006);
v[0] = 1000; b[0] = 1000;
export const DEMO_SNAPSHOTS = v.map((val, i) => ({ t: new Date(NU - (335 - i) * 1800000).toISOString(), value: val, bench: b[i], cash: 612.4 }));

export const DEMO_TRADES = [
  { t: new Date(NU - 2 * 86400000).toISOString(), actie: 'KOOP', asset: 'BTC', bedrag: 121.1, prijs: 54790, votes_for: 7 },
  { t: new Date(NU - 36 * 3600000).toISOString(), actie: 'KOOP', asset: 'NVDA', bedrag: 96.1, prijs: 162.3, votes_for: 6 },
  { t: new Date(NU - 20 * 3600000).toISOString(), actie: 'KOOP', asset: 'SOL', bedrag: 53.8, prijs: 62.4, votes_for: 6 },
  { t: new Date(NU - 9 * 3600000).toISOString(), actie: 'VERKOOP', asset: 'TSLA', bedrag: 40, prijs: 348.6, votes_for: 6 },
  { t: new Date(NU - 3 * 3600000).toISOString(), actie: 'KOOP', asset: 'ETH', bedrag: 50, prijs: 1571, votes_for: 8 },
];

export const DEMO_HEADLINES = [
  { title: 'Yardeni Research: the current AI sell-off is a pullback in the long-term bull market', publisher: 'Lookonchain', url: 'https://lookonchain.com/feeds/83691', published_at: '2026-11-23T13:02:11Z', category: 'markt', importance: 4 },
  { title: 'BlackRock has seen net outflows of 1,018,839 ETH ($1.75B) since October 1', publisher: 'Lookonchain', url: 'https://lookonchain.com/feeds/83694', published_at: '2026-11-23T13:02:09Z', category: 'crypto', importance: 3 },
  { title: 'Bitget rToken records over $200M single-day volume, Nvidia about 25%', publisher: 'Lookonchain', url: 'https://lookonchain.com/feeds/83692', published_at: '2026-11-23T13:02:10Z', category: 'crypto', importance: 1 },
];

const k = DEMO_MARKET;
const pct = x => (x >= 0 ? '+' : '') + (x * 100).toFixed(2).replace('.', ',') + '%';
export const DEMO_SOURCES = Object.fromEntries([
  ...['BTC', 'ETH', 'SOL', 'AAPL', 'NVDA', 'TSLA', 'MSFT'].map(sy => k.find(m => m.symbol === sy)).map((m, i) => [`B${i + 1}`, { kind: 'koers', publisher: m.source, title: `${m.name} (${m.symbol}) €${m.price.toLocaleString('nl-NL')} · 24u ${pct(m.chg24h)} · 7d ${pct(m.chg7d)}`, url: m.source === 'CoinGecko' ? `https://www.coingecko.com/nl/coins/${m.name.toLowerCase()}` : `https://finnhub.io/quote/${m.symbol}`, published_at: m.updated_at }]),
  ['B8', { kind: 'sentiment', publisher: 'Alternative.me', title: 'Crypto Fear & Greed Index: 32/100 (Fear), gisteren 28', url: 'https://alternative.me/crypto/fear-and-greed-index/', published_at: new Date(NU - 3600000).toISOString() }],
  ['B9', { kind: 'wisselkoers', publisher: 'ECB via Frankfurter', title: '1 dollar = €0,9290', url: 'https://www.frankfurter.app', published_at: new Date(NU - 7200000).toISOString() }],
  ...DEMO_HEADLINES.map((h, i) => [`B${[11, 10, 12][i]}`, { kind: 'nieuws', publisher: h.publisher, title: h.title, url: h.url, published_at: h.published_at }]),
].map(([id, s]) => [id, { id, ...s }]));

const S = (id, phase, text, sources = [], action = null) => ({ trader_id: id, phase, text, sources, action });
export const DEMO_VOORZITTINGEN = [
  { t: new Date(NU - 6 * 60000).toISOString(), besluit: 'ZITTING', reden: 'Spoednieuws over ETH-uitstroom bij BlackRock, en ETH draait na een zware week.', aanleiding: [{ soort: 'nieuws', tekst: 'nieuws: BlackRock ETH-uitstroom (Lookonchain)' }, { soort: 'koers', tekst: 'Ethereum (ETH) +1,2% in het afgelopen uur' }], kansen: [{ asset: 'ETH', richting: 'KOOP', score: 7, waarom: 'Eerste herstel na −6% deze week, angst in de markt.' }] },
  { t: new Date(NU - 66 * 60000).toISOString(), besluit: 'GEEN_ZITTING', reden: 'Zilver beweegt, maar dat is ruis: geen duidelijke kans.', aanleiding: [{ soort: 'koers', tekst: 'Zilver ETF (SLV) +1,3% in het afgelopen uur' }], kansen: [{ asset: 'SLV', richting: 'KOOP', score: 4, waarom: 'Kleine beweging zonder nieuws.' }] },
  { t: new Date(NU - 126 * 60000).toISOString(), besluit: 'ZITTING', reden: 'Goud daalt hard terwijl de onrust blijft.', aanleiding: [{ soort: 'koers', tekst: 'Goud ETF (GLD) −1,5% in het afgelopen uur' }], kansen: [{ asset: 'GLD', richting: 'KOOP', score: 7, waarom: 'Scherpe daling zonder slecht nieuws: instapkans.' }, { asset: 'SLV', richting: 'KOOP', score: 5, waarom: 'Beweegt mee, minder overtuigend.' }] },
  { t: new Date(NU - 186 * 60000).toISOString(), besluit: 'RUSTIG', reden: 'Niets bijzonders bewogen en geen nieuw nieuws.', aanleiding: [], kansen: [] },
];

export const DEMO_ROUND = { finished_at: new Date(NU - 2 * 60000).toISOString(), no: 14, spoed: { titel: 'BlackRock has seen net outflows of 1,018,839 ETH ($1.75B) since October 1', uitgever: 'Lookonchain', url: 'https://lookonchain.com/feeds/83694', assets: ['ETH'] }, status: 'klaar', phase: 'klaar', proposal: { actie: 'KOOP', asset: 'ETH', bedrag: 100, door: 'ruben', steun: ['ruben', 'lisa', 'noor', 'yara'] }, outcome: 'UITGEVOERD', votes_for: 7, started_at: new Date(NU - 6 * 60000).toISOString() };
export const DEMO_MESSAGES = [
  S(null, 'systeem', 'SPOEDZITTING: BlackRock has seen net outflows of 1,018,839 ETH ($1.75B) since October 1', [], { spoed: true, titel: 'BlackRock has seen net outflows of 1,018,839 ETH ($1.75B) since October 1', uitgever: 'Lookonchain', url: 'https://lookonchain.com/feeds/83694', assets: ['ETH'] }),
  S(null, 'systeem', 'Ronde 14 geopend. 12 bronnen geladen.'),
  S('daan', 'voorstel', 'Angst in de markt, eerst afwachten.', ['B8'], { actie: 'NIKS' }),
  S('sven', 'voorstel', 'SOL +3,1% vandaag, daar zit het momentum.', ['B3'], { actie: 'KOOP', asset: 'SOL', bedrag: 120, overtuiging: 8 }),
  S('lisa', 'voorstel', 'ETH 7d −6,1% maar vandaag +1,2%: mogelijk keerpunt.', ['B2'], { actie: 'KOOP', asset: 'ETH', bedrag: 100, overtuiging: 6 }),
  S('mark', 'voorstel', 'BlackRock verkoopt ETH. Ik blijf eraf.', ['B10'], { actie: 'NIKS' }),
  S('yara', 'voorstel', 'Fear op 32: juist nu kopen.', ['B8', 'B2'], { actie: 'KOOP', asset: 'ETH', bedrag: 80, overtuiging: 7 }),
  S('ruben', 'voorstel', 'ETH herstelt na een zware week. €100 bijkopen.', ['B2'], { actie: 'KOOP', asset: 'ETH', bedrag: 100, overtuiging: 8 }),
  S('femke', 'voorstel', 'Geen aandelenkans die me overtuigt.', ['B5', 'B4'], { actie: 'NIKS' }),
  S('joost', 'voorstel', 'AI-verkoopgolf is een terugval, geen crash. Afwachten.', ['B11'], { actie: 'NIKS' }),
  S('noor', 'voorstel', 'ETH: verwachte waarde licht positief na kosten.', ['B2'], { actie: 'KOOP', asset: 'ETH', bedrag: 100, overtuiging: 6 }),
  S('sanne', 'voorstel', 'Sentiment draait langzaam, nog even kijken.', ['B8'], { actie: 'NIKS' }),
  S(null, 'systeem', 'Op tafel: KOOP €100 ETH', [], { actie: 'KOOP', asset: 'ETH', bedrag: 100 }),
  S('voorzitter', 'debat', 'Dit is een spoedzitting over de ETH-uitstroom bij BlackRock. Ruben, u diende het voorstel in. U heeft het woord.', [], { emotie: 'zeker' }),
  S('ruben', 'debat', 'ETH staat vandaag +1,2% na een week van −6%. Dat is een eerste herstel. Ik wil €100 bijkopen.', ['B2'], { emotie: 'zeker' }),
  S('mark', 'debat', 'Ruben, BlackRock heeft sinds 1 oktober ruim een miljoen ETH verkocht. Als de grootste koper verkoopt, wie koopt er dan nog?', ['B10'], { emotie: 'boos' }),
  S('sanne', 'debat', 'Mark, de Fear & Greed staat op 32. Angst is vaak een beter instapmoment dan hebzucht.', ['B8'], { emotie: 'zeker' }),
  S('voorzitter', 'debat', 'Sanne, angst als instapmoment is een stelling. Mark, wilt u daarop reageren? Kort graag.', ['B8'], { emotie: 'neutraal' }),
  S('mark', 'debat', 'Angst kan nog veel dieper. Bij de vorige paniek zakte ETH eerst verder voor het herstelde.', ['B2'], { emotie: 'bezorgd' }),
  S('joost', 'debat', 'Analisten noemen de AI-verkoopgolf een terugval in een lange bullmarkt. Dat steunt voorzichtig risico nemen.', ['B11'], { emotie: 'neutraal' }),
  S('lisa', 'debat', 'Technisch is ETH nog niet omgedraaid, de korte trend is dalend. Wel ruimte naar boven.', ['B2'], { emotie: 'bezorgd' }),
  S('voorzitter', 'voorzitter', 'De bijdrage van Sven is geschrapt: het cijfer 40% staat niet in B3.', ['B3'], { geschrapt: 'sven', tekst: 'SOL is deze week al 40% gestegen, instappen nu!' }),
  S('femke', 'debat', 'Ik vind het speculatief. Zelfs op cryptoplatforms gaat het volume nu naar Nvidia-tokens.', ['B12'], { emotie: 'bezorgd' }),
  S('noor', 'debat', 'Heen en terug kost 0,5%. Bij deze beweeglijkheid is €100 klein genoeg en de verwachte winst nét positief.', ['B2'], { emotie: 'zeker' }),
  S('yara', 'debat', 'Iedereen is bang en BlackRock verkoopt. Precies daarom wil ik erin.', ['B8', 'B10'], { emotie: 'blij' }),
  S('daan', 'debat', 'Akkoord, maar maximaal €100. Dat is 10% van de pot, ruim binnen de 25%-regel.', ['B2'], { emotie: 'zeker' }),
  S('mark', 'debat', 'Prima. Maar noteer dat ik gewaarschuwd heb.', ['B10'], { emotie: 'boos' }),
  S('voorzitter', 'debat', 'Ik vat samen. Voor: eerste herstel, angst als kans, klein bedrag. Tegen: BlackRock verkoopt en de trend is nog dalend. De beraadslaging is gesloten.', [], { emotie: 'neutraal' }),
  S('voorzitter', 'voorzitter', 'We stemmen geheim over KOOP €100 ETH. Ik verzoek de leden naar hun stemhokje te gaan.', [], { fase: 'stemming' }),
  ...[['daan', 1, '€100 is 10% van de pot en ruim binnen de 25%-regel. Gaat het mis, dan vangt de stop-loss op −8% het op.'],
    ['sven', 1, 'ETH draait vandaag +1,2% na een week van −6%. Dat eerste herstel wil ik meepakken.'],
    ['lisa', 1, 'De korte trend is nog dalend, maar er is ruimte naar boven. Klein instappen kan.'],
    ['mark', 0, 'BlackRock heeft ruim een miljoen ETH verkocht. Zolang de grootste speler verkoopt, koop ik niet.'],
    ['yara', 1, 'Fear & Greed op 32 en iedereen is bang. Juist dan wil ik instappen, niet als het weer euforisch is.'],
    ['ruben', 1, 'Na een zware week staat ETH laag. De ETF-uitstroom is al bekend en zit grotendeels in de koers.'],
    ['femke', 0, 'Te speculatief. Zelfs op cryptoplatforms gaat het geld nu naar Nvidia, niet naar ETH.'],
    ['joost', 0, 'De AI-verkoopgolf is nog niet uitgewoed. Ik wacht op meer duidelijkheid over de markt.'],
    ['noor', 1, 'Na 0,5% kosten heen en terug is de verwachte waarde nét positief, en €100 is klein genoeg.'],
    ['sanne', 1, 'Het sentiment draait langzaam van angst naar neutraal. Dat is meestal een goed instapmoment.']]
    .map(([id, vo, r]) => S(id, 'stem', r, vo ? ['B2'] : ['B10'], { stem: vo ? 'VOOR' : 'TEGEN', bedrag: vo ? { daan: 100, sven: 150, lisa: 75, yara: 120, ruben: 100, noor: 80, sanne: 100 }[id] : null })),
  S('voorzitter', 'uitslag', 'Aangenomen met 7 van 10. KOOP €100 ETH uitgevoerd (bedrag: het middelste van de voorstemmers, die zaten tussen €75 en €150).', [], { uitkomst: 'UITGEVOERD', voor: 7 }),
].map((m, i) => ({ ...m, seq: i + 1 }));

// Gemiste kansen (voorbeeld): ideeën die de verkenner tegenhield, 3 dagen later nagekeken
export const DEMO_IDEEEN = ['SOL', 'AVAX', 'LINK', 'DOGE', 'ADA', 'XRP', 'DOT', 'SOL', 'ETH', 'NEAR', 'ATOM', 'LTC'].map((asset, i) => ({ asset, actie: 'KOOP', status: 'tegengehouden', goed: [1, 5, 9].includes(i), na3_rendement: [1, 5, 9].includes(i) ? 0.031 : -0.012, t: new Date(NU - (i + 3) * 86400000).toISOString() }));

// Fase 2: elk besluit met het waarom, en wat Hamerslag leerde
const tt = uur => new Date(NU - uur * 3600000).toISOString();
const lijstStem = v => ['daan', 'sven', 'lisa', 'noor', 'ruben', 'yara', 'mark', 'sanne', 'femke', 'joost'].map((id, i) => ({ id, naam: id[0].toUpperCase() + id.slice(1), stem: i < v ? 'VOOR' : 'TEGEN' }));
export const DEMO_BESLUITEN = [
  { id: 6, t: tt(0.4), soort: 'zitting', round_id: 412, opdracht_id: 7, asset: 'AVAX', actie: 'KOOP', uitkomst: 'aangenomen', echt: true, bron: 'terugval', prijs: 21.4, stop: 0.10, doel: 0.20, kans: 0.52,
    reden: 'Avalanche zakte flink terwijl de markt bang is; vaak veert hij dan terug. Het parlement kocht, en het staat voor jou klaar.',
    redenen: ['Aanleiding: Avalanche zakte 14% in een week, terwijl de lange trend nog omhoog wijst.', 'In de afgelopen 2 jaar kwam bij AVAX in 52 van de 100 vergelijkbare gevallen eerst het doel (+20,0%) en pas daarna de verkoopgrens (−10%).', 'Past in je plan: koop €120 AVAX, pas na jouw tik.'],
    som: { bedrag: 120, kans: 0.52, goed: 23.4, mis: -12.6, kosten: 0.6, verwacht: 6.12 }, signalen: ['rsi', 'stemming'],
    stemmen: { voor: 7, tegen: 3, nodig: 6, totaal: 10, gestopt: false, lijst: lijstStem(7), beste: { voor: { id: 'lisa', naam: 'Lisa', tekst: 'De RSI staat op 31: zo laag kwam hij dit jaar drie keer, en alle drie de keren veerde hij binnen twee weken terug.' }, tegen: { id: 'daan', naam: 'Daan', tekst: 'De hele markt is bang. Als Bitcoin verder zakt, gaat Avalanche harder mee omlaag.' } } } },
  { id: 5, t: tt(3), soort: 'zitting', round_id: 409, asset: 'SOL', actie: 'KOOP', uitkomst: 'gestopt', echt: false, bron: 'nieuws', prijs: 104.1, stop: 0.08, doel: 0.15, kans: 0.47,
    reden: 'Na de eerste stemronde was het al duidelijk: 1 van 5 voor, 6 nodig.', redenen: ['Aanleiding: nieuws over een Solana-ETF.', 'In de afgelopen 2 jaar kwam bij SOL in 47 van de 100 vergelijkbare gevallen eerst het doel (+15,0%) en pas daarna de verkoopgrens (−8%).'],
    som: { bedrag: 300, kans: 0.47, goed: 43.5, mis: -25.5, kosten: 1.5, verwacht: 8.93 }, signalen: ['nieuws'],
    stemmen: { voor: 1, tegen: 4, nodig: 6, totaal: 5, gestopt: true, lijst: lijstStem(1).slice(0, 5), beste: { voor: { id: 'sven', naam: 'Sven', tekst: 'Een ETF brengt nieuw geld binnen.' }, tegen: { id: 'noor', naam: 'Noor', tekst: 'Dit nieuws was gisteren al bekend en zit al in de koers.' } } } },
  { id: 4, t: tt(6), soort: 'zitting', round_id: 405, asset: 'BTC', actie: 'KOOP', uitkomst: 'overgeslagen', echt: false, bron: null, prijs: 81100, reden: 'De verkenner vond geen kans met een positieve rekensom (38 munten bekeken). Geen debat: dat scheelt kosten.', redenen: [], som: null, stemmen: null, signalen: [] },
  { id: 3, t: tt(30), soort: 'zitting', round_id: 398, opdracht_id: 6, asset: 'LINK', actie: 'KOOP', uitkomst: 'aangenomen', echt: true, bron: 'trend', prijs: 13.9, stop: 0.10, doel: 0.20, kans: 0.55,
    reden: 'Chainlink zit in een stijgende trend. Het parlement kocht, en jij zei ja.', redenen: ['Aanleiding: boven het 50- en 200-dagen gemiddelde, en de maand omhoog.', 'In de afgelopen 2 jaar kwam bij LINK in 55 van de 100 vergelijkbare gevallen eerst het doel (+20,0%) en pas daarna de verkoopgrens (−10%).', 'Past in je plan: koop €85 LINK, pas na jouw tik.'],
    som: { bedrag: 85, kans: 0.55, goed: 16.58, mis: -8.93, kosten: 0.43, verwacht: 5.1 }, signalen: ['trend'],
    stemmen: { voor: 8, tegen: 2, nodig: 6, totaal: 10, gestopt: false, lijst: lijstStem(8), beste: { voor: { id: 'ruben', naam: 'Ruben', tekst: 'Trend omhoog en steeds meer volume: dat houdt vaak een paar weken aan.' }, tegen: { id: 'daan', naam: 'Daan', tekst: 'Al 30% gestegen deze maand; de makkelijke winst is gehaald.' } } } },
  { id: 2, t: tt(24 * 9), soort: 'spaarpot', opdracht_id: 3, asset: 'BTC', actie: 'KOOP', uitkomst: 'voorgelegd', echt: true, bron: 'Instapplan stap 1 van 4', prijs: 78500, reden: 'Stap 1 van je instapplan: in 4 stapjes over 3 weken je spaarpot vullen.', redenen: ['Stap 1 van je instapplan: in 4 stapjes over 3 weken je spaarpot vullen.', 'Volgens je plan: de spaarpot is 50% van je geld, voor maanden tot jaren.'], som: null, stemmen: null, signalen: [] },
  { id: 1, t: tt(24 * 12), soort: 'zitting', round_id: 340, asset: 'ETH', actie: 'KOOP', uitkomst: 'afgewezen', echt: false, bron: 'trend', prijs: 2890, stop: 0.10, doel: 0.20, kans: 0.5, reden: 'Niet genoeg helpers waren overtuigd: 4 van 10 voor, 6 nodig.', redenen: ['Aanleiding: Ethereum brak door het 50-dagen gemiddelde.'],
    som: { bedrag: 150, kans: 0.5, goed: 29.25, mis: -15.75, kosten: 0.75, verwacht: 6.75 }, signalen: ['trend'], na7: 0.074, goed7: false, goed: false, volg: { hoogste: 0.081, laagste: -0.012 },
    stemmen: { voor: 4, tegen: 6, nodig: 6, totaal: 10, gestopt: false, lijst: lijstStem(4), beste: { voor: { id: 'lisa', naam: 'Lisa', tekst: 'Een doorbraak met veel volume.' }, tegen: { id: 'noor', naam: 'Noor', tekst: 'Te vroeg; wacht op bevestiging.' } } } },
];
export const DEMO_LEREN = { week: '2026-W52', kansFactor: 0.95, gewichten: { lisa: 1.1, sven: 0.9 }, nagekeken: 34,
  lessen: [{ sleutel: 'KOOP|trend', tekst: 'Kopen na een stijgende trend ging 9 van de 12 keer goed.', goed: 9, n: 12, richting: 1 }, { sleutel: 'KOOP|nieuws', tekst: 'Kopen na een nieuwsbericht ging 3 van de 10 keer goed.', goed: 3, n: 10, richting: -1 }],
  samenvatting: { week: '2026-W52', tekst: 'dat kopen na nieuws vaak te laat is: het nieuws zit dan al in de koers.', ai: true } };
