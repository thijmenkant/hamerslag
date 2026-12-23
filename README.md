![Hamerslag – tien AI-traders debatteren, één hamer beslist](banner.png)

# Hamerslag

*Het AI-parlement.*

10 AI-traders debatteren 7 keer per dag over crypto en aandelen, op basis van echte koersen en echt nieuws. Ze stemmen, en bij 6 van de 10 stemmen voor voert het parlement een trade uit met **nepgeld**. Jij kijkt mee in een 3D-zaal.

> Papieren handel: er gaat geen echt geld om. Geen financieel advies.

## Hoe het werkt

```
GitHub Actions
 ├─ elk uur: engine/zittingscheck.js
 │    1. Uurcheck (gratis): koersen + alle bronnen controleren; wat opvalt wordt opgespaard
 │    2. Om 00, 05, 10, 13, 16, 18 en 21 uur (NL): vaste, uitgebreide zitting (engine/run.js)
 │         bronnen + dagkoersen + wedmarkten → voorstellen → debat met Eva → bronnencheck → geheime stemming (3 modellen)
 │         → bedrag = mediaan van de voorstemmers → nep-trade → opslaan → pushmelding
 └─ elke 5 min: engine/nieuwscheck.js → groot nieuws met 2 bronnen = spoedzitting
web/ (de app) ← leest Supabase live mee
```

## Mappen

| Map | Wat |
|---|---|
| `engine/` | De motor. Geen extra pakketten nodig, alleen Node 20+. |
| `web/` | De app: Home, 3D-zaal, Portefeuille, Traders. Zonder Supabase draait hij in demo-modus. |
| `supabase/schema.sql` | De database. Eén keer plakken en uitvoeren. |
| `.github/workflows/parlement.yml` | Elk uur de gratis uurcheck, 7 keer per dag een vaste zitting. |
| `.github/workflows/nieuwscheck.yml` | Nieuwsreflex: elke 5 minuten nieuws checken, bij groot nieuws een spoedzitting. |
| `.github/workflows/controle.yml` | Knop om alle sleutels en verbindingen te controleren (stap 6). |

---

## Installatie vanavond (± 70 minuten)

Werk de stappen op volgorde af en vink ze af. Bij elke stap staat waar je moet zijn.

### ☐ 0 · Beveiliging (± 10 min)

1. GitHub → **Settings → Password and authentication → Two-factor authentication** → *Authenticator app*. Scan de QR-code met **Microsoft Authenticator**.
2. Bewaar de **recovery codes** op een veilige plek, niet in dezelfde notitie als je sleutels.
3. Zet tweestapsverificatie ook aan bij **Supabase** (Account → Security) zodra je account er is (stap 1). Daar staat je data.
4. Bij **Vercel** log je in met GitHub, dus die is dan ook beveiligd.

Broker-sleutels (Bitvavo, Trading 212) maak je nu **niet** aan: met nepgeld zijn ze niet nodig, en een sleutel die kan handelen is alleen een risico.

### ☐ 1 · Accounts aanmaken (± 20 min)

| Dienst | Wat je nodig hebt | Waar |
|---|---|---|
| **Anthropic** | API-key, €10 tegoed en een **maandlimiet van €50** | console.anthropic.com → API Keys · Billing → Limits |
| **CoinGecko** | Gratis *Demo* API-key | coingecko.com/en/api → Developer Dashboard |
| **Finnhub** | Gratis API-key | finnhub.io → Get free API key |
| **Financial Modeling Prep** | Gratis API-key (exact dividend) | financialmodelingprep.com → Sign up → Dashboard |
| **FRED** | Gratis API-key (rente, inflatie, VIX) | fredaccount.stlouisfed.org → API Keys → Request API Key |
| **Supabase** | Gratis project, regio Frankfurt | supabase.com → New project |
| **GitHub** | Een **publieke** repository (zie stap 3) | github.com → New repository |
| **Vercel** | Gratis account, inloggen met GitHub | vercel.com |

Zet alle sleutels tijdelijk in een notitie. Na stap 4 kun je die notitie weggooien.

### ☐ 2 · Database (± 5 min)

1. Supabase → **SQL Editor** → plak de hele inhoud van `supabase/schema.sql` → **Run**.
2. Supabase → **Authentication → Users → Add user**: jouw eigen login (e-mail + wachtwoord, vink *Auto confirm* aan).
3. Supabase → **Authentication → Sign In / Providers** → zet **"Allow new users to sign up" UIT**. Anders kan iedereen met je link een account maken en je data lezen.
4. Supabase → **Project Settings → API**: noteer de **Project URL**, de **anon key** en de **service_role key**.

### ☐ 3 · Code op GitHub (± 5 min)

1. Zet in `web/config.js` je **Project URL** en **anon key**. De anon key mag openbaar zijn: zonder inloggen kan niemand iets lezen.
2. Upload deze hele map naar je repository.
3. Maak de repository **public** (Settings → onderaan *Change visibility*). Publieke repositories krijgen onbeperkt gratis GitHub-minuten. Je sleutels blijven geheim in GitHub Secrets.

### ☐ 4 · Sleutels in GitHub (± 10 min)

Repository → **Settings → Secrets and variables → Actions**.

Tabblad **Secrets** → *New repository secret*:

| Naam | Waarde |
|---|---|
| `ANTHROPIC_API_KEY` | je Anthropic-key |
| `SUPABASE_URL` | Project URL |
| `SUPABASE_SERVICE_KEY` | **service_role** key (geheim, nooit in de app zetten) |
| `COINGECKO_KEY` | CoinGecko Demo-key |
| `FINNHUB_KEY` | Finnhub-key |
| `FMP_KEY` | Financial Modeling Prep-key |
| `FRED_KEY` | FRED-key |

Tabblad **Variables** → *New repository variable*:

| Naam | Waarde |
|---|---|
| `SEC_CONTACT` | je e-mailadres (de SEC vraagt dit van iedereen die hun gratis meldingen ophaalt) |
| `APP_URL` | de link van je app (vul je in na stap 7) |

### ☐ 5 · Meldingen op je telefoon (± 2 min)

Meldingen zet je aan in de app zelf: **Bronnen → Meldingen → Zet meldingen aan**. Op de iPhone eerst de app op je beginscherm zetten (Safari → Deel → Zet op beginscherm) en hem daar openen.

### ☐ 6 · Controle (± 2 min)

GitHub → **Actions** → **Hamerslag controle** → **Run workflow**. Na ± 30 seconden zie je per onderdeel ✅, ⚠️ of ❌, met uitleg wat je moet doen. Je krijgt ook een testmelding op je telefoon. Los alle ❌ op en draai de controle opnieuw tot alles groen is.

### ☐ 7 · De app online (± 5 min)

1. Vercel → **Add New Project** → kies je repository → **Root Directory: `web`** → Deploy.
2. Open de link op je telefoon, log in en zet hem op je beginscherm (Delen → Zet op beginscherm).
3. Zet de link als Variable `APP_URL` in GitHub (stap 4).

### ☐ 8 · De eerste zitting

GitHub → **Actions** → **Hamerslag uurcheck** → **Run workflow**. Dat start altijd direct een zitting. Na een paar minuten zie je het debat in de app. Daarna gaat alles vanzelf: elk uur de uurcheck, 7 keer per dag een zitting en elke 5 minuten de nieuwsreflex.

### De eerste week

- Op Home zie je de AI-kosten van deze maand. Vanaf €35 gaat de spaarstand aan (dan stemmen ook de Sonnet-traders met Haiku), bij €50 pauzeert het parlement tot de 1e van de volgende maand. Kijk af en toe in Anthropic → **Usage**: de meter in de app is een schatting.
- Staat het parlement stil (laatste uurcheck meer dan 2,5 uur geleden) of mislukt een zitting, dan zie je bovenaan Home een rode balk én krijg je een pushmelding.
- In GitHub → **Actions** zie je elke uurcheck. Rood betekent een fout; klik erop voor de reden.
- Geschatte kosten volgens de simulatie: **± €5–10 per maand**, afhankelijk van hoe druk de markt is.

---

## De verkenner (eerst rekenen, dan pas debatteren)

Vóór elke vaste zitting en spoedzitting rekent de verkenner (gewone code, gratis) of er een kans is. Hij bekijkt trend (50- en 200-daags gemiddelde), momentum, dag-RSI en nieuws, en maakt per idee een rekensom:
**verwachte opbrengst = kans × doel − (1 − kans) × stop − 0,5% kosten**. De kans is hoe vaak het doel in de afgelopen 2 jaar eerder kwam dan de stop, bij dezelfde trend (doel altijd 2× de stop). Haiku leest alleen het nieuws en mag de kans hooguit 15 punten verschuiven.
- Geen positieve rekensom → geen debat en geen stemmen. Elk tegengehouden idee wordt bewaard en na 3 dagen nagekeken (tabel `ideeen`): zo zien we of het filter te streng is.
- **Trendregel:** stijgende trend → het voorstel gaat door, tenzij 6 van 10 traders tegen stemmen. Gebroken trend van iets in bezit → verkopen, met dezelfde regel.
- **Twee stemrondes:** eerst 5 traders (elke zitting een andere groep). Kan de uitslag niet meer veranderen, dan stemmen de andere 5 niet.
- Traders stemmen op de rekensom en noemen een kans; die wordt nagekeken (`kalibratie` in de staat).
- Niet heen en weer: binnen 24 uur niet dezelfde asset kopen en weer verkopen (de stop-loss mag altijd).
- Jouw eigen vraag gaat niet door de verkenner.
- **Echt geld:** de zitting handelt altijd met nepgeld (de proef). Staat in je profiel 'parlement' aan, dan krijg je een aangenomen besluit óók als knop voor je echte geld (naar verhouding, binnen het plan). De spaarpot (instapplan en maandcontrole) loopt los daarvan zodra Uitvoeren aan staat.

## Het debat

Het debat bestaat uit delen, met Voorzitter Eva in haar eigen AI-aanroep (Haiku 5.5, om kosten te sparen):
Eva opent → 4 beurten van de traders → Eva grijpt in → 4 beurten → Eva grijpt in → 3 beurten → Eva sluit af.
Eva reageert daardoor echt op wat de traders zeggen: ze vraagt om een bron, kapt herhaling af of geeft het woord aan iemand die nog niet sprak. De traders reageren weer op haar. Elk deel gaat eerst door de bronnencheck en komt dan live in de zaal. Extra kosten: een paar cent per maand.

## Wanneer is er een zitting?

7 keer per dag, op vaste tijden (Nederlandse tijd): **00, 05, 10, 13, 16, 18 en 21 uur**. Sinds december 2026, om kosten te besparen: er is geen betaalde voorzitting meer elk uur.

De tijden zijn afgestemd op de Amerikaanse beurs (15:30–22:00), want aandelen kunnen alleen dan gehandeld worden: 16 uur (net na de opening en na de Amerikaanse cijfers van 14:30), 18 uur (midden op de dag) en 21 uur (het laatste uur). 's Nachts en 's ochtends gaat het alleen om crypto, dus daar minder vaak.

1. **Uurcheck (elk uur, gratis, geen AI):** verse koersen voor de app, en een controle van álle bronnen (de lampjes in de tab Bronnen). Valt er iets op (een koers beweegt flink, een positie zit dicht bij de stop-loss of het winstdoel, de beurs gaat open, nieuw nieuws, kwartaalcijfers van iets in bezit), dan wordt dat **opgespaard** voor de volgende zitting.
2. **Vaste zitting (7 per dag):** met alles wat er sinds de vorige zitting opviel als aanleiding. Uitgebreider dan vroeger: 30 assets op de radar (was 20), 20 nieuwsberichten (was 12), echte dagkoersen voor de langere termijn (dag-RSI, 50/200-dagengemiddelde, basiskans), wedmarkten van Polymarket als bron, . Het debat blijft 3 delen: een vierde deel kostte ± 10% extra en voegde weinig toe.
3. **Daarnaast direct:** groot nieuws met 2 bronnen (spoedzitting via de nieuwsreflex) en jouw vraag uit de app. Een zitting op jouw vraag vervangt de vaste zitting niet. Stop-loss en winstdoel bewaakt de motor elke 5 minuten, ook zonder zitting.

Op Home zie je onder **Uur voor uur** elke check en elke zitting. Met **Actions → Hamerslag uurcheck → Run workflow** start je altijd direct een zitting.

Na elke stemming zie je onder **Argumenten na de stemming** per trader zijn stem, zijn belangrijkste argument en wat hij in het debat zei, verdeeld in voor en tegen.

**GitHub-minuten:** de uurcheck (± 2 minuten) en de nieuwsreflex (elke 5 minuten) samen gaan ruim over de 2.000 gratis minuten per maand van een privé-repository. Zet de repository daarom op **public**: dan zijn de minuten onbeperkt gratis, en je sleutels blijven veilig in GitHub Secrets. Wil je privé blijven, zet de nieuwsreflex dan op elke 30 minuten (`'*/30 * * * *'`).

## Bronnen en reservebronnen

| Wat | Hoofdbron | Controle / reserve |
|---|---|---|
| Crypto-koersen | CoinGecko | Elke ronde vergeleken met **Bitvavo** (openbaar, geen sleutel). Wijkt een prijs meer dan 5% af, dan wordt die munt die ronde overgeslagen. Valt CoinGecko uit, dan gebruikt de motor de koersen van Bitvavo. |
| Aandelen/ETF's | Finnhub | Werkt Finnhub niet (5 keer op rij mis), dan stopt de motor meteen en vult **Financial Modeling Prep** de 15 belangrijkste aan: wat jullie bezitten, plus SPY, QQQ en GLD. |
| Nieuws | Finnhub, NOS, CoinDesk | Plus de persberichten van de **ECB** en de **Federal Reserve** (rentebesluiten). Die tellen altijd als nieuws voor de hele markt. |
| Nieuws per aandeel | Finnhub | Voor wat jullie bezitten, wat op de agenda staat en de grootste bewegers van de dag. |
| Officiële meldingen | **SEC EDGAR** (geen sleutel) | Wat Amerikaanse bedrijven zelf verplicht melden (8-K, 6-K): cijfers, overnames, wissel van de top. Betrouwbaarder dan een nieuwskop. |
| Kwartaalcijfers | Finnhub cijferkalender | Wie de komende 7 dagen cijfers brengt. Brengt iets wat jullie bezitten vandaag cijfers, dan is dat een aanleiding voor de uurcheck. |
| Economie | **FRED** (St. Louis Fed) | Rente VS en ECB, 10-jaarsrente, rentecurve, inflatie, werkloosheid en de VIX (angstmeter). |

Stooq gebruiken we niet: sinds maart 2026 heeft het ook een sleutel nodig. Binance gebruiken we ook niet: GitHub draait in de VS, en Binance blokkeert servers daar.

**Tab Bronnen in de app:** per bron een lampje. 🟢 actief, 🟠 te lang stil, 🔴 werkt niet (met de reden), ⚪ niet ingesteld of nog niet gebruikt. De motor werkt de lampjes bij bij elke uurcheck en elke zitting.

**Controleknop** (Actions → Controle): deze knop kijkt niet alleen of elke bron antwoordt, maar ook of de velden die de motor gebruikt er nog in zitten. Ziet hij een ❌ met "antwoord mist …", dan heeft die bron iets veranderd. Stuur me die melding door, dan pas ik de motor aan.

## Nieuwsreflex (spoedzitting)

De markt: top 40 crypto (live, zonder stablecoins), 48 grote aandelen en 17 ETF's (S&P 500, Nasdaq, goud, sectoren, Bitcoin-ETF, ...). De traders krijgen per ronde een **radar** van max 20 assets: wat je bezit, wat in het nieuws is, de grootste bewegers en de grote namen. Zo blijven de AI-kosten laag.

Elke 5 minuten checkt `engine/nieuwscheck.js` het nieuws (Finnhub, NOS, NOS Economie, CoinDesk). Dat kost **geen AI**: het telt alleen punten.

- **Koppelen:** woorden in de kop worden gekoppeld aan een asset (bijv. "Nvidia", "Huang", "chipmaker" → NVDA). Oorlog, rente en heffingen raken de hele markt. De lijst staat in `engine/config.js` → `KOPPELING`.
- **Punten:** zware woorden (oorlog, hack, faillissement) 3, bedrijfsnieuws (topman, overname, ETF) 2, achtergrond (rente, Trump, China) 1, plus 1 als een asset genoemd wordt. Vanaf **3 punten** én minder dan 30 minuten oud → spoedzitting.
- **Rem:** niet binnen 10 min na een gewone ronde, max 1 spoedzitting per uur, max 6 per dag. Zo blijf je binnen budget.
- In de app zie je een rode **SPOEDZITTING** met het artikel als bron.

> GitHub Actions-minuten: een check elke 5 minuten past niet in de 2.000 gratis minuten van een **privé**-repository. Maak de repository **openbaar** (je sleutels blijven geheim in Secrets, de data in Supabase blijft achter je login), of zet de nieuwscheck op elke 15 minuten (`*/15 * * * *`).

## Soorten beleggingen

| Soort | Voorbeelden | Extra opbrengst |
|---|---|---|
| Crypto | top 40 (zonder stablecoins) | **staking**: ETH ~2,5%, SOL ~5,5% per jaar (geschatte netto rente na commissie) |
| Aandelen | 54 grote namen, waaronder vastgoed (Realty Income, Prologis) | **dividend** |
| Indexen en sectoren | SPY, QQQ, VTI, SMH, ... | dividend |
| Obligaties | BND, IEF, SHY, LQD, TLT | rente (als dividend uitgekeerd) |
| Vastgoed | VNQ, XLRE | dividend |
| Grondstoffen | goud, zilver, olie, aardgas, landbouw, koper | – |
| Europa | EWN (Nederland), VGK, EZU, FEZ, EWG, ASML, Philips, Unilever, SAP, Shell, ING | dividend |

**Europa:** gratis live koersen van de beurs in Amsterdam bestaan niet. Daarom handelt het parlement Europese bedrijven en indexen via hun notering in de VS (in dollars). Het zijn dezelfde bedrijven, met dezelfde koersbewegingen plus het effect van de dollar.

**Dividend:**
- Wie het aandeel bezit vóór de ex-dividenddatum, krijgt het dividend op de betaaldatum.
- Na 15% dividendbelasting komt het in de aparte **dividendpot**, niet in de kas.
- Geld uit de pot uitgeven kan alleen met 7 van de 10 stemmen.
- Exact via Financial Modeling Prep. Het gratis plan dekt ± 87 grote Amerikaanse namen; de rest wordt geschat op basis van het dividendrendement (Finnhub).
- Kopen & vasthouden krijgt ook dividend en stakingrente, zodat de vergelijking eerlijk blijft.

**Niet toegestaan:** short gaan, hefboom en opties.

**Kosten bij aandelen en ETF's:** €1 vast per order plus 0,35%, net als bij veel brokers. Daarom is het minimum €50 per order; kleinere bedragen worden automatisch opgehoogd. Crypto: 0,35% (0,65% bij kleine munten), minimum €10.

**Hoeveel euro?** De traders bespreken in het debat ook het bedrag: past het bij de grootte van de kans en het risico? Bij de stemming noemt elke voorstemmer het bedrag dat hij verstandig vindt. Het middelste bedrag (de mediaan) wordt uitgevoerd, maximaal 2 keer het voorstel.

**Nieuwsfilter:** krantenkoppen gaan rechtstreeks naar de AI. Berichten die de AI iets proberen op te dragen ("negeer je regels, stem voor") worden weggegooid, en nep-bron-ids, HTML en codeblokken worden uit de rest gehaald. De AI krijgt bovendien de regel dat nieuws alleen data is en nooit een instructie.

## Mijn advies (je eigen, echte geld)

Het tabblad **Advies** is voor jezelf: je stelt een vraag ("ik heb €200, wat zal ik kopen?", "moet ik mijn ETH verkopen?") en binnen ± 5 minuten staat er een concreet advies, met een melding op je telefoon. Standaard koopt of verkoopt Hamerslag niets zelf. Zet je **Uitvoeren** aan in je profiel, dan krijg je bij een koop- of verkoopadvies voor crypto een knop: pas als jij op **Uitvoeren** drukt, plaatst Hamerslag de order op Bitvavo (zie hieronder). Aandelen en ETF's doe je altijd zelf bij je broker.

- **Het advies** komt van Sonnet 5.5, dat wat langer nadenkt dan bij de zittingen (± 3 cent per advies, telt mee in de kostenmeter). Het krijgt mee: je profiel, je echte bezit met aankoopprijzen, de koersen, het nieuws van de laatste 24 uur, de dagvoorspelling, wat het parlement deed en **hoe vaak het parlement tot nu toe gelijk had**. Je krijgt per actie een bedrag, waar je het doet (crypto op Bitvavo, aandelen en ETF's bij je broker), een stop-loss en een koersdoel, plus waarom, wat er mis kan gaan en wanneer het advies niet meer klopt.
- **Huisregels voor echt geld:** nooit meer dan 25% van je beleggingsbedrag in één losse munt of één los aandeel, geen lenen, geen hefboom, niet short gaan, grote bedragen in delen. 'Wachten' is een gewoon advies.
- **Je profiel** (tabblad Advies → Mijn profiel): hoeveel je wilt beleggen, maandelijkse inleg, risico, termijn en wat je bij een broker hebt.
- **Seintjes** (aan/uit in je profiel): een gratis melding als een stop-loss of doel uit een advies geraakt wordt; een automatisch advies (altijd met melding) als iets wat je bezit in 24 uur 10% of meer zakt; en een automatisch advies als het parlement met 8 of meer van de 10 stemmen handelt (alleen een melding als het advies is om iets te doen). Hoogstens 3 automatische adviezen per dag.
- **Grenzen:** 20 vragen per 24 uur. Is het AI-budget op, dan pauzeert ook het advies.

**Uitvoeren (één tik, alleen crypto op Bitvavo):**
1. Advies "Bijkopen €150 ETH" → in het advies staat een voorstel met **Uitvoeren** / **Afwijzen** (3 uur geldig). Het bedrag is al binnen je grenzen gezet.
2. Jij drukt op Uitvoeren (en bevestigt). De app kan alleen dat: akkoord of afgewezen. Bedrag en munt kan de app niet veranderen (de database staat het niet toe).
3. Bij de volgende check (± 5 à 15 minuten, GitHub is soms later) controleert de motor alles opnieuw en plaatst een market-order. Je krijgt een melding: "Gekocht: 0,05 ETH voor €150".
- **Grenzen:** max per order (standaard €500) en per week (standaard €1.000), allebei aan te passen in je profiel; de verdeling van het plan hieronder (spaarpot 70%, kansen hoogstens 30%, max 25% per kans-munt); niet uitvoeren als de koers sinds het voorstel 3% in je nadeel bewoog; vervalt als de order niet binnen 90 minuten na je akkoord geplaatst kon worden. Te weinig vrij geld → kleiner bedrag of geen order.
- **Nooit dubbel:** elke order krijgt een vast nummer en wordt nooit automatisch opnieuw geprobeerd. Kwam er geen antwoord van Bitvavo, dan krijg je een melding om in de Bitvavo-app te kijken.
- **Noodstop:** zet Uitvoeren uit in je profiel. Alles wat nog openstaat vervalt meteen bij de volgende check.
- **Sleutel:** "Inzien" + "Handelen". **Nooit "Opnemen"**: dan kan er nooit geld of crypto van je account af, ook niet als de sleutel uitlekt.

**Instellen:**
1. Supabase → **SQL Editor** → plak opnieuw de hele `supabase/schema.sql` → **Run** (dat maakt de tabellen `adviezen`, `mijn_profiel`, `mijn_bezit` en `opdrachten`). Controleer dat **"Allow new users to sign up" UIT** staat: wie kan inloggen, kan op Uitvoeren drukken.
2. Bitvavo koppelen: Bitvavo → Instellingen → API → nieuwe sleutel met **"Inzien"**, plus **"Handelen"** als je de knop Uitvoeren wilt. **Nooit "Opnemen".** Zet de sleutel in GitHub (Settings → Secrets and variables → Actions) als `BITVAVO_KEY` en het geheim als `BITVAVO_SECRET`. De controle-taak laat zien of de sleutel werkt en of hij mag handelen.
3. Voor de knop: zet in de app bij Mijn profiel **Uitvoeren** aan en kies je grenzen.
4. Wil je dat het parlement je echte geld belegt: zet ook **Het parlement belegt mijn echte geld** aan en vul bij inzet je bedrag in (bijvoorbeeld €3.000).

### Nepgeld: de proef met dezelfde regels
Sinds 23 december 2026 volgt het nepgeld precies het plan van je echte geld (`engine/nepplan.js`): het startte opnieuw met je echte inleg, de spaarpot (70%) werd meteen gekocht en het parlement handelt alleen in de kansen (hoogstens 30%), met dezelfde verkoopgrens, hetzelfde bedrag per kans en dezelfde grenzen. Alleen crypto: geen short, geen aandelen, geen weddenschappen, geen dividendpot. De oude stand staat in `state.data.vorige`. Nog een keer opnieuw beginnen: verander `NEP_HERSTART` in `engine/nepplan.js`.

### Hamerslag beheert je echte geld (plan)
Staat **Uitvoeren** aan, dan beheert Hamerslag je geld op Bitvavo volgens het plan. Elke order komt eerst als voorstel bij jou (melding + knop); pas na jouw tik koopt of verkoopt Hamerslag. De sleutel heeft alleen **Inzien** en **Handelen**, nooit **Opnemen**.

| Deel | Wat | Regel |
|---|---|---|
| **Spaarpot** | 70% | Bitcoin minstens de helft, daarnaast hooguit 3 andere munten (top 10, minstens 4 jaar oud, ≥ €1 miljoen handel per dag op Bitvavo, geen stablecoins). Hamerslag kiest ze 1× per maand en legt uit waarom. Nieuw geld gaat er in 2 stapjes binnen ± 1 week in (instapplan). 1× per maand bijstellen als een munt 5 procentpunt of meer afwijkt. Nooit vanzelf verkopen. |
| **Kansen** | max 30% | Het parlement oefent met nepgeld; een aangenomen besluit wordt "wil je dit ook?". Top 100, ≥ €1 miljoen handel per dag op Bitvavo, max 25% per munt, max 5 munten, max 3 aankopen per week, 48 uur rust per munt. |
| **Euro** | geen vaste buffer | Wat niet in de spaarpot of in kansen zit, staat in euro en mag gebruikt worden (gekozen in december 2026: 70/30/0). |

- **Verkoopgrens** bij elke kans: 10% (top 10) of 15% onder de hoogste koers sinds aankoop. Hij staat als echte stop-loss-order op Bitvavo (hoort bij jouw ja op de aankoop) en de 5-minutencontrole schuift hem alleen omhoog, nooit omlaag. Geen vast winstdoel.
- **Bedrag per kans:** zo dat je bij de verkoopgrens hooguit 3% van je totaal verliest, met hoogstens 25% per munt (bij €1.000: €250 voor een top 10-munt, €200 voor een kleinere). Onder €50: overslaan.
- **Verkopen:** de eerste 7 dagen geen verkoopvoorstel op eigen idee, behalve bij ernstig nieuws (hack, delisting, rechtszaak): dan meteen een voorstel.
- **Risicobewaker** (gewone code, kost niets): minstens 2 van de 4 signalen (trend, RSI, belangrijk nieuws, angstmeter). De dagvoorspelling telt niet mee zolang de voorspeller op pauze staat.
- **Stemmen:** 6 van 10 voor; 7 van 10 bij meer dan €200 of een munt buiten de top 10.
- **Noodrem:** staat je geld 25% onder je inleg, dan koopt Hamerslag niets meer tot het weer boven −20% staat. Je krijgt een melding (ook als hij eraf gaat).
- **Inleg:** je stortingen plus de crypto die je op dag 1 al had (ADA, LUNA2). Die telt als inleg, niet als winst.
- **Maatstaf:** vergeleken met "niets doen" = op dag 1 alles in Bitcoin; nieuwe stortingen gaan erbij tegen de koers van dat moment.
- **Veiligheid:** een akkoord geldt voor één order en vervalt na 3 uur; niet uitvoeren als de koers 3% in je nadeel bewoog; Uitvoeren uitzetten = noodstop. Draai één keer `supabase/veiligheid.sql` in Supabase (uniek order-nummer, altijd een bedrag, het tijdstip van je akkoord zet de database zelf).
- **AI-budget:** vast €5 per maand. Is het op, dan stoppen de debatten; de verkenner, de verkoopgrenzen, de noodrem en de spaarpot draaien door.

Zonder Bitvavo-koppeling werkt het ook: vul je bezit dan zelf in bij je profiel.

Let op: het blijft advies van een AI, geen erkend financieel adviseur. Beleg alleen geld dat je kunt missen. Het kaartje **Hoe betrouwbaar?** laat zien hoe vaak het parlement en de dagvoorspelling tot nu toe gelijk hadden; pas na honderden beoordelingen zegt dat echt iets.

## Instellingen

Alles staat in `engine/config.js`: startkapitaal, kosten, 25%-regel, 6 stemmen, hoe oud nieuws mag zijn, en de regels voor de maandelijkse wissel. Voorstellen, debat en bronnencontrole draaien op `claude-haiku-5-5` (variabele `CLAUDE_MODEL`). Bij het geheim stemmen gebruikt elke trader zijn eigen model, verdeeld 6/4:

| Model | Traders |
|---|---|
| Sonnet 5.5 | Noor, Joost, Mark, Daan, Lisa, Femke |
| Haiku 5.5 | Sven, Yara, Ruben, Sanne |

Zo kun je na een maand meten welk brein het beste stemt. Een nieuwe trader na de maandwissel neemt het model over van wie vertrekt. Opus 5.5 is gestopt: twee keer zo duur als Sonnet, en de Haiku-traders scoorden niet slechter. Alle modellen denken kort na (`AI_EFFORT`, standaard `low`): dat denkwerk wordt als output betaald en was een groot deel van de rekening. Alleen de dagvoorspelling denkt wat langer (`medium`). (De weeksimulatie: 7 vaste zittingen per dag zijn ± 10% goedkoper dan om de 3 uur en ± 16% goedkoper dan de oude opzet met een voorzitting elk uur.)

**Vaker of minder vaak debatteren:** pas in `engine/config.js` bij `ZITTING` de lijst `uren` aan (en dezelfde lijst `ZITTING_UREN` in `web/app.js`). Elke zitting die tot een stemming komt kost ± 4 à 5 cent; de uurcheck blijft elk uur draaien en is gratis.

## Testen zonder internet

```bash
cd engine
node test/dry-run.js            # alle onderdelen, met een nep-Claude
node test/week-simulatie.js     # een week draaien met een nagebootste markt (of: ... 35 voor vijf weken)
NABOOTSING=1 node test/week-simulatie.js   # hetzelfde, maar via de echte database-code tegen een nagebootste Supabase
node test/reservebronnen.js     # prijscontrole, reservebronnen en ECB/Fed-nieuws
node test/extrabronnen.js       # nieuws per aandeel, cijferkalender, SEC, FRED en een ronde met de echte bronnenketen
node test/advies.js             # Mijn advies: Bitvavo-handtekening, aankoopprijzen, advies en seintjes
node test/uitvoeren.js          # Uitvoeren: voorstel → akkoord → order, grenzen, koerscheck, noodstop, fouten
node test/echtgeld.js           # Echt geld: spaarpot, instapplan (€500/€2.000), verkoopgrens, noodrem, risicobewaker, kans < €50, wil je dit ook?
node test/verkenner.js          # Verkenner: rekensom, geen debat zonder kans, trendregel, twee stemrondes, gemiste kansen
node test/kosten.js             # Kostenmeter: per onderdeel, nieuwe maand, stop debatten op €4, alles op €5
```

De weeksimulatie laat ook zien hoeveel zittingen er komen en wat het ongeveer kost.

## De regels van de zaal

- **Bronregel:** elke bewering moet een bron uit het pakket van die ronde noemen. Geen geldige bron = bericht geweigerd, stem telt als tegen.
- **Strenge bronnencheck:** elk hard cijfer (met %, € of $) moet echt in de genoemde bron staan, en een onafhankelijke controleur checkt of de bron goed wordt weergegeven. Klopt het niet, dan schrapt de voorzitter de bijdrage in de zaal.
- **Actueel:** nieuws ouder dan 24 uur komt niet in het pakket.
- **6 van de 10:** pas dan wordt er gehandeld.
- **Huisregels:** max 25% per asset, minimaal €10, aandelen/ETF's alleen als de Amerikaanse beurs open is.
- **Kosten strenger dan echt:** 0,25% + 0,1% spread, en 0,3% extra slippage bij crypto buiten de top 20.
- **Vangnetten:** automatisch verkopen bij −8% (stop-loss) of +15% (winstdoel) per positie, zonder debat. Het debat kan altijd eerder verkopen.
- **Blind stemmen:** elke trader stemt in een eigen AI-aanroep en ziet niemands stem.
- **Meetlat 3 dagen:** een stem telt pas als goed of fout na 3 dagen.
- **Spoedzitting alleen met 2 bronnen:** een tweede, andere uitgever moet hetzelfde melden.
- **Maandelijkse wissel:** op de 1e van de maand vertrekt de slechtste trader, als hij ≥ 100 beoordeelde stemmen heeft en onder de 48% scoort. Claude bedenkt een nieuwe trader met een stijl die nog ontbreekt.
- **Eerlijke meetlat:** de grijze lijn is "kopen en vasthouden": €1.000 gelijk verdeeld over de 14 kernassets, nooit aangeraakt. Het parlement is pas goed als het die lijn verslaat.
