/**
 * Hyperliquid 24/7 Cloud Live Execution Module (Option B: Main Perps + HIP-3 xyz Equities)
 *
 * - 대상 11대 정예 선물 (Option B+ 매크로 분산 풀세트 · 4분할 · 크립토 동방향 1슬롯 고정):
 *   1)  HYPE       (Main Perp, max 10x — 풀배율 10x)
 *   2)  SOL        (Main Perp, max 20x)
 *   3)  ETH        (Main Perp, max 25x)
 *   4)  CLUSDT     -> xyz:CL     (HIP-3 WTI 원유, max 20x — 60일 PF 2.57 1위)
 *   5)  NVDAUSDT   -> xyz:NVDA   (HIP-3 엔비디아, max 10x — 풀배율 10x)
 *   6)  GOLDUSDT   -> xyz:GOLD   (HIP-3 국제 금, max 25x — 안전자산 분산)
 *   7)  SOXLUSDT   -> xyz:SOXL   (HIP-3 반도체 3X, max 10x, onlyIsolated — 풀배율 10x)
 *   8)  QQQUSDT    -> xyz:XYZ100 (HIP-3 나스닥 100, max 30x)
 *   9)  BTC        (Main Perp, max 40x)
 *   10) ZEC        (Main Perp, max 10x — 풀배율 10x)
 *   11) EWYUSDT    -> xyz:EWY    (HIP-3 한국장 ETF, max 20x, onlyIsolated · 아시아 오전 추세눌림 A+ 전용 / SH 금지)
 *
 * - 정예 황금 스케줄 (60일 백테스트 검증: 4-RP · 승률 58.4% · +42.5R · MDD -20.0%):
 *   * STOPHUNT (최대 18x 캡):
 *       - 평일 미장 킬존 (21:30~00:30 KST / 12:30~15:30 UTC)
 *       - 평일 심야 미장 마감 (06:00~09:00 KST / 21:00~24:00 UTC)
 *       - 유럽장 / 아시아장 / 주말 SH 차단
 *   * TREND_PB A+ (리스크고정 자동 5~20x):
 *       - 평일 아시아 오전 (09:00~14:00 KST / 00:00~05:00 UTC)
 *       - 평일 미장 킬존 (21:30~00:30 KST / 12:30~15:30 UTC)
 *       - 주말 크립토 전용 (토·일, HYPE/SOL/ETH/BTC만 허용 — xyz 주식선물 차단)
 *       - 심야(06:00~09:00 KST) 추세눌림 차단
 *
 * - 보안 원칙:
 *   * Hyperliquid 공식 API/Agent Wallet (Trade-only 권한 · 출금 불가) 전용
 *   * 환경변수:
 *       EXECUTION_VENUE=hyperliquid (미설정 시 기본값 variational 유지)
 *       HL_ACCOUNT_ADDRESS=0x...    (잔고/포지션 조회 대상 마스터 지갑 주소)
 *       HL_API_PRIVATE_KEY=0x...    (API/Agent 월렛 서명용 개인키 — 절대 로그/저장 금지)
 *       HL_IS_TESTNET=false         (선택: 테스트넷 검증 시 true)
 *       HL_VAULT_ADDRESS=           (선택: 볼트 거래 시)
 */

const { ethers } = require('ethers');
const { encode: msgpackEncode } = require('@msgpack/msgpack');

const HL_MAINNET_API = 'https://api.hyperliquid.xyz';
const HL_TESTNET_API = 'https://api.hyperliquid-testnet.xyz';

const HL_SH_MAX_LEVERAGE = 40; // 스탑헌팅 종목별 거래소 최대레버리지 허용 (청산방지 가드 65/stopDistPct 동시 적용)
const HL_LIQ_GUARD_RISK_PCT = 65; // 격리마진 강제청산 원천 차단: 1R 손절 시 슬롯 증거금 최대 65% 이내 제한
const HL_MIN_NOTIONAL_USD = 10.5; // Hyperliquid perp 최소 주문 금액($10) 안전 여유
const HL_DEFAULT_SLIPPAGE_BPS = 55; // IOC 시장가 슬리피지 허용치 (0.55%)
const META_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6시간 캐시 + 429 시 기존 캐시 폴백 (perpDexs/meta 429 원천 방지)

const HL_OPTION_B_MAP = {
  HYPE: {
    symbol: 'HYPE',
    hlCoin: 'HYPE',
    dex: '',
    isHip3: false,
    isCrypto: true,
    priorityRank: 1,
    fallbackMaxLev: 10
  },
  SOL: {
    symbol: 'SOL',
    hlCoin: 'SOL',
    dex: '',
    isHip3: false,
    isCrypto: true,
    priorityRank: 2,
    fallbackMaxLev: 20
  },
  ETH: {
    symbol: 'ETH',
    hlCoin: 'ETH',
    dex: '',
    isHip3: false,
    isCrypto: true,
    priorityRank: 3,
    fallbackMaxLev: 25
  },
  CLUSDT: {
    symbol: 'CLUSDT',
    hlCoin: 'xyz:CL',
    dex: 'xyz',
    isHip3: true,
    isCrypto: false,
    priorityRank: 4,
    fallbackMaxLev: 20
  },
  NVDAUSDT: {
    symbol: 'NVDAUSDT',
    hlCoin: 'xyz:NVDA',
    dex: 'xyz',
    isHip3: true,
    isCrypto: false,
    priorityRank: 5,
    fallbackMaxLev: 10
  },
  GOLDUSDT: {
    symbol: 'GOLDUSDT',
    hlCoin: 'xyz:GOLD',
    dex: 'xyz',
    isHip3: true,
    isCrypto: false,
    priorityRank: 6,
    fallbackMaxLev: 25
  },
  SOXLUSDT: {
    symbol: 'SOXLUSDT',
    hlCoin: 'xyz:SOXL',
    dex: 'xyz',
    isHip3: true,
    isCrypto: false,
    priorityRank: 7,
    fallbackMaxLev: 10
  },
  QQQUSDT: {
    symbol: 'QQQUSDT',
    hlCoin: 'xyz:XYZ100',
    dex: 'xyz',
    isHip3: true,
    isCrypto: false,
    priorityRank: 8,
    fallbackMaxLev: 30
  },
  BTC: {
    symbol: 'BTC',
    hlCoin: 'BTC',
    dex: '',
    isHip3: false,
    isCrypto: true,
    priorityRank: 9,
    fallbackMaxLev: 40
  },
  ZEC: {
    symbol: 'ZEC',
    hlCoin: 'ZEC',
    dex: '',
    isHip3: false,
    isCrypto: true,
    priorityRank: 10,
    fallbackMaxLev: 10
  },
  EWYUSDT: {
    symbol: 'EWYUSDT',
    hlCoin: 'xyz:EWY',
    dex: 'xyz',
    isHip3: true,
    isCrypto: false,
    priorityRank: 11,
    fallbackMaxLev: 20,
    allowedStrategies: ['TREND_PB'],
    allowedSessionTags: ['ASIA_MORNING_PB']
  }
};

// 별칭(Alias) 정규화 테이블
const HL_SYMBOL_ALIASES = {
  HYPE: 'HYPE',
  HYPEUSDT: 'HYPE',
  SOL: 'SOL',
  SOLUSDT: 'SOL',
  ETH: 'ETH',
  ETHUSDT: 'ETH',
  BTC: 'BTC',
  BTCUSDT: 'BTC',
  ZEC: 'ZEC',
  ZECUSDT: 'ZEC',
  CL: 'CLUSDT',
  CLUSDT: 'CLUSDT',
  'XYZ:CL': 'CLUSDT',
  NVDA: 'NVDAUSDT',
  NVDAUSDT: 'NVDAUSDT',
  'XYZ:NVDA': 'NVDAUSDT',
  GOLD: 'GOLDUSDT',
  GOLDUSDT: 'GOLDUSDT',
  XAU: 'GOLDUSDT',
  'XYZ:GOLD': 'GOLDUSDT',
  SOXL: 'SOXLUSDT',
  SOXLUSDT: 'SOXLUSDT',
  'XYZ:SOXL': 'SOXLUSDT',
  QQQ: 'QQQUSDT',
  QQQUSDT: 'QQQUSDT',
  XYZ100: 'QQQUSDT',
  'XYZ:XYZ100': 'QQQUSDT',
  EWY: 'EWYUSDT',
  EWYUSDT: 'EWYUSDT',
  'XYZ:EWY': 'EWYUSDT'
};

let metaCache = {
  fetchedAt: 0,
  isTestnet: false,
  perpDexs: [],
  mainUniverse: [],
  xyzUniverse: [],
  xyzDexIndex: 1
};

let lastNonceMs = 0;
function nextNonce() {
  const now = Date.now();
  lastNonceMs = now > lastNonceMs ? now : lastNonceMs + 1;
  return lastNonceMs;
}

function getHlEnvConfig() {
  const isTestnet = String(process.env.HL_IS_TESTNET || 'false').toLowerCase() === 'true';
  const apiBase = isTestnet ? HL_TESTNET_API : HL_MAINNET_API;
  const accountAddress = String(process.env.HL_ACCOUNT_ADDRESS || '').trim();
  const apiPrivateKey = String(process.env.HL_API_PRIVATE_KEY || '').trim();
  const vaultAddress = String(process.env.HL_VAULT_ADDRESS || '').trim() || null;
  const venue = String(process.env.EXECUTION_VENUE || 'variational').toLowerCase().trim();
  const maxSlippageBps = Math.max(10, Math.min(300, Number(process.env.HL_MAX_SLIPPAGE_BPS || HL_DEFAULT_SLIPPAGE_BPS)));
  const maxSlots = Math.max(1, Math.min(5, Number(process.env.HL_MAX_SLOTS || 4)));
  return {
    venue,
    isHyperliquidVenue: venue === 'hyperliquid',
    isTestnet,
    apiBase,
    accountAddress,
    apiPrivateKey,
    vaultAddress,
    maxSlippageBps,
    maxSlots
  };
}

function isHyperliquidConfigured() {
  const cfg = getHlEnvConfig();
  return Boolean(cfg.accountAddress && cfg.apiPrivateKey && ethers.isAddress(cfg.accountAddress));
}

function getPublicHlStatus() {
  const cfg = getHlEnvConfig();
  let agentAddress = null;
  if (cfg.apiPrivateKey) {
    try {
      agentAddress = new ethers.Wallet(cfg.apiPrivateKey).address;
    } catch {
      agentAddress = 'INVALID_PRIVATE_KEY';
    }
  }
  return {
    venue: cfg.venue,
    active: cfg.isHyperliquidVenue && isHyperliquidConfigured(),
    configured: isHyperliquidConfigured(),
    network: cfg.isTestnet ? 'testnet' : 'mainnet',
    accountAddress: cfg.accountAddress || null,
    agentAddress,
    vaultAddress: cfg.vaultAddress || null,
    maxSlippageBps: cfg.maxSlippageBps,
    maxSlots: cfg.maxSlots,
    shMaxLeverage: HL_SH_MAX_LEVERAGE,
    universe: Object.values(HL_OPTION_B_MAP)
      .sort((a, b) => a.priorityRank - b.priorityRank)
      .map(x => ({ symbol: x.symbol, hlCoin: x.hlCoin, dex: x.dex || 'main', isCrypto: x.isCrypto, priorityRank: x.priorityRank }))
  };
}

function resolveOptionBEntry(symbolOrCoin) {
  const key = String(symbolOrCoin || '').toUpperCase().trim();
  const canonical = HL_SYMBOL_ALIASES[key];
  if (canonical && HL_OPTION_B_MAP[canonical]) {
    return HL_OPTION_B_MAP[canonical];
  }
  return null;
}

// ============================================================================
// 1. 정예 황금 스케줄 (24시간 클라우드 운영용 — 백테스트 4-RP 검증)
// ============================================================================
function getHlGoldenSessionInfo(refDate = new Date()) {
  const d = refDate instanceof Date ? refDate : new Date(refDate);
  // KST = UTC + 9시간 (한국은 DST 없음)
  const kstMs = d.getTime() + 9 * 60 * 60 * 1000;
  const kst = new Date(kstMs);
  const kstDow = kst.getUTCDay(); // 0=Sun, 6=Sat
  const kstHour = kst.getUTCHours();
  const kstMin = kst.getUTCMinutes();
  const kstTotalMin = kstHour * 60 + kstMin;

  const utcDow = d.getUTCDay();
  const utcHour = d.getUTCHours();
  const utcMin = d.getUTCMinutes();
  const utcTotalMin = utcHour * 60 + utcMin;

  // 미장/글로벌 주말 판정 (토요일 06:00 KST ~ 월요일 06:00 KST 기준 — 토 06:00~09:00 KST는 금요일 미장 마감!)
  // 정확히:
  //   - 금요일 미장 마감 심야 세션: 토요일 06:00~09:00 KST (UTC 금 21:00~24:00) -> 평일 세션!
  //   - 주말 크립토 세션: UTC 토요일 00:00 ~ UTC 일요일 23:59 (KST 토 09:00 ~ 월 09:00 직전)
  const isUtcWeekend = utcDow === 0 || utcDow === 6;

  // UTC 기준 황금 구간 (서머타임 무관 일정한 KST 매핑):
  // - 아시아 오전 (KST 09:00~14:00 = UTC 00:00~05:00, 평일 UTC 월~금)
  const isAsiaMorning = !isUtcWeekend && utcTotalMin >= 0 && utcTotalMin < 300;
  // - 유럽/런던장 (KST 16:00~21:30 = UTC 07:00~12:30, 평일 UTC 월~금) -> SH 차단
  const isEuropeSession = !isUtcWeekend && utcTotalMin >= 420 && utcTotalMin < 750;
  // - 미장 킬존 (KST 21:30~00:30 = UTC 12:30~15:30, 평일 UTC 월~금) -> SH + PB 듀얼
  const isUsKillzone = !isUtcWeekend && utcTotalMin >= 750 && utcTotalMin <= 930;
  // - 심야 미장 마감 (KST 06:00~09:00 = UTC 21:00~24:00, 평일 UTC 월~금) -> SH만 허용, PB 차단
  const isLateNightUsClose = !isUtcWeekend && utcTotalMin >= 1260 && utcTotalMin < 1440;

  const allowStopHunt = isUsKillzone || isLateNightUsClose;
  const allowTrendPbWeekday = isAsiaMorning || isUsKillzone;
  const allowTrendPbWeekendCrypto = isUtcWeekend;

  let sessionTag = 'IDLE';
  let sessionLabel = '황금 스케줄 대기 구간 (비효율 시간대 차단)';
  if (isUtcWeekend) {
    sessionTag = 'WEEKEND_CRYPTO_PB';
    sessionLabel = '[주말 크립토 전용] 정배 추세눌림 A+ 가동 (HYPE·SOL·ETH·BTC · SH/주식 차단)';
  } else if (isUsKillzone) {
    sessionTag = 'US_KILLZONE_DUAL';
    sessionLabel = '[미장 킬존 듀얼] 스탑헌팅(최대배율·청산가드) + 정배 추세눌림 A+ 동시 가동 (21:30~00:30 KST)';
  } else if (isLateNightUsClose) {
    sessionTag = 'LATE_NIGHT_SH';
    sessionLabel = '[심야 미장마감 SH] 스탑헌팅(최대배율·청산가드) 단독 가동 · 추세눌림 차단 (06:00~09:00 KST)';
  } else if (isAsiaMorning) {
    sessionTag = 'ASIA_MORNING_PB';
    sessionLabel = '[아시아 오전 PB] 정배 추세눌림 A+ 단독 가동 · 스탑헌팅 차단 (09:00~14:00 KST)';
  } else if (isEuropeSession) {
    sessionTag = 'EUROPE_FILTERED';
    sessionLabel = '[유럽장 필터링] 변동성 저효율 구간 대기 (16:00~21:30 KST)';
  }

  const dowNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const kstTimeStr = `${dowNames[kstDow]} ${String(kstHour).padStart(2, '0')}:${String(kstMin).padStart(2, '0')} KST`;
  const utcTimeStr = `${dowNames[utcDow]} ${String(utcHour).padStart(2, '0')}:${String(utcMin).padStart(2, '0')} UTC`;

  return {
    kstTimeStr,
    utcTimeStr,
    isUtcWeekend,
    isAsiaMorning,
    isEuropeSession,
    isUsKillzone,
    isLateNightUsClose,
    allowStopHunt,
    allowTrendPbWeekday,
    allowTrendPbWeekendCrypto,
    allowTrendPbAny: allowTrendPbWeekday || allowTrendPbWeekendCrypto,
    sessionTag,
    sessionLabel
  };
}

function isHlSymbolAllowedNow(symbolOrCoin, strategyType = 'STOPHUNT', refDate = new Date()) {
  const entry = resolveOptionBEntry(symbolOrCoin);
  if (!entry) {
    return { allowed: false, reason: `Option B 정예 종목 아님 (${symbolOrCoin})` };
  }
  const s = getHlGoldenSessionInfo(refDate);
  const strat = String(strategyType || 'STOPHUNT').toUpperCase();

  // 종목별 전략 제한 (예: xyz:EWY는 TREND_PB 전용 · STOPHUNT 영구 금지)
  if (Array.isArray(entry.allowedStrategies) && !entry.allowedStrategies.includes(strat)) {
    return { allowed: false, session: s, reason: `${entry.hlCoin} 전략 제한 (${entry.allowedStrategies.join(',')} 전용 · ${strat} 금지)` };
  }
  // 종목별 세션 제한 (예: xyz:EWY는 아시아 오전 09:00~14:00 KST 전용)
  if (Array.isArray(entry.allowedSessionTags) && !entry.allowedSessionTags.includes(s.sessionTag)) {
    return { allowed: false, session: s, reason: `${entry.hlCoin} 허용 세션 아님 (${entry.allowedSessionTags.join(',')} 전용 · 현재 ${s.sessionTag})` };
  }

  if (strat === 'TREND_PB') {
    if (s.allowTrendPbWeekday) {
      return { allowed: true, session: s, reason: s.sessionLabel };
    }
    if (s.allowTrendPbWeekendCrypto) {
      if (entry.isCrypto) {
        return { allowed: true, session: s, reason: s.sessionLabel };
      }
      return { allowed: false, session: s, reason: `주말 주식선물(${entry.hlCoin}) 휴장 차단 — 크립토 전용` };
    }
    return { allowed: false, session: s, reason: `추세눌림 비허용 시간대 (${s.sessionTag}: ${s.kstTimeStr})` };
  }

  // STOPHUNT
  if (s.allowStopHunt) {
    return { allowed: true, session: s, reason: s.sessionLabel };
  }
  return { allowed: false, session: s, reason: `스탑헌팅 비허용 시간대 (${s.sessionTag}: ${s.kstTimeStr})` };
}

// ============================================================================
// 2. Hyperliquid Info API (우선순위 페이서: 실시간/주문 최우선 + 캔들 백그라운드 + 429 방어)
// ============================================================================
const hlFastWaiters = [];
const hlHeavyWaiters = [];
let hlQueueDraining = false;
let lastHlInfoFinishAt = 0;
let fastRateLimitUntil = 0;
let heavyRateLimitUntil = 0;

function drainHlInfoQueue() {
  if (hlQueueDraining) return;
  hlQueueDraining = true;
  (async () => {
    try {
      while (hlFastWaiters.length > 0 || hlHeavyWaiters.length > 0) {
        const isFast = hlFastWaiters.length > 0;
        const job = isFast ? hlFastWaiters.shift() : hlHeavyWaiters.shift();
        const now = Date.now();
        const rlUntil = isFast ? fastRateLimitUntil : Math.max(fastRateLimitUntil, heavyRateLimitUntil);
        const waitRate = Math.max(0, rlUntil - now);
        const waitGap = Math.max(0, (lastHlInfoFinishAt + job.minGapMs) - (now + waitRate));
        const totalWait = waitRate + waitGap;
        if (totalWait > 0) {
          await new Promise(r => setTimeout(r, totalWait));
        }
        try {
          const val = await job.fn();
          job.resolve(val);
        } catch (err) {
          job.reject(err);
        } finally {
          lastHlInfoFinishAt = Date.now();
        }
      }
    } finally {
      hlQueueDraining = false;
      if (hlFastWaiters.length > 0 || hlHeavyWaiters.length > 0) {
        drainHlInfoQueue();
      }
    }
  })();
}

function runInHlInfoQueue(minGapMs, fn, isHeavy = false) {
  return new Promise((resolve, reject) => {
    const queue = isHeavy ? hlHeavyWaiters : hlFastWaiters;
    queue.push({ minGapMs, fn, resolve, reject });
    drainHlInfoQueue();
  });
}

async function hlInfoPost(payload, opts = {}) {
  const cfg = getHlEnvConfig();
  const base = opts.apiBase || cfg.apiBase;
  const isHeavy = payload?.type === 'candleSnapshot';
  const maxRetries = opts.retries !== undefined ? Number(opts.retries) : (isHeavy ? 3 : 2);
  const minGapMs = opts.minGapMs !== undefined ? Number(opts.minGapMs) : (isHeavy ? 650 : 150);
  let lastErr = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const outcome = await runInHlInfoQueue(minGapMs, async () => {
        const res = await fetch(`${base}/info`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(opts.timeoutMs || 12000)
        });
        const text = await res.text();
        return { status: res.status, ok: res.ok, text };
      }, isHeavy);

      if (outcome.status === 429 || outcome.status >= 500) {
        lastErr = new Error(`Hyperliquid /info ${payload?.type} HTTP ${outcome.status}: ${outcome.text.slice(0, 180)}`);
        if (outcome.status === 429) {
          const heavyCool = Math.min(8000, 1800 * (2 ** attempt) + Math.floor(Math.random() * 400));
          heavyRateLimitUntil = Math.max(heavyRateLimitUntil, Date.now() + heavyCool);
          if (!isHeavy) {
            fastRateLimitUntil = Math.max(fastRateLimitUntil, Date.now() + Math.min(2500, 900 * (attempt + 1)));
          }
        }
        if (attempt < maxRetries) {
          const waitMs = Math.min(7500, (isHeavy ? 1600 : 800) * (2 ** attempt) + Math.floor(Math.random() * 350));
          await new Promise(r => setTimeout(r, waitMs));
          continue;
        }
        throw lastErr;
      }
      if (!outcome.ok) {
        throw new Error(`Hyperliquid /info ${payload?.type} HTTP ${outcome.status}: ${outcome.text.slice(0, 240)}`);
      }
      try {
        return JSON.parse(outcome.text);
      } catch {
        throw new Error(`Hyperliquid /info invalid JSON: ${outcome.text.slice(0, 200)}`);
      }
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries && /429|timeout|abort|fetch failed|50\d/i.test(String(err?.message || ''))) {
        const waitMs = Math.min(7500, (isHeavy ? 1600 : 800) * (2 ** attempt) + Math.floor(Math.random() * 350));
        if (/429/.test(String(err?.message || ''))) {
          heavyRateLimitUntil = Math.max(heavyRateLimitUntil, Date.now() + waitMs);
        }
        await new Promise(r => setTimeout(r, waitMs));
        continue;
      }
      throw err;
    }
  }
  throw lastErr || new Error(`Hyperliquid /info ${payload?.type} failed`);
}

let inFlightMetaRefresh = null;

async function refreshHlMetaCache(force = false) {
  const cfg = getHlEnvConfig();
  const now = Date.now();
  const hasValidCached = metaCache.fetchedAt > 0 && metaCache.isTestnet === cfg.isTestnet && metaCache.mainUniverse.length > 0;
  if (!force && hasValidCached && now - metaCache.fetchedAt < META_CACHE_TTL_MS) {
    return metaCache;
  }
  if (!force && inFlightMetaRefresh) {
    return inFlightMetaRefresh;
  }

  const job = (async () => {
    try {
      const perpDexs = await hlInfoPost({ type: 'perpDexs' }).catch(() => (hasValidCached ? metaCache.perpDexs : null));
      const mainMeta = await hlInfoPost({ type: 'meta' });
      const xyzMeta = await hlInfoPost({ type: 'meta', dex: 'xyz' }).catch(() => ({
        universe: hasValidCached ? metaCache.xyzUniverse : []
      }));

      const dexList = Array.isArray(perpDexs) ? perpDexs : (hasValidCached ? metaCache.perpDexs : []);
      const xyzIdx = dexList.findIndex(d => d && d.name === 'xyz');
      const nextMain = Array.isArray(mainMeta?.universe) && mainMeta.universe.length > 0
        ? mainMeta.universe
        : (hasValidCached ? metaCache.mainUniverse : []);
      const nextXyz = Array.isArray(xyzMeta?.universe) && xyzMeta.universe.length > 0
        ? xyzMeta.universe
        : (hasValidCached ? metaCache.xyzUniverse : []);

      metaCache = {
        fetchedAt: Date.now(),
        isTestnet: cfg.isTestnet,
        perpDexs: dexList,
        mainUniverse: nextMain,
        xyzUniverse: nextXyz,
        xyzDexIndex: xyzIdx >= 0 ? xyzIdx : (hasValidCached ? metaCache.xyzDexIndex : 1)
      };
      return metaCache;
    } catch (err) {
      // HTTP 429 등 일시 장애 시 기존 정상 메타 캐시가 있으면 그대로 폴백 사용 (진입 튕김 방지)
      if (hasValidCached) {
        metaCache.fetchedAt = Date.now() - META_CACHE_TTL_MS + 5 * 60 * 1000; // 5분 뒤 재시도
        return metaCache;
      }
      throw err;
    } finally {
      inFlightMetaRefresh = null;
    }
  })();

  inFlightMetaRefresh = job;
  return job;
}

async function resolveHlAssetMeta(symbolOrCoin, forceRefresh = false) {
  const entry = resolveOptionBEntry(symbolOrCoin);
  const targetCoin = entry ? entry.hlCoin : String(symbolOrCoin || '').trim();
  const isHip3 = targetCoin.includes(':');
  const dex = isHip3 ? targetCoin.split(':')[0] : '';
  const cache = await refreshHlMetaCache(forceRefresh);

  if (!isHip3) {
    const idx = cache.mainUniverse.findIndex(u => u.name === targetCoin);
    if (idx < 0) throw new Error(`Hyperliquid Main perp 종목을 찾을 수 없음: ${targetCoin}`);
    const u = cache.mainUniverse[idx];
    return {
      symbol: entry?.symbol || targetCoin,
      hlCoin: u.name,
      dex: '',
      isHip3: false,
      isCrypto: entry ? entry.isCrypto : true,
      assetId: idx,
      szDecimals: Number(u.szDecimals ?? 2),
      maxLeverage: Number(u.maxLeverage ?? entry?.fallbackMaxLev ?? 10),
      onlyIsolated: Boolean(u.onlyIsolated || u.marginMode === 'noCross')
    };
  }

  let dexUniverse = dex === 'xyz' ? cache.xyzUniverse : [];
  let dexIndex = dex === 'xyz' ? cache.xyzDexIndex : cache.perpDexs.findIndex(d => d && d.name === dex);
  if (dex !== 'xyz') {
    const otherMeta = await hlInfoPost({ type: 'meta', dex });
    dexUniverse = Array.isArray(otherMeta?.universe) ? otherMeta.universe : [];
  }
  if (dexIndex < 0) {
    throw new Error(`Hyperliquid HIP-3 DEX를 찾을 수 없음: ${dex}`);
  }
  const idxInMeta = dexUniverse.findIndex(u => u.name === targetCoin);
  if (idxInMeta < 0) {
    throw new Error(`Hyperliquid HIP-3 종목을 찾을 수 없음: ${targetCoin}`);
  }
  const u = dexUniverse[idxInMeta];
  // 공식 HIP-3 Asset ID 공식: 100000 + perpDexIndex * 10000 + indexInMeta
  const assetId = 100000 + dexIndex * 10000 + idxInMeta;
  return {
    symbol: entry?.symbol || targetCoin,
    hlCoin: u.name,
    dex,
    isHip3: true,
    isCrypto: entry ? entry.isCrypto : false,
    assetId,
    szDecimals: Number(u.szDecimals ?? 2),
    maxLeverage: Number(u.maxLeverage ?? entry?.fallbackMaxLev ?? 10),
    onlyIsolated: Boolean(u.onlyIsolated || u.marginMode === 'noCross')
  };
}

// ============================================================================
// 3. 정밀 가격/수량 포맷터 (Hyperliquid 5유효숫자 & 6-szDecimals 규칙 엄수)
// ============================================================================
function stripTrailingZeros(str) {
  const s = String(str);
  if (!s.includes('.')) return s;
  return s.replace(/\.?0+$/, '');
}

/**
 * Hyperliquid Perp 가격 규칙:
 *  - 정수 가격은 유효숫자 개수와 무관하게 항상 허용
 *  - 소수 포함 시: 최대 5유효숫자 AND 최대 (6 - szDecimals) 소수점 자릿수
 *  - 서명용 문자열에서 불필요한 trailing zero 제거
 */
function formatHlPrice(price, szDecimals = 2, rounding = 'round') {
  const p = Number(price);
  if (!Number.isFinite(p) || p <= 0) {
    throw new Error(`유효하지 않은 Hyperliquid 주문 가격: ${price}`);
  }
  const maxDecimals = Math.max(0, 6 - Number(szDecimals || 0));

  // 정수부 자릿수가 5자리 이상이면 정수로 반올림 (예: BTC 47684.5 -> 47685, XYZ100 26344.5 -> 26345)
  if (p >= 10000) {
    const intVal = rounding === 'ceil' ? Math.ceil(p) : rounding === 'floor' ? Math.floor(p) : Math.round(p);
    return String(intVal);
  }

  // 유효숫자 5자리 허용 소수점 자릿수 계산
  const intDigits = p >= 1 ? Math.floor(Math.log10(p)) + 1 : 0;
  let sigDecimals;
  if (p >= 1) {
    sigDecimals = Math.max(0, 5 - intDigits);
  } else {
    const leadingZeros = Math.max(0, Math.floor(-Math.log10(p)));
    sigDecimals = leadingZeros + 5;
  }

  const effDecimals = Math.min(maxDecimals, sigDecimals);
  const factor = 10 ** effDecimals;
  let scaled;
  if (rounding === 'ceil') scaled = Math.ceil(p * factor - 1e-12) / factor;
  else if (rounding === 'floor') scaled = Math.floor(p * factor + 1e-12) / factor;
  else scaled = Math.round(p * factor) / factor;

  return stripTrailingZeros(scaled.toFixed(effDecimals));
}

/**
 * Hyperliquid 수량 규칙:
 *  - szDecimals 이하로 내림(floor) 처리 (올림 금지)
 *  - trailing zero 제거
 */
function formatHlSize(qty, szDecimals = 2) {
  const q = Number(qty);
  if (!Number.isFinite(q) || q <= 0) {
    throw new Error(`유효하지 않은 Hyperliquid 주문 수량: ${qty}`);
  }
  const dec = Math.max(0, Number(szDecimals || 0));
  const factor = 10 ** dec;
  const floored = Math.floor(q * factor + 1e-12) / factor;
  if (floored <= 0) {
    throw new Error(`주문 수량이 최소 단위(10^-${dec}) 미만입니다: ${qty}`);
  }
  return stripTrailingZeros(floored.toFixed(dec));
}

// ============================================================================
// 4. EIP-712 L1 Phantom-Agent 서명 엔진 (공식 Hyperliquid 프로토콜 규격)
// ============================================================================
const HL_L1_DOMAIN = {
  name: 'Exchange',
  version: '1',
  chainId: 1337,
  verifyingContract: '0x0000000000000000000000000000000000000000'
};

const HL_L1_TYPES = {
  Agent: [
    { name: 'source', type: 'string' },
    { name: 'connectionId', type: 'bytes32' }
  ]
};

function computeActionHash(action, vaultAddress, nonce, expiresAfter = null) {
  const packed = msgpackEncode(action);
  const nonceBuf = Buffer.alloc(8);
  nonceBuf.writeBigUInt64BE(BigInt(nonce), 0);

  const chunks = [Buffer.from(packed), nonceBuf];
  if (vaultAddress) {
    const cleanAddr = vaultAddress.toLowerCase().replace(/^0x/, '');
    if (cleanAddr.length !== 40) throw new Error(`잘못된 vaultAddress 형식: ${vaultAddress}`);
    chunks.push(Buffer.from([0x01]), Buffer.from(cleanAddr, 'hex'));
  } else {
    chunks.push(Buffer.from([0x00]));
  }

  if (expiresAfter !== null && expiresAfter !== undefined) {
    const expBuf = Buffer.alloc(8);
    expBuf.writeBigUInt64BE(BigInt(expiresAfter), 0);
    chunks.push(Buffer.from([0x00]), expBuf);
  }

  const combined = Buffer.concat(chunks);
  return ethers.keccak256(combined);
}

async function signL1Action(wallet, action, vaultAddress, nonce, isMainnet = true, expiresAfter = null) {
  const connectionId = computeActionHash(action, vaultAddress, nonce, expiresAfter);
  const phantomAgent = {
    source: isMainnet ? 'a' : 'b',
    connectionId
  };
  const sigHex = await wallet.signTypedData(HL_L1_DOMAIN, HL_L1_TYPES, phantomAgent);
  const sig = ethers.Signature.from(sigHex);
  return {
    r: sig.r,
    s: sig.s,
    v: sig.v
  };
}

async function hlExchangePost(action, opts = {}) {
  const cfg = getHlEnvConfig();
  const privateKey = opts.apiPrivateKey || cfg.apiPrivateKey;
  if (!privateKey) {
    throw new Error('HL_API_PRIVATE_KEY 환경변수가 설정되지 않았습니다.');
  }
  const wallet = new ethers.Wallet(privateKey);
  const vaultAddress = opts.vaultAddress !== undefined ? opts.vaultAddress : cfg.vaultAddress;
  const isMainnet = opts.isTestnet !== undefined ? !opts.isTestnet : !cfg.isTestnet;
  const nonce = opts.nonce || nextNonce();
  const signature = await signL1Action(wallet, action, vaultAddress, nonce, isMainnet);

  const body = {
    action,
    nonce,
    signature
  };
  if (vaultAddress) {
    body.vaultAddress = vaultAddress;
  }

  const base = isMainnet ? HL_MAINNET_API : HL_TESTNET_API;
  const res = await fetch(`${base}/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(opts.timeoutMs || 15000)
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Hyperliquid /exchange HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Hyperliquid /exchange invalid JSON: ${text.slice(0, 200)}`);
  }
  if (data?.status === 'err') {
    throw new Error(`Hyperliquid 주문 거부: ${typeof data.response === 'string' ? data.response : JSON.stringify(data.response)}`);
  }
  return data;
}

// ============================================================================
// 5. 실시간 시세 · 캔들 · 계좌/포지션 통합 조회 (캐시 + Single-Flight + 429 방어)
// ============================================================================
let midsCache = { fetchedAt: 0, map: new Map() };
let inFlightMids = null;

async function fetchHlMids(force = false) {
  const now = Date.now();
  if (!force && midsCache.map.size > 0 && now - midsCache.fetchedAt < 8000) {
    return midsCache.map;
  }
  if (inFlightMids) return inFlightMids;

  inFlightMids = (async () => {
    try {
      const mainMids = await hlInfoPost({ type: 'allMids' }).catch(() => null);
      const xyzMids = await hlInfoPost({ type: 'allMids', dex: 'xyz' }).catch(() => null);
      // 이전 정상 캐시 기반으로 병합하여 일시 429 시 xyz:* 가격이 0으로 초기화되는 현상 원천 방지
      const map = new Map(midsCache.map);
      let updated = 0;
      for (const [k, v] of Object.entries(mainMids || {})) {
        const p = Number(v);
        if (Number.isFinite(p) && p > 0) { map.set(k, p); updated += 1; }
      }
      for (const [k, v] of Object.entries(xyzMids || {})) {
        const p = Number(v);
        if (Number.isFinite(p) && p > 0) { map.set(k, p); updated += 1; }
      }
      if (updated > 0) {
        midsCache = { fetchedAt: Date.now(), map };
      }
      return midsCache.map.size > 0 ? midsCache.map : map;
    } catch (err) {
      if (midsCache.map.size > 0) return midsCache.map;
      throw err;
    } finally {
      inFlightMids = null;
    }
  })();

  return inFlightMids;
}

const candleCache = new Map(); // key: `${coin}:${interval}` -> { fetchedAt, bars }
const inFlightCandles = new Map();

async function fetchHlCandles(symbolOrCoin, interval = '15m', limit = 120, opts = {}) {
  const entry = resolveOptionBEntry(symbolOrCoin);
  const coin = entry ? entry.hlCoin : String(symbolOrCoin || '').trim();
  const intervalMsMap = {
    '1m': 60e3,
    '3m': 180e3,
    '5m': 300e3,
    '15m': 900e3,
    '30m': 1800e3,
    '1h': 3600e3,
    '4h': 14400e3,
    '1d': 86400e3
  };
  const freshTtlMap = {
    '15m': 50e3,
    '1h': 35 * 60e3,
    '4h': 60 * 60e3,
    '1d': 180 * 60e3
  };
  const staleMaxMap = {
    '15m': 5 * 60e3,
    '1h': 4 * 60 * 60e3,
    '4h': 8 * 60 * 60e3,
    '1d': 24 * 60 * 60e3
  };

  const cacheKey = `${coin}:${interval}`;
  const now = Date.now();
  const freshTtl = freshTtlMap[interval] || 30e3;
  const staleMax = staleMaxMap[interval] || 3 * 60e3;
  const cached = candleCache.get(cacheKey);
  if (!opts.force && cached && cached.bars.length >= Math.min(limit, 22) && (now - cached.fetchedAt) < freshTtl) {
    return cached.bars.slice(-limit);
  }
  if (!opts.force && inFlightCandles.has(cacheKey)) {
    const bars = await inFlightCandles.get(cacheKey);
    return bars.slice(-limit);
  }

  const job = (async () => {
    try {
      const stepMs = intervalMsMap[interval] || 900e3;
      const endTime = Date.now();
      const fetchLimit = Math.max(limit, interval === '15m' ? 60 : interval === '1h' ? 60 : 30);
      const startTime = endTime - stepMs * (fetchLimit + 4);

      const raw = await hlInfoPost({
        type: 'candleSnapshot',
        req: { coin, interval, startTime, endTime }
      });
      if (!Array.isArray(raw) || raw.length === 0) {
        if (cached && (Date.now() - cached.fetchedAt) < staleMax) {
          return cached.bars;
        }
        return [];
      }
      const parsed = raw.slice(-fetchLimit).map(c => ({
        openTime: Number(c.t),
        closeTime: Number(c.T),
        open: Number(c.o),
        high: Number(c.h),
        low: Number(c.l),
        close: Number(c.c),
        volume: Number(c.v)
      }));
      candleCache.set(cacheKey, { fetchedAt: Date.now(), bars: parsed });
      return parsed;
    } catch (err) {
      if (cached && (Date.now() - cached.fetchedAt) < staleMax) {
        return cached.bars;
      }
      throw err;
    } finally {
      inFlightCandles.delete(cacheKey);
    }
  })();

  inFlightCandles.set(cacheKey, job);
  const resBars = await job;
  return resBars.slice(-limit);
}

function normalizeClearinghousePositions(chState, dexName) {
  const list = Array.isArray(chState?.assetPositions) ? chState.assetPositions : [];
  const out = [];
  for (const wrap of list) {
    const p = wrap?.position || wrap;
    const szi = Number(p?.szi || 0);
    if (!Number.isFinite(szi) || Math.abs(szi) < 1e-12) continue;
    const hlCoin = String(p.coin || '').trim();
    const entry = resolveOptionBEntry(hlCoin);
    out.push({
      dex: dexName || 'main',
      symbol: entry?.symbol || hlCoin,
      hlCoin,
      direction: szi > 0 ? 'LONG' : 'SHORT',
      qty: Math.abs(szi),
      signedQty: szi,
      entryPriceUsd: Number(p.entryPx || 0),
      positionValueUsd: Number(p.positionValue || 0),
      unrealizedPnlUsd: Number(p.unrealizedPnl || 0),
      marginUsedUsd: Number(p.marginUsed || 0),
      liquidationPriceUsd: Number(p.liquidationPx || 0),
      leverage: Number(p.leverage?.value || 0),
      leverageType: p.leverage?.type || 'isolated'
    });
  }
  return out;
}

const abstractionCache = new Map(); // user -> { fetchedAt, mode }
const accountStateCache = new Map(); // user -> { fetchedAt, data }
const inFlightAccount = new Map();

function invalidateHlAccountCache(overrideAddress = null) {
  const cfg = getHlEnvConfig();
  const user = String(overrideAddress || cfg.accountAddress || '').trim();
  if (user) {
    accountStateCache.delete(user);
    fillsCache.delete(user);
  }
}

function getCachedHlSnapshot(overrideAddress = null) {
  const cfg = getHlEnvConfig();
  const user = String(overrideAddress || cfg.accountAddress || '').trim();
  return {
    mids: midsCache.map.size > 0 ? midsCache.map : null,
    account: user ? (accountStateCache.get(user)?.data || null) : null,
    fills: user ? (fillsCache.get(user)?.data || null) : null
  };
}

async function fetchHlAccountState(overrideAddress = null, opts = {}) {
  const cfg = getHlEnvConfig();
  const user = String(overrideAddress || cfg.accountAddress || '').trim();
  if (!user || !ethers.isAddress(user)) {
    throw new Error('유효한 HL_ACCOUNT_ADDRESS가 필요합니다.');
  }

  const now = Date.now();
  const cached = accountStateCache.get(user);
  if (!opts.force && cached && now - cached.fetchedAt < 20000) {
    return cached.data;
  }
  if (!opts.force && inFlightAccount.has(user)) {
    return inFlightAccount.get(user);
  }

  const job = (async () => {
    try {
      // userAbstraction은 성공 응답일 때만 10분 캐시 (429 실패 폴백을 절대 캐시하지 않음!)
      let absEntry = abstractionCache.get(user);
      if (!absEntry || now - absEntry.fetchedAt > 10 * 60e3) {
        try {
          const rawAbs = await hlInfoPost({ type: 'userAbstraction', user });
          const mode = typeof rawAbs === 'string' ? rawAbs : String(rawAbs?.mode || rawAbs?.abstraction || '');
          if (mode) {
            absEntry = { fetchedAt: Date.now(), mode };
            abstractionCache.set(user, absEntry);
          }
        } catch {
          // 일시 429 시 캐시 저장 금지 (다음 조회에서 즉시 재시도)
        }
      }
      const rawAbsMode = absEntry?.mode || 'unknown';

      // 429 버스트 방지를 위해 2개씩 순차 웨이브로 조회 (frontendOpenOrders로 triggerPx/orderType까지 확보)
      const [spotCh, mainCh] = await Promise.all([
        hlInfoPost({ type: 'spotClearinghouseState', user }).catch(() => null),
        hlInfoPost({ type: 'clearinghouseState', user }).catch(() => null)
      ]);
      const [xyzCh, mainOrdersRaw] = await Promise.all([
        hlInfoPost({ type: 'clearinghouseState', user, dex: 'xyz' }).catch(() => null),
        hlInfoPost({ type: 'frontendOpenOrders', user }).catch(() => null)
      ]);
      const xyzOrdersRaw = await hlInfoPost({ type: 'frontendOpenOrders', user, dex: 'xyz' }).catch(() => null);

      const spotOk = Boolean(spotCh && Array.isArray(spotCh.balances));
      const mainOk = Boolean(mainCh && mainCh.marginSummary);
      const xyzOk = Boolean(xyzCh && xyzCh.marginSummary);
      const prevData = cached?.data || null;

      // mainCh와 xyzCh 둘 다 실패하고 캐시도 없으면 에러 throw
      if (!mainOk && !xyzOk) {
        if (!opts.force && prevData) return prevData;
        throw new Error('Hyperliquid clearinghouseState(main/xyz) 모두 조회 실패 (일시 429)');
      }

      const spotBalances = spotOk ? spotCh.balances : [];
      const spotUsdcRow = spotBalances.find(b => String(b?.coin || '').toUpperCase() === 'USDC' || Number(b?.token) === 0);
      const spotUsdcTotal = spotOk ? Number(spotUsdcRow?.total || 0) : Number(prevData?.spotUsdcTotal || 0);
      const spotUsdcHold = spotOk ? Number(spotUsdcRow?.hold || 0) : Number(prevData?.marginUsedUsd || 0);
      const spotUsdcFree = spotOk ? Math.max(0, spotUsdcTotal - spotUsdcHold) : Number(prevData?.spotUsdcFree || 0);
      const availAfterMaintRow = spotOk && Array.isArray(spotCh?.tokenToAvailableAfterMaintenance)
        ? spotCh.tokenToAvailableAfterMaintenance.find(pair => Array.isArray(pair) && Number(pair[0]) === 0)
        : null;
      const spotUsdcAvail = spotOk
        ? (availAfterMaintRow ? Math.max(0, Number(availAfterMaintRow[1] || 0)) : spotUsdcFree)
        : Number(prevData?.withdrawableUsd || spotUsdcFree);

      const prevMainPos = Array.isArray(prevData?.positions) ? prevData.positions.filter(p => p.dex !== 'xyz') : [];
      const prevXyzPos = Array.isArray(prevData?.positions) ? prevData.positions.filter(p => p.dex === 'xyz') : [];
      const prevMainOrders = Array.isArray(prevData?.openOrders) ? prevData.openOrders.filter(o => o.dex !== 'xyz') : [];
      const prevXyzOrders = Array.isArray(prevData?.openOrders) ? prevData.openOrders.filter(o => o.dex === 'xyz') : [];

      const mainEq = mainOk ? Number(mainCh?.marginSummary?.accountValue || 0) : Number(prevData?.mainEquityUsd || 0);
      const mainWithdrawable = mainOk ? Number(mainCh?.withdrawable || 0) : 0;
      const mainMarginUsed = mainOk
        ? Number(mainCh?.marginSummary?.totalMarginUsed || 0)
        : prevMainPos.reduce((s, p) => s + Number(p.marginUsedUsd || 0), 0);

      const xyzEq = xyzOk ? Number(xyzCh?.marginSummary?.accountValue || 0) : Number(prevData?.xyzEquityUsd || 0);
      const xyzWithdrawable = xyzOk ? Number(xyzCh?.withdrawable || 0) : 0;
      const xyzMarginUsed = xyzOk
        ? Number(xyzCh?.marginSummary?.totalMarginUsed || 0)
        : prevXyzPos.reduce((s, p) => s + Number(p.marginUsedUsd || 0), 0);

      // userAbstraction 일시 조회 실패 시에도 Spot USDC 구조(hold == mainEq+xyzEq 또는 Perp=0)로 통합계좌 안전 추론
      const isUnified = /unified|portfolio/i.test(rawAbsMode) || (
        rawAbsMode === 'unknown' && spotUsdcTotal > 0 && (
          (mainEq === 0 && xyzEq === 0) ||
          (spotUsdcHold > 0 && Math.abs(spotUsdcHold - (mainEq + xyzEq)) < 0.05)
        )
      ) || Boolean(prevData?.isUnified && !spotOk);
      const abstractionMode = isUnified && rawAbsMode === 'unknown' ? 'unifiedAccount' : (rawAbsMode === 'unknown' ? 'default' : rawAbsMode);

      // 통합계좌인데 spotCh가 일시 429로 null이면 이전 정상 캐시 유지 (0불 오표시 방지)
      if (isUnified && !spotOk && !opts.force && prevData?.totalEquityUsd > 0) {
        return {
          ...prevData,
          dexFetchOk: { main: mainOk, xyz: xyzOk, spot: false },
          isComplete: false
        };
      }

      // [핵심 버그 수정] xyzCh 또는 mainCh가 429로 null일 때 절대 빈 배열로 덮어쓰지 않고 직전 캐시 포지션 보존!
      const mainPos = mainOk ? normalizeClearinghousePositions(mainCh, 'main') : prevMainPos;
      const xyzPos = xyzOk ? normalizeClearinghousePositions(xyzCh, 'xyz') : prevXyzPos;
      const positions = [...mainPos, ...xyzPos];

      const mainOrders = Array.isArray(mainOrdersRaw) ? mainOrdersRaw.map(o => ({ ...o, dex: 'main' })) : prevMainOrders;
      const xyzOrders = Array.isArray(xyzOrdersRaw) ? xyzOrdersRaw.map(o => ({ ...o, dex: 'xyz' })) : prevXyzOrders;
      const openOrders = [...mainOrders, ...xyzOrders];

      const totalUnrealizedPnlUsd = positions.reduce((acc, p) => acc + Number(p.unrealizedPnlUsd || 0), 0);
      const totalMarginUsedUsd = mainMarginUsed + xyzMarginUsed;

      let totalEquityUsd;
      let withdrawableUsd;
      if (isUnified) {
        // Hyperliquid 통합계좌(unifiedAccount)에서는 spotClearinghouseState의 USDC total 자체가
        // 가용현금(available) + 격리마진(hold, 실시간 미실현손익 포함)의 정확한 실제 총자산임.
        totalEquityUsd = spotOk ? spotUsdcTotal : (prevData?.totalEquityUsd || (mainEq + xyzEq));
        withdrawableUsd = spotOk ? spotUsdcAvail : (prevData?.withdrawableUsd ?? Math.max(mainWithdrawable, xyzWithdrawable));
      } else {
        totalEquityUsd = mainEq + xyzEq;
        withdrawableUsd = mainWithdrawable + xyzWithdrawable;
      }

      const result = {
        ok: true,
        user,
        abstractionMode,
        isUnified,
        dexFetchOk: { main: mainOk, xyz: xyzOk, spot: spotOk },
        isComplete: mainOk && xyzOk && (!isUnified || spotOk),
        totalEquityUsd: Number(totalEquityUsd.toFixed(2)),
        mainEquityUsd: Number(mainEq.toFixed(2)),
        xyzEquityUsd: Number(xyzEq.toFixed(2)),
        spotUsdcTotal: Number(spotUsdcTotal.toFixed(2)),
        spotUsdcFree: Number(spotUsdcFree.toFixed(2)),
        withdrawableUsd: Number(withdrawableUsd.toFixed(2)),
        marginUsedUsd: Number(totalMarginUsedUsd.toFixed(2)),
        unrealizedPnlUsd: Number(totalUnrealizedPnlUsd.toFixed(2)),
        positions,
        openOrders
      };
      accountStateCache.set(user, { fetchedAt: Date.now(), data: result });
      return result;
    } catch (err) {
      // 일시적 429 등 발생 시 직전 정상 캐시가 있으면 대시보드 끊김 없이 반환
      if (!opts.force && cached?.data) {
        return cached.data;
      }
      throw err;
    } finally {
      inFlightAccount.delete(user);
    }
  })();

  inFlightAccount.set(user, job);
  return job;
}

const fillsCache = new Map(); // user -> { fetchedAt, data }
const inFlightFills = new Map();

/**
 * 실제 거래소 체결 내역(userFills) 조회 및 실현 손익·승률 집계 (30초 캐시)
 */
async function fetchHlUserFills(overrideAddress = null, limit = 120, opts = {}) {
  const cfg = getHlEnvConfig();
  const user = String(overrideAddress || cfg.accountAddress || '').trim();
  if (!user || !ethers.isAddress(user)) {
    throw new Error('유효한 HL_ACCOUNT_ADDRESS가 필요합니다.');
  }
  const now = Date.now();
  const cached = fillsCache.get(user);
  if (!opts.force && cached && now - cached.fetchedAt < 60000) {
    return cached.data;
  }
  if (!opts.force && inFlightFills.has(user)) {
    return inFlightFills.get(user);
  }
  const job = (async () => {
    try {
      const raw = await hlInfoPost({ type: 'userFills', user }).catch(() => null);
      if (!Array.isArray(raw)) {
        if (cached?.data) return cached.data;
      }
      const list = Array.isArray(raw) ? raw : [];
      const sliced = list.slice(0, limit).map(f => {
        const coin = String(f.coin || '');
        const entry = resolveOptionBEntry(coin);
        const closedPnl = Number(f.closedPnl || 0);
        const fee = Number(f.fee || 0);
        const px = Number(f.px || 0);
        const sz = Number(f.sz || 0);
        return {
          tid: f.tid,
          oid: f.oid,
          time: Number(f.time || 0),
          timestamp: f.time ? new Date(Number(f.time)).toISOString() : null,
          coin,
          symbol: entry?.symbol || coin,
          side: f.side === 'B' ? 'BUY' : 'SELL',
          dir: String(f.dir || ''),
          px,
          sz,
          notionalUsd: Number((px * sz).toFixed(2)),
          closedPnlUsd: Number(closedPnl.toFixed(4)),
          feeUsd: Number(fee.toFixed(4)),
          netPnlUsd: Number((closedPnl - fee).toFixed(4)),
          isClose: Math.abs(closedPnl) > 1e-8 || /close/i.test(String(f.dir || ''))
        };
      });

      const closeByOid = new Map();
      let totalFeesUsd = 0;
      for (const f of sliced) {
        totalFeesUsd += f.feeUsd;
        if (!f.isClose) continue;
        const key = String(f.oid || f.tid);
        const cur = closeByOid.get(key) || {
          oid: key,
          time: f.time,
          timestamp: f.timestamp,
          coin: f.coin,
          symbol: f.symbol,
          dir: f.dir,
          px: f.px,
          sz: 0,
          notionalUsd: 0,
          closedPnlUsd: 0,
          feeUsd: 0
        };
        cur.sz += f.sz;
        cur.notionalUsd += f.notionalUsd;
        cur.closedPnlUsd += f.closedPnlUsd;
        cur.feeUsd += f.feeUsd;
        cur.time = Math.max(cur.time, f.time);
        closeByOid.set(key, cur);
      }

      const closedTrades = Array.from(closeByOid.values())
        .map(t => ({
          ...t,
          sz: Number(t.sz.toFixed(6)),
          notionalUsd: Number(t.notionalUsd.toFixed(2)),
          closedPnlUsd: Number(t.closedPnlUsd.toFixed(2)),
          feeUsd: Number(t.feeUsd.toFixed(3)),
          netPnlUsd: Number((t.closedPnlUsd - t.feeUsd).toFixed(2))
        }))
        .sort((a, b) => b.time - a.time);

      const wins = closedTrades.filter(t => t.netPnlUsd > 0).length;
      const losses = closedTrades.filter(t => t.netPnlUsd < 0).length;
      const netRealizedPnlUsd = closedTrades.reduce((acc, t) => acc + t.netPnlUsd, 0);

      const out = {
        ok: true,
        fills: sliced,
        closedTrades,
        summary: {
          totalFills: sliced.length,
          closedCount: closedTrades.length,
          wins,
          losses,
          winRatePct: closedTrades.length ? Number(((wins / closedTrades.length) * 100).toFixed(1)) : 0,
          netRealizedPnlUsd: Number(netRealizedPnlUsd.toFixed(2)),
          totalFeesUsd: Number(totalFeesUsd.toFixed(2))
        }
      };
      fillsCache.set(user, { fetchedAt: Date.now(), data: out });
      return out;
    } finally {
      inFlightFills.delete(user);
    }
  })();
  inFlightFills.set(user, job);
  return job;
}

// ============================================================================
// 6. 레버리지 설정 · IOC 진입(+네이티브 TP/SL 트리거) · 청산 · 마이크로 왕복 테스트
// ============================================================================
function clampEffectiveLeverage(requestedLev, assetMeta, strategyType = 'STOPHUNT', stopDistPct = 0) {
  const strat = String(strategyType || 'STOPHUNT').toUpperCase();
  const venueCap = Math.max(1, Number(assetMeta?.maxLeverage || 10));
  const stopPct = Number(stopDistPct || 0);
  const liqGuardCap = stopPct > 0
    ? Math.max(5, Math.floor(HL_LIQ_GUARD_RISK_PCT / stopPct))
    : venueCap;

  // 최대 레버리지가 낮은 종목(<=10x: HYPE, xyz:NVDA, xyz:SOXL, ZEC)은 SH/PB 모두 거래소 최대 배율(10x) 그대로 사용
  if (venueCap <= 10) {
    return venueCap;
  }

  // 스탑헌팅(STOPHUNT): 종목별 거래소 최대 레버리지 풀가동 + 청산방지 가드(65 ÷ 손절폭%) 적용!
  if (strat === 'STOPHUNT') {
    return Math.max(5, Math.min(venueCap, liqGuardCap));
  }

  // 정배 추세눌림 A+(TREND_PB): 리스크고정 자동 레버리지(5~20x) + 청산방지 가드 유지
  const req = Math.round(Number(requestedLev || 15));
  return Math.max(5, Math.min(req, 20, venueCap, liqGuardCap));
}

async function setHlLeverage(symbolOrCoin, targetLeverage, opts = {}) {
  const meta = await resolveHlAssetMeta(symbolOrCoin);
  const effLev = clampEffectiveLeverage(targetLeverage, meta, opts.strategyType, opts.stopDistPct);
  // 4분할 안전 운용 + xyz:SOXL/EWY(onlyIsolated) 호환성을 위해 기본 Isolated(isCross: false) 권장
  const isCross = meta.onlyIsolated ? false : Boolean(opts.isCross === true);

  const action = {
    type: 'updateLeverage',
    asset: meta.assetId,
    isCross,
    leverage: effLev
  };
  const resp = await hlExchangePost(action, opts);
  return {
    ok: true,
    hlCoin: meta.hlCoin,
    assetId: meta.assetId,
    leverage: effLev,
    isCross,
    raw: resp
  };
}

function extractOrderStatuses(resp) {
  return resp?.response?.data?.statuses || [];
}

/**
 * 실전 진입:
 *  1) 레버리지 설정 (종목별 maxLeverage & SH 18x 캡 자동 적용)
 *  2) IOC 시장가성 지정가 진입 (슬리피지 버퍼 적용)
 *  3) 체결 완료 시 거래소 네이티브 reduce-only 트리거 SL & TP 주문 등록 (서버 재시작 시에도 보호!)
 */
async function executeHlEntry(cand, marginUsd, opts = {}) {
  const cfg = getHlEnvConfig();
  const meta = await resolveHlAssetMeta(cand.symbol || cand.hlCoin);
  const dir = String(cand.direction || 'LONG').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
  const isBuy = dir === 'LONG';
  const strat = String(cand.strategyType || 'STOPHUNT').toUpperCase();

  // 1) 실시간 마크가 조회 후 손절폭 기반 청산방지 가드 적용하여 레버리지 동기화
  const mids = await fetchHlMids();
  const midPrice = Number(mids.get(meta.hlCoin) || cand.priceUsd || 0);
  if (!Number.isFinite(midPrice) || midPrice <= 0) {
    throw new Error(`Hyperliquid 실시간 시세 조회 실패 (${meta.hlCoin})`);
  }
  const slRef = Number(cand.stopPriceUsd || 0);
  const liveStopDistPct = (slRef > 0 && midPrice > 0) ? (Math.abs(midPrice - slRef) / midPrice) * 100 : 0;

  const levRes = await setHlLeverage(meta.hlCoin, cand.leverage || (strat === 'STOPHUNT' ? meta.maxLeverage : 15), {
    ...opts,
    strategyType: strat,
    stopDistPct: liveStopDistPct,
    isCross: false
  });
  const effLev = levRes.leverage;

  // 2) 주문 수량·슬리피지 가격 산출

  const notionalUsd = Number(marginUsd) * effLev;
  if (notionalUsd < HL_MIN_NOTIONAL_USD) {
    throw new Error(`명목가치($${notionalUsd.toFixed(2)})가 Hyperliquid 최소 주문금액($${HL_MIN_NOTIONAL_USD}) 미만입니다.`);
  }

  const slippage = (opts.maxSlippageBps || cfg.maxSlippageBps) / 10000;
  const rawLimitPx = isBuy ? midPrice * (1 + slippage) : midPrice * (1 - slippage);
  const limitPxStr = formatHlPrice(rawLimitPx, meta.szDecimals, isBuy ? 'ceil' : 'floor');
  const rawQty = notionalUsd / midPrice;
  const qtyStr = formatHlSize(rawQty, meta.szDecimals);

  const entryAction = {
    type: 'order',
    orders: [
      {
        a: meta.assetId,
        b: isBuy,
        p: limitPxStr,
        s: qtyStr,
        r: false,
        t: { limit: { tif: 'Ioc' } }
      }
    ],
    grouping: 'na'
  };

  const entryResp = await hlExchangePost(entryAction, opts);
  const statuses = extractOrderStatuses(entryResp);
  const firstStatus = statuses[0];
  if (!firstStatus || firstStatus.error) {
    throw new Error(`Hyperliquid 진입 주문 실패(${meta.hlCoin}): ${firstStatus?.error || JSON.stringify(entryResp)}`);
  }
  const filled = firstStatus.filled;
  if (!filled || !Number(filled.totalSz)) {
    throw new Error(`Hyperliquid IOC 미체결(${meta.hlCoin}): ${JSON.stringify(firstStatus)}`);
  }

  const execPrice = Number(filled.avgPx || midPrice);
  const execQty = Number(filled.totalSz);
  const actualNotional = Number((execPrice * execQty).toFixed(2));
  const actualMargin = Number((actualNotional / effLev).toFixed(2));

  // 3) 거래소 네이티브 reduce-only 트리거 SL & TP 등록 (선택적 보호 안전망)
  const triggerOrders = [];
  const closeIsBuy = !isBuy;
  const slPxNum = Number(cand.stopPriceUsd || 0);
  const tpPxNum = Number(cand.tpCapPriceUsd || cand.tp2PriceUsd || 0);
  const filledQtyStr = formatHlSize(execQty, meta.szDecimals);

  if (opts.attachNativeTriggers !== false) {
    if (slPxNum > 0) {
      const validSl = isBuy ? slPxNum < execPrice : slPxNum > execPrice;
      if (validSl) {
        const slTriggerStr = formatHlPrice(slPxNum, meta.szDecimals, 'round');
        const slExecPx = closeIsBuy ? slPxNum * 1.03 : slPxNum * 0.97;
        triggerOrders.push({
          a: meta.assetId,
          b: closeIsBuy,
          p: formatHlPrice(slExecPx, meta.szDecimals, closeIsBuy ? 'ceil' : 'floor'),
          s: filledQtyStr,
          r: true,
          t: { trigger: { isMarket: true, triggerPx: slTriggerStr, tpsl: 'sl' } }
        });
      }
    }
    if (tpPxNum > 0) {
      const validTp = isBuy ? tpPxNum > execPrice : tpPxNum < execPrice;
      if (validTp) {
        const tpTriggerStr = formatHlPrice(tpPxNum, meta.szDecimals, 'round');
        const tpExecPx = closeIsBuy ? tpPxNum * 1.02 : tpPxNum * 0.98;
        triggerOrders.push({
          a: meta.assetId,
          b: closeIsBuy,
          p: formatHlPrice(tpExecPx, meta.szDecimals, closeIsBuy ? 'ceil' : 'floor'),
          s: filledQtyStr,
          r: true,
          t: { trigger: { isMarket: true, triggerPx: tpTriggerStr, tpsl: 'tp' } }
        });
      }
    }
  }

  let triggerResp = null;
  if (triggerOrders.length > 0) {
    try {
      triggerResp = await hlExchangePost(
        { type: 'order', orders: triggerOrders, grouping: 'positionTpsl' },
        opts
      );
    } catch (trigErr) {
      console.error(`[HyperliquidLive] 네이티브 TP/SL 등록 경고 (${meta.hlCoin}):`, trigErr.message);
    }
  }

  invalidateHlAccountCache(opts.accountAddress);

  return {
    ok: true,
    venue: 'hyperliquid',
    symbol: meta.symbol,
    hlCoin: meta.hlCoin,
    dex: meta.dex || 'main',
    assetId: meta.assetId,
    direction: dir,
    leverage: effLev,
    rfqId: String(filled.oid || `hl_${Date.now()}`),
    entryPriceUsd: execPrice,
    qty: execQty,
    notionalUsd: actualNotional,
    marginUsd: actualMargin,
    triggerResp
  };
}

async function cancelHlOpenOrdersForAsset(symbolOrCoin, opts = {}) {
  const meta = await resolveHlAssetMeta(symbolOrCoin);
  const acc = await fetchHlAccountState(opts.accountAddress);
  const matching = (acc.openOrders || []).filter(o => o.coin === meta.hlCoin);
  if (!matching.length) return { ok: true, cancelledCount: 0 };

  const cancels = matching.map(o => ({ a: meta.assetId, o: Number(o.oid) }));
  const resp = await hlExchangePost({ type: 'cancel', cancels }, opts);
  return { ok: true, cancelledCount: cancels.length, raw: resp };
}

/**
 * TP1 도달 시 거래소 네이티브 SL을 수익 보존선(+1.05R / +1.25R)으로 안전 이동:
 *  1) 새 reduce-only SL 트리거 주문을 먼저 등록 (무보호 공백 0초 보장)
 *  2) 새 주문 수락 확인 후에만 기존 구 SL 트리거 주문 취소
 */
async function moveHlNativeStopLoss(symbolOrCoin, direction, qty, newSlPx, opts = {}) {
  const meta = await resolveHlAssetMeta(symbolOrCoin);
  const isShort = String(direction || '').toUpperCase() === 'SHORT';
  const closeIsBuy = isShort;
  const slNum = Number(newSlPx || 0);
  const qNum = Number(qty || 0);
  if (!Number.isFinite(slNum) || slNum <= 0 || !Number.isFinite(qNum) || qNum <= 0) {
    return { ok: false, error: '유효하지 않은 SL 가격/수량' };
  }

  const acc = await fetchHlAccountState(opts.accountAddress).catch(() => null);
  const existingSlOrders = (acc?.openOrders || []).filter(o => {
    if (o.coin !== meta.hlCoin) return false;
    const oType = String(o.orderType || '');
    if (/stop/i.test(oType)) return true;
    // fallback: reduceOnly 이면서 trigger이고 Take Profit이 아닌 경우
    if (o.reduceOnly && o.isTrigger && !/take\s*profit/i.test(oType)) return true;
    return false;
  });

  // 기존 거래소 SL이 이미 새 SL보다 더 유리한(수익 잠금) 위치에 있다면 절대 후퇴시키지 않음
  for (const oldSl of existingSlOrders) {
    const oldTrig = Number(oldSl.triggerPx || 0);
    if (oldTrig > 0) {
      const alreadyBetter = isShort ? (oldTrig <= slNum) : (oldTrig >= slNum);
      if (alreadyBetter) {
        return { ok: true, skipped: true, newSlPx: oldTrig, replacedCount: 0 };
      }
    }
  }

  const slTriggerStr = formatHlPrice(slNum, meta.szDecimals, 'round');
  const slExecPx = closeIsBuy ? slNum * 1.03 : slNum * 0.97;
  const qtyStr = formatHlSize(qNum, meta.szDecimals);

  const placeResp = await hlExchangePost({
    type: 'order',
    orders: [
      {
        a: meta.assetId,
        b: closeIsBuy,
        p: formatHlPrice(slExecPx, meta.szDecimals, closeIsBuy ? 'ceil' : 'floor'),
        s: qtyStr,
        r: true,
        t: { trigger: { isMarket: true, triggerPx: slTriggerStr, tpsl: 'sl' } }
      }
    ],
    grouping: 'na'
  }, opts);

  const firstStatus = extractOrderStatuses(placeResp)[0];
  if (!firstStatus || firstStatus.error) {
    return { ok: false, error: firstStatus?.error || '새 네이티브 SL 등록 실패' };
  }

  if (existingSlOrders.length > 0) {
    const cancels = existingSlOrders.map(o => ({ a: meta.assetId, o: Number(o.oid) }));
    await hlExchangePost({ type: 'cancel', cancels }, opts).catch(() => null);
  }
  invalidateHlAccountCache(opts.accountAddress);
  return { ok: true, newSlPx: Number(slTriggerStr), replacedCount: existingSlOrders.length };
}

/**
 * 실전 청산:
 *  1) 해당 종목의 미체결 TP/SL 트리거 주문 전량 취소
 *  2) 거래소 실포지션 수량 조회 후 reduce-only IOC 반대 시장가 청산
 */
async function executeHlClose(pos, opts = {}) {
  const cfg = getHlEnvConfig();
  const meta = await resolveHlAssetMeta(pos.hlCoin || pos.symbol || pos.contract);

  // 1) 기존 트리거/지정가 정리
  await cancelHlOpenOrdersForAsset(meta.hlCoin, opts).catch(() => null);

  // 2) 실제 열린 포지션 확인 (강제 최신 조회)
  const acc = await fetchHlAccountState(opts.accountAddress, { force: true });
  const livePos = acc.positions.find(p => p.hlCoin === meta.hlCoin);
  if (!livePos || livePos.qty <= 0) {
    return {
      ok: true,
      venue: 'hyperliquid',
      alreadyClosed: true,
      hlCoin: meta.hlCoin,
      rfqId: null,
      exitPriceUsd: Number(pos.currentPriceUsd || pos.entryPriceUsd || 0),
      qty: 0
    };
  }

  const closeIsBuy = livePos.direction === 'SHORT';
  const mids = await fetchHlMids();
  const midPrice = Number(mids.get(meta.hlCoin) || pos.currentPriceUsd || livePos.entryPriceUsd);
  const slippage = (opts.maxSlippageBps || cfg.maxSlippageBps * 1.5) / 10000;
  const rawLimitPx = closeIsBuy ? midPrice * (1 + slippage) : midPrice * (1 - slippage);
  const limitPxStr = formatHlPrice(rawLimitPx, meta.szDecimals, closeIsBuy ? 'ceil' : 'floor');
  const qtyStr = formatHlSize(livePos.qty, meta.szDecimals);

  const closeAction = {
    type: 'order',
    orders: [
      {
        a: meta.assetId,
        b: closeIsBuy,
        p: limitPxStr,
        s: qtyStr,
        r: true,
        t: { limit: { tif: 'Ioc' } }
      }
    ],
    grouping: 'na'
  };

  const resp = await hlExchangePost(closeAction, opts);
  const firstStatus = extractOrderStatuses(resp)[0];
  if (!firstStatus || firstStatus.error) {
    throw new Error(`Hyperliquid 청산 주문 실패(${meta.hlCoin}): ${firstStatus?.error || JSON.stringify(resp)}`);
  }
  invalidateHlAccountCache(opts.accountAddress);
  const filled = firstStatus.filled || {};
  return {
    ok: true,
    venue: 'hyperliquid',
    alreadyClosed: false,
    hlCoin: meta.hlCoin,
    rfqId: String(filled.oid || `hl_close_${Date.now()}`),
    exitPriceUsd: Number(filled.avgPx || midPrice),
    qty: Number(filled.totalSz || livePos.qty)
  };
}

/**
 * 비상 전량 청산 (Panic Close All): 모든 열린 주문 취소 + 모든 실포지션 즉시 reduce-only 청산
 */
async function executeHlCloseAll(opts = {}) {
  const acc = await fetchHlAccountState(opts.accountAddress);
  const results = [];
  // 1) 미체결 주문 전량 취소 (포지션 없는 종목의 잔여 트리거 포함)
  const orderCoins = Array.from(new Set((acc.openOrders || []).map(o => o.coin).filter(Boolean)));
  for (const coin of orderCoins) {
    await cancelHlOpenOrdersForAsset(coin, opts).catch(() => null);
  }
  // 2) 열린 실포지션 전량 청산
  for (const pos of acc.positions || []) {
    try {
      const r = await executeHlClose({ hlCoin: pos.hlCoin, symbol: pos.symbol, currentPriceUsd: pos.entryPriceUsd }, opts);
      results.push({ ok: true, hlCoin: pos.hlCoin, ...r });
    } catch (err) {
      results.push({ ok: false, hlCoin: pos.hlCoin, error: err.message });
    }
  }
  const after = await fetchHlAccountState(opts.accountAddress).catch(() => null);
  return {
    ok: results.every(r => r.ok),
    closedCount: results.filter(r => r.ok && !r.alreadyClosed).length,
    cancelledAssetCount: orderCoins.length,
    results,
    equityAfterUsd: after?.totalEquityUsd ?? null
  };
}

/**
 * $12 초소액 실전 왕복 API 검증 테스트 (BTC 기본)
 */
async function executeHlRoundtripTest(symbol = 'BTC', notionalUsd = 12) {
  const meta = await resolveHlAssetMeta(symbol);
  const accBefore = await fetchHlAccountState();
  const existing = accBefore.positions.find(p => p.hlCoin === meta.hlCoin);
  if (existing) {
    throw new Error(`이미 ${meta.hlCoin} 열린 포지션(qty=${existing.qty})이 있어 왕복 테스트를 중단했습니다.`);
  }

  const testLev = Math.min(5, meta.maxLeverage);
  const marginUsd = Math.max(notionalUsd, HL_MIN_NOTIONAL_USD) / testLev;

  const opened = await executeHlEntry(
    { symbol: meta.symbol, hlCoin: meta.hlCoin, direction: 'LONG', leverage: testLev, strategyType: 'TREND_PB' },
    marginUsd,
    { attachNativeTriggers: false }
  );

  await new Promise(r => setTimeout(r, 1200));

  const closed = await executeHlClose({ symbol: meta.symbol, hlCoin: meta.hlCoin, currentPriceUsd: opened.entryPriceUsd });
  const accAfter = await fetchHlAccountState(null, { force: true });

  return {
    ok: true,
    hlCoin: meta.hlCoin,
    openOid: opened.rfqId,
    closeOid: closed.rfqId,
    qty: opened.qty,
    entryPriceUsd: opened.entryPriceUsd,
    exitPriceUsd: closed.exitPriceUsd,
    equityAfterUsd: accAfter.totalEquityUsd
  };
}

module.exports = {
  HL_OPTION_B_MAP,
  HL_SH_MAX_LEVERAGE,
  HL_MIN_NOTIONAL_USD,
  getHlEnvConfig,
  isHyperliquidConfigured,
  getPublicHlStatus,
  resolveOptionBEntry,
  getHlGoldenSessionInfo,
  isHlSymbolAllowedNow,
  hlInfoPost,
  refreshHlMetaCache,
  resolveHlAssetMeta,
  formatHlPrice,
  formatHlSize,
  computeActionHash,
  signL1Action,
  hlExchangePost,
  fetchHlMids,
  fetchHlCandles,
  invalidateHlAccountCache,
  getCachedHlSnapshot,
  fetchHlAccountState,
  fetchHlUserFills,
  clampEffectiveLeverage,
  setHlLeverage,
  executeHlEntry,
  cancelHlOpenOrdersForAsset,
  moveHlNativeStopLoss,
  executeHlClose,
  executeHlCloseAll,
  executeHlRoundtripTest
};
