import { alpaca, env, json, preflight } from "../_shared/common.ts";

async function finnhub(path: string) {
  const token = env("FINNHUB_API_KEY");
  if (!token) return null;
  const separator = path.includes("?") ? "&" : "?";
  const response = await fetch(`https://finnhub.io/api/v1${path}${separator}token=${encodeURIComponent(token)}`);
  return response.ok ? response.json() : null;
}

async function earnings(symbol: string) {
  const now = new Date();
  const end = new Date(now);
  end.setDate(end.getDate() + 120);
  const payload = await finnhub(
    `/calendar/earnings?from=${now.toISOString().slice(0, 10)}&to=${end.toISOString().slice(0, 10)}&symbol=${symbol}`,
  );
  const row = payload?.earningsCalendar?.[0];
  return row ? {
    date: row.date ?? null,
    timing: row.hour === "bmo" ? "Before market" : row.hour === "amc" ? "After hours" : "Time not announced",
    epsForecast: row.epsEstimate ?? null,
    fiscalQuarter: row.quarter && row.year ? `Q${row.quarter} ${row.year}` : null,
  } : null;
}

async function dailyChart(symbol: string, creds: ReturnType<typeof alpaca>) {
  if (!creds.configured) return [];
  const start = new Date();
  start.setUTCDate(start.getUTCDate() - 160);
  const url = new URL("/v2/stocks/bars", creds.dataUrl);
  url.searchParams.set("symbols", symbol);
  url.searchParams.set("timeframe", "1Day");
  url.searchParams.set("start", start.toISOString());
  url.searchParams.set("limit", "5000");
  url.searchParams.set("adjustment", "all");
  const response = await fetch(url, { headers: creds.headers });
  if (!response.ok) return [];
  const bars = (await response.json()).bars?.[symbol] ?? [];
  const closes = bars.map((bar: any) => bar.c);
  const average = (end: number, window: number) => {
    const values = closes.slice(end - window + 1, end + 1);
    return values.length === window ? values.reduce((a: number, b: number) => a + b, 0) / window : null;
  };
  return bars.slice(-80).map((bar: any, offset: number) => {
    const index = bars.length - Math.min(80, bars.length) + offset;
    return { t: bar.t.slice(0, 10), close: bar.c, sma20: average(index, 20), sma50: average(index, 50) };
  });
}

async function yahooBehavior(symbol: string) {
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=10y&interval=1d&events=earn`,
      { headers: { "User-Agent": "Mozilla/5.0" } },
    );
    if (!res.ok) return null;
    const payload = await res.json();
    const result = payload?.chart?.result?.[0];
    if (!result) return null;
    const timestamps: number[] = result.timestamp ?? [];
    const quote = result.indicators?.quote?.[0] ?? {};
    const opens: Array<number | null> = quote.open ?? [];
    const highs: Array<number | null> = quote.high ?? [];
    const lows: Array<number | null> = quote.low ?? [];
    const closes: Array<number | null> = quote.close ?? [];
    const volumes: Array<number | null> = quote.volume ?? [];

    const bars: { t: string; open: number; high: number; low: number; close: number; volume: number | null }[] = [];
    for (let i = 0; i < timestamps.length; i++) {
      const c = closes[i];
      if (typeof c !== "number" || !Number.isFinite(c) || c <= 0) continue;
      const o = typeof opens[i] === "number" && Number.isFinite(opens[i]) ? opens[i]! : c;
      const h = typeof highs[i] === "number" && Number.isFinite(highs[i]) ? highs[i]! : c;
      const l = typeof lows[i] === "number" && Number.isFinite(lows[i]) ? lows[i]! : c;
      const v = typeof volumes[i] === "number" && Number.isFinite(volumes[i]) ? volumes[i]! : null;
      const t = new Date(timestamps[i] * 1000).toISOString().slice(0, 10);
      bars.push({ t, open: o, high: h, low: l, close: c, volume: v });
    }

    const earnEvents = result.events?.earnings ?? {};
    const earningsList: { date: string; epsActual?: number | null; epsEstimate?: number | null; surprisePct?: number | null; quarter?: string | null }[] = [];
    for (const raw of Object.values(earnEvents) as any[]) {
      const ts = typeof raw?.date === "number" ? raw.date : null;
      if (!ts) continue;
      const date = new Date(ts * 1000).toISOString().slice(0, 10);
      const actual = typeof raw.epsactual === "number" ? raw.epsactual : null;
      const estimate = typeof raw.epsestimate === "number" ? raw.epsestimate : null;
      const surprisePct =
        actual != null && estimate != null && estimate !== 0
          ? ((actual - estimate) / Math.abs(estimate)) * 100
          : null;
      earningsList.push({ date, epsActual: actual, epsEstimate: estimate, surprisePct, quarter: null });
    }

    return { bars, earnings: earningsList };
  } catch {
    return null;
  }
}

async function alpacaHistoryBars(symbol: string, creds: ReturnType<typeof alpaca>) {
  if (!creds.configured) return [];
  const start = new Date();
  start.setUTCFullYear(start.getUTCFullYear() - 2);
  const url = new URL("/v2/stocks/bars", creds.dataUrl);
  url.searchParams.set("symbols", symbol);
  url.searchParams.set("timeframe", "1Day");
  url.searchParams.set("start", start.toISOString());
  url.searchParams.set("limit", "1000");
  url.searchParams.set("adjustment", "all");
  const response = await fetch(url, { headers: creds.headers });
  if (!response.ok) return [];
  const bars = (await response.json()).bars?.[symbol] ?? [];
  return bars.map((bar: any) => ({
    t: String(bar.t).slice(0, 10),
    open: bar.o,
    high: bar.h,
    low: bar.l,
    close: bar.c,
    volume: typeof bar.v === "number" ? bar.v : null,
  }));
}

async function finnhubHistoricalEarnings(symbol: string) {
  const now = new Date();
  const twoYearsAgo = new Date(now);
  twoYearsAgo.setUTCFullYear(twoYearsAgo.getUTCFullYear() - 2);
  const [surprises, calendar] = await Promise.all([
    finnhub(`/stock/earnings?symbol=${symbol}&limit=10`),
    finnhub(
      `/calendar/earnings?from=${twoYearsAgo.toISOString().slice(0, 10)}&to=${now.toISOString().slice(0, 10)}&symbol=${symbol}`,
    ),
  ]);
  const out: { date: string; epsActual?: number | null; epsEstimate?: number | null; surprisePct?: number | null; quarter?: string | null }[] = [];
  if (Array.isArray(calendar?.earningsCalendar)) {
    for (const row of calendar.earningsCalendar) {
      if (!row?.date) continue;
      const actual = typeof row.epsActual === "number" ? row.epsActual : null;
      const estimate = typeof row.epsEstimate === "number" ? row.epsEstimate : null;
      const surprisePct =
        actual != null && estimate != null && estimate !== 0
          ? ((actual - estimate) / Math.abs(estimate)) * 100
          : null;
      out.push({
        date: String(row.date),
        epsActual: actual,
        epsEstimate: estimate,
        surprisePct,
        quarter: row.quarter && row.year ? `Q${row.quarter} ${row.year}` : null,
      });
    }
  }
  if (out.length === 0 && Array.isArray(surprises)) {
    for (const row of surprises) {
      if (!row?.period) continue;
      out.push({
        date: String(row.period),
        epsActual: typeof row.actual === "number" ? row.actual : null,
        epsEstimate: typeof row.estimate === "number" ? row.estimate : null,
        surprisePct: typeof row.surprisePercent === "number" ? row.surprisePercent : null,
        quarter: row.quarter && row.year ? `Q${row.quarter} ${row.year}` : null,
      });
    }
  }
  return out;
}

const SEC_HEADERS = { "User-Agent": "TraderOtto/1.0 (contact@traderotto.app)" };
let secCikMapPromise: Promise<Map<string, string>> | null = null;

function getSecCikMap(): Promise<Map<string, string>> {
  if (!secCikMapPromise) {
    secCikMapPromise = fetch("https://www.sec.gov/files/company_tickers.json", { headers: SEC_HEADERS })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const map = new Map<string, string>();
        if (data && typeof data === "object") {
          for (const row of Object.values(data) as any[]) {
            if (row?.ticker && row?.cik_str != null) {
              map.set(String(row.ticker).toUpperCase(), String(row.cik_str).padStart(10, "0"));
            }
          }
        }
        return map;
      })
      .catch(() => new Map<string, string>());
  }
  return secCikMapPromise;
}

type EarningsItem = {
  date: string;
  epsActual?: number | null;
  epsEstimate?: number | null;
  surprisePct?: number | null;
  quarter?: string | null;
};

async function secEdgarEarnings(symbol: string): Promise<EarningsItem[]> {
  try {
    const map = await getSecCikMap();
    const cik = map.get(symbol.toUpperCase()) ?? map.get(symbol.toUpperCase().replace(".", "-"));
    if (!cik) return [];
    const res = await fetch(`https://data.sec.gov/submissions/CIK${cik}.json`, { headers: SEC_HEADERS });
    if (!res.ok) return [];
    const sub = await res.json();
    const rec = sub?.filings?.recent;
    if (!rec?.form || !rec?.filingDate) return [];

    const k8Dates: string[] = [];
    const q10Dates: string[] = [];
    for (let i = 0; i < rec.form.length; i++) {
      const form = String(rec.form[i] ?? "");
      const date = String(rec.filingDate[i] ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      if (form === "8-K" && String(rec.items?.[i] ?? "").includes("2.02")) {
        k8Dates.push(date);
      } else if (form === "10-Q" || form === "10-K") {
        q10Dates.push(date);
      }
    }

    const chosen = k8Dates.length >= 8 ? k8Dates : q10Dates;
    // Dedupe dates within 20 days of each other (e.g. amended 8-K)
    const sorted = [...chosen].sort();
    const deduped: EarningsItem[] = [];
    for (const date of sorted) {
      const prev = deduped[deduped.length - 1];
      if (prev) {
        const gapDays = (Date.parse(date) - Date.parse(prev.date)) / 86_400_000;
        if (gapDays < 20) continue;
      }
      deduped.push({ date, epsActual: null, epsEstimate: null, surprisePct: null, quarter: null });
    }
    return deduped;
  } catch {
    return [];
  }
}

function mergeEarnings(primary: EarningsItem[], secondary: EarningsItem[]): EarningsItem[] {
  const merged: EarningsItem[] = [...primary];
  for (const item of secondary) {
    const t = Date.parse(item.date);
    if (!Number.isFinite(t)) continue;
    const match = merged.find((m) => Math.abs(Date.parse(m.date) - t) <= 10 * 86_400_000);
    if (match) {
      if (match.epsActual == null && item.epsActual != null) match.epsActual = item.epsActual;
      if (match.epsEstimate == null && item.epsEstimate != null) match.epsEstimate = item.epsEstimate;
      if (match.surprisePct == null && item.surprisePct != null) match.surprisePct = item.surprisePct;
      if (!match.quarter && item.quarter) match.quarter = item.quarter;
    } else {
      merged.push(item);
    }
  }
  return merged.sort((a, b) => a.date.localeCompare(b.date));
}

Deno.serve(async (request) => {
  const early = preflight(request);
  if (early) return early;
  const url = new URL(request.url);
  const symbol = (url.searchParams.get("symbol") ?? "").toUpperCase();
  if (!/^[A-Z.-]{1,10}$/.test(symbol)) return json({ error: "invalid_symbol" }, 400);
  if (url.searchParams.get("behavior") === "1") {
    const creds = alpaca();
    const [yahoo, fhEarnings, secEarnings] = await Promise.all([
      yahooBehavior(symbol),
      finnhubHistoricalEarnings(symbol),
      secEdgarEarnings(symbol),
    ]);
    const bars = yahoo?.bars?.length ? yahoo.bars : await alpacaHistoryBars(symbol, creds);
    const baseEarnings = yahoo?.earnings?.length ? yahoo.earnings : fhEarnings;
    const earningsList = mergeEarnings(baseEarnings, secEarnings);
    return json({
      symbol,
      bars,
      earnings: earningsList,
      source: yahoo?.bars?.length ? "yahoo" : bars.length ? "alpaca" : "unavailable",
    });
  }
  const lite = url.searchParams.get("lite") ?? "";
  if (lite) {
    const [next, profile] = await Promise.all([
      lite !== "industry" ? earnings(symbol) : Promise.resolve(null),
      lite !== "earnings" ? finnhub(`/stock/profile2?symbol=${symbol}`) : Promise.resolve(null),
    ]);
    return json({
      symbol,
      date: next?.date ?? null,
      timing: next?.timing ?? null,
      epsForecast: next?.epsForecast ?? null,
      fiscalQuarter: next?.fiscalQuarter ?? null,
      sector: profile?.finnhubIndustry ?? null,
    });
  }
  const creds = alpaca();
  const now = Math.floor(Date.now() / 1000);
  const weekAgo = now - 7 * 86_400;
  const [snapshotResponse, clockResponse, newsResponse, profile, metrics, recommendation, companyNews, next, chart] = await Promise.all([
    creds.configured ? fetch(`${creds.dataUrl}/v2/stocks/${symbol}/snapshot`, { headers: creds.headers }) : null,
    creds.configured ? fetch(`${creds.tradingUrl}/v2/clock`, { headers: creds.headers }) : null,
    creds.configured ? fetch(`${creds.dataUrl}/v1beta1/news?symbols=${symbol}&limit=5&sort=desc&exclude_contentless=true`, { headers: creds.headers }) : null,
    finnhub(`/stock/profile2?symbol=${symbol}`),
    finnhub(`/stock/metric?symbol=${symbol}&metric=all`),
    finnhub(`/stock/recommendation?symbol=${symbol}`),
    finnhub(`/company-news?symbol=${symbol}&from=${new Date(weekAgo * 1000).toISOString().slice(0, 10)}&to=${new Date().toISOString().slice(0, 10)}`),
    earnings(symbol),
    dailyChart(symbol, creds),
  ]);
  const snapshot = snapshotResponse?.ok ? await snapshotResponse.json() : null;
  const clock = clockResponse?.ok ? await clockResponse.json() : null;
  const alpacaNews = newsResponse?.ok ? (await newsResponse.json()).news ?? [] : [];
  const price = snapshot?.latestTrade?.p ?? snapshot?.dailyBar?.c ?? null;
  const previousClose = snapshot?.prevDailyBar?.c ?? null;
  const change = typeof price === "number" && typeof previousClose === "number" ? price - previousClose : null;
  const news = [
    ...alpacaNews.map((article: any) => ({
      id: `alpaca-${article.id}`, headline: article.headline, summary: article.summary ?? "",
      source: article.source ?? "Alpaca", provider: "alpaca", createdAt: article.created_at ?? "", url: article.url ?? null,
    })),
    ...(companyNews ?? []).slice(0, 5).map((article: any) => ({
      id: `finnhub-${article.id}`, headline: article.headline, summary: article.summary ?? "",
      source: article.source ?? "Finnhub", provider: "finnhub",
      createdAt: article.datetime ? new Date(article.datetime * 1000).toISOString() : "", url: article.url ?? null,
    })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10);
  return json({
    symbol, price, previousClose, change,
    changePct: change != null && previousClose ? change / previousClose * 100 : null,
    open: snapshot?.dailyBar?.o ?? null, high: snapshot?.dailyBar?.h ?? null,
    low: snapshot?.dailyBar?.l ?? null, volume: snapshot?.dailyBar?.v ?? null,
    ts: snapshot?.latestTrade?.t, earnings: next,
    market: clock ? { isOpen: clock.is_open, nextOpen: clock.next_open, nextClose: clock.next_close } : null,
    corporateActions: [], news,
    company: profile ? {
      name: profile.name ?? symbol, ticker: symbol, exchange: profile.exchange ?? "",
      industry: profile.finnhubIndustry ?? "", logo: profile.logo ?? "", weburl: profile.weburl ?? "",
      marketCapitalization: profile.marketCapitalization ?? null,
    } : null,
    fundamentals: metrics?.metric ?? null,
    analyst: recommendation?.[0] ?? null,
    providers: { alpaca: Boolean(snapshot), finnhub: Boolean(env("FINNHUB_API_KEY")), finnhubConfigured: Boolean(env("FINNHUB_API_KEY")) },
    marketSource: snapshot ? "alpaca" : "unavailable",
    earningsSource: next ? "finnhub" : "unavailable",
    chart,
  });
});
