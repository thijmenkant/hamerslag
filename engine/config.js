// Alle instellingen op één plek. Geheime sleutels komen uit omgevingsvariabelen
// (GitHub Secrets), nooit uit de code.

// Lege waarden tellen als 'niet ingesteld' (GitHub geeft een lege tekst door voor een variabele die niet bestaat)
export const env = (k, d = undefined) => (process.env[k] === undefined || process.env[k] === '' ? d : process.env[k]);

export const CONFIG = {
  model: env('CLAUDE_MODEL', 'claude-haiku-5-5'),   // voorstellen, debat en controle (snel en goedkoop)
  budgetEur: 5,                                      // vast AI-budget per maand (bewust niet instelbaar): daarna stoppen de debatten, de rest draait door
  extraBudget: { '2026-12': 5 },                     // eenmalig extra per maand, bovenop wat er al uitgegeven was (dec 2026: nog €5 op jouw verzoek); de spaarstand blijft aan
  adviesReserve: 1,                                  // debatten stoppen €1 eerder: dat is voor je eigen adviesvragen en de spaarpot-keuze
  voorspellerPauze: env('VOORSPELLER_PAUZE', 'ja') !== 'nee',   // pauze: 37% goed bij een basiskans van 51% (dec 2026)
  spaarstandVanaf: 0.7,                              // vanaf 70% van het budget stemmen ook de Sonnet-traders met Haiku
  effort: env('AI_EFFORT', 'low'),                   // hoe lang de modellen eerst nadenken (betaald als output): low = kort en goedkoop
  startKapitaal: 1000,          // euro nepgeld
  kosten: 0.0025,               // 0,25% transactiekosten (zoals een exchange)
  spread: 0.001,                // +0,1% spread: je koopt net duurder en verkoopt net goedkoper
  slippageKlein: 0.003,         // +0,3% extra bij kleine munten (crypto buiten de top 20)
  stopLoss: -0.08,              // automatisch verkopen bij -8% op een positie
  winstDoel: 0.15,              // automatisch winst pakken bij +15%
  stopGrenzen: [-0.15, -0.03],  // traders mogen zelf een stop-loss kiezen tussen -15% en -3%
  doelGrenzen: [0.05, 0.40],    // en een winstdoel tussen +5% en +40%
  vastzettenVanaf: 0.10,        // staat een positie ooit +10%, dan schuift de stop-loss naar 0% (winst vastzetten)
  maxPerShort: 0.15,            // short gaan: max 15% van de totale waarde per short
  maxShortTotaal: 0.30,         // en max 30% in alle shorts samen
  wedpot: 100,                  // wedden op Polymarket: aparte pot uit het startkapitaal
  maxPerWed: 20,                // max €20 per weddenschap
  maxOpenWedden: 5,             // max 5 weddenschappen tegelijk
  wedVerschil: 0.10,            // alleen wedden als we minstens 10 procentpunt anders denken dan de markt
  maxPerAsset: 0.25,            // max 25% van totale waarde per asset
  minTrade: 10,                 // minimaal €10 per trade (crypto)
  minTradeAandeel: 50,          // aandelen en ETF's: minimaal €50, zodat de vaste orderkosten niet te zwaar wegen
  vasteKostenAandeel: 1,        // €1 vaste kosten per order bij aandelen en ETF's (zoals bij veel brokers)
  stemmenNodig: 6,              // 6 van de 10
  nieuwsMaxUren: 24,            // ouder nieuws gaat niet in het bronnenpakket
  maxNieuws: 12,
  beoordeelNaMinuten: 72 * 60,  // een stem wordt na 3 dagen beoordeeld (minder toeval)
  minBeweging: 0.001,           // kleiner dan 0,1% telt niet als goed of fout
  rotatie: { minBeoordeeld: 100, maxScore: 0.48 }, // wie eruit kan bij de maandwissel
  historiePunten: 336,
  dividendBelasting: 0.15,      // 15% dividendbelasting (VS met W-8BEN, en ook in Nederland)
  potStemmen: 7,                // geld uit de dividendpot uitgeven kan alleen met 7 van de 10 stemmen          // 7 dagen x 48 rondes
};

// Vier verschillende Claude-modellen: elke trader stemt met zijn eigen 'brein'.
// Prijzen in dollar per miljoen tokens (bron: platform.claude.com/docs/en/about-claude/pricing, nov 2026).
export const MODELLEN = {
  haiku:  { id: env('MODEL_HAIKU',  'claude-haiku-5-5'),  naam: 'Haiku 5.5',  in: 0.10, uit: 0.50, schrijf: 0.125, lees: 0.01 },
  sonnet: { id: env('MODEL_SONNET', 'claude-sonnet-5-5'), naam: 'Sonnet 5.5', in: 2,    uit: 10,   schrijf: 2.5,   lees: 0.10 },
  opus:   { id: env('MODEL_OPUS',   'claude-opus-5-5'),   naam: 'Opus 5.5',   in: 4,    uit: 20,   schrijf: 5,     lees: 0.20 },
  fable:  { id: env('MODEL_FABLE',  'claude-fable-5-2'),  naam: 'Fable 5.2',  in: 8,    uit: 40,   schrijf: 10,    lees: 0.20 },
};
export const prijsVan = id => Object.values(MODELLEN).find(m => m.id === id) || MODELLEN.opus; // onbekend: reken voorzichtig
// Verdeling 4/4/2 over drie modellen: de zwaarste denkers krijgen het sterkste model.
// Fable staat erbij voor later, maar is twee keer zo duur als Opus en wordt nu niet gebruikt.
// Opus is gestopt om kosten te sparen (2× zo duur als Sonnet; Haiku-traders scoorden niet slechter). Oude opus-traders stemmen met Sonnet.
export const START_MODEL = { noor: 'sonnet', joost: 'sonnet', mark: 'sonnet', daan: 'sonnet', lisa: 'sonnet', femke: 'sonnet', sven: 'haiku', yara: 'haiku', ruben: 'haiku', sanne: 'haiku' };

export const ASSETS = [
  { sym: 'BTC',  naam: 'Bitcoin',   soort: 'crypto',  cg: 'bitcoin', rank: 1 },
  { sym: 'ETH',  naam: 'Ethereum',  soort: 'crypto',  cg: 'ethereum', rank: 2 },
  { sym: 'SOL',  naam: 'Solana',    soort: 'crypto',  cg: 'solana' },
  { sym: 'XRP',  naam: 'XRP',       soort: 'crypto',  cg: 'ripple', rank: 3 },
  { sym: 'BNB',  naam: 'BNB',       soort: 'crypto',  cg: 'binancecoin' },
  { sym: 'DOGE', naam: 'Dogecoin',  soort: 'crypto',  cg: 'dogecoin' },
  { sym: 'AAPL', naam: 'Apple',     soort: 'aandeel', fh: 'AAPL' },
  { sym: 'NVDA', naam: 'Nvidia',    soort: 'aandeel', fh: 'NVDA' },
  { sym: 'TSLA', naam: 'Tesla',     soort: 'aandeel', fh: 'TSLA' },
  { sym: 'MSFT', naam: 'Microsoft', soort: 'aandeel', fh: 'MSFT' },
  { sym: 'AMZN', naam: 'Amazon',    soort: 'aandeel', fh: 'AMZN' },
  { sym: 'GOOGL', naam: 'Alphabet (Google)', soort: 'aandeel', fh: 'GOOGL' },
  { sym: 'META', naam: 'Meta',      soort: 'aandeel', fh: 'META' },
  { sym: 'ASML', naam: 'ASML',      soort: 'aandeel', fh: 'ASML' },
];
// KERN: vaste lijst voor de benchmark (kopen & vasthouden) en als startradar.
export const SYMS = ASSETS.map(a => a.sym);
export const assetBySym = Object.fromEntries(ASSETS.map(a => [a.sym, a]));

// Het hele universum dat in de app getoond wordt.
export const CRYPTO_TOP = 40;   // top 40 crypto op marktwaarde (live van CoinGecko)
export const STABLES = new Set(['usdt', 'usdc', 'dai', 'fdusd', 'usde', 'usds', 'tusd', 'pyusd', 'usdd', 'busd', 'frax', 'usd1', 'rlusd', 'usdtb', 'bsc-usd', 'susde', 'susds', 'wbtc', 'weth', 'steth', 'wsteth', 'weeth', 'cbbtc', 'reth', 'wbeth', 'lbtc', 'solvbtc', 'jitosol', 'bnsol', 'msol', 'buidl', 'usyc', 'ustb', 'xaut', 'paxg', 'gho', 'usdg', 'usdf', 'eurc']);
const EUROPA = new Set(['ASML', 'NVO', 'SHEL', 'ING']);
export const AANDELEN = [
  ['AAPL', 'Apple'], ['MSFT', 'Microsoft'], ['NVDA', 'Nvidia'], ['AMZN', 'Amazon'], ['GOOGL', 'Alphabet (Google)'], ['META', 'Meta'], ['TSLA', 'Tesla'],
  ['AVGO', 'Broadcom'], ['AMD', 'AMD'], ['TSM', 'TSMC'], ['ASML', 'ASML'], ['NFLX', 'Netflix'], ['ORCL', 'Oracle'], ['CRM', 'Salesforce'],
  ['ADBE', 'Adobe'], ['INTC', 'Intel'], ['QCOM', 'Qualcomm'], ['ARM', 'Arm Holdings'], ['PLTR', 'Palantir'], ['SHOP', 'Shopify'], ['UBER', 'Uber'],
  ['ABNB', 'Airbnb'], ['SPOT', 'Spotify'], ['PYPL', 'PayPal'], ['COIN', 'Coinbase'], ['MSTR', 'Strategy (MicroStrategy)'], ['HOOD', 'Robinhood'],
  ['V', 'Visa'], ['MA', 'Mastercard'], ['JPM', 'JPMorgan Chase'], ['GS', 'Goldman Sachs'], ['BAC', 'Bank of America'], ['BRK.B', 'Berkshire Hathaway'],
  ['WMT', 'Walmart'], ['COST', 'Costco'], ['KO', 'Coca-Cola'], ['PEP', 'PepsiCo'], ['MCD', "McDonald's"], ['NKE', 'Nike'], ['DIS', 'Disney'],
  ['LLY', 'Eli Lilly'], ['NVO', 'Novo Nordisk'], ['JNJ', 'Johnson & Johnson'], ['PFE', 'Pfizer'], ['XOM', 'ExxonMobil'], ['BA', 'Boeing'],
  ['SHEL', 'Shell'], ['ING', 'ING Groep'],
  // vastgoed (REIT's: verplicht het grootste deel van de winst uitkeren als dividend)
  ['O', 'Realty Income', 'vastgoed'], ['PLD', 'Prologis', 'vastgoed'],
  // Europese bedrijven, via hun notering in de VS (gratis koersen van Amsterdam bestaan niet)
  ['PHG', 'Philips', 'europa'], ['UL', 'Unilever', 'europa'], ['SAP', 'SAP', 'europa'], ['TTE', 'TotalEnergies', 'europa'],
].map(([sym, naam, cat], i) => ({ sym, naam, soort: 'aandeel', cat: cat || (EUROPA.has(sym) ? 'europa' : 'aandeel'), fh: sym, rank: i + 1 }));
const ETF_CAT = { GLD: 'grondstof', SLV: 'grondstof', TLT: 'obligatie', SMH: 'sector', XLK: 'sector', XLE: 'sector', XLF: 'sector', ARKK: 'thema', IBIT: 'crypto', ETHA: 'crypto' };
export const ETFS = [
  ['SPY', 'S&P 500 ETF'], ['QQQ', 'Nasdaq-100 ETF'], ['VTI', 'Totale VS-markt ETF'], ['IWM', 'Russell 2000 (small caps)'], ['DIA', 'Dow Jones ETF'],
  ['VEA', 'Ontwikkelde markten ETF'], ['EEM', 'Opkomende markten ETF'], ['GLD', 'Goud ETF'], ['SLV', 'Zilver ETF'], ['TLT', 'VS-staatsobligaties 20+ jaar'],
  ['SMH', 'Chipbedrijven ETF'], ['XLK', 'Tech-sector ETF'], ['XLE', 'Energie-sector ETF'], ['XLF', 'Financiële sector ETF'], ['ARKK', 'ARK Innovation ETF'],
  ['IBIT', 'iShares Bitcoin ETF'], ['ETHA', 'iShares Ethereum ETF'],
  // vastgoed
  ['VNQ', 'Vastgoed VS ETF', 'vastgoed'], ['XLRE', 'Vastgoedsector ETF', 'vastgoed'],
  // obligaties (leningen aan overheden en bedrijven: rustiger, keren rente uit)
  ['BND', 'Totale obligatiemarkt VS', 'obligatie'], ['IEF', 'VS-staatsobligaties 7-10 jaar', 'obligatie'], ['SHY', 'VS-staatsobligaties 1-3 jaar', 'obligatie'], ['LQD', 'Bedrijfsobligaties ETF', 'obligatie'],
  // grondstoffen
  ['USO', 'Olie ETF', 'grondstof'], ['UNG', 'Aardgas ETF', 'grondstof'], ['DBA', 'Landbouw ETF', 'grondstof'], ['CPER', 'Koper ETF', 'grondstof'],
  // Europa
  ['EWN', 'Nederland ETF (MSCI Netherlands)', 'europa'], ['VGK', 'Europa ETF', 'europa'], ['EZU', 'Eurozone ETF', 'europa'], ['FEZ', 'Euro Stoxx 50 ETF', 'europa'], ['EWG', 'Duitsland ETF', 'europa'],
].map(([sym, naam, cat], i) => ({ sym, naam, soort: 'etf', cat: cat || ETF_CAT[sym] || 'index', fh: sym, rank: i + 1 }));
// Staking: crypto die je bezit levert rente op. Geschatte netto rentes per jaar, na de commissie
// van een exchange (zoals Bitvavo). Echte rentes schommelen: controleer ze af en toe.
export const STAKING = { ETH: 0.025, SOL: 0.055, ADA: 0.022, DOT: 0.10, ATOM: 0.12, AVAX: 0.055, NEAR: 0.06, TRX: 0.035, SUI: 0.025, APT: 0.06, TON: 0.03, POL: 0.025, INJ: 0.08, TIA: 0.08, SEI: 0.04 };

// Uurcheck: elk uur kijken of er iets gebeurt (kost geen AI). Zo ja: een voorzitting bekijkt de kansen
// (één goedkope AI-aanroep) en besluit pas daarna of er een echte zitting komt.
// Mijn advies: persoonlijk advies voor echt geld. Hamerslag plaatst alleen een order als jij in de app op
// 'Uitvoeren' drukt (en Uitvoeren in je profiel aan staat), alleen crypto op Bitvavo, en binnen deze grenzen.
export const ADVIES = {
  model: env('MODEL_ADVIES', 'claude-sonnet-5-5'),   // echt geld: het betere model, ± 3 cent per advies
  effort: 'medium',                                  // en wat langer nadenken dan de zittingen
  maxVragenPerDag: 20,
  maxSeintjesPerDag: 3,                              // automatische adviezen (harde daling, sterke trade van het parlement)
  dalingAlarm: -0.10,                                // seintje als iets wat je hebt in 24 uur 10% of meer zakt
  sterkeMeerderheid: 8,                              // seintje als het parlement met 8 of meer van de 10 stemmen handelt
  // Uitvoeren (na jouw akkoord). Max per order en per week kun je in je profiel lager of hoger zetten.
  maxPerOrder: 500,                                  // euro per order
  maxPerWeek: 1000,                                  // euro aan aankopen per 7 dagen
  koersMarge: 0.03,                                  // niet uitvoeren als de koers sinds het voorstel 3% in je nadeel bewoog
  voorstelUren: 3,                                   // zo lang kun je op Uitvoeren drukken
  akkoordMinuten: 180,                               // een akkoord geldt voor één order en vervalt na 3 uur
  operatorId: Number(env('BITVAVO_OPERATOR_ID', '1001')),   // verplicht bij Bitvavo: een vast nummer voor 'deze bot'
};

// Echt geld: Hamerslag beheert je Bitvavo-geld volgens het plan. Elke order blijft een knop voor jou: niets zonder jouw tik.
//   Spaarpot (kern)  70%: Bitcoin minstens de helft, daarnaast hooguit 3 andere munten (top 10, ≥ 4 jaar oud,
//                    goed verhandelbaar op Bitvavo, geen stablecoins). Opbouwen met het instapplan, 1× per maand controle.
//   Kansen           hooguit 30%: vrije keuze uit de top 100 (≥ €1 miljoen handel per dag op Bitvavo), elk met een
//                    meeschuivende verkoopgrens. Hoogstens 25% per munt, 5 munten tegelijk, 3 aankopen per week.
//   Euro             geen vaste buffer (jouw keuze, dec 2026): wat niet in spaarpot of kansen zit, staat in euro.
export const ECHT = {
  spaarpot: 0.70,                        // deel van je totaal
  spaarpotBtcMin: 0.50,                  // Bitcoin is minstens de helft van de spaarpot
  spaarpotMaxAnder: 3,                   // daarnaast hooguit 3 andere munten
  spaarpotTop: 10,                       // alleen munten uit de top 10 op marktwaarde
  spaarpotMinJaren: 4,                   // die minstens 4 jaar bestaan
  spaarpotMinAndere: 0.10,               // een andere munt krijgt minstens 10% van de spaarpot (anders te klein om te kopen)
  actiefDeel: 0.30,                      // kansen: hoogstens 30% van je totaal
  maxPerKans: 0.25,                      // hoogstens 25% van je totaal in één kans-munt (gedurfder, dec 2026; was 15%)
  maxActieveMunten: 5,
  maxAankopenPerWeek: 3,
  afkoelUren: 48,                        // dezelfde munt niet binnen 48 uur opnieuw
  kansTop: 100,                          // kansen: alleen munten uit de top 100
  minVolumeEur: 1e6,                     // en minstens €1 miljoen handel per dag op Bitvavo
  verkoopgrens: { top10: 0.10, anders: 0.15 },   // meeschuivende verkoopgrens: zoveel onder de hoogste koers sinds aankoop
  grensStap: 0.01,                       // de grens schuift pas mee als hij minstens 1% omhoog kan (scheelt verzoeken)
  maxVerliesPerKans: 0.03,               // bedrag per kans: bij de verkoopgrens verlies je hooguit 3% van je totaal (gedurfder, dec 2026; was 1,5%)
  verkoopRustDagen: 7,                   // de eerste 7 dagen geen verkoopvoorstel op eigen idee (wel bij ernstig nieuws)
  buffer: 0,                             // geen vaste euro-buffer (70/30/0)
  ultiem: { buffer: 0, minStemmen: 8, signalen: 4, perDagen: 30 },      // ultieme kans: zonder buffer heeft dit geen effect
  minTrade: 50,                          // kleinere trades kosten naar verhouding te veel: overslaan
  minSignalen: 2,                        // van de 4: trend, RSI, nieuws, angstmeter
  extraStemBoven: 200,                   // meer dan €200 of een munt buiten de top 10: 7 stemmen nodig
  topRank: 10,
  noodrem: -0.25,                        // 25% onder je inleg: niets meer kopen
  noodremUit: -0.20,                     // weer aan boven −20%
  herbalanceer: 0.05,                    // spaarpot: 1× per maand bijstellen als een munt 5 procentpunt afwijkt
  instap: { versie: 2, stappen: 2, minStappen: 2, dagen: 7, opnieuwUren: 24, maxPogingen: 3 },   // nieuw geld in 2 stapjes binnen 1 week (gedurfder, dec 2026; was 4 over 3 weken)
  maatstaf: { BTC: 1 },                  // waarmee we ons meten: alles op dag 1 in Bitcoin en niets meer doen
  inbreng: { ADA: 39.44, LUNA2: 0.02 },  // crypto die je al had op dag 1: telt als inleg, niet als winst
};
// Wanneer werd een munt gelanceerd? (voor de spaarpot: minstens 4 jaar oud). Onbekend = niet in de spaarpot.
export const LANCERING = {
  BTC: '2009-01', ETH: '2015-07', XRP: '2012-06', BNB: '2017-07', SOL: '2020-03', DOGE: '2013-12', ADA: '2017-09', TRX: '2017-09',
  LTC: '2011-10', BCH: '2017-08', LINK: '2017-09', XLM: '2014-07', AVAX: '2020-09', DOT: '2020-08', HBAR: '2019-09', XMR: '2014-04',
  SHIB: '2020-08', UNI: '2020-09', NEAR: '2020-04', ATOM: '2019-03', ETC: '2016-07', ZEC: '2016-10', LEO: '2019-05', TON: '2021-08',
  ICP: '2021-05', APT: '2022-10', SUI: '2023-05', HYPE: '2024-11', PEPE: '2023-04', TAO: '2023-03', CRO: '2018-11', ALGO: '2019-06',
};

export const ZITTING = {
  // Vaste zittingen, 7 per dag (Nederlandse tijd), altijd, zonder voorzitting vooraf. Afgestemd op de Amerikaanse
  // beurs (15:30–22:00): 16 uur (net na de opening en de Amerikaanse cijfers van 14:30), 18 uur (midden) en
  // 21 uur (laatste uur). 's Nachts en 's ochtends alleen crypto, dus daar minder vaak.
  // De uurchecks daartussen zijn gratis: ze werken koersen en bronnen bij en sparen wat opvalt op voor de volgende zitting.
  uren: [0, 5, 10, 13, 16, 18, 21],
  uitgebreid: { radar: 30, nieuws: 20, dagkoersen: 12, wedmarkten: 8, debatDelen: [4, 4, 3] },
  rustMin: 25,                  // minimaal 25 minuten na de vorige zitting
  bezigMaxMin: 15,              // een zitting die nog 'bezig' is en jonger dan 15 minuten: niets starten (geen dubbele zittingen)
  stilteUur: 12,                // (oud, van de voorzitting) na 12 uur zonder zitting sowieso even rondkijken
  maxPerDag: 16,                // (oud) gewone zittingen per 24 uur
  minScore: 6,                  // (oud) de voorzitting hield alleen een zitting bij een kans met score 6 of hoger
  // Hoeveel moet iets bewegen om op te vallen? [in het afgelopen uur, sinds de vorige zitting]
  drempel: {
    cryptoGroot: [0.02, 0.04],  // top 10 crypto
    crypto: [0.04, 0.08],
    aandeel: [0.015, 0.03],
    index: [0.008, 0.015], sector: [0.012, 0.025], thema: [0.015, 0.03], crypto_etf: [0.02, 0.04],
    grondstof: [0.01, 0.02],    // goud, zilver, olie, ...
    obligatie: [0.005, 0.01],
    vastgoed: [0.01, 0.02], europa: [0.01, 0.02],
  },
  bezitFactor: 0.6,             // wat we bezitten valt eerder op (60% van de drempel)
  maxBewegers: 8,
  vangnetMarge: 0.02,
  // Herhaald voorstel: is hetzelfde (zelfde asset, zelfde actie) in de afgelopen 12 uur al afgewezen en is er sindsdien
  // niets veranderd (koers niet flink bewogen, geen nieuw nieuws), dan slaat de zaal het debat en de stemming over.
  herhalingUren: 12,           // positie binnen 2% van stop-loss of winstdoel: altijd een zitting
  nieuwsBelang: 2,              // nieuw nieuws met minimaal dit belang over iets wat we volgen
};

// Hoeveel moet iets bewegen om op te vallen? [in een uur, sinds de vorige zitting]
export function drempelVan(sym) {
  const a = UNIVERSUM.get(sym) || {};
  const D = ZITTING.drempel;
  if (a.soort === 'crypto') return (a.rank ?? 99) <= 10 ? D.cryptoGroot : D.crypto;
  if (a.soort === 'etf') return D[a.cat === 'crypto' ? 'crypto_etf' : a.cat] || D.index;
  return D[a.cat] || D.aandeel;
}

export const RADAR_MAX = 20;    // zoveel assets krijgen de traders per ronde in hun pakket

export const UNIVERSUM = new Map([...ASSETS, ...AANDELEN, ...ETFS].map(a => [a.sym, a]));
export const registreer = a => { const b = UNIVERSUM.get(a.sym); if (b && b.soort !== a.soort) return null; UNIVERSUM.set(a.sym, { ...b, ...a }); return UNIVERSUM.get(a.sym); };
export const vindAsset = sym => UNIVERSUM.get(sym);

// Trefwoorden per asset voor het koppelen van nieuws (naam + symbool, behalve gewone woorden)
const STOPWOORDEN = new Set(['spy', 'dia', 'vea', 'eem', 'gld', 'slv', 'tlt', 'smh', 'xlk', 'xle', 'xlf', 'vti', 'iwm', 'qqq', 'arkk', 'arm', 'coin', 'shop', 'hood', 'dis', 'cost', 'near', 'link', 'ton', 'uni', 'one', 'op', 'etc', 'atom', 'dot', 'hype', 'render', 'stellar', 'mantle', 'ing', 'sui', 'pep', 'ada', 'apt', 'gas', 'ape', 'sand', 'mana', 'flow', 'kas', 'tao', 'vet', 'fil', 'icp']);
export function trefwoorden(a) {
  const w = new Set(KOPPELING[a.sym] || []);
  const naam = a.naam.toLowerCase().replace(/\s*\(.*\)$/, '');
  if (naam.length >= 3 && !STOPWOORDEN.has(naam)) w.add(naam);
  const sym = a.sym.toLowerCase();
  if (sym.length >= 3 && !STOPWOORDEN.has(sym)) w.add(sym);
  return [...w];
}

// Nieuwsreflex: welke woorden in een kop horen bij welke asset.
// 'MARKT' = nieuws dat alles raakt (oorlog, rente, ...).
export const KOPPELING = {
  USO: ['oil', 'olie', 'opec', 'brent', 'crude'], UNG: ['natural gas', 'aardgas', 'gasprijs', 'lng'], DBA: ['wheat', 'tarwe', 'grain', 'cocoa', 'cacao', 'coffee', 'koffie'],
  CPER: ['copper', 'koper'], TLT: ['treasury', 'treasuries', 'bond yield', 'obligatie'], IEF: ['treasury', 'bond yield', 'fed'], BND: ['bond market', 'obligatiemarkt'],
  VNQ: ['real estate', 'vastgoed', 'housing', 'huizenmarkt'], EWN: ['aex', 'nederland', 'dutch'], VGK: ['europe', 'europa', 'ecb'], EZU: ['eurozone', 'ecb', 'lagarde'], FEZ: ['euro stoxx'], EWG: ['germany', 'duitsland', 'dax'],
  BTC: ['bitcoin', 'btc'],
  ETH: ['ethereum', 'ether', 'eth', 'vitalik'],
  SOL: ['solana', 'sol'],
  XRP: ['xrp', 'ripple'],
  BNB: ['bnb', 'binance coin'],
  DOGE: ['dogecoin', 'doge'],
  AMZN: ['amazon', 'aws', 'jassy', 'bezos'],
  GOOGL: ['google', 'alphabet', 'pichai', 'gemini', 'youtube'],
  META: ['meta', 'facebook', 'instagram', 'whatsapp', 'zuckerberg'],
  ASML: ['asml', 'chipmachine', 'chipmachines', 'lithography', 'lithografie', 'veldhoven'],
  GOOGL: ['google', 'alphabet', 'pichai', 'gemini', 'youtube'],
  MSTR: ['microstrategy', 'saylor', 'strategy inc'],
  COIN: ['coinbase'],
  ING: ['ing groep', 'ing bank'],
  LLY: ['eli lilly', 'mounjaro', 'zepbound'],
  NVO: ['novo nordisk', 'ozempic', 'wegovy'],
  TSM: ['tsmc', 'taiwan semiconductor'],
  AVGO: ['broadcom'],
  SPY: ['s&p 500', 's&p500'], QQQ: ['nasdaq-100', 'nasdaq 100'], IWM: ['russell 2000', 'small caps'], DIA: ['dow jones'],
  GLD: ['gold', 'goud', 'goudprijs'], SLV: ['silver', 'zilver'], TLT: ['treasury', 'treasuries', 'staatsobligaties', 'bond yields'],
  SMH: ['semiconductor', 'semiconductors', 'chipsector'], XLE: ['oil', 'olie', 'olieprijs', 'opec', 'brent'], XLF: ['banks', 'banken'],
  IBIT: ['bitcoin etf', 'ibit'], ETHA: ['ether etf', 'ethereum etf', 'etha'], EEM: ['emerging markets', 'opkomende markten'],
  AAPL: ['apple', 'iphone', 'tim cook'],
  NVDA: ['nvidia', 'huang', 'chipmaker', 'chipmakers', 'gpu', 'blackwell'],
  TSLA: ['tesla', 'musk', 'robotaxi'],
  MSFT: ['microsoft', 'nadella', 'openai', 'azure', 'copilot'],
  CRYPTO: ['crypto', 'cryptomunt', 'cryptomunten', 'stablecoin', 'coinbase', 'binance'],
  MARKT: ['attack', 'missile', 'invasion', 'aanval', 'sanctions', 'sancties', 'fed', 'ecb', 'rente', 'interest rate', 'rate cut', 'rate hike', 'inflation', 'inflatie', 'war', 'oorlog', 'tariff', 'tariffs', 'importheffing', 'recession', 'recessie', 'nasdaq', 's&p 500', 'wall street', 'beurs'],
};

// Gewicht van woorden in een kop. Spoeddebat vanaf SPOED.drempel punten.
export const GEWICHT = {
  3: ['war', 'attack', 'invasion', 'invade', 'missile', 'nuclear', 'oorlog', 'aanval', 'sanction', 'sanctions', 'sancties', 'crash', 'collapse', 'bankrupt', 'bankruptcy', 'faillissement', 'failliet', 'default', 'hack', 'hacked', 'gehackt', 'fraud', 'fraude', 'emergency', 'noodtoestand', 'spionage'],
  2: ['ceo', 'topman', 'topvrouw', 'resign', 'resigns', 'steps down', 'stapt op', 'ontslagen', 'fired', 'weggestuurd', 'returns', 'terug als', 'keert terug', 'acquisition', 'acquire', 'overname', 'merger', 'fusie', 'lawsuit', 'rechtszaak', 'etf', 'approval', 'goedkeuring', 'ban', 'verbod', 'record high', 'recordhoogte', 'earnings', 'kwartaalcijfers', 'outflows', 'inflows', 'sell-off', 'selloff', 'plunge', 'soars', 'kelder', 'schiet omhoog', 'tariff', 'tariffs', 'importheffing'],
  1: ['fed', 'ecb', 'rente', 'rate', 'inflation', 'inflatie', 'trump', 'china', 'russia', 'rusland', 'ukraine', 'oekraïne', 'iran', 'israel', 'recession', 'recessie', 'sec', 'record', 'layoffs', 'ontslagronde'],
};

export const SPOED = {
  drempel: 3,             // minimaal aantal punten (asset genoemd = +1)
  maxLeeftijdMin: 30,     // alleen vers nieuws triggert een spoeddebat
  rustNaRondeMin: 10,     // niet vlak na een gewone ronde
  rustNaSpoedMin: 60,     // max 1 spoeddebat per uur
  maxPerDag: 6,           // houdt de kosten binnen je budget
};

// Amerikaanse beurs ongeveer open (UTC). Aan de voorzichtige kant: bij twijfel dicht.
// Amerikaanse beursdagen: dicht op feestdagen, eerder dicht (13:00 New Yorkse tijd) op een paar dagen
export const BEURS_DICHT = {
  '2026-01-01': 'Nieuwjaar', '2026-01-19': 'Martin Luther King Day', '2026-02-16': 'Presidents Day', '2026-04-03': 'Goede Vrijdag',
  '2026-05-25': 'Memorial Day', '2026-06-19': 'Juneteenth', '2026-07-03': 'Onafhankelijkheidsdag', '2026-09-07': 'Labor Day',
  '2026-11-26': 'Thanksgiving', '2026-12-25': 'Kerst',
  '2027-01-01': 'Nieuwjaar', '2027-01-18': 'Martin Luther King Day', '2027-02-15': 'Presidents Day', '2027-03-26': 'Goede Vrijdag',
  '2027-05-31': 'Memorial Day', '2027-06-18': 'Juneteenth', '2027-07-05': 'Onafhankelijkheidsdag', '2027-09-06': 'Labor Day',
  '2027-11-25': 'Thanksgiving', '2027-12-24': 'Kerst',
};
export const BEURS_KORT = { '2026-11-27': 'dag na Thanksgiving', '2026-12-24': 'kerstavond', '2027-11-26': 'dag na Thanksgiving' };
// Rentebesluiten van de Amerikaanse centrale bank (Fed), bron: federalreserve.gov (2027 herzien op 12 nov 2026).
// Datum = de dag van het besluit (20:00 Nederlandse tijd). Oktober 2027 is een overleg zonder besluit.
export const RENTEBESLUIT = { '2026-12-09': 'Fed', '2027-01-27': 'Fed', '2027-03-17': 'Fed', '2027-04-28': 'Fed', '2027-06-09': 'Fed', '2027-07-28': 'Fed', '2027-09-15': 'Fed', '2027-11-17': 'Fed' };

// Open van 9:30 tot 16:00 New Yorkse tijd (op korte dagen tot 13:00). We rekenen in New Yorkse tijd, zodat de
// zomertijd vanzelf klopt (de VS en Europa wisselen niet op dezelfde dag). Aan de voorzichtige kant: 5 min voor het slot dicht.
const NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });
export function beursOpen(d = new Date()) {
  const p = Object.fromEntries(NY.formatToParts(d).map(x => [x.type, x.value]));
  if (p.weekday === 'Sat' || p.weekday === 'Sun') return false;
  const datum = `${p.year}-${p.month}-${p.day}`;
  if (BEURS_DICHT[datum]) return false;
  const m = Number(p.hour) * 60 + Number(p.minute);
  return m >= 9 * 60 + 30 && m <= (BEURS_KORT[datum] ? 12 * 60 + 55 : 15 * 60 + 55);
}
