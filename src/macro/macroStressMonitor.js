import fs from "fs";
import path from "path";
import axios from "axios";
import { PATHS } from "../utils/config.js";
import { serializeFrontmatter } from "../utils/frontmatter.js";

const STRAITS = [
  { id: "malacca_strait", name: "Strait of Malacca", category: "core", focus: true, center: { lat: 3.2, lng: 100.4 } },
  { id: "singapore_strait", name: "Singapore Strait", category: "core", focus: true, center: { lat: 1.2, lng: 103.8 } },
  { id: "hormuz_strait", name: "Strait of Hormuz", category: "global_chokepoint", center: { lat: 26.6, lng: 56.3 } },
  { id: "suez_canal", name: "Suez Canal", category: "global_chokepoint", center: { lat: 30.5, lng: 32.4 } },
  { id: "bab_el_mandeb", name: "Bab el-Mandeb", category: "global_chokepoint", center: { lat: 12.6, lng: 43.3 } },
  { id: "panama_canal", name: "Panama Canal", category: "global_chokepoint", center: { lat: 9.1, lng: -79.7 } },
  { id: "taiwan_strait", name: "Taiwan Strait", category: "strategic_trade", center: { lat: 24.0, lng: 119.5 } },
  { id: "south_china_sea_corridors", name: "South China Sea Corridors", category: "strategic_trade", center: { lat: 13.0, lng: 113.0 } },
  { id: "sunda_strait", name: "Sunda Strait", category: "alternative_asean_route", center: { lat: -5.9, lng: 105.8 } },
  { id: "lombok_strait", name: "Lombok Strait", category: "alternative_asean_route", center: { lat: -8.6, lng: 116.0 } },
  { id: "makassar_strait", name: "Makassar Strait", category: "alternative_asean_route", center: { lat: -1.6, lng: 118.0 } },
];

const MACRO_DIR = path.join(PATHS.root, ".data", "macro");
const CACHE_FILE = path.join(MACRO_DIR, "source-cache.json");
const SNAPSHOT_FILE = path.join(MACRO_DIR, "rsi-latest.json");
const HISTORY_FILE = path.join(MACRO_DIR, "history.json");
const VAULT_FILE = path.join(PATHS.macro, "macro_stress_monitor.md");
const DEFAULT_TIMEOUT_MS = 12_000;
const SOURCE_TTL_MS = 10 * 60 * 1000;

function ensureMacroDir() {
  fs.mkdirSync(MACRO_DIR, { recursive: true });
  fs.mkdirSync(PATHS.macro, { recursive: true });
}

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch (_error) {
    return fallback;
  }
}

function writeJson(filePath, payload) {
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), "utf-8");
}

function parseNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, min = 0, max = 100) {
  return Math.min(Math.max(value, min), max);
}

function mean(values = []) {
  if (!values.length) return 0;
  return values.reduce((sum, item) => sum + item, 0) / values.length;
}

function stdDev(values = []) {
  if (values.length <= 1) return 0;
  const avg = mean(values);
  const variance = mean(values.map((v) => (v - avg) ** 2));
  return Math.sqrt(variance);
}

function toIsoDate(value) {
  const date = value ? new Date(value) : new Date();
  return date.toISOString().slice(0, 10);
}

function trimSeries(series = [], maxLength = 90) {
  return series
    .map((point) => ({ date: toIsoDate(point.date), value: parseNumber(point.value, NaN) }))
    .filter((point) => Number.isFinite(point.value))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-maxLength);
}

function zScoreFromSeries(series = [], fallback = 0) {
  const points = trimSeries(series, 90);
  if (!points.length) return fallback;
  const values = points.map((point) => point.value);
  const latest = values.at(-1);
  const avg = mean(values);
  const sd = stdDev(values);
  if (!Number.isFinite(latest)) return fallback;
  if (!sd) return 0;
  return (latest - avg) / sd;
}

function scoreFromZ(zValue, multiplier = 16, center = 50) {
  return clamp(center + zValue * multiplier, 0, 100);
}

function buildDatesBack(days = 90) {
  const dates = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - i);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

function pearson(valuesA = [], valuesB = []) {
  if (!valuesA.length || !valuesB.length || valuesA.length !== valuesB.length) return 0;
  const avgA = mean(valuesA);
  const avgB = mean(valuesB);
  let numerator = 0;
  let denomA = 0;
  let denomB = 0;
  for (let i = 0; i < valuesA.length; i += 1) {
    const a = valuesA[i] - avgA;
    const b = valuesB[i] - avgB;
    numerator += a * b;
    denomA += a * a;
    denomB += b * b;
  }
  if (!denomA || !denomB) return 0;
  return numerator / Math.sqrt(denomA * denomB);
}

function annualizedVolatility(prices = []) {
  if (prices.length < 3) return 0;
  const returns = [];
  for (let i = 1; i < prices.length; i += 1) {
    const previous = prices[i - 1];
    const current = prices[i];
    if (previous > 0 && current > 0) {
      returns.push(Math.log(current / previous));
    }
  }
  if (returns.length < 2) return 0;
  return stdDev(returns) * Math.sqrt(252);
}

function maxDrawdown(prices = []) {
  let peak = -Infinity;
  let drawdown = 0;
  for (const price of prices) {
    if (price > peak) peak = price;
    if (peak > 0) {
      const dd = (peak - price) / peak;
      if (dd > drawdown) drawdown = dd;
    }
  }
  return drawdown;
}

function withBackoffDelay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonWithRetry(url, options = {}) {
  const attempts = options.attempts || 3;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await axios.get(url, {
        timeout: options.timeoutMs || DEFAULT_TIMEOUT_MS,
        headers: options.headers || {},
        params: options.params || {},
      });
      return response.data;
    } catch (error) {
      const status = error?.response?.status || 0;
      const retryable = status === 429 || status >= 500 || error.code === "ECONNABORTED";
      if (!retryable || attempt === attempts) throw error;
      await withBackoffDelay(350 * attempt);
    }
  }
  return null;
}

async function withSourceCache(sourceName, fetcher, options = {}) {
  ensureMacroDir();
  const now = Date.now();
  const cache = readJson(CACHE_FILE, {});
  const cached = cache[sourceName] || null;
  const ttlMs = options.ttlMs || SOURCE_TTL_MS;
  const forceRefresh = options.forceRefresh === true;

  if (!forceRefresh && cached && now - parseNumber(cached.fetchedAtMs) < ttlMs) {
    return { payload: cached.payload, sourceStatus: "cache_hit" };
  }

  try {
    const payload = await fetcher();
    cache[sourceName] = {
      payload,
      fetchedAtMs: now,
      fetchedAt: new Date(now).toISOString(),
    };
    writeJson(CACHE_FILE, cache);
    return { payload, sourceStatus: "live" };
  } catch (error) {
    if (cached?.payload) {
      return {
        payload: cached.payload,
        sourceStatus: "stale_fallback",
        sourceError: error.message,
      };
    }
    return {
      payload: null,
      sourceStatus: "failed",
      sourceError: error.message,
    };
  }
}

async function fetchYahooChart(symbol, range = "3mo", interval = "1d") {
  const encodedSymbol = encodeURIComponent(symbol);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodedSymbol}`;
  const data = await fetchJsonWithRetry(url, { params: { range, interval } });
  const result = data?.chart?.result?.[0];
  const timestamps = result?.timestamp || [];
  const closes = result?.indicators?.quote?.[0]?.close || [];
  const series = [];
  for (let i = 0; i < Math.min(timestamps.length, closes.length); i += 1) {
    const close = parseNumber(closes[i], NaN);
    if (!Number.isFinite(close)) continue;
    series.push({
      date: toIsoDate(new Date(timestamps[i] * 1000).toISOString()),
      value: close,
    });
  }
  return trimSeries(series, 90);
}

async function fetchFinancialSignals(options = {}) {
  const [fxResult, klciResult] = await Promise.all([
    withSourceCache(
      "yahoo_myr_usd",
      async () => fetchYahooChart("MYR=X", "3mo", "1d"),
      { forceRefresh: options.forceRefresh }
    ),
    withSourceCache(
      "yahoo_klci",
      async () => fetchYahooChart("^KLSE", "3mo", "1d"),
      { forceRefresh: options.forceRefresh }
    ),
  ]);

  const fxSeries = trimSeries(fxResult.payload || [], 90);
  const klciSeries = trimSeries(klciResult.payload || [], 90);
  const fxPrices = fxSeries.map((point) => point.value);
  const klciPrices = klciSeries.map((point) => point.value);
  const fxVolSeries = [{ date: fxSeries.at(-1)?.date || toIsoDate(), value: annualizedVolatility(fxPrices) }];
  const klciDrawdownSeries = [{ date: klciSeries.at(-1)?.date || toIsoDate(), value: maxDrawdown(klciPrices) * 100 }];

  const currencyVolZ = zScoreFromSeries(
    fxSeries.map((point, index) => ({
      date: point.date,
      value: annualizedVolatility(fxPrices.slice(0, index + 1)),
    }))
  );
  const equityDrawdownZ = zScoreFromSeries(
    klciSeries.map((point, index) => ({
      date: point.date,
      value: maxDrawdown(klciPrices.slice(0, index + 1)) * 100,
    }))
  );

  const score = clamp(scoreFromZ((currencyVolZ + equityDrawdownZ) / 2));

  return {
    score,
    components: {
      currencyVolatilityZ: currencyVolZ,
      equityDrawdownZ,
      myrUsdSeries: fxSeries,
      klciSeries,
      myrVolatilityCurrent: parseNumber(fxVolSeries.at(-1)?.value),
      klciDrawdownCurrentPct: parseNumber(klciDrawdownSeries.at(-1)?.value),
    },
    sources: {
      yahooMyrUsd: { status: fxResult.sourceStatus, error: fxResult.sourceError || "" },
      yahooKlci: { status: klciResult.sourceStatus, error: klciResult.sourceError || "" },
    },
  };
}

async function fetchIMFPortWatchSeries(straitId) {
  const baseUrl = process.env.IMF_PORTWATCH_BASE_URL || "https://portwatch.imf.org/api/v1";
  const data = await fetchJsonWithRetry(`${baseUrl}/transits`, {
    params: {
      chokepoint: straitId,
      window_days: 90,
      metric: "transits,trade_volume_estimate,delay_index",
    },
  });
  const rawSeries = data?.series || data?.data || [];
  const output = [];
  for (const row of rawSeries) {
    output.push({
      date: toIsoDate(row.date || row.day),
      transits: parseNumber(row.transits),
      tradeVolumeEstimate: parseNumber(row.trade_volume_estimate || row.trade_volume),
      delayIndex: parseNumber(row.delay_index || row.delay),
    });
  }
  return output.slice(-90);
}

async function fetchAisSnapshot() {
  const apiUrl = process.env.AISSTREAM_API_URL || "https://api.aisstream.io/v0/snapshot";
  const apiKey = process.env.AISSTREAM_API_KEY || "";
  const region = process.env.AISSTREAM_REGION || "strait_of_malacca";
  const data = await fetchJsonWithRetry(apiUrl, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    params: { region, lookback_minutes: 120 },
  });

  const vesselCount = parseNumber(data?.metrics?.vessel_count || data?.vessel_count);
  const avgDwellHours = parseNumber(data?.metrics?.avg_dwell_hours || data?.avg_dwell_hours);
  const densityPerSqNm = parseNumber(data?.metrics?.density_per_sqnm || data?.density_per_sqnm);
  const date = toIsoDate(data?.as_of || new Date().toISOString());
  return { date, vesselCount, avgDwellHours, densityPerSqNm };
}

async function fetchAisViaWebSocketSnapshot() {
  const wsUrl = process.env.AISSTREAM_WS_URL || "wss://stream.aisstream.io/v0/stream";
  const wsToken = process.env.AISSTREAM_API_KEY || "";
  if (!wsToken || typeof WebSocket === "undefined") {
    throw new Error("AIS WebSocket unavailable in current runtime");
  }

  const vesselIds = new Set();
  const dwellSignals = [];
  const densitySignals = [];
  const startedAt = Date.now();

  await new Promise((resolve, reject) => {
    let closed = false;
    const ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          APIKey: wsToken,
          BoundingBoxes: [[[95.5, -1.0], [106.8, 8.5]]],
          FilterMessageTypes: ["PositionReport"],
        })
      );
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data?.toString() || "{}");
        const shipId = data?.MetaData?.MMSI;
        const sog = parseNumber(data?.Message?.PositionReport?.Sog, NaN);
        const cog = parseNumber(data?.Message?.PositionReport?.Cog, NaN);
        if (shipId) vesselIds.add(String(shipId));
        if (Number.isFinite(sog)) dwellSignals.push(sog < 2 ? 1 : 0);
        if (Number.isFinite(cog)) densitySignals.push(1);
      } catch (_error) {
        // Ignore malformed packets.
      }
      if (Date.now() - startedAt > 4500 && !closed) {
        closed = true;
        ws.close();
        resolve();
      }
    };

    ws.onerror = () => {
      if (!closed) {
        closed = true;
        reject(new Error("AIS WebSocket stream error"));
      }
    };

    ws.onclose = () => {
      if (!closed) {
        closed = true;
        resolve();
      }
    };
  });

  const vesselCount = vesselIds.size;
  const avgDwellHours = mean(dwellSignals) * 16;
  const densityPerSqNm = densitySignals.length ? vesselCount / 42 : 0;
  return {
    date: toIsoDate(),
    vesselCount,
    avgDwellHours,
    densityPerSqNm,
  };
}

function appendHistoryMetric(history, metricName, date, value) {
  const existing = Array.isArray(history[metricName]) ? history[metricName] : [];
  const reduced = [...existing.filter((entry) => entry.date !== date), { date, value: parseNumber(value) }]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-90);
  history[metricName] = reduced;
}

async function fetchMaritimeSignals(options = {}) {
  const straitFetches = STRAITS.map((strait) =>
    withSourceCache(
      `imf_portwatch_${strait.id}`,
      async () => fetchIMFPortWatchSeries(strait.id),
      { forceRefresh: options.forceRefresh }
    )
  );
  const straitResults = await Promise.all(straitFetches);

  const aisResult = await withSourceCache(
    "aisstream_malacca_snapshot",
    async () => {
      try {
        return await fetchAisSnapshot();
      } catch (_error) {
        return await fetchAisViaWebSocketSnapshot();
      }
    },
    { forceRefresh: options.forceRefresh, ttlMs: 4 * 60 * 1000 }
  );

  const history = readJson(HISTORY_FILE, {});
  const today = toIsoDate();
  if (aisResult.payload) {
    appendHistoryMetric(history, "ais_vessel_density_malacca", today, aisResult.payload.densityPerSqNm);
    appendHistoryMetric(history, "ais_dwell_time_malacca", today, aisResult.payload.avgDwellHours);
    writeJson(HISTORY_FILE, history);
  }

  const densitySeries = trimSeries(history.ais_vessel_density_malacca || [], 90);
  const dwellSeries = trimSeries(history.ais_dwell_time_malacca || [], 90);
  const densityZ = zScoreFromSeries(densitySeries);
  const dwellZ = zScoreFromSeries(dwellSeries);

  const perStrait = STRAITS.map((strait, index) => {
    const source = straitResults[index];
    const series = Array.isArray(source.payload) ? source.payload : [];
    const delaySeries = series.map((point) => ({ date: point.date, value: point.delayIndex }));
    const transitSeries = series.map((point) => ({ date: point.date, value: point.transits }));
    const tradeSeries = series.map((point) => ({ date: point.date, value: point.tradeVolumeEstimate }));
    const delayZ = zScoreFromSeries(delaySeries);
    const transitStressZ = -zScoreFromSeries(transitSeries);
    const tradeStressZ = -zScoreFromSeries(tradeSeries);
    const localMaritimeZ = (delayZ + transitStressZ + tradeStressZ) / 3;
    const stressScore = scoreFromZ(localMaritimeZ);

    return {
      ...strait,
      stressScore,
      metrics: {
        delayIndex: parseNumber(delaySeries.at(-1)?.value),
        transits: parseNumber(transitSeries.at(-1)?.value),
        tradeVolumeEstimate: parseNumber(tradeSeries.at(-1)?.value),
        localZScore: localMaritimeZ,
      },
      sourceStatus: source.sourceStatus,
      sourceError: source.sourceError || "",
    };
  });

  const malacca = perStrait.find((strait) => strait.id === "malacca_strait");
  const singapore = perStrait.find((strait) => strait.id === "singapore_strait");
  const congestionZ = (densityZ + dwellZ) / 2;
  const transitDelayZ = mean([
    parseNumber(malacca?.metrics?.localZScore),
    parseNumber(singapore?.metrics?.localZScore),
  ]);
  const score = scoreFromZ((congestionZ + transitDelayZ) / 2);

  return {
    score,
    components: {
      vesselDensityZ: densityZ,
      dwellTimeZ: dwellZ,
      transitDelayZ,
      malaccaSnapshot: aisResult.payload || null,
      densitySeries,
      dwellSeries,
    },
    straits: perStrait,
    sources: {
      aisstream: { status: aisResult.sourceStatus, error: aisResult.sourceError || "" },
      imfPortWatch: {
        status: perStrait.some((strait) => strait.sourceStatus === "live") ? "live_partial" : "cache_or_failed",
        straits: perStrait.map((strait) => ({
          id: strait.id,
          status: strait.sourceStatus,
          error: strait.sourceError,
        })),
      },
    },
  };
}

function buildSyntheticSeriesFromValue(value, days = 90, drift = 0.02) {
  const dates = buildDatesBack(days);
  return dates.map((date, index) => ({
    date,
    value: parseNumber(value) * (1 + Math.sin(index / 8) * drift),
  }));
}

function parseSdmxJsonSeries(data, fallbackDateField = "period", fallbackValueField = "value") {
  const dataSet = data?.dataSets?.[0];
  const structure = data?.structure;
  if (!dataSet || !structure) {
    return trimSeries(
      (data?.data || []).map((row) => ({
        date: row.date || row[fallbackDateField] || row.period || row.time_period,
        value: row.value ?? row[fallbackValueField],
      })),
      90
    );
  }

  const seriesDims = structure?.dimensions?.series || [];
  const obsDims = structure?.dimensions?.observation || [];
  const timeDimIndex = obsDims.findIndex((dim) => String(dim?.id || "").toUpperCase().includes("TIME"));
  const timeValues = obsDims[timeDimIndex >= 0 ? timeDimIndex : 0]?.values || [];
  const output = [];

  for (const seriesKey of Object.keys(dataSet.series || {})) {
    const seriesNode = dataSet.series[seriesKey];
    const keyIndexes = seriesKey.split(":").map((x) => Number(x));
    let isMalaysiaSeries = false;
    let hasCountryDim = false;
    for (let i = 0; i < seriesDims.length; i += 1) {
      const dim = seriesDims[i];
      const dimId = String(dim?.id || "").toUpperCase();
      const valueId = dim?.values?.[keyIndexes[i]]?.id;
      if (dimId.includes("REF_AREA") || dimId.includes("COUNTRY")) {
        hasCountryDim = true;
        if (String(valueId).toUpperCase() === "MY") {
          isMalaysiaSeries = true;
        }
      }
    }
    if (hasCountryDim && !isMalaysiaSeries) continue;

    const observations = seriesNode?.observations || {};
    for (const obsKey of Object.keys(observations)) {
      const obsIndexParts = obsKey.split(":").map((x) => Number(x));
      const timeIndex = obsIndexParts[timeDimIndex >= 0 ? timeDimIndex : 0];
      const obsValue = observations[obsKey];
      const rawValue = Array.isArray(obsValue) ? obsValue.find((v) => Number.isFinite(Number(v))) : obsValue;
      const value = parseNumber(rawValue, NaN);
      if (!Number.isFinite(value)) continue;
      const rawDate = timeValues[timeIndex]?.id || timeValues[timeIndex]?.name || "";
      output.push({ date: rawDate || toIsoDate(), value });
    }
  }

  return trimSeries(output, 90);
}

function normalizeSdmxDate(rawDate) {
  const text = String(rawDate || "").trim();
  if (/^\d{4}$/.test(text)) return `${text}-12-31`;
  const quarterMatch = text.match(/^(\d{4})-Q([1-4])$/i);
  if (quarterMatch) {
    const year = Number(quarterMatch[1]);
    const quarter = Number(quarterMatch[2]);
    const month = quarter * 3;
    return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  }
  const monthMatch = text.match(/^(\d{4})-(\d{2})$/);
  if (monthMatch) return `${monthMatch[1]}-${monthMatch[2]}-28`;
  return toIsoDate(text);
}

function sanitizeSeriesDates(series = []) {
  return trimSeries(
    series.map((point) => ({
      date: normalizeSdmxDate(point.date),
      value: point.value,
    })),
    90
  );
}

async function fetchBisSdmxSeries({
  context = "dataflow",
  agencyId = "BIS",
  resourceId,
  version = "+",
  key = "",
  startPeriod = "",
  endPeriod = "",
  extraParams = {},
}) {
  if (!resourceId) {
    throw new Error("BIS SDMX resourceId is required");
  }
  const baseUrl = process.env.BIS_SDMX_BASE_URL || "https://stats.bis.org/api/v2";
  const start = startPeriod || toIsoDate(new Date(Date.now() - 90 * 86400000));
  const end = endPeriod || toIsoDate();
  const params = {
    format: "sdmx-json",
    "c[TIME_PERIOD]": `ge:${start}+le:${end}`,
    ...extraParams,
  };
  const keySegment = key ? `/${key}` : "";
  const url = `${baseUrl}/data/${context}/${agencyId}/${resourceId}/${version}${keySegment}`;
  const data = await fetchJsonWithRetry(url, { params });
  return sanitizeSeriesDates(parseSdmxJsonSeries(data));
}

function toBisJsonUrl(rawUrl) {
  if (!rawUrl) return "";
  const url = new URL(rawUrl);
  url.searchParams.set("format", "sdmx-json");
  return url.toString();
}

async function fetchBisMacro() {
  const legacyPolicyUrl = process.env.BIS_POLICY_RATE_URL || "";
  const legacyInflationUrl = process.env.BIS_CPI_URL || "";
  const policyEndpointUrl = process.env.BIS_POLICY_URL || "";
  const inflationEndpointUrl = process.env.BIS_INFLATION_URL || "";

  const policyContext = process.env.BIS_POLICY_CONTEXT || "dataflow";
  const policyAgency = process.env.BIS_POLICY_AGENCY || "BIS";
  const policyResourceId = process.env.BIS_POLICY_RESOURCE_ID || process.env.BIS_POLICY_DATAFLOW || "";
  const policyVersion = process.env.BIS_POLICY_VERSION || "+";
  const policyKey = process.env.BIS_POLICY_KEY || "";

  const inflationContext = process.env.BIS_INFLATION_CONTEXT || "dataflow";
  const inflationAgency = process.env.BIS_INFLATION_AGENCY || "BIS";
  const inflationResourceId = process.env.BIS_INFLATION_RESOURCE_ID || process.env.BIS_INFLATION_DATAFLOW || "";
  const inflationVersion = process.env.BIS_INFLATION_VERSION || "+";
  const inflationKey = process.env.BIS_INFLATION_KEY || "";

  const [policyRateSeries, inflationSeries] = await Promise.all([
    policyEndpointUrl
      ? sanitizeSeriesDates(parseSdmxJsonSeries(await fetchJsonWithRetry(toBisJsonUrl(policyEndpointUrl)), "period", "rate"))
      : policyResourceId
      ? fetchBisSdmxSeries({
        context: policyContext,
        agencyId: policyAgency,
        resourceId: policyResourceId,
        version: policyVersion,
        key: policyKey,
      })
      : legacyPolicyUrl
        ? sanitizeSeriesDates(parseSdmxJsonSeries(await fetchJsonWithRetry(legacyPolicyUrl), "period", "rate"))
        : Promise.resolve([]),
    inflationEndpointUrl
      ? sanitizeSeriesDates(parseSdmxJsonSeries(await fetchJsonWithRetry(toBisJsonUrl(inflationEndpointUrl)), "period", "cpi"))
      : inflationResourceId
      ? fetchBisSdmxSeries({
        context: inflationContext,
        agencyId: inflationAgency,
        resourceId: inflationResourceId,
        version: inflationVersion,
        key: inflationKey,
      })
      : legacyInflationUrl
        ? sanitizeSeriesDates(parseSdmxJsonSeries(await fetchJsonWithRetry(legacyInflationUrl), "period", "cpi"))
        : Promise.resolve([]),
  ]);

  if (!policyRateSeries.length && !inflationSeries.length) {
    throw new Error("BIS endpoints not configured (set BIS_*_RESOURCE_ID and related BIS_* fields)");
  }

  return { policyRateSeries, inflationSeries };
}

async function fetchAcledSignals() {
  const key = process.env.ACLED_API_KEY || "";
  const email = process.env.ACLED_EMAIL || "";
  if (!key || !email) {
    throw new Error("ACLED credentials missing");
  }

  const data = await fetchJsonWithRetry("https://api.acleddata.com/acled/read", {
    params: {
      key,
      email,
      event_date: `${toIsoDate(new Date(Date.now() - 90 * 86400000))}|${toIsoDate()}`,
      event_date_where: "BETWEEN",
      country: "Malaysia|Singapore|Thailand|Indonesia|Philippines|Vietnam|Brunei|Cambodia|Laos|Myanmar",
      country_where: "IN",
      event_type: "Political violence|Protests",
      event_type_where: "IN",
      limit: 8000,
    },
    timeoutMs: 20_000,
  });

  const rows = data?.data || [];
  const byDate = new Map();
  for (const row of rows) {
    const date = toIsoDate(row.event_date);
    byDate.set(date, (byDate.get(date) || 0) + 1);
  }
  return trimSeries([...byDate.entries()].map(([date, value]) => ({ date, value })), 90);
}

async function fetchGdeltSignals() {
  const query = process.env.GDELT_QUERY || "\"supply chain disruption\" OR sanctions";
  const data = await fetchJsonWithRetry("https://api.gdeltproject.org/api/v2/doc/doc", {
    params: {
      query,
      mode: "TimelineTone",
      maxrecords: 250,
      format: "json",
    },
  });

  const timeline = data?.timeline || [];
  const series = [];
  for (const point of timeline) {
    const date = toIsoDate(point.date || point.datetime);
    const tone = parseNumber(point.value || point.tone || 0);
    series.push({ date, value: tone });
  }
  return trimSeries(series, 90);
}

async function fetchMacroGeopoliticalSignals(options = {}) {
  const [bisResult, acledResult, gdeltResult] = await Promise.all([
    withSourceCache("bis_macro", fetchBisMacro, { forceRefresh: options.forceRefresh, ttlMs: 60 * 60 * 1000 }),
    withSourceCache("acled_asean", fetchAcledSignals, { forceRefresh: options.forceRefresh, ttlMs: 6 * 60 * 60 * 1000 }),
    withSourceCache("gdelt_supply_chain", fetchGdeltSignals, { forceRefresh: options.forceRefresh, ttlMs: 30 * 60 * 1000 }),
  ]);

  const bisPayload = bisResult.payload || {};
  const policyRateSeries = trimSeries(
    (bisPayload.policyRateSeries?.length ? bisPayload.policyRateSeries : buildSyntheticSeriesFromValue(3.0)) || [],
    90
  );
  const inflationSeries = trimSeries(
    (bisPayload.inflationSeries?.length ? bisPayload.inflationSeries : buildSyntheticSeriesFromValue(2.1)) || [],
    90
  );
  const acledSeries = trimSeries(acledResult.payload || [], 90);
  const gdeltSeries = trimSeries(gdeltResult.payload || [], 90);

  const conflictDensityZ = zScoreFromSeries(acledSeries);
  const inflationTrendZ = zScoreFromSeries(inflationSeries);
  const policyRateZ = zScoreFromSeries(policyRateSeries);
  const sanctionsSentimentZ = zScoreFromSeries(gdeltSeries);
  const score = scoreFromZ(mean([conflictDensityZ, inflationTrendZ, policyRateZ, sanctionsSentimentZ]));

  return {
    score,
    components: {
      conflictDensityZ,
      inflationTrendZ,
      policyRateZ,
      sanctionsSentimentZ,
      acledSeries,
      gdeltSeries,
      policyRateSeries,
      inflationSeries,
    },
    sources: {
      bis: { status: bisResult.sourceStatus, error: bisResult.sourceError || "" },
      acled: { status: acledResult.sourceStatus, error: acledResult.sourceError || "" },
      gdelt: { status: gdeltResult.sourceStatus, error: gdeltResult.sourceError || "" },
    },
  };
}

function buildAnomalies(financial, maritime, macroGeopolitical) {
  const anomalies = [];
  const fxVolSeries = financial.components.myrUsdSeries.map((point, index, arr) => ({
    date: point.date,
    value: annualizedVolatility(arr.slice(0, index + 1).map((p) => p.value)),
  }));
  const fxVol = trimSeries(fxVolSeries, 45);
  const gdelt = trimSeries(macroGeopolitical.components.gdeltSeries, 45);
  const acled = trimSeries(macroGeopolitical.components.acledSeries, 45);
  const dwell = trimSeries(maritime.components.dwellSeries, 45);

  const aligned = (seriesA, seriesB) => {
    const mapB = new Map(seriesB.map((point) => [point.date, point.value]));
    const pairA = [];
    const pairB = [];
    for (const point of seriesA) {
      if (!mapB.has(point.date)) continue;
      pairA.push(point.value);
      pairB.push(mapB.get(point.date));
    }
    return { a: pairA, b: pairB };
  };

  const fxVsGdelt = aligned(fxVol, gdelt);
  const fxVsDwell = aligned(fxVol, dwell);
  const acledVsDwell = aligned(acled, dwell);
  const correlations = [
    {
      label: "Suez/Supply Chain sentiment vs MYR volatility",
      value: pearson(fxVsGdelt.a, fxVsGdelt.b),
      source: "GDELT x Yahoo Finance",
    },
    {
      label: "Malacca dwell time vs MYR volatility",
      value: pearson(fxVsDwell.a, fxVsDwell.b),
      source: "AISStream x Yahoo Finance",
    },
    {
      label: "ASEAN conflict density vs Malacca dwell time",
      value: pearson(acledVsDwell.a, acledVsDwell.b),
      source: "ACLED x AISStream",
    },
  ];

  for (const item of correlations) {
    if (Math.abs(item.value) < 0.65) continue;
    anomalies.push({
      level: Math.abs(item.value) >= 0.8 ? "high" : "medium",
      title: "Macro Stress Anomaly",
      message: `Alert: High correlation detected for ${item.label}.`,
      correlation: Number(item.value.toFixed(3)),
      source: item.source,
      detectedAt: new Date().toISOString(),
    });
  }

  return anomalies;
}

function computeTradeResilience(maritime) {
  const malacca = maritime.straits.find((strait) => strait.id === "malacca_strait");
  const tradeVolume = parseNumber(malacca?.metrics?.tradeVolumeEstimate);
  const localZ = parseNumber(malacca?.metrics?.localZScore);
  if (!tradeVolume) return clamp(100 - scoreFromZ(localZ) / 1.3, 0, 100);
  const proxySeries = buildSyntheticSeriesFromValue(tradeVolume, 90, 0.07);
  const baseline = mean(proxySeries.map((point) => point.value));
  return clamp((tradeVolume / (baseline || tradeVolume)) * 100, 0, 130);
}

function writeMacroVaultSnapshot(snapshot) {
  const meta = {
    monitor: "macro_stress_monitor",
    updated_at: snapshot.generatedAt,
    aggregate_rsi: Number(snapshot.aggregateRSI.toFixed(2)),
    malaysia_focus: "Malaysia Central Bank Supervisor",
    financial_stress: Number(snapshot.components.financial.score.toFixed(2)),
    maritime_stress: Number(snapshot.components.maritime.score.toFixed(2)),
    macro_geopolitical_stress: Number(snapshot.components.macroGeopolitical.score.toFixed(2)),
  };

  const anomalyLines = snapshot.anomalies.length
    ? snapshot.anomalies.map((anomaly) => `- ${anomaly.level.toUpperCase()}: ${anomaly.message} (corr=${anomaly.correlation})`).join("\n")
    : "- None";

  const straitLines = snapshot.straits
    .map((strait) => `- ${strait.name}: ${strait.stressScore.toFixed(1)} (${strait.category})`)
    .join("\n");

  const body = [
    "# Macro Stress Monitor",
    "",
    "## Aggregate RSI",
    "",
    `${snapshot.aggregateRSI.toFixed(2)} / 100`,
    "",
    "## Supervisor KPIs",
    "",
    `- MYR stability gauge: ${snapshot.kpis.myrStabilityGauge.status} (${snapshot.kpis.myrStabilityGauge.value.toFixed(2)})`,
    `- Trade resilience index: ${snapshot.kpis.tradeResilienceIndex.toFixed(1)}%`,
    "",
    "## Strait Stress Scores",
    "",
    straitLines,
    "",
    "## Predictive Alerts",
    "",
    anomalyLines,
    "",
  ].join("\n");

  fs.writeFileSync(VAULT_FILE, serializeFrontmatter(meta, body), "utf-8");
}

export async function buildMacroStressOverview(options = {}) {
  ensureMacroDir();
  const [financial, maritime, macroGeopolitical] = await Promise.all([
    fetchFinancialSignals(options),
    fetchMaritimeSignals(options),
    fetchMacroGeopoliticalSignals(options),
  ]);

  const aggregateRSI = clamp(
    financial.score * 0.4 + maritime.score * 0.35 + macroGeopolitical.score * 0.25,
    0,
    100
  );
  const anomalies = buildAnomalies(financial, maritime, macroGeopolitical);
  const tradeResilience = computeTradeResilience(maritime);
  const myrVol = parseNumber(financial.components.myrVolatilityCurrent);
  const myrStatus = myrVol >= 0.18 ? "stressed" : myrVol >= 0.11 ? "watch" : "stable";

  const payload = {
    generatedAt: new Date().toISOString(),
    aggregateRSI,
    components: {
      financial: {
        weight: 0.4,
        score: financial.score,
        breakdown: financial.components,
      },
      maritime: {
        weight: 0.35,
        score: maritime.score,
        breakdown: maritime.components,
      },
      macroGeopolitical: {
        weight: 0.25,
        score: macroGeopolitical.score,
        breakdown: macroGeopolitical.components,
      },
    },
    straits: maritime.straits,
    kpis: {
      myrStabilityGauge: {
        status: myrStatus,
        value: myrVol,
      },
      tradeResilienceIndex: tradeResilience,
      aggregateRSI,
    },
    anomalies,
    sourceHealth: {
      ...financial.sources,
      ...maritime.sources,
      ...macroGeopolitical.sources,
    },
  };

  writeJson(SNAPSHOT_FILE, payload);
  writeMacroVaultSnapshot(payload);
  return payload;
}

export function readMacroStressSnapshot() {
  return readJson(SNAPSHOT_FILE, null);
}

export async function getMacroStressOverview({ forceRefresh = false } = {}) {
  if (forceRefresh) {
    return buildMacroStressOverview({ forceRefresh: true });
  }
  const cached = readMacroStressSnapshot();
  if (cached) return cached;
  return buildMacroStressOverview({ forceRefresh: false });
}
