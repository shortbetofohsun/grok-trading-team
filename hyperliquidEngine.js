/**
 * Hyperliquid 24/7 Dual Pro-4 Auto-Trading Engine (11-Asset Option B+ · 4-Slot · Real Account Sync)
 *
 * - 기존 검증된 agents.js의 듀얼 Pro-4 엔진(analyzeStopHuntCandidate, analyzeTrendPullbackCandidate,
 *   evaluateDefenseMultiplier, runVetAgent)을 그대로 재사용하여 로직 오차·신규 버그 원천 차단
 * - 시세/캔들: Hyperliquid 공식 API(allMids + candleSnapshot 15m/1h/1d) 100% 단일 소스
 * - 실행/잔고: hyperliquidLive.js (Main + HIP-3 xyz 통합 조회, IOC 진입 + 네이티브 SL/TP 트리거, 격리마진)
 * - 4분할 슬롯 · 동방향 2슬롯 · 크립토 동방향 1슬롯 고정 · 2연패 4시간 서킷브레이커 · 손절 쿨다운(SH 60m / PB 120m)
 */

const fs = require('fs');
const path = require('path');
const agents = require('./agents');
const hl = require('./hyperliquidLive');

const DATA_DIR = path.join(__dirname, 'data');
const HL_RUNTIME_FILE = path.join(DATA_DIR, 'hl_runtime.json');

// 11대 정예 선물 유니버스 (60일 백테스트 검증 우선순위 1~11)
const HL_UNIVERSE = [
  { symbol: 'HYPE',     priorityRank: 1,  hlCoin: 'HYPE',       name: 'Hyperliquid (HYPE)',        sector: '크립토',    isCrypto: true,  maxLev: 10, minHuntPct: 1.00, maxHuntPct: 1.55, dangerTrendPct: 2.00, minWickPct: 0.12, stopBufferPct: 0.35, minRetRatio: 0.15, maxRetRatio: 0.70, slCapRatio: 0.65, targetRR: 1.60, reqRevCandle: true,  reqPeak90: false },
  { symbol: 'SOL',      priorityRank: 2,  hlCoin: 'SOL',        name: 'Solana (SOL)',              sector: '크립토',    isCrypto: true,  maxLev: 20, minHuntPct: 1.40, maxHuntPct: 2.65, dangerTrendPct: 3.40, minWickPct: 0.25, stopBufferPct: 0.30, minRetRatio: 0.15, maxRetRatio: 0.70, slCapRatio: 0.65, targetRR: 1.60, reqRevCandle: false, reqPeak90: false },
  { symbol: 'ETH',      priorityRank: 3,  hlCoin: 'ETH',        name: 'Ethereum (ETH)',            sector: '크립토',    isCrypto: true,  maxLev: 25, minHuntPct: 1.05, maxHuntPct: 2.20, dangerTrendPct: 2.65, minWickPct: 0.18, stopBufferPct: 0.25, minRetRatio: 0.30, maxRetRatio: 0.80, slCapRatio: 0.65, targetRR: 1.40, reqRevCandle: true,  reqPeak90: false },
  { symbol: 'CLUSDT',   priorityRank: 4,  hlCoin: 'xyz:CL',     name: 'WTI 원유 (xyz:CL)',          sector: '원자재',    isCrypto: false, maxLev: 20, minHuntPct: 0.85, maxHuntPct: 2.40, dangerTrendPct: 3.00, minWickPct: 0.16, stopBufferPct: 0.28, minRetRatio: 0.25, maxRetRatio: 0.80, slCapRatio: 0.80, targetRR: 1.45, reqRevCandle: false, reqPeak90: false },
  { symbol: 'NVDAUSDT', priorityRank: 5,  hlCoin: 'xyz:NVDA',   name: '엔비디아 (xyz:NVDA)',        sector: '미국반도체', isCrypto: false, maxLev: 10, minHuntPct: 0.90, maxHuntPct: 2.40, dangerTrendPct: 3.00, minWickPct: 0.18, stopBufferPct: 0.28, minRetRatio: 0.25, maxRetRatio: 0.80, slCapRatio: 0.80, targetRR: 1.45, reqRevCandle: false, reqPeak90: false },
  { symbol: 'GOLDUSDT', priorityRank: 6,  hlCoin: 'xyz:GOLD',   name: '국제 금 (xyz:GOLD)',         sector: '원자재',    isCrypto: false, maxLev: 25, minHuntPct: 0.45, maxHuntPct: 1.35, dangerTrendPct: 1.80, minWickPct: 0.10, stopBufferPct: 0.20, minRetRatio: 0.25, maxRetRatio: 0.80, slCapRatio: 0.85, targetRR: 1.40, reqRevCandle: false, reqPeak90: false },
  { symbol: 'SOXLUSDT', priorityRank: 7,  hlCoin: 'xyz:SOXL',   name: '반도체 3X (xyz:SOXL)',       sector: '미국ETF',   isCrypto: false, maxLev: 10, minHuntPct: 2.40, maxHuntPct: 4.20, dangerTrendPct: 4.80, minWickPct: 0.35, stopBufferPct: 0.40, minRetRatio: 0.20, maxRetRatio: 0.65, slCapRatio: 0.85, targetRR: 1.35, reqRevCandle: false, reqPeak90: true  },
  { symbol: 'QQQUSDT',  priorityRank: 8,  hlCoin: 'xyz:XYZ100', name: '나스닥 100 (xyz:XYZ100)',    sector: '미국지수',   isCrypto: false, maxLev: 30, minHuntPct: 0.70, maxHuntPct: 1.55, dangerTrendPct: 1.90, minWickPct: 0.16, stopBufferPct: 0.25, minRetRatio: 0.30, maxRetRatio: 0.80, slCapRatio: 99,   targetRR: 1.40, reqRevCandle: false, reqPeak90: false },
  { symbol: 'BTC',      priorityRank: 9,  hlCoin: 'BTC',        name: 'Bitcoin (BTC)',             sector: '크립토',    isCrypto: true,  maxLev: 40, minHuntPct: 1.05, maxHuntPct: 2.15, dangerTrendPct: 2.80, minWickPct: 0.15, stopBufferPct: 0.25, minRetRatio: 0.30, maxRetRatio: 0.80, slCapRatio: 99,   targetRR: 1.60, reqRevCandle: false, reqPeak90: false },
  { symbol: 'ZEC',      priorityRank: 10, hlCoin: 'ZEC',        name: 'Zcash (ZEC)',               sector: '크립토',    isCrypto: true,  maxLev: 10, minHuntPct: 1.20, maxHuntPct: 2.80, dangerTrendPct: 3.50, minWickPct: 0.22, stopBufferPct: 0.32, minRetRatio: 0.20, maxRetRatio: 0.75, slCapRatio: 0.75, targetRR: 1.50, reqRevCandle: false, reqPeak90: false },
  { symbol: 'EWYUSDT',  priorityRank: 11, hlCoin: 'xyz:EWY',    name: '한국 ETF (xyz:EWY·아침눌림)', sector: '아시아ETF',  isCrypto: false, maxLev: 20, minHuntPct: 0.80, maxHuntPct: 1.80, dangerTrendPct: 2.40, minWickPct: 0.15, stopBufferPct: 0.25, minRetRatio: 0.30, maxRetRatio: 0.80, slCapRatio: 0.90, targetRR: 1.45, reqRevCandle: false, reqPeak90: false }
];

function getDefaultHlRuntime() {
  return {
    autoTradeEnabled: String(process.env.HL_AUTO_TRADE || 'false').toLowerCase() === 'true', // HL_AUTO_TRADE=true 시 Render 재부팅 후에도 자동매매 ON 영구 유지!
    defenseMode: 'balanced',
    trendEngineEnabled: true,
    maxSlots: Number(process.env.HL_MAX_SLOTS || 4),
    maxSameDirSlots: 2,
    maxCryptoSameDirSlots: 1,
    circuitBreakerEnabled: true,
    circuitBreakerSlCount: 2,
    circuitBreakerWindowMin: 240,
    trackedPositions: {}, // key: hlCoin -> { symbol, hlCoin, direction, strategyType, leverage, entryPriceUsd, stopPriceUsd, tp1PriceUsd, tp2PriceUsd, tpCapPriceUsd, baseLockR, trailingDistR, tpCapR, tp1Reached, bestPriceUsd, trailingStopPriceUsd, openedAt, marginUsd, sizeMultiplier, htfScore, adx1h }
    symbolCooldowns: {},  // key: hlCoin -> unlockEpochMs
    recentSlEvents: { LONG: [], SHORT: [] },
    lastScanAt: null,
    lastRadar: [],
    logs: []
  };
}

let hlRuntime = getDefaultHlRuntime();

function loadHlRuntime() {
  try {
    if (fs.existsSync(HL_RUNTIME_FILE)) {
      const raw = JSON.parse(fs.readFileSync(HL_RUNTIME_FILE, 'utf-8'));
      if (raw && typeof raw === 'object') {
        hlRuntime = {
          ...getDefaultHlRuntime(),
          ...raw,
          defenseMode: agents.normalizeDefenseMode(raw.defenseMode || 'balanced'),
          maxSlots: Math.max(1, Math.min(5, Number(process.env.HL_MAX_SLOTS || raw.maxSlots || 4))),
          trackedPositions: raw.trackedPositions || {},
          symbolCooldowns: raw.symbolCooldowns || {},
          recentSlEvents: raw.recentSlEvents || { LONG: [], SHORT: [] },
          logs: Array.isArray(raw.logs) ? raw.logs : []
        };
      }
    }
  } catch {
    hlRuntime = getDefaultHlRuntime();
  }
  return hlRuntime;
}

function saveHlRuntime() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(HL_RUNTIME_FILE, JSON.stringify(hlRuntime, null, 2), 'utf-8');
  } catch (err) {
    console.error('[HyperliquidEngine] saveHlRuntime error:', err.message);
  }
}

loadHlRuntime();

function addHlLog(type, text) {
  if (!Array.isArray(hlRuntime.logs)) hlRuntime.logs = [];
  const item = {
    id: `hl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    timestamp: new Date().toISOString(),
    text
  };
  hlRuntime.logs.unshift(item);
  const kept = [];
  let scanCount = 0;
  let coreCount = 0;
  for (const row of hlRuntime.logs) {
    if (row?.type === 'SCAN') {
      if (scanCount < 50) { kept.push(row); scanCount += 1; }
    } else {
      if (coreCount < 180) { kept.push(row); coreCount += 1; }
    }
  }
  hlRuntime.logs = kept;
  saveHlRuntime();
  return item;
}

// ============================================================================
// 1. 1H / 1D HTF 추세 레짐 계산 (agents.js와 100% 동일 공식 · Hyperliquid 캔들 직결)
// ============================================================================
function computeEma(values, period) {
  if (!Array.isArray(values) || !values.length) return [];
  const k = 2 / (period + 1);
  const out = [values[0]];
  for (let i = 1; i < values.length; i++) out.push(values[i] * k + out[i - 1] * (1 - k));
  return out;
}

function computeAdx14(bars, period = 14) {
  if (!Array.isArray(bars) || bars.length < period * 2 + 2) {
    return { adx: 0, pdi: 0, mdi: 0 };
  }
  let smTR = 0, smPDM = 0, smMDM = 0;
  const dxs = [];
  let lastPdi = 0, lastMdi = 0;
  for (let i = 1; i < bars.length; i++) {
    const up = bars[i].high - bars[i - 1].high;
    const dn = bars[i - 1].low - bars[i].low;
    const pdm = (up > dn && up > 0) ? up : 0;
    const mdm = (dn > up && dn > 0) ? dn : 0;
    const tr = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close)
    );
    if (i <= period) { smTR += tr; smPDM += pdm; smMDM += mdm; }
    else {
      smTR = smTR - smTR / period + tr;
      smPDM = smPDM - smPDM / period + pdm;
      smMDM = smMDM - smMDM / period + mdm;
    }
    if (i >= period) {
      const pdi = smTR > 0 ? (100 * smPDM) / smTR : 0;
      const mdi = smTR > 0 ? (100 * smMDM) / smTR : 0;
      const dx = (pdi + mdi) > 0 ? (100 * Math.abs(pdi - mdi)) / (pdi + mdi) : 0;
      dxs.push(dx);
      lastPdi = pdi;
      lastMdi = mdi;
    }
  }
  let adxVal = 0;
  for (let k = 0; k < dxs.length; k++) {
    if (k < period) adxVal += dxs[k] / period;
    else adxVal = (adxVal * (period - 1) + dxs[k]) / period;
  }
  return {
    adx: Number(adxVal.toFixed(1)),
    pdi: Number(lastPdi.toFixed(1)),
    mdi: Number(lastMdi.toFixed(1))
  };
}

const htfCandleCache = new Map(); // hlCoin -> { fetchedAt, h1Bars, d1Bars }
const HTF_CACHE_TTL_MS = 30 * 60 * 1000;

async function fetchHlHtfRegime(hlCoin, liveMarkPrice = 0, priorityRank = 1) {
  const now = Date.now();
  const coinTtlMs = HTF_CACHE_TTL_MS + Math.max(0, Number(priorityRank || 1) - 1) * 45 * 1000;
  let cached = htfCandleCache.get(hlCoin);
  if (!cached || now - cached.fetchedAt > coinTtlMs) {
    try {
      // 429 버스트 방지를 위해 1h -> 1d 순차 조회 (글로벌 페이서 + 장기 캐시)
      const h1Raw = await hl.fetchHlCandles(hlCoin, '1h', 60);
      const d1Raw = await hl.fetchHlCandles(hlCoin, '1d', 30);
      if (h1Raw.length >= 50 && d1Raw.length >= 22) {
        cached = { fetchedAt: Date.now(), h1Bars: h1Raw, d1Bars: d1Raw };
        htfCandleCache.set(hlCoin, cached);
      }
    } catch (err) {
      if (!cached) throw err;
      // 기존 HTF 캐시가 있으면 일시 429 시 직전 정상 캐시 유지
    }
  }
  if (!cached) {
    return { ok: false, score: 0, adx1h: 0, pdi1h: 0, mdi1h: 0, trendRegime: 'VOLATILE_CHOP', regimeName: '데이터 대기' };
  }

  const h1Bars = cached.h1Bars.map(b => ({ ...b }));
  const d1Closes = cached.d1Bars.map(b => b.close);
  if (liveMarkPrice > 0 && h1Bars.length) {
    const last = h1Bars[h1Bars.length - 1];
    const ratio = liveMarkPrice / last.close;
    if (ratio >= 0.85 && ratio <= 1.15) {
      last.close = liveMarkPrice;
      last.high = Math.max(last.high, liveMarkPrice);
      last.low = Math.min(last.low, liveMarkPrice);
    }
  }

  const h1 = h1Bars.map(b => b.close);
  const e20_1h = computeEma(h1, 20);
  const e50_1h = computeEma(h1, 50);
  const last1h = h1[h1.length - 1];
  const cur20 = e20_1h[e20_1h.length - 1];
  const cur50 = e50_1h[e50_1h.length - 1];
  const prev20 = e20_1h[Math.max(0, e20_1h.length - 5)];
  const prev4hClose = h1[Math.max(0, h1.length - 5)];
  const slope1hPct = prev20 > 0 ? Number((((cur20 - prev20) / prev20) * 100).toFixed(2)) : 0;
  const chg4hPct = prev4hClose > 0 ? Number((((last1h - prev4hClose) / prev4hClose) * 100).toFixed(2)) : 0;

  const closedH1 = h1Bars.length > 35 ? h1Bars.slice(0, -1) : h1Bars;
  const adxObj = computeAdx14(closedH1.slice(-55), 14);

  const e20_1d = computeEma(d1Closes, 20);
  const dE20 = e20_1d[e20_1d.length - 1];
  const dVsE20Pct = dE20 > 0 ? Number((((last1h - dE20) / dE20) * 100).toFixed(2)) : 0;

  let score = 0;
  if (cur20 > cur50 && last1h > cur20) score += 1;
  else if (cur20 < cur50 && last1h < cur20) score -= 1;

  if (dVsE20Pct > 1.5) score += 1;
  else if (dVsE20Pct < -1.5) score -= 1;

  if (slope1hPct > 0.2 && chg4hPct > 0.8) score += 1;
  else if (slope1hPct < -0.2 && chg4hPct < -0.8) score -= 1;

  let regimeName = '박스/중립';
  if (score >= 3) regimeName = '극단 상승 원웨이';
  else if (score === 2) regimeName = '강한 상승장';
  else if (score === 1) regimeName = '완만 상승장';
  else if (score === -1) regimeName = '완만 하락장';
  else if (score === -2) regimeName = '강한 하락장';
  else if (score <= -3) regimeName = '극단 하락 원웨이';

  const isStrongBull = score >= 2 && adxObj.adx >= 22 && adxObj.pdi > adxObj.mdi;
  const isStrongBear = score <= -2 && adxObj.adx >= 22 && adxObj.mdi > adxObj.pdi;
  const trendRegime = isStrongBull ? 'BULL_TREND' : (isStrongBear ? 'BEAR_TREND' : 'VOLATILE_CHOP');

  return {
    ok: true,
    score,
    adx1h: adxObj.adx,
    pdi1h: adxObj.pdi,
    mdi1h: adxObj.mdi,
    trendRegime,
    ema1hDir: cur20 > cur50 ? 'UP' : (cur20 < cur50 ? 'DN' : 'FLAT'),
    slope1hPct,
    chg4hPct,
    dVsE20Pct,
    regimeName
  };
}

// ============================================================================
// 2. 11대 정예 유니버스 스캔 (agents.js 검증 엔진 100% 재사용 · 순차 페이싱 429 제로)
// ============================================================================
let inFlightUniverseScan = null;

async function scanHyperliquidUniverse(opts = {}) {
  if (inFlightUniverseScan) return inFlightUniverseScan;
  inFlightUniverseScan = _scanHyperliquidUniverseImpl(opts).finally(() => {
    inFlightUniverseScan = null;
  });
  return inFlightUniverseScan;
}

async function _scanHyperliquidUniverseImpl(opts = {}) {
  const refDate = opts.refDate || new Date();
  const sessionInfo = hl.getHlGoldenSessionInfo(refDate);
  const defenseMode = agents.normalizeDefenseMode(opts.defenseMode || hlRuntime.defenseMode || 'balanced');
  const trendEngineEnabled = opts.trendEngineEnabled !== undefined ? Boolean(opts.trendEngineEnabled) : Boolean(hlRuntime.trendEngineEnabled);
  const skipInactiveSessions = Boolean(opts.skipInactiveSessions) && !opts.forceAll;

  const prevRadarByCoin = new Map();
  for (const row of (hlRuntime.lastRadar || [])) {
    if (row?.hlCoin) prevRadarByCoin.set(row.hlCoin, row);
  }

  const mids = await hl.fetchHlMids();
  const candidates = [];
  const radar = [];

  // Render 공유 IP 429 방지를 위해 1종목씩 순차 조회 (1h/1d는 25~90분 캐시로 평상시 15m 1콜만 발생)
  for (const item of HL_UNIVERSE) {
    const markPrice = Number(mids.get(item.hlCoin) || 0);
    const shCheck = hl.isHlSymbolAllowedNow(item.symbol, 'STOPHUNT', refDate);
    const pbCheck = hl.isHlSymbolAllowedNow(item.symbol, 'TREND_PB', refDate);
    const prevRow = prevRadarByCoin.get(item.hlCoin) || null;

    if (skipInactiveSessions && !shCheck.allowed && !pbCheck.allowed) {
      radar.push({
        symbol: item.symbol,
        hlCoin: item.hlCoin,
        name: item.name,
        sector: item.sector,
        priorityRank: item.priorityRank,
        maxLev: item.maxLev,
        markPrice: markPrice || prevRow?.markPrice || 0,
        htfScore: prevRow?.htfScore ?? 0,
        adx1h: prevRow?.adx1h ?? 0,
        regimeName: prevRow?.regimeName || '휴식 대기',
        trendRegime: prevRow?.trendRegime || 'VOLATILE_CHOP',
        shAllowed: false,
        pbAllowed: false,
        decision: 'WAIT',
        strategyType: null,
        reason: shCheck.reason || pbCheck.reason || '비허용 세션 대기'
      });
      continue;
    }

    try {
      const m15Raw = await hl.fetchHlCandles(item.hlCoin, '15m', 60);
      const htfInfo = await fetchHlHtfRegime(item.hlCoin, markPrice, item.priorityRank);
      if (!m15Raw || m15Raw.length < 30) {
        radar.push({
          symbol: item.symbol, hlCoin: item.hlCoin, name: item.name, sector: item.sector,
          priorityRank: item.priorityRank, maxLev: item.maxLev, markPrice: markPrice || prevRow?.markPrice || 0,
          htfScore: htfInfo?.score ?? prevRow?.htfScore ?? 0,
          adx1h: htfInfo?.adx1h ?? prevRow?.adx1h ?? 0,
          regimeName: htfInfo?.regimeName || '캔들 부족', shAllowed: shCheck.allowed, pbAllowed: pbCheck.allowed,
          decision: 'WAIT', strategyType: null, reason: '15m 캔들 부족'
        });
        continue;
      }

      const candles = m15Raw.map(c => ({
        time: c.openTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume
      }));

      const varInfoLike = markPrice > 0
        ? { markPrice, bidPrice: markPrice, askPrice: markPrice, spreadBps: 2 }
        : null;

      // agents.js의 sessionInfo 인터페이스에 Hyperliquid 황금 스케줄을 정확히 매핑
      const adaptedSession = {
        nyTimeStr: sessionInfo.utcTimeStr,
        kstTimeStr: sessionInfo.kstTimeStr,
        isWeekend: !(shCheck.allowed || pbCheck.allowed),
        isKoreaWeekend: false,
        isNyPreOpenKillzone: shCheck.allowed,
        isKoreaOpenKillzone: false,
        isNyOpenBellTransition: false,
        isLondonOpenZone: false,
        isActiveHours: pbCheck.allowed,
        sessionLabel: sessionInfo.sessionLabel
      };

      const cand = agents.analyzeStopHuntCandidate(
        { ...item, varTicker: item.symbol },
        candles,
        `Hyperliquid (${item.hlCoin})`,
        adaptedSession,
        varInfoLike,
        htfInfo,
        defenseMode
      );
      cand.hlCoin = item.hlCoin;
      cand.isCrypto = item.isCrypto;
      cand.maxLev = item.maxLev;
      cand.isWeekend = !(shCheck.allowed || pbCheck.allowed);
      cand.isNyPreOpenKillzone = shCheck.allowed;
      cand.isKoreaOpenKillzone = false;

      // 종목별 황금 스케줄 이중 보장: 허용되지 않은 엔진은 명확히 잠금
      if (!pbCheck.allowed && cand.trendPullback) {
        cand.trendPullback.triggered = false;
        cand.trendPullback.eligibleSession = false;
        cand.trendPullback.reason = pbCheck.reason;
      }
      // Hyperliquid 레버리지 규칙 적용 (SH: 종목별 거래소 최대레버 + 청산방지 가드 65/손절폭%, PB: 리스크고정 5~20x / 저배율 10x 풀)
      const shStopDistPct = (cand.priceUsd > 0 && cand.stopPriceUsd > 0)
        ? (Math.abs(cand.priceUsd - cand.stopPriceUsd) / cand.priceUsd) * 100
        : 0;
      cand.leverage = hl.clampEffectiveLeverage(item.maxLev, { maxLeverage: item.maxLev }, 'STOPHUNT', shStopDistPct);
      if (cand.trendPullback) {
        const pbStopDistPct = (cand.trendPullback.entryPriceUsd > 0 && cand.trendPullback.stopPriceUsd > 0)
          ? (Math.abs(cand.trendPullback.entryPriceUsd - cand.trendPullback.stopPriceUsd) / cand.trendPullback.entryPriceUsd) * 100
          : 0;
        cand.trendPullback.leverage = hl.clampEffectiveLeverage(cand.trendPullback.leverage || 15, { maxLeverage: item.maxLev }, 'TREND_PB', pbStopDistPct);
      }

      radar.push({
        symbol: item.symbol,
        hlCoin: item.hlCoin,
        name: item.name,
        sector: item.sector,
        priorityRank: item.priorityRank,
        maxLev: item.maxLev,
        markPrice: markPrice || cand.priceUsd,
        htfScore: htfInfo?.score ?? 0,
        adx1h: htfInfo?.adx1h ?? 0,
        regimeName: htfInfo?.regimeName || '중립',
        trendRegime: htfInfo?.trendRegime || 'VOLATILE_CHOP',
        shAllowed: shCheck.allowed,
        pbAllowed: pbCheck.allowed,
        huntMovePct: cand.huntMovePct,
        direction: cand.direction,
        decision: 'WAIT',
        strategyType: null,
        reason: ''
      });
      candidates.push(cand);
    } catch (err) {
      radar.push({
        symbol: item.symbol,
        hlCoin: item.hlCoin,
        name: item.name,
        sector: item.sector,
        priorityRank: item.priorityRank,
        maxLev: item.maxLev,
        markPrice: markPrice || prevRow?.markPrice || 0,
        htfScore: prevRow?.htfScore ?? 0,
        adx1h: prevRow?.adx1h ?? 0,
        regimeName: prevRow?.regimeName || '조회 오류',
        shAllowed: shCheck.allowed,
        pbAllowed: pbCheck.allowed,
        decision: 'ERR',
        strategyType: null,
        reason: err.message
      });
    }
  }

  // 기존 agents.js의 runVetAgent로 동일 규칙 심사!
  const vetOut = await agents.runVetAgent(candidates, {
    defenseMode,
    trendEngineEnabled
  });

  // 종목별 최종 레버리지 재보정 + Radar 행에 심사 결과 병합
  const resByCoin = new Map();
  for (const vr of vetOut.results) {
    const coin = vr.candidate?.hlCoin;
    if (coin) resByCoin.set(coin, vr);
  }

  const passed = [];
  for (const vr of vetOut.passed) {
    const c = vr.candidate;
    const strat = vr.strategyType || c.strategyType || 'STOPHUNT';
    const allowedCheck = hl.isHlSymbolAllowedNow(c.symbol, strat, refDate);
    if (!allowedCheck.allowed) continue; // 최종 시간표/전략 안전 잠금!
    c.strategyType = strat;
    const stopDistPct = (c.priceUsd > 0 && c.stopPriceUsd > 0)
      ? (Math.abs(c.priceUsd - c.stopPriceUsd) / c.priceUsd) * 100
      : 0;
    c.leverage = hl.clampEffectiveLeverage(strat === 'STOPHUNT' ? (c.maxLev || 10) : c.leverage, { maxLeverage: c.maxLev || 10 }, strat, stopDistPct);
    passed.push({ ...vr, candidate: c });
  }
  passed.sort((a, b) => (a.candidate.priorityRank || 99) - (b.candidate.priorityRank || 99));

  for (const row of radar) {
    const vr = resByCoin.get(row.hlCoin);
    if (vr) {
      const strat = vr.strategyType || vr.candidate?.strategyType || 'STOPHUNT';
      const stillAllowed = vr.decision === 'PASS' ? hl.isHlSymbolAllowedNow(row.symbol, strat, refDate).allowed : false;
      row.decision = stillAllowed ? 'PASS' : 'WAIT';
      row.strategyType = stillAllowed ? strat : null;
      if (!stillAllowed && !row.shAllowed && !row.pbAllowed) {
        const shR = hl.isHlSymbolAllowedNow(row.symbol, 'STOPHUNT', refDate);
        const pbR = hl.isHlSymbolAllowedNow(row.symbol, 'TREND_PB', refDate);
        row.reason = `[세션 대기] ${pbR.reason || shR.reason || sessionInfo.sessionLabel}`;
      } else if (!stillAllowed && row.pbAllowed && !row.shAllowed && vr.candidate?.trendPullback?.reason) {
        row.reason = `[추세눌림 감시] ${vr.candidate.trendPullback.reason}`;
      } else {
        row.reason = vr.reason;
      }
      if (stillAllowed && vr.candidate) {
        row.direction = vr.candidate.direction;
        row.leverage = vr.candidate.leverage;
      }
    }
  }

  hlRuntime.lastScanAt = new Date().toISOString();
  hlRuntime.lastRadar = radar;
  saveHlRuntime();

  return {
    sessionInfo,
    defenseMode,
    trendEngineEnabled,
    radar,
    passed,
    passedCount: passed.length,
    rejectedCount: radar.length - passed.length
  };
}

// ============================================================================
// 3. 자동 진입 실행 (4분할 · 동방향2 · 크립토 동방향1 · 서킷브레이커 · 쿨다운)
// ============================================================================
let hlScanBusy = false;
const enteringHlCoins = new Set();
const lastEntryAtByCoin = new Map(); // hlCoin -> timestamp (90초 중복 진입 방지)
const ENTRY_DEBOUNCE_MS = 90 * 1000;

function mergeUniqueOpenPositions(livePositions, trackedMap, executedList) {
  const byCoin = new Map();
  for (const p of (livePositions || [])) {
    if (p?.hlCoin) byCoin.set(p.hlCoin, p);
  }
  for (const [coin, tr] of Object.entries(trackedMap || {})) {
    if (coin && tr && !byCoin.has(coin)) byCoin.set(coin, tr);
  }
  for (const e of (executedList || [])) {
    if (e?.hlCoin && !byCoin.has(e.hlCoin)) byCoin.set(e.hlCoin, e);
  }
  return Array.from(byCoin.values());
}

async function runHyperliquidScanAndTrade(triggerSource = '자동 스캔', notifyFn = null, scanOpts = {}) {
  if (hlScanBusy) return { ok: false, skipped: true, reason: '이미 스캔 진행 중' };
  hlScanBusy = true;
  try {
    const scan = await scanHyperliquidUniverse(scanOpts);
    const modeLabel = agents.DEFENSE_MODES[scan.defenseMode]?.shortLabel || scan.defenseMode;
    addHlLog('SCAN', `[${triggerSource}] 11대 정예 스캔 — 통과 ${scan.passedCount}건 / 대기 ${scan.rejectedCount}건 | 방어:${modeLabel} | ${scan.sessionInfo.sessionLabel}`);

    if (!hlRuntime.autoTradeEnabled) {
      return { ok: true, scan, executed: [], note: '자동매매 마스터 스위치 OFF (모니터링만 수행)' };
    }
    if (!hl.isHyperliquidConfigured()) {
      return { ok: true, scan, executed: [], note: 'HL_ACCOUNT_ADDRESS / HL_API_PRIVATE_KEY 미설정' };
    }
    if (!scan.passed.length) {
      return { ok: true, scan, executed: [] };
    }

    const acc = await hl.fetchHlAccountState();
    const livePositions = Array.isArray(acc.positions) ? acc.positions : [];
    const maxSlots = Math.max(1, Math.min(5, Number(process.env.HL_MAX_SLOTS || hlRuntime.maxSlots || 4)));
    const maxSameDir = Math.max(1, Number(hlRuntime.maxSameDirSlots || 2));
    const maxCryptoSameDir = Math.max(1, Number(hlRuntime.maxCryptoSameDirSlots || 1));

    const executed = [];
    let usedMarginThisTick = 0;
    for (const item of scan.passed) {
      const c = item.candidate;
      const hlCoin = c.hlCoin;
      if (enteringHlCoins.has(hlCoin)) continue;
      if (hlRuntime.trackedPositions?.[hlCoin]) continue;
      if (livePositions.some(p => p.hlCoin === hlCoin) || executed.some(e => e.hlCoin === hlCoin)) continue;

      const lastEnt = lastEntryAtByCoin.get(hlCoin) || 0;
      if (Date.now() - lastEnt < ENTRY_DEBOUNCE_MS) {
        addHlLog('INFO', `[중복진입 디바운스] ${hlCoin} 최근 ${Math.round((Date.now() - lastEnt) / 1000)}초 전 진입 이력 — 차단`);
        continue;
      }

      // [핵심 버그 수정] 해당 DEX 계좌 조회가 429로 실패한 상태라면 절대 맹목적 신규 진입 금지 (중복 진입 원천 차단)
      const needDex = hlCoin.includes(':') ? 'xyz' : 'main';
      if (acc.dexFetchOk && acc.dexFetchOk[needDex] !== true) {
        addHlLog('INFO', `[DEX 조회 불완전 보류] ${needDex} 포지션 조회 실패(429) — ${hlCoin} 중복진입 방지를 위해 보류`);
        continue;
      }

      // [수수료·휩쏘 방어] 너무 좁은 손절폭 차단 (xyz:GOLD 0.173% 수수료 등 비용이 1R을 잠식하는 진입 방지)
      const liveStopDistPct = (Number(c.priceUsd) > 0 && Number(c.stopPriceUsd) > 0)
        ? (Math.abs(Number(c.priceUsd) - Number(c.stopPriceUsd)) / Number(c.priceUsd)) * 100
        : 0;
      const minStopPct = hlCoin === 'xyz:GOLD' ? 0.55 : (c.isCrypto ? 0.55 : 0.45);
      if (liveStopDistPct < minStopPct) {
        addHlLog('INFO', `[손절폭 과소 차단] ${hlCoin} ${c.direction} 손절폭 ${liveStopDistPct.toFixed(2)}% < 최소 ${minStopPct}% (수수료·휩쏘 방어)`);
        continue;
      }

      const allOpen = mergeUniqueOpenPositions(livePositions, hlRuntime.trackedPositions, executed);
      const curOpenCount = allOpen.length;
      if (curOpenCount >= maxSlots) {
        addHlLog('INFO', `[4분할 슬롯 만석] 현재 ${curOpenCount}/${maxSlots}슬롯 보유 — ${hlCoin} ${c.direction} 스킵`);
        break;
      }

      // 동방향 캡 & 크립토 동방향 1슬롯 고정
      const curSameDir = allOpen.filter(p => p.direction === c.direction).length;
      if (curSameDir >= maxSameDir) {
        addHlLog('INFO', `[동방향 클러스터 캡] ${c.direction} 이미 ${curSameDir}/${maxSameDir}슬롯 — ${hlCoin} 차단`);
        continue;
      }
      if (c.isCrypto) {
        const curCryptoSameDir = allOpen.filter(p => hl.resolveOptionBEntry(p.hlCoin)?.isCrypto && p.direction === c.direction).length;
        if (curCryptoSameDir >= maxCryptoSameDir) {
          addHlLog('INFO', `[크립토 동방향 1슬롯 캡] 크립토 ${c.direction} 보유 중 — ${hlCoin} 동시 몰빵 차단`);
          continue;
        }
      }

      // 4시간 동방향 2연패 서킷브레이커
      if (hlRuntime.circuitBreakerEnabled) {
        const winMs = Number(hlRuntime.circuitBreakerWindowMin || 240) * 60e3;
        const slLim = Number(hlRuntime.circuitBreakerSlCount || 2);
        const slTimes = (hlRuntime.recentSlEvents?.[c.direction] || []).filter(ts => Date.now() - ts <= winMs);
        hlRuntime.recentSlEvents[c.direction] = slTimes;
        if (slTimes.length >= slLim) {
          addHlLog('INFO', `[서킷브레이커] 최근 4시간 ${c.direction} ${slTimes.length}연패 — ${hlCoin} ${c.direction} 진입 차단`);
          continue;
        }
      }

      // 종목별 손절 쿨다운
      const unlockAt = Number(hlRuntime.symbolCooldowns?.[hlCoin] || 0);
      if (unlockAt > Date.now()) {
        const remMin = Math.ceil((unlockAt - Date.now()) / 60000);
        addHlLog('INFO', `[손절 쿨다운] ${hlCoin} ${remMin}분 남음 — 재진입 보류`);
        continue;
      }

      // 실제 거래소 잔고 기반 4분할 증거금 산출 (방어 비중 계수 + 동일 틱 기사용 증거금 차감)
      const sizeMult = Math.max(0.2, Math.min(1.0, Number(c.htfRegime?.sizeMultiplier ?? 1.0)));
      const baseSlotMargin = (Number(acc.totalEquityUsd || 0) * 0.96) / maxSlots;
      const freeBudget = Math.max(0, Number(acc.withdrawableUsd || 0) * 0.95 - usedMarginThisTick);
      const slotMargin = Number(Math.min(baseSlotMargin * sizeMult, freeBudget).toFixed(2));
      const estNotional = slotMargin * Number(c.leverage || 10);

      if (slotMargin < 3 || estNotional < hl.HL_MIN_NOTIONAL_USD) {
        addHlLog('ENTRY', `[증거금 부족 스킵] ${hlCoin} ${c.direction} — 가용 $${freeBudget.toFixed(2)} / 목표 슬롯 $${slotMargin.toFixed(2)} (명목 $${estNotional.toFixed(2)} < $${hl.HL_MIN_NOTIONAL_USD})`);
        continue;
      }

      enteringHlCoins.add(hlCoin);
      try {
        const fill = await hl.executeHlEntry(c, slotMargin);
        lastEntryAtByCoin.set(hlCoin, Date.now());
        usedMarginThisTick += Number(fill.marginUsd || slotMargin);
        const isPb = c.strategyType === 'TREND_PB';
        const execP = Number(fill.entryPriceUsd);
        const slP = Number(c.stopPriceUsd);
        const actualRisk = c.direction === 'SHORT' ? Math.max(execP * 0.001, slP - execP) : Math.max(execP * 0.001, execP - slP);
        const tp1R = isPb ? 1.35 : 1.15;
        const baseLockR = isPb ? 1.25 : 1.05;
        const trailDistR = isPb ? 0.55 : 0.45;
        const tpCapR = isPb ? 4.5 : 3.5;

        const tp1PriceUsd = c.direction === 'SHORT' ? execP - actualRisk * tp1R : execP + actualRisk * tp1R;
        const tpCapPriceUsd = c.direction === 'SHORT' ? execP - actualRisk * tpCapR : execP + actualRisk * tpCapR;

        const tracked = {
          symbol: c.symbol,
          hlCoin,
          direction: c.direction,
          strategyType: c.strategyType,
          leverage: fill.leverage,
          entryPriceUsd: execP,
          qty: fill.qty,
          marginUsd: fill.marginUsd,
          notionalUsd: fill.notionalUsd,
          stopPriceUsd: slP,
          tp1PriceUsd: Number(tp1PriceUsd.toFixed(5)),
          tp2PriceUsd: Number(tpCapPriceUsd.toFixed(5)),
          tpCapPriceUsd: Number(tpCapPriceUsd.toFixed(5)),
          baseLockR,
          trailingDistR: trailDistR,
          tpCapR,
          tp1Reached: false,
          bestPriceUsd: execP,
          trailingStopPriceUsd: null,
          sizeMultiplier: sizeMult,
          htfScore: c.htfRegime?.score ?? 0,
          adx1h: c.htfRegime?.adx1h ?? 0,
          openedAt: new Date().toISOString(),
          oid: fill.rfqId
        };
        hlRuntime.trackedPositions[hlCoin] = tracked;
        saveHlRuntime();
        executed.push(tracked);

        const stratTag = isPb ? '정배 추세눌림 A+' : `스탑헌팅(${Math.round(sizeMult * 100)}%)`;
        const logTxt = `[Hyperliquid 실전 체결] [${stratTag}] ${hlCoin} ${c.direction} ${fill.leverage}x @ $${execP} (증거금 $${fill.marginUsd} · 명목 $${fill.notionalUsd}) | TP1 $${tracked.tp1PriceUsd} / Cap $${tracked.tpCapPriceUsd} / SL $${slP}`;
        addHlLog('ENTRY', logTxt);

        if (typeof notifyFn === 'function') {
          const msg = [
            `<b>[Hyperliquid 24/7 실전 체결 — ${hlCoin}]</b>`,
            ``,
            `• <b>전략:</b> ${stratTag} (${c.direction} <b>${fill.leverage}x</b> 격리)`,
            `• <b>체결가:</b> $${execP} | <b>수량:</b> ${fill.qty}`,
            `• <b>투입 증거금:</b> $${fill.marginUsd} (명목 $${fill.notionalUsd})`,
            `• <b>네이티브 SL:</b> $${slP} | <b>TP1/상한:</b> $${tracked.tp1PriceUsd} / $${tracked.tpCapPriceUsd}`,
            `• <b>장세:</b> HTF ${tracked.htfScore > 0 ? '+' : ''}${tracked.htfScore} · 1H ADX ${tracked.adx1h} | <b>계좌 자산:</b> $${acc.totalEquityUsd}`
          ].join('\n');
          await notifyFn(msg, true).catch(() => null);
        }
      } catch (execErr) {
        addHlLog('ENTRY', `[Hyperliquid 진입 실패] ${hlCoin} ${c.direction}: ${execErr.message}`);
        if (typeof notifyFn === 'function') {
          await notifyFn(`<b>[Hyperliquid 진입 실패 — ${hlCoin}]</b>\n\n사유: ${execErr.message}`, true).catch(() => null);
        }
      } finally {
        enteringHlCoins.delete(hlCoin);
      }
    }

    return { ok: true, scan, executed };
  } finally {
    hlScanBusy = false;
  }
}

// ============================================================================
// 4. 실시간 3초 트레일링 익절 감시 · 거래소 실포지션 동기화 · 재시작 자동복구
// ============================================================================
let hlMonitorBusy = false;
let lastHlReconcileAt = 0;
let lastHlAdoptCheckAt = 0;
const missingReconcileCounts = new Map(); // hlCoin -> 연속 미보유 확인 횟수 (단발 429/지연 오탐 삭제 차단)

function extractNativeSlForPosition(livePos, openOrders) {
  const coin = livePos.hlCoin;
  const isShort = livePos.direction === 'SHORT';
  const entryP = Number(livePos.entryPriceUsd || 0);
  if (entryP <= 0) return 0;

  const coinOrders = (openOrders || []).filter(o => o.coin === coin && o.reduceOnly);
  // 1순위: frontendOpenOrders의 명시적 Stop Market triggerPx
  for (const o of coinOrders) {
    const oType = String(o.orderType || '');
    const trig = Number(o.triggerPx || 0);
    if (trig > 0 && (/stop/i.test(oType) || (o.isTrigger && !/take\s*profit/i.test(oType)))) {
      if (isShort ? trig > entryP : trig < entryP) return trig;
    }
  }
  // 2순위: 손절 방향에 있는 reduceOnly triggerPx 또는 limitPx 보정
  for (const o of coinOrders) {
    const trig = Number(o.triggerPx || 0);
    if (trig > 0 && (isShort ? trig > entryP : trig < entryP)) return trig;
    const lim = Number(o.limitPx || 0);
    if (lim > 0 && (isShort ? lim > entryP : lim < entryP)) {
      return isShort ? Number((lim / 1.03).toFixed(5)) : Number((lim / 0.97).toFixed(5));
    }
  }
  return 0;
}

function adoptUntrackedLivePositions(acc) {
  if (!acc?.ok || !Array.isArray(acc.positions) || !acc.positions.length) return false;
  let adoptedAny = false;
  for (const livePos of acc.positions) {
    const coin = livePos.hlCoin;
    if (!coin || hlRuntime.trackedPositions?.[coin]) continue;
    const entryP = Number(livePos.entryPriceUsd || 0);
    if (entryP <= 0) continue;

    const isShort = livePos.direction === 'SHORT';
    const nativeSl = extractNativeSlForPosition(livePos, acc.openOrders);
    const riskUnit = nativeSl > 0
      ? Math.max(entryP * 0.0045, Math.abs(entryP - nativeSl))
      : entryP * 0.012;
    const slP = nativeSl > 0
      ? nativeSl
      : Number((isShort ? entryP + riskUnit : entryP - riskUnit).toFixed(5));
    const tp1R = 1.15;
    const baseLockR = 1.05;
    const trailDistR = 0.45;
    const tpCapR = 3.5;

    hlRuntime.trackedPositions[coin] = {
      symbol: livePos.symbol || coin,
      hlCoin: coin,
      direction: livePos.direction,
      strategyType: 'STOPHUNT',
      leverage: Number(livePos.leverage || 10),
      entryPriceUsd: entryP,
      qty: Number(livePos.qty || 0),
      marginUsd: Number(livePos.marginUsedUsd || 0),
      notionalUsd: Number(livePos.positionValueUsd || 0),
      stopPriceUsd: slP,
      tp1PriceUsd: Number((isShort ? entryP - riskUnit * tp1R : entryP + riskUnit * tp1R).toFixed(5)),
      tp2PriceUsd: Number((isShort ? entryP - riskUnit * tpCapR : entryP + riskUnit * tpCapR).toFixed(5)),
      tpCapPriceUsd: Number((isShort ? entryP - riskUnit * tpCapR : entryP + riskUnit * tpCapR).toFixed(5)),
      baseLockR,
      trailingDistR: trailDistR,
      tpCapR,
      tp1Reached: false,
      nativeSlLocked: false,
      bestPriceUsd: entryP,
      trailingStopPriceUsd: null,
      adopted: true,
      openedAt: new Date(Date.now() - 60000).toISOString()
    };
    adoptedAny = true;
    addHlLog('INFO', `[포지션 자동복구] ${coin} ${livePos.direction} ${livePos.leverage}x @ $${entryP} (SL $${slP} 기준 TP1/트레일링 추적 재개)`);
  }
  if (adoptedAny) saveHlRuntime();
  return adoptedAny;
}

async function pollHyperliquidMonitor(notifyFn = null) {
  if (hlMonitorBusy || !hl.isHyperliquidConfigured()) return;
  const now = Date.now();
  const initialTrackedKeys = Object.keys(hlRuntime.trackedPositions || {});

  // 열린 추적 포지션이 없더라도 60초마다 1회 실계좌 포지션 자동복구 점검 (Render 재배포/재시작 시 추적 끊김 원천 방지)
  if (!initialTrackedKeys.length) {
    if (now - lastHlAdoptCheckAt < 60000) return;
    hlMonitorBusy = true;
    lastHlAdoptCheckAt = now;
    try {
      const acc = await hl.fetchHlAccountState().catch(() => null);
      if (acc?.ok) adoptUntrackedLivePositions(acc);
    } finally {
      hlMonitorBusy = false;
    }
    return;
  }

  const shouldReconcile = now - lastHlReconcileAt >= 30000;

  hlMonitorBusy = true;
  try {
    // 1) 30초마다 거래소 실포지션 동기화 (미추적 포지션 자동복구 + 오탐 없는 안전한 외부청산 감지!)
    if (shouldReconcile) {
      lastHlReconcileAt = now;
      lastHlAdoptCheckAt = now;
      const acc = await hl.fetchHlAccountState().catch(() => null);
      if (acc?.ok) {
        adoptUntrackedLivePositions(acc);

        const liveCoinSet = new Set((acc.positions || []).map(p => p.hlCoin));
        for (const coin of Object.keys(hlRuntime.trackedPositions || {})) {
          const trackedPos = hlRuntime.trackedPositions[coin];
          const needDex = coin.includes(':') ? 'xyz' : 'main';

          // [핵심 버그 수정] 해당 DEX 조회가 429로 실패했다면 절대 "청산됨"으로 판정하지 않음!
          if (acc.dexFetchOk && acc.dexFetchOk[needDex] !== true) {
            continue;
          }

          if (liveCoinSet.has(coin)) {
            missingReconcileCounts.delete(coin);
            continue;
          }

          // 진입 직후 25초 이내 반영 지연 보호
          const posAgeMs = trackedPos?.openedAt ? (now - new Date(trackedPos.openedAt).getTime()) : 60000;
          if (posAgeMs < 25000) {
            continue;
          }

          // 최근 userFills에서 실제 청산 체결 존재 여부 먼저 확인
          let matched = null;
          try {
            const fillsOut = await hl.fetchHlUserFills(null, 20);
            matched = (fillsOut.closedTrades || []).find(t => t.coin === coin && now - t.time < 10 * 60e3) || null;
          } catch {}

          const missCount = (missingReconcileCounts.get(coin) || 0) + 1;
          missingReconcileCounts.set(coin, missCount);

          // 실제 청산 체결이 확인됐거나, 정상 DEX 조회에서 2회 연속(60초) 미보유 확인될 때만 추적 종료
          if (!matched && missCount < 2) {
            addHlLog('INFO', `[청산 확인 대기 1/2] ${coin} 거래소 일시 미노출 — 다음 30초 동기화에서 재확인 (오탐 삭제 방지)`);
            continue;
          }

          missingReconcileCounts.delete(coin);
          const closedTracked = hlRuntime.trackedPositions[coin];
          delete hlRuntime.trackedPositions[coin];

          let realizedStr = '거래소 네이티브 TP/SL 또는 수동 청산 완료';
          let isLoss = false;
          if (matched) {
            isLoss = matched.netPnlUsd < 0;
            realizedStr = `실현손익 ${matched.netPnlUsd >= 0 ? '+' : ''}$${matched.netPnlUsd} (수수료 $${matched.feeUsd} · 청산가 $${matched.px})`;
          }

          if (isLoss && closedTracked) {
            const cdMin = closedTracked.strategyType === 'TREND_PB' ? 120 : 60;
            hlRuntime.symbolCooldowns[coin] = now + cdMin * 60e3;
            if (!hlRuntime.recentSlEvents[closedTracked.direction]) hlRuntime.recentSlEvents[closedTracked.direction] = [];
            hlRuntime.recentSlEvents[closedTracked.direction].push(now);
          }
          saveHlRuntime();

          addHlLog('EXIT', `[거래소 자동청산 동기화] ${coin} ${closedTracked?.direction || ''} — ${realizedStr}`);
          if (typeof notifyFn === 'function') {
            await notifyFn(
              `<b>[Hyperliquid 포지션 청산 완료 — ${coin}]</b>\n\n• ${realizedStr}\n• <b>현재 실제 자산:</b> $${acc.totalEquityUsd}`,
              true
            ).catch(() => null);
          }
        }
      }
    }

    // 2) 3초마다 실시간 미드가로 TP1 래치 & 트레일링 익절 감시
    const activeKeys = Object.keys(hlRuntime.trackedPositions || {});
    if (!activeKeys.length) return;
    const mids = await hl.fetchHlMids().catch(() => null);
    if (!mids) return;

    let dirty = false;
    for (const coin of activeKeys) {
      const pos = hlRuntime.trackedPositions[coin];
      if (!pos) continue;
      const curP = Number(mids.get(coin) || 0);
      if (!Number.isFinite(curP) || curP <= 0) continue;

      const isShort = pos.direction === 'SHORT';
      const entryP = Number(pos.entryPriceUsd);
      const stopP = Number(pos.stopPriceUsd);
      const riskUnit = Math.abs(entryP - stopP);
      if (riskUnit <= 0) continue;

      const baseLockR = Number(pos.baseLockR || (pos.strategyType === 'TREND_PB' ? 1.25 : 1.05));
      const trailDistR = Number(pos.trailingDistR || (pos.strategyType === 'TREND_PB' ? 0.55 : 0.45));
      const tpCapR = Number(pos.tpCapR || (pos.strategyType === 'TREND_PB' ? 4.5 : 3.5));
      const tp1P = Number(pos.tp1PriceUsd);
      const tpCapP = Number(pos.tpCapPriceUsd);
      const baseLockPrice = isShort ? (entryP - riskUnit * baseLockR) : (entryP + riskUnit * baseLockR);
      const ageMs = pos.openedAt ? (now - new Date(pos.openedAt).getTime()) : 60000;
      const canLatchTp1 = ageMs >= 45000;

      if (!pos.bestPriceUsd || pos.bestPriceUsd <= 0) pos.bestPriceUsd = entryP;
      if (isShort && curP < pos.bestPriceUsd) { pos.bestPriceUsd = curP; dirty = true; }
      if (!isShort && curP > pos.bestPriceUsd) { pos.bestPriceUsd = curP; dirty = true; }

      let shouldClose = false;
      let closeReason = '';
      let justLatchedTp1 = false;
      let latchedTrailStopP = 0;

      if (isShort) {
        const trailStopP = Number(Math.min(baseLockPrice, pos.bestPriceUsd + riskUnit * trailDistR).toFixed(5));
        if (pos.tp1Reached && pos.trailingStopPriceUsd !== trailStopP) {
          pos.trailingStopPriceUsd = trailStopP;
          dirty = true;
        }
        if (curP <= tpCapP) {
          shouldClose = true;
          closeReason = `${tpCapR}R 상한 익절 도달 ($${tpCapP})`;
        } else if (curP >= stopP) {
          shouldClose = true;
          closeReason = `방어선(SL $${stopP}) 돌파 칼손절`;
        } else if (pos.tp1Reached && curP >= trailStopP) {
          // [핵심 버그 수정] minProfitPrice 상한 제거: 3초 갭 점프 시에도 반드시 즉시 트레일링 익절 실행!
          shouldClose = true;
          closeReason = `TP1 돌파 후 ${trailDistR}R 트레일링 익절 (최저 $${pos.bestPriceUsd} → $${trailStopP})`;
        } else if (!pos.tp1Reached && canLatchTp1 && curP <= tp1P) {
          pos.tp1Reached = true;
          pos.trailingStopPriceUsd = trailStopP;
          justLatchedTp1 = true;
          latchedTrailStopP = trailStopP;
          dirty = true;
        }
      } else {
        const trailStopP = Number(Math.max(baseLockPrice, pos.bestPriceUsd - riskUnit * trailDistR).toFixed(5));
        if (pos.tp1Reached && pos.trailingStopPriceUsd !== trailStopP) {
          pos.trailingStopPriceUsd = trailStopP;
          dirty = true;
        }
        if (curP >= tpCapP) {
          shouldClose = true;
          closeReason = `${tpCapR}R 상한 익절 도달 ($${tpCapP})`;
        } else if (curP <= stopP) {
          shouldClose = true;
          closeReason = `방어선(SL $${stopP}) 이탈 칼손절`;
        } else if (pos.tp1Reached && curP <= trailStopP) {
          // [핵심 버그 수정] minProfitPrice 하한 제거: 3초 갭 하락 시에도 반드시 즉시 트레일링 익절 실행!
          shouldClose = true;
          closeReason = `TP1 돌파 후 ${trailDistR}R 트레일링 익절 (최고 $${pos.bestPriceUsd} → $${trailStopP})`;
        } else if (!pos.tp1Reached && canLatchTp1 && curP >= tp1P) {
          pos.tp1Reached = true;
          pos.trailingStopPriceUsd = trailStopP;
          justLatchedTp1 = true;
          latchedTrailStopP = trailStopP;
          dirty = true;
        }
      }

      // TP1 최초 도달 시 거래소 네이티브 SL도 수익 보존선(+1.05R / +1.25R)으로 안전 이동 (서버 재시작에도 수익 보장!)
      if (justLatchedTp1 && !pos.nativeSlLocked && latchedTrailStopP > 0) {
        pos.nativeSlLocked = true;
        addHlLog('INFO', `[TP1 도달 · 수익 보존선 락] ${coin} ${pos.direction} — 트레일링 가동 & 거래소 SL → $${latchedTrailStopP} 이동 시도`);
        if (typeof hl.moveHlNativeStopLoss === 'function') {
          hl.moveHlNativeStopLoss(coin, pos.direction, pos.qty, latchedTrailStopP)
            .then(mv => {
              if (mv?.ok) {
                addHlLog('INFO', `[네이티브 SL 수익락 완료] ${coin} 거래소 SL → $${mv.newSlPx} (기존 ${mv.replacedCount}건 교체)`);
              } else {
                addHlLog('INFO', `[네이티브 SL 수익락 보류] ${coin}: ${mv?.error || '봇 3초 트레일링으로 계속 감시'}`);
              }
            })
            .catch(() => {});
        }
      }

      if (shouldClose) {
        try {
          const closeOut = await hl.executeHlClose({ hlCoin: coin, symbol: pos.symbol, currentPriceUsd: curP });
          delete hlRuntime.trackedPositions[coin];
          const isLoss = closeReason.includes('손절');
          if (isLoss) {
            const cdMin = pos.strategyType === 'TREND_PB' ? 120 : 60;
            hlRuntime.symbolCooldowns[coin] = now + cdMin * 60e3;
            if (!hlRuntime.recentSlEvents[pos.direction]) hlRuntime.recentSlEvents[pos.direction] = [];
            hlRuntime.recentSlEvents[pos.direction].push(now);
          }
          dirty = true;
          addHlLog('EXIT', `[Hyperliquid 실전 청산] ${coin} ${pos.direction} @ $${closeOut.exitPriceUsd} — ${closeReason}`);
          if (typeof notifyFn === 'function') {
            await notifyFn(
              `<b>[Hyperliquid 실전 청산 — ${coin} ${pos.direction}]</b>\n\n• <b>사유:</b> ${closeReason}\n• <b>진입가 → 청산가:</b> $${entryP} → $${closeOut.exitPriceUsd}`,
              true
            ).catch(() => null);
          }
        } catch (closeErr) {
          addHlLog('EXIT', `[Hyperliquid 청산 오류] ${coin}: ${closeErr.message}`);
        }
      }
    }
    if (dirty) saveHlRuntime();
  } finally {
    hlMonitorBusy = false;
  }
}

function getHlRuntimeState() {
  return hlRuntime;
}

function setHlAutoTradeEnabled(enabled) {
  hlRuntime.autoTradeEnabled = Boolean(enabled);
  addHlLog('INFO', `Hyperliquid 24/7 자동매매 마스터 스위치 → ${hlRuntime.autoTradeEnabled ? 'ON (실매매 가동)' : 'OFF (모니터링 전용)'}`);
  saveHlRuntime();
  return hlRuntime.autoTradeEnabled;
}

function setHlDefenseConfig({ mode, trendEngineEnabled, maxSlots }) {
  if (mode !== undefined) hlRuntime.defenseMode = agents.normalizeDefenseMode(mode);
  if (trendEngineEnabled !== undefined) hlRuntime.trendEngineEnabled = Boolean(trendEngineEnabled);
  if (maxSlots !== undefined) hlRuntime.maxSlots = Math.max(1, Math.min(5, Number(maxSlots)));
  addHlLog('INFO', `Hyperliquid 방어 설정 변경 → 모드:${hlRuntime.defenseMode} · 추세눌림:${hlRuntime.trendEngineEnabled ? 'ON' : 'OFF'} · ${hlRuntime.maxSlots}분할`);
  saveHlRuntime();
  return hlRuntime;
}

function withFallbackTimeout(promise, ms, fallbackVal) {
  return Promise.race([
    promise,
    new Promise(resolve => setTimeout(() => resolve(fallbackVal), ms))
  ]);
}

async function getHlDashboardPayload() {
  const pubStatus = hl.getPublicHlStatus();
  const sessionInfo = hl.getHlGoldenSessionInfo();
  const cachedSnap = typeof hl.getCachedHlSnapshot === 'function' ? hl.getCachedHlSnapshot() : { mids: null, account: null, fills: null };
  let account = cachedSnap.account;
  let fills = cachedSnap.fills;
  let midsObj = {};
  let accountError = null;

  try {
    const mids = await withFallbackTimeout(hl.fetchHlMids(), 5000, cachedSnap.mids);
    if (mids) {
      for (const item of HL_UNIVERSE) {
        if (mids.has(item.hlCoin)) midsObj[item.hlCoin] = mids.get(item.hlCoin);
      }
    }
  } catch {}

  if (hl.isHyperliquidConfigured()) {
    try {
      const [accRes, fillsRes] = await withFallbackTimeout(
        Promise.all([
          hl.fetchHlAccountState(),
          hl.fetchHlUserFills(null, 100)
        ]),
        7000,
        [cachedSnap.account, cachedSnap.fills]
      );
      if (accRes) account = accRes;
      if (fillsRes) fills = fillsRes;
    } catch (err) {
      accountError = err.message;
    }
  }

  // 거래소 실포지션에 봇의 TP1/트레일링 메타데이터 결합
  const mergedPositions = (account?.positions || []).map(p => {
    const tr = hlRuntime.trackedPositions?.[p.hlCoin] || null;
    const markPx = Number(midsObj[p.hlCoin] || p.entryPriceUsd || 0);
    return {
      ...p,
      markPriceUsd: markPx,
      roePct: p.marginUsedUsd > 0 ? Number(((p.unrealizedPnlUsd / p.marginUsedUsd) * 100).toFixed(2)) : 0,
      botTracked: Boolean(tr),
      strategyType: tr?.strategyType || null,
      stopPriceUsd: tr?.stopPriceUsd || null,
      tp1PriceUsd: tr?.tp1PriceUsd || null,
      tpCapPriceUsd: tr?.tpCapPriceUsd || null,
      tp1Reached: Boolean(tr?.tp1Reached),
      trailingStopPriceUsd: tr?.trailingStopPriceUsd || null,
      openedAt: tr?.openedAt || null
    };
  });

  // 거래소 네이티브 트리거 주문 맵 첨부
  const openOrders = account?.openOrders || [];

  return {
    ok: true,
    timestamp: new Date().toISOString(),
    status: pubStatus,
    sessionInfo,
    config: {
      autoTradeEnabled: Boolean(hlRuntime.autoTradeEnabled),
      defenseMode: hlRuntime.defenseMode,
      trendEngineEnabled: Boolean(hlRuntime.trendEngineEnabled),
      maxSlots: Math.max(1, Math.min(5, Number(process.env.HL_MAX_SLOTS || hlRuntime.maxSlots || 4))),
      maxSameDirSlots: hlRuntime.maxSameDirSlots,
      maxCryptoSameDirSlots: hlRuntime.maxCryptoSameDirSlots,
      shMaxLeverage: hl.HL_SH_MAX_LEVERAGE
    },
    account: account ? { ...account, positions: mergedPositions } : null,
    accountError,
    openOrders,
    fillsSummary: fills?.summary || { totalFills: 0, closedCount: 0, wins: 0, losses: 0, winRatePct: 0, netRealizedPnlUsd: 0, totalFeesUsd: 0 },
    closedTrades: (fills?.closedTrades || []).slice(0, 50),
    radar: hlRuntime.lastRadar || [],
    lastScanAt: hlRuntime.lastScanAt,
    mids: midsObj,
    logs: (hlRuntime.logs || []).slice(0, 100)
  };
}

module.exports = {
  HL_UNIVERSE,
  getHlRuntimeState,
  setHlAutoTradeEnabled,
  setHlDefenseConfig,
  addHlLog,
  scanHyperliquidUniverse,
  runHyperliquidScanAndTrade,
  pollHyperliquidMonitor,
  getHlDashboardPayload
};
