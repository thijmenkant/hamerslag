const sleep = ms => new Promise(r => setTimeout(r, ms));

// Finnhub gratis: max 60 aanvragen per minuut. Na de ronde aandelenkoersen (± 86 aanvragen) en met de
// nieuwsreflex ernaast loopt die grens snel vol: dan geeft Finnhub 429 ('te veel aanvragen'). Even wachten en
// opnieuw proberen lost dat op. Ook bij een time-out of een storing aan hun kant (5xx) nog een kans.
export async function getJsonHerhaal(url, headers = {}, { wachten = [3000, 10000, 20000], timeout = 25000 } = {}) {
  let laatste;
  for (let i = 0; i <= wachten.length; i++) {
    if (i) await sleep(wachten[i - 1]);
    let r;
    try { r = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) }); }
    catch (e) { laatste = e; continue; }                         // time-out of netwerk: nog een keer
    if (r.ok) return r.json();
    laatste = new Error(`${r.status} ${r.statusText} bij ${url.split('?')[0]}`);
    if (r.status !== 429 && r.status < 500) throw laatste;       // 401/403: sleutel fout, opnieuw proberen helpt niet
  }
  throw laatste;
}
