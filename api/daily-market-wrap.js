const { timingSafeEqual } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const stocks = [
  ['HDFCBANK', 'HDFC Bank'],
  ['ICICIBANK', 'ICICI Bank'],
  ['MARUTI', 'Maruti Suzuki India'],
  ['HEROMOTOCO', 'Hero MotoCorp'],
];
const prefix = 'india-market-close-';
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const dayFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' });
const validDate = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
const displayDate = day => dayFormat.format(new Date(day + 'T12:00:00+05:30'));
const price = value => money.format(value);
const percent = move => (move > 0 ? '+' : '') + move.toFixed(2) + '%';

function authorized(header, secret) {
  if (!secret || typeof header !== 'string') return false;
  const expected = Buffer.from('Bearer ' + secret);
  const supplied = Buffer.from(header);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function request(url, init = {}) {
  return fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(7500) });
}

function parseBars(data, symbol, cutoff) {
  const meta = data?.meta;
  if (data.status === 'error' || meta?.symbol !== symbol || meta.mic_code !== 'XNSE' ||
      meta.currency !== 'INR' || meta.interval !== '1day' || !Array.isArray(data.values)) {
    throw new Error('Invalid market feed');
  }
  const bars = new Map();
  for (const bar of data.values) {
    if (!validDate(bar?.datetime)) throw new Error('Invalid session date');
    if (bar.datetime > cutoff) continue;
    const close = Number(bar.close);
    if (!Number.isFinite(close) || close <= 0 || bars.has(bar.datetime)) throw new Error('Invalid close');
    bars.set(bar.datetime, close);
  }
  if (bars.size < 2) throw new Error('Insufficient market history');
  return bars;
}

async function readSeries(symbol, cutoff, key) {
  const url = new URL('https://api.twelvedata.com/time_series');
  url.search = new URLSearchParams({ symbol, mic_code: 'XNSE', interval: '1day', adjust: 'none',
    end_date: cutoff, outputsize: '15', order: 'asc' });
  const response = await request(url, { headers: { Authorization: 'apikey ' + key } });
  if (!response.ok) throw new Error('Market feed unavailable');
  return parseBars(await response.json(), symbol, cutoff);
}

function sessions(series) {
  // Use the union so a missing bar on one stock cannot turn a two-day move into a daily move.
  const days = [...new Set(series.flatMap(bars => [...bars.keys()]))].sort();
  const results = [];
  for (let i = 1; i < days.length; i++) {
    const date = days[i], previous = days[i - 1];
    if (!series.every(bars => bars.has(date) && bars.has(previous))) continue;
    const quotes = stocks.map(([symbol, name], index) => {
      const close = series[index].get(date), before = series[index].get(previous);
      return { symbol, name, close, before, move: (close - before) / before * 100 };
    });
    results.push({ date, previous, quotes });
  }
  return results;
}

function makePost(session, publishedAt) {
  const { date, previous, quotes } = session;
  const title = 'India market close, ' + displayDate(date) + ' | Bank and auto shares';
  const up = quotes.filter(q => q.close > q.before).length;
  const down = quotes.filter(q => q.close < q.before).length;
  const flat = quotes.length - up - down;
  const breadth = [up && up + ' rose', down && down + ' fell', flat && flat + ' finished unchanged'].filter(Boolean).join(', ');
  const description = 'Of the four NSE shares tracked by Rupeevo, ' + breadth + '. HDFC Bank closed at ' +
    price(quotes[0].close) + ' and Maruti Suzuki India at ' + price(quotes[2].close) + '.';
  const movers = [...quotes].sort((a,b) => b.move - a.move);
  const highest = movers[0], lowest = movers[movers.length - 1];
  const range = percent(highest.move) === percent(lowest.move)
    ? 'All four percentage moves were the same when rounded to two decimal places.'
    : 'The daily moves in this watchlist ranged from ' + percent(lowest.move) + ' for ' + lowest.name +
      ' to ' + percent(highest.move) + ' for ' + highest.name + '.';
  const items = quotes.map(q => '<li><strong>' + q.name + ' (' + q.symbol + ')</strong> closed at ' +
    price(q.close) + ', compared with ' + price(q.before) + ' at the previous close (' + percent(q.move) + ').</li>').join('');
  const body = '<p>' + description + '</p><h2>Closing prices on ' + displayDate(date) + '</h2><ul>' + items +
    '</ul><h2>How the four shares compared</h2><p>' + range + ' The comparison covers this bank and auto watchlist only.</p>' +
    '<p>Prices are in rupees per share. Percentage changes compare the unadjusted NSE closes on ' +
    displayDate(previous) + ' and ' + displayDate(date) + '. A split or other corporate action can affect this comparison.</p>' +
    '<p>Market data from <a href="https://twelvedata.com/exchanges/XNSE">Twelve Data, NSE India</a>. ' +
    '<a href="/market-watch#daily-wrap">See the latest daily market wraps</a>.</p>';
  return {kind:'blog', slug:prefix + date, title, description, body, status:'published', published_at:publishedAt};
}

function database() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.SUPABASE_URL || JSON.parse(readFileSync(join(process.cwd(), 'supabase-config.json'), 'utf8')).url;
  if (!key || !url || new URL(url).protocol !== 'https:') throw new Error('Missing publishing database');
  const headers = { apikey:key };
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key;
  return async (path, options = {}) => {
    const response = await request(new URL('/rest/v1/' + path, url), {
      ...options, headers:{ ...headers, ...options.headers }
    });
    if (!response.ok) throw new Error('Publishing database unavailable');
    return response.status === 204 || options.method === 'POST' ? null : response.json();
  };
}

async function rebuild(db) {
  const settings = await db('settings?key=eq.deploy_hook&select=value&limit=1');
  const hook = new URL(settings[0]?.value || '');
  if (hook.origin !== 'https://api.vercel.com' || !hook.pathname.startsWith('/v1/integrations/deploy/')) {
    throw new Error('Missing deploy hook');
  }
  const response = await request(hook, { method:'POST' });
  if (!response.ok) throw new Error('Rebuild not accepted');
}

async function run() {
  const key = process.env.MARKET_WRAP_TWELVE_DATA_KEY;
  // Run after midnight IST and request only completed Indian calendar dates, including special sessions.
  const now = new Date();
  const cutoff = new Date(now.getTime() + (330 - 1440) * 60_000).toISOString().slice(0, 10);
  const series = await Promise.all(stocks.map(([symbol]) => readSeries(symbol, cutoff, key)));
  const available = sessions(series);
  const last = available.at(-1);
  if (!last || Date.parse(cutoff) - Date.parse(last.date) > 7 * 86400000) throw new Error('No recent complete session');

  const db = database();
  const filter = 'posts?kind=eq.blog&slug=like.' + prefix + '*';
  const [first] = await db(filter + '&select=slug&order=slug.asc&limit=1');
  const floor = first ? first.slug : prefix + last.date;
  const candidates = available.filter(s => prefix + s.date >= floor);
  if (!candidates.length) throw new Error('Feed is older than archive');
  const known = await db('posts?kind=eq.blog&slug=in.(' + candidates.map(s => prefix + s.date).join(',') + ')&select=slug,status');
  const existing = new Set(known.map(p => p.slug));
  const missing = candidates.filter(s => !existing.has(prefix + s.date));
  if (missing.length) {
    const posts = missing.map(s => makePost(s, now.toISOString()));
    // A dated CMS post belongs to its editor once inserted, including if moved back to draft.
    await db('posts?on_conflict=kind,slug', {method:'POST', headers:{'Content-Type':'application/json',
      Prefer:'resolution=ignore-duplicates,return=minimal'}, body:JSON.stringify(posts)});
  }
  const publicRows = await db(filter + '&status=eq.published&select=slug&order=slug.desc&limit=14');
  const published = publicRows.map(p => p.slug);
  let visible;
  try {
    const response = await request('https://www.rupeevo.com/market-wrap-releases.json', {cache:'no-store'});
    if (response.ok) visible = await response.json();
  } catch { /* A missing or outdated live build must be retried after a successful CMS write. */ }
  if ((published.length || Array.isArray(visible)) && JSON.stringify(visible) !== JSON.stringify(published)) {
    await rebuild(db);
  }
  return {session:last.date, newCandidates:missing.length};
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).setHeader('Allow', 'GET').end();
  if (!authorized(req.headers.authorization, process.env.CRON_SECRET)) return res.status(401).end();
  if (process.env.VERCEL_ENV !== 'production') return res.status(409).json({error:'Preview is read-only'});
  if (!process.env.MARKET_WRAP_TWELVE_DATA_KEY) return res.status(200).json({status:'inactive', reason:'No publishing feed configured'});
  try { return res.status(200).json(await run()); }
  catch (error) {
    // Avoid leaking provider credentials, database details or private deployment URLs to logs.
    console.error('Daily market wrap was not confirmed', error instanceof TypeError ? 'connection or configuration error' : 'feed, archive or rebuild error');
    return res.status(503).json({error:'Market wrap was not confirmed. Check feed, publishing settings and deployment status.'});
  }
};
