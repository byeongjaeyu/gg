import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import ffmpegStaticPath from 'ffmpeg-static';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({ projectId: firebaseConfig.projectId });

const db = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);
const adminAuth = getAuth(adminApp);

const DAILY_GLOBAL_LIMIT = Math.max(1, Number(process.env.DAILY_GLOBAL_ANALYSIS_LIMIT) || 25);
const DAILY_USER_LIMIT = Math.max(1, Number(process.env.DAILY_USER_ANALYSIS_LIMIT) || 3);

function getKstDateKey() {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

function getClientKey(req) {
  const fwd = typeof req.headers['x-forwarded-for'] === 'string'
    ? req.headers['x-forwarded-for'].split(',')[0].trim()
    : '';
  const raw = fwd || req.socket?.remoteAddress || 'unknown';
  return crypto.createHash('sha256').update(`cookcut:${raw}`).digest('hex').slice(0, 16);
}

async function getDailyQuotaSnapshot() {
  const date = getKstDateKey();
  try {
    const snap = await db.collection('systemUsage').doc(`daily_${date}`).get();
    const used = Number(snap.data()?.globalCount || 0);
    return {
      date,
      used,
      limit: DAILY_GLOBAL_LIMIT,
      remaining: Math.max(0, DAILY_GLOBAL_LIMIT - used),
      perUserLimit: DAILY_USER_LIMIT,
    };
  } catch {
    return {
      date,
      used: 0,
      limit: DAILY_GLOBAL_LIMIT,
      remaining: DAILY_GLOBAL_LIMIT,
      perUserLimit: DAILY_USER_LIMIT,
    };
  }
}

async function reserveDailyQuota(clientKey) {
  const date = getKstDateKey();
  const ref = db.collection('systemUsage').doc(`daily_${date}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() : { date, globalCount: 0, clients: {} };
    const globalCount = Number(data.globalCount || 0);
    const clients = typeof data.clients === 'object' && data.clients !== null ? { ...data.clients } : {};
    const clientCount = Number(clients[clientKey] || 0);

    if (globalCount >= DAILY_GLOBAL_LIMIT) {
      return { ok: false, reason: 'DAILY_GLOBAL_LIMIT', globalCount, clientCount };
    }
    if (clientCount >= DAILY_USER_LIMIT) {
      return { ok: false, reason: 'DAILY_USER_LIMIT', globalCount, clientCount };
    }

    const nextGlobal = globalCount + 1;
    const nextClient = clientCount + 1;
    clients[clientKey] = nextClient;
    tx.set(ref, {
      date,
      globalCount: nextGlobal,
      clients,
      updatedAt: new Date().toISOString(),
    });
    return { ok: true, date, globalCount: nextGlobal, clientCount: nextClient };
  });
}

async function refundDailyQuota(date, clientKey) {
  const ref = db.collection('systemUsage').doc(`daily_${date}`);
  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return;
      const data = snap.data() || {};
      const globalCount = Math.max(0, Number(data.globalCount || 0) - 1);
      const clients = typeof data.clients === 'object' && data.clients !== null ? { ...data.clients } : {};
      if (clients[clientKey]) {
        clients[clientKey] = Math.max(0, Number(clients[clientKey]) - 1);
      }
      tx.set(ref, {
        ...data,
        globalCount,
        clients,
        updatedAt: new Date().toISOString(),
      });
    });
  } catch (err) {
    console.error('Quota refund failed:', err?.message || err);
  }
}

// ============================================================================
// TOSS PAYMENTS v2 & USER CREDIT WALLET (Server-Authoritative via Admin SDK)
// ============================================================================
// Public official Toss Payments documentation test widget keys are used as
// fallback until live/merchant keys are mounted via Secret Manager / env vars.
const TOSS_DOCS_TEST_CLIENT_KEY = 'test_gck_docs_Ovk5rk1EwkEbP0W43n07xlzm';
const TOSS_DOCS_TEST_SECRET_KEY = 'test_gsk_docs_OaPz8L5KdmQXkzRz3y47BMw6';

const TOSS_CLIENT_KEY = (process.env.TOSS_CLIENT_KEY || TOSS_DOCS_TEST_CLIENT_KEY).trim();
const TOSS_SECRET_KEY = (process.env.TOSS_SECRET_KEY || TOSS_DOCS_TEST_SECRET_KEY).trim();
const IS_TOSS_LIVE =
  TOSS_CLIENT_KEY.startsWith('live_') && TOSS_SECRET_KEY.startsWith('live_');
const IS_TOSS_KEY_MISMATCH =
  TOSS_CLIENT_KEY.startsWith('live_') !== TOSS_SECRET_KEY.startsWith('live_');

const CREDIT_PACKAGES = [
  {
    id: 'credits_10',
    name: '쿡컷 AI 분석 10회권',
    credits: 10,
    priceKrw: 1900,
    pricePerUse: 190,
    badge: '가볍게 시작',
    popular: false,
    description: '유효기간 없음 · 신규 유튜브 요리 10편 즉시 분석',
  },
  {
    id: 'credits_30',
    name: '쿡컷 AI 분석 30회권',
    credits: 30,
    priceKrw: 4900,
    pricePerUse: 163,
    badge: '가장 인기',
    popular: true,
    description: '유효기간 없음 · 한 편당 163원 (14% 절약)',
  },
  {
    id: 'credits_100',
    name: '쿡컷 AI 분석 100회권',
    credits: 100,
    priceKrw: 12900,
    pricePerUse: 129,
    badge: '최대 32% 절약',
    popular: false,
    description: '유효기간 없음 · 한 편당 129원 대용량 팩',
  },
];

function findCreditPackage(packageId) {
  return CREDIT_PACKAGES.find((p) => p.id === packageId) || null;
}

async function verifyFirebaseUser(req) {
  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  if (!authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      message: 'Google 로그인 후 이용할 수 있습니다.',
    };
  }
  try {
    const idToken = authHeader.slice('Bearer '.length).trim();
    const decoded = await adminAuth.verifyIdToken(idToken);
    return { ok: true, user: decoded };
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_AUTH_TOKEN',
      message: '로그인 세션이 만료되었습니다. 다시 Google 로그인 후 시도해 주세요.',
    };
  }
}

async function getUserWalletSnapshot(uid) {
  const date = getKstDateKey();
  const [walletSnap, quotaSnap, ordersSnap] = await Promise.all([
    db.collection('userWallets').doc(uid).get(),
    db.collection('systemUsage').doc(`daily_${date}`).get(),
    db
      .collection('paymentOrders')
      .where('uid', '==', uid)
      .limit(20)
      .get()
      .catch(() => ({ docs: [] })),
  ]);

  const w = walletSnap.exists ? walletSnap.data() || {} : {};
  const q = quotaSnap.exists ? quotaSnap.data() || {} : {};
  const clients = typeof q.clients === 'object' && q.clients !== null ? q.clients : {};
  const freeUsedToday = Number(clients[`uid_${uid}`] || 0);
  const globalUsed = Number(q.globalCount || 0);

  const orders = ordersSnap.docs
    .map((d) => d.data())
    .filter((o) => o && o.status === 'DONE')
    .sort((a, b) => String(b.approvedAt || b.createdAt || '').localeCompare(String(a.approvedAt || a.createdAt || '')))
    .slice(0, 10)
    .map((o) => ({
      orderId: o.orderId,
      orderName: o.orderName,
      credits: Number(o.credits || 0),
      amount: Number(o.amount || 0),
      method: o.method || '결제',
      approvedAt: o.approvedAt || o.createdAt || '',
      receiptUrl: o.receiptUrl || '',
      isLive: Boolean(o.isLive),
    }));

  return {
    credits: Number(w.credits || 0),
    totalPurchased: Number(w.totalPurchased || 0),
    totalUsed: Number(w.totalUsed || 0),
    freeUsedToday,
    freeLimitToday: DAILY_USER_LIMIT,
    freeRemainingToday: Math.max(0, DAILY_USER_LIMIT - freeUsedToday),
    globalFreeRemaining: Math.max(0, DAILY_GLOBAL_LIMIT - globalUsed),
    orders,
  };
}

async function deductUserCredit(uid) {
  const ref = db.collection('userWallets').doc(uid);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() || {} : {};
    const currentCredits = Number(data.credits || 0);
    if (currentCredits < 1) {
      return { ok: false, remainingCredits: 0 };
    }
    const nextCredits = currentCredits - 1;
    tx.set(
      ref,
      {
        uid,
        credits: nextCredits,
        totalPurchased: Number(data.totalPurchased || 0),
        totalUsed: Number(data.totalUsed || 0) + 1,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return { ok: true, remainingCredits: nextCredits };
  });
}

async function refundUserCredit(uid) {
  const ref = db.collection('userWallets').doc(uid);
  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.exists ? snap.data() || {} : {};
      tx.set(
        ref,
        {
          uid,
          credits: Number(data.credits || 0) + 1,
          totalPurchased: Number(data.totalPurchased || 0),
          totalUsed: Math.max(0, Number(data.totalUsed || 0) - 1),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    });
  } catch (err) {
    console.error('Credit refund failed:', err?.message || err);
  }
}

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const ALLOWED_MODELS = {
  'gemini-3.5-flash-lite': { inputPerMillion: 0.3, outputPerMillion: 2.5 },
};

const CURATED_RECIPES = [
  {
    videoId: 'qWbHSOplcvY',
    youtubeUrl: 'https://www.youtube.com/watch?v=qWbHSOplcvY',
    title: '돼지고기 묵은지 김치찌개',
    channelName: '백종원의 요리비책',
    thumbnailUrl: 'https://i.ytimg.com/vi/qWbHSOplcvY/hqdefault.jpg',
    summary: '고기를 먼저 충분히 끓여 진한 기름 육수를 낸 뒤 신김치를 넣어 푹 끓이는 실패 없는 김치찌개.',
    baseServings: 2,
    prepMinutes: 25,
    difficulty: '쉬움',
    category: '한식',
    ingredients: [
      { name: '돼지고기 목살 또는 앞다리살', amount: 250, unit: 'g', note: '한입 크기로 썰기', essential: true, coupangQuery: '돼지고기 앞다리살 찌개용' },
      { name: '잘 익은 신김치', amount: 300, unit: 'g', note: '먹기 좋게 자르기', essential: true, coupangQuery: '묵은지 배추김치' },
      { name: '쌀뜨물 또는 물', amount: 600, unit: 'ml', note: '종이컵 약 3컵', essential: true, coupangQuery: '' },
      { name: '대파', amount: 0.5, unit: '대', note: '어슷 썰기', essential: true, coupangQuery: '대파' },
      { name: '두부', amount: 0.5, unit: '모', note: '두툼하게 썰기', essential: false, coupangQuery: '찌개용 두부' },
      { name: '고춧가루', amount: 1.5, unit: '큰술', note: '고운 고춧가루 섞으면 좋음', essential: true, coupangQuery: '국내산 고춧가루' },
      { name: '다진 마늘', amount: 1, unit: '큰술', note: '', essential: true, coupangQuery: '다진마늘' },
      { name: '국간장', amount: 1, unit: '큰술', note: '부족한 간은 새우젓으로', essential: true, coupangQuery: '국간장' },
      { name: '새우젓', amount: 0.5, unit: '큰술', note: '감칠맛 핵심', essential: false, coupangQuery: '새우젓' },
    ],
    steps: [
      { order: 1, title: '고기 육수 먼저 우려내기', instruction: '냄비에 돼지고기와 물 600ml를 넣고 중강불로 8분간 끓여 진한 고기 기름을 우려냅니다.', timerSeconds: 480, timestampSeconds: 135, tip: '고기를 볶지 않고 물에 먼저 끓여도 잡내 없이 깊은 맛이 납니다.' },
      { order: 2, title: '신김치와 국간장 투입', instruction: '잘라둔 신김치와 국간장, 새우젓을 넣고 중불에서 10분간 뚜껑을 덮고 푹 끓입니다.', timerSeconds: 600, timestampSeconds: 260, tip: '김치가 투명해질 정도로 푹 끓여야 식당 맛이 납니다.' },
      { order: 3, title: '양념과 마늘로 칼칼하게', instruction: '다진 마늘과 고춧가루를 풀어 넣고 3분 더 끓여 붉은 기름을 끌어올립니다.', timerSeconds: 180, timestampSeconds: 365, tip: '신맛이 너무 강하면 설탕 1/3큰술만 살짝 넣으세요.' },
      { order: 4, title: '두부·대파 올리고 마무리', instruction: '두부와 대파를 올려 2분간 한소끔 더 끓인 뒤 불을 끕니다.', timerSeconds: 120, timestampSeconds: 450, tip: '두부는 마지막에 넣어야 부서지지 않고 부드럽습니다.' },
    ],
    sourceType: 'curated',
    isPublic: true,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    videoId: 'gZKKiRxqgV0',
    youtubeUrl: 'https://www.youtube.com/watch?v=gZKKiRxqgV0',
    title: '불맛 가득 매콤달콤 제육볶음',
    channelName: '백종원 레시피',
    thumbnailUrl: 'https://i.ytimg.com/vi/gZKKiRxqgV0/hqdefault.jpg',
    summary: '고기를 먼저 센 불에 노릇하게 구워 기름을 뺀 뒤 설탕으로 단맛 코팅 후 양념을 볶아 불맛을 살립니다.',
    baseServings: 2,
    prepMinutes: 20,
    difficulty: '쉬움',
    category: '한식',
    ingredients: [
      { name: '돼지고기 앞다리살 또는 삼겹살', amount: 400, unit: 'g', note: '한입 크기', essential: true, coupangQuery: '돼지고기 불고기용 앞다리살' },
      { name: '양파', amount: 0.5, unit: '개', note: '채 썰기', essential: true, coupangQuery: '양파' },
      { name: '대파', amount: 1, unit: '대', note: '길쭉하게 썰기', essential: true, coupangQuery: '대파' },
      { name: '고추장', amount: 1.5, unit: '큰술', note: '', essential: true, coupangQuery: '태양초 고추장' },
      { name: '고춧가루', amount: 2, unit: '큰술', note: '굵은 고춧가루', essential: true, coupangQuery: '고춧가루' },
      { name: '진간장', amount: 2, unit: '큰술', note: '', essential: true, coupangQuery: '진간장' },
      { name: '설탕', amount: 1.5, unit: '큰술', note: '고기에 먼저 볶기', essential: true, coupangQuery: '황설탕' },
      { name: '다진 마늘', amount: 1, unit: '큰술', note: '', essential: true, coupangQuery: '다진마늘' },
      { name: '참기름', amount: 1, unit: '큰술', note: '불 끄기 직전', essential: false, coupangQuery: '통참깨 참기름' },
    ],
    steps: [
      { order: 1, title: '고기 바짝 굽기', instruction: '달군 팬에 돼지고기와 대파 절반을 넣고 센 불에서 4분간 노릇하게 볶아 기름을 냅니다.', timerSeconds: 240, timestampSeconds: 70, tip: '고기가 겉면이 노릇해야 양념을 넣었을 때 물이 생기지 않습니다.' },
      { order: 2, title: '설탕 먼저 코팅하기', instruction: '설탕을 먼저 넣고 1분간 볶아 고기에 윤기와 은은한 불향 베이스를 입힙니다.', timerSeconds: 60, timestampSeconds: 145, tip: '설탕을 간장보다 먼저 넣어야 단맛이 고기에 깊게 배어듭니다.' },
      { order: 3, title: '양념·채소 한꺼번에 볶기', instruction: '고추장, 고춧가루, 진간장, 다진 마늘, 양파를 넣고 물 3큰술을 둘러 중강불에서 3분간 볶습니다.', timerSeconds: 180, timestampSeconds: 215, tip: '팬 가장자리에 간장을 살짝 태우듯 두르면 불맛이 살아납니다.' },
      { order: 4, title: '남은 대파와 참기름 마무리', instruction: '남은 대파와 참기름을 넣고 30초만 빠르게 뒤적인 뒤 접시에 담습니다.', timerSeconds: 30, timestampSeconds: 300, tip: '양배추 쌈이나 상추를 곁들이면 궁합이 최고입니다.' },
    ],
    sourceType: 'curated',
    isPublic: true,
    createdAt: '2026-12-01T00:01:00.000Z',
  },
  {
    videoId: 'ojDFWk3lqCg',
    youtubeUrl: 'https://www.youtube.com/watch?v=ojDFWk3lqCg',
    title: '중화풍 황금 대파 계란볶음밥',
    channelName: '백종원의 요리비책',
    thumbnailUrl: 'https://i.ytimg.com/vi/ojDFWk3lqCg/hqdefault.jpg',
    summary: '파기름과 스크램블 에그에 간장을 팬 가장자리에서 태워 중식당 불향을 7분 만에 구현합니다.',
    baseServings: 1,
    prepMinutes: 10,
    difficulty: '쉬움',
    category: '중식',
    ingredients: [
      { name: '식은 밥', amount: 1, unit: '공기', note: '210g 기준, 살짝 식힌 밥', essential: true, coupangQuery: '햇반 즉석밥' },
      { name: '계란', amount: 2, unit: '개', note: '', essential: true, coupangQuery: '신선 특란 계란' },
      { name: '대파', amount: 0.5, unit: '대', note: '송송 썰기', essential: true, coupangQuery: '대파' },
      { name: '식용유', amount: 2.5, unit: '큰술', note: '넉넉히 둘러야 안 눌어붙음', essential: true, coupangQuery: '식용유' },
      { name: '진간장', amount: 1, unit: '큰술', note: '팬 가장자리에 태우기', essential: true, coupangQuery: '진간장' },
      { name: '소금', amount: 0.25, unit: '작은술', note: '취향껏 조절', essential: true, coupangQuery: '꽃소금' },
    ],
    steps: [
      { order: 1, title: '파기름 향 끌어올리기', instruction: '팬에 식용유와 송송 썬 대파를 넣고 중불에서 1분 30초간 볶아 파향이 진하게 올라오게 합니다.', timerSeconds: 90, timestampSeconds: 95, tip: '대파가 노릇해지기 직전에 계란을 넣어야 타지 않습니다.' },
      { order: 2, title: '계란 스크램블 만들기', instruction: '대파를 한쪽으로 밀고 계란 2개를 깨 넣어 40초간 젓가락으로 빠르게 저어 몽글몽글 익힙니다.', timerSeconds: 40, timestampSeconds: 160, tip: '계란이 80% 익었을 때 밥을 넣어야 고슬고슬합니다.' },
      { order: 3, title: '간장 태우고 밥 고슬고슬 볶기', instruction: '빈 팬 바닥에 진간장을 부어 10초간 지글지글 끓인 뒤 밥과 소금을 넣고 센 불에서 2분간 볶습니다.', timerSeconds: 120, timestampSeconds: 225, tip: '국자 등면으로 밥알을 누르며 풀면 뭉치지 않습니다.' },
    ],
    sourceType: 'curated',
    isPublic: true,
    createdAt: '2026-12-01T00:02:00.000Z',
  },
  {
    videoId: 'lesGan3G8b0',
    youtubeUrl: 'https://www.youtube.com/watch?v=lesGan3G8b0',
    title: '셰프 스타일 유화 알리오 올리오',
    channelName: '나폴리맛피아 레시피',
    thumbnailUrl: 'https://i.ytimg.com/vi/lesGan3G8b0/hqdefault.jpg',
    summary: '마늘을 약불에서 천천히 콩피하듯 익히고 면수 전분으로 크리미한 유화 소스를 만드는 정통 파스타.',
    baseServings: 1,
    prepMinutes: 18,
    difficulty: '보통',
    category: '양식',
    ingredients: [
      { name: '스파게티 면', amount: 100, unit: 'g', note: '브론즈 다이 면 추천', essential: true, coupangQuery: '데체코 스파게티 파스타면' },
      { name: '통마늘', amount: 6, unit: '쪽', note: '편 썰기 + 2쪽 다지기', essential: true, coupangQuery: '깐마늘' },
      { name: '엑스트라버진 올리브오일', amount: 4, unit: '큰술', note: '넉넉하게 사용', essential: true, coupangQuery: '엑스트라버진 올리브오일' },
      { name: '페페론치노', amount: 3, unit: '개', note: '손으로 부수기', essential: true, coupangQuery: '페페론치노 홀' },
      { name: '굵은 소금', amount: 1, unit: '큰술', note: '면수 1L당 1큰술', essential: true, coupangQuery: '천일염 굵은소금' },
      { name: '이탈리안 파슬리', amount: 1, unit: '큰술', note: '다져서 마무리', essential: false, coupangQuery: '생 파슬리' },
    ],
    steps: [
      { order: 1, title: '면수 끓이고 파스타 삶기', instruction: '끓는 물 1L에 소금 1큰술을 넣고 스파게티 면을 포장 표기보다 2분 덜(약 7분) 삶습니다.', timerSeconds: 420, timestampSeconds: 110, tip: '면수 간이 살짝 짭짤해야 파스타 속까지 간이 뱁니다.' },
      { order: 2, title: '약불 마늘 오일 추출', instruction: '차가운 팬에 올리브오일과 편마늘을 넣고 약불에서 3분간 기포가 보글보글 올라올 정도로만 천천히 익힙니다.', timerSeconds: 180, timestampSeconds: 210, tip: '마늘이 갈색으로 타면 쓴맛이 나므로 연한 황금색에서 멈추세요.' },
      { order: 3, title: '면수로 에멀전(유화) 만들기', instruction: '페페론치노와 면수 1국자를 팬에 넣고 강하게 흔들어 뽀얗고 걸쭉한 오일 소스를 1분간 만듭니다.', timerSeconds: 60, timestampSeconds: 310, tip: '불을 살짝 줄인 뒤 면수를 넣어야 기름이 튀지 않습니다.' },
      { order: 4, title: '만테까레(면 코팅) 마무리', instruction: '건져낸 면과 올리브오일 1큰술, 파슬리를 넣고 1분 30초간 빠르게 볶아 소스를 면에 착 감기게 합니다.', timerSeconds: 90, timestampSeconds: 390, tip: '불을 끄고 생 올리브오일을 한 바퀴 두르면 향이 폭발합니다.' },
    ],
    sourceType: 'curated',
    isPublic: true,
    createdAt: '2026-12-01T00:03:00.000Z',
  },
];

let seedPromise = null;
async function ensureCuratedRecipesSeeded() {
  if (!seedPromise) {
    seedPromise = (async () => {
      try {
        const snap = await db.collection('recipes').limit(1).get();
        if (!snap.empty) return;
        const batch = db.batch();
        for (const recipe of CURATED_RECIPES) {
          batch.set(db.collection('recipes').doc(recipe.videoId), recipe);
        }
        await batch.commit();
      } catch (err) {
        console.error('Curated recipe seed failed:', err?.message || err);
        seedPromise = null;
      }
    })();
  }
  return seedPromise;
}

function extractYouTubeVideoId(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = u.hostname.replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split('/').filter(Boolean);
      if (['shorts', 'embed', 'live'].includes(parts[0]) && parts[1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[1])) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function fetchYouTubeOEmbed(videoId) {
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const fallback = {
    title: '',
    channelName: 'YouTube 요리 채널',
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!res.ok) return fallback;
    const data = await res.json();
    return {
      title: typeof data.title === 'string' ? data.title.slice(0, 140) : '',
      channelName: typeof data.author_name === 'string' ? data.author_name.slice(0, 100) : fallback.channelName,
      thumbnailUrl: typeof data.thumbnail_url === 'string' ? data.thumbnail_url.slice(0, 300) : fallback.thumbnailUrl,
    };
  } catch {
    return fallback;
  }
}

function clampString(val, maxLen, fallback = '') {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen) || fallback;
}

function normalizeRecipe(raw, videoId, oembed, sourceType) {
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const baseServings = Number(raw?.baseServings);
  const prepMinutes = Number(raw?.prepMinutes);
  const validDifficulties = ['쉬움', '보통', '도전'];
  const difficulty = validDifficulties.includes(raw?.difficulty) ? raw.difficulty : '보통';

  const ingredients = Array.isArray(raw?.ingredients)
    ? raw.ingredients.slice(0, 40).map((item) => {
        const parsedAmount = item?.amount === null || item?.amount === '' || item?.amount === undefined
          ? null
          : Number(item.amount);
        return {
          name: clampString(item?.name, 60, '재료'),
          amount: Number.isFinite(parsedAmount) && parsedAmount >= 0 ? parsedAmount : null,
          unit: clampString(item?.unit, 20, ''),
          note: clampString(item?.note, 80, ''),
          essential: item?.essential !== false,
          coupangQuery: clampString(item?.coupangQuery || item?.name, 60, ''),
        };
      })
    : [];

  const steps = Array.isArray(raw?.steps)
    ? raw.steps.slice(0, 30).map((step, idx) => {
        const timerSec = Number(step?.timerSeconds);
        const tsSec = Number(step?.timestampSeconds);
        return {
          order: idx + 1,
          title: clampString(step?.title, 60, `단계 ${idx + 1}`),
          instruction: clampString(step?.instruction, 280, ''),
          timerSeconds: Number.isFinite(timerSec) && timerSec > 0 ? Math.min(Math.round(timerSec), 14400) : null,
          timestampSeconds: Number.isFinite(tsSec) && tsSec >= 0 ? Math.min(Math.round(tsSec), 36000) : null,
          tip: clampString(step?.tip, 160, ''),
        };
      }).filter((s) => s.instruction.length > 0)
    : [];

  return {
    videoId,
    youtubeUrl: canonicalUrl,
    title: clampString(raw?.title, 140, oembed.title || '유튜브 요리 레시피'),
    channelName: clampString(raw?.channelName, 100, oembed.channelName),
    thumbnailUrl: oembed.thumbnailUrl,
    summary: clampString(raw?.summary, 300, '유튜브 영상에서 추출한 실전 요리 가이드입니다.'),
    baseServings: Number.isFinite(baseServings) && baseServings >= 0.5 && baseServings <= 20 ? baseServings : 2,
    prepMinutes: Number.isFinite(prepMinutes) && Math.round(prepMinutes) >= 1 && prepMinutes <= 480 ? Math.round(prepMinutes) : 20,
    difficulty,
    category: clampString(raw?.category, 40, '한식'),
    ingredients,
    steps,
    sourceType,
    isPublic: true,
    createdAt: new Date().toISOString(),
  };
}

const RECIPE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    isCookingVideo: {
      type: 'BOOLEAN',
      description: '실제 음식·음료를 만드는 요리·레시피 영상이면 true, 코딩/강의/IT/게임/뉴스/일반 브이로그 등 비요리 영상이면 false',
    },
    title: { type: 'STRING', description: '간결하고 명확한 한국어 요리 이름' },
    summary: { type: 'STRING', description: '잡담 없이 요리의 핵심 맛 포인트 1문장 요약' },
    baseServings: { type: 'NUMBER', description: '영상 기준 인분 수 (예: 1, 2, 3)' },
    prepMinutes: { type: 'NUMBER', description: '총 예상 조리 시간(분)' },
    difficulty: { type: 'STRING', enum: ['쉬움', '보통', '도전'] },
    category: { type: 'STRING', description: '한식, 양식, 중식, 일식, 분식, 다이어트, 디저트 중 하나' },
    ingredients: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING', description: '재료명' },
          amount: { type: 'NUMBER', nullable: true, description: '계량 숫자 (약간/적당량이면 null)' },
          unit: { type: 'STRING', description: '단위 (g, ml, 큰술, 작은술, 개, 컵, 약간 등)' },
          note: { type: 'STRING', description: '손질법 또는 대체 팁 (없으면 빈 문자열)' },
          essential: { type: 'BOOLEAN', description: '필수 재료면 true, 선택 재료면 false' },
          coupangQuery: { type: 'STRING', description: '쿠팡 검색에 적합한 간결한 상품 키워드 (물 등 구매 불필요 시 빈 문자열)' },
        },
        required: ['name', 'unit', 'essential'],
      },
    },
    steps: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          order: { type: 'NUMBER' },
          title: { type: 'STRING', description: '단계 짧은 제목 (15자 이내)' },
          instruction: { type: 'STRING', description: '요리하면서 한눈에 읽는 간결한 1~2문장 지시사항' },
          timerSeconds: { type: 'NUMBER', nullable: true, description: '끓이기/볶기/삶기 등 대기 시간이 있으면 초 단위 숫자, 없으면 null' },
          timestampSeconds: { type: 'NUMBER', nullable: true, description: '영상에서 해당 조리 단계가 시작되는 대략적인 초(seconds), 모르면 null' },
          tip: { type: 'STRING', description: '실패 방지 한 줄 팁 (없으면 빈 문자열)' },
        },
        required: ['order', 'title', 'instruction'],
      },
    },
  },
  required: ['isCookingVideo', 'title', 'summary', 'baseServings', 'prepMinutes', 'difficulty', 'category', 'ingredients', 'steps'],
};

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use((_req, res, next) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
});

app.get('/api/health', async (_req, res) => {
  const dailyQuota = await getDailyQuotaSnapshot();
  res.json({
    status: 'ok',
    hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    dailyQuota,
    payments: {
      provider: 'tosspayments',
      isLive: IS_TOSS_LIVE,
    },
  });
});

app.get('/api/payments/config', (_req, res) => {
  res.json({
    provider: 'tosspayments',
    clientKey: TOSS_CLIENT_KEY,
    isLive: IS_TOSS_LIVE,
    packages: CREDIT_PACKAGES,
  });
});

const ADMIN_EMAILS = new Set(
  (process.env.ADMIN_EMAILS || 'ybj121725@gmail.com')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
);

function isAdminToken(decodedToken) {
  const email = typeof decodedToken?.email === 'string' ? decodedToken.email.trim().toLowerCase() : '';
  return Boolean(email && decodedToken?.email_verified !== false && ADMIN_EMAILS.has(email));
}

async function verifyAdminUser(req) {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) return authResult;
  if (!isAdminToken(authResult.user)) {
    return {
      ok: false,
      status: 403,
      code: 'ADMIN_REQUIRED',
      message: '관리자 계정으로 로그인해야 접근할 수 있습니다.',
    };
  }
  return authResult;
}

app.get('/api/wallet', async (req, res) => {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({
      code: authResult.code,
      message: authResult.message,
    });
  }
  try {
    const wallet = await getUserWalletSnapshot(authResult.user.uid);
    res.json({
      wallet,
      isLive: IS_TOSS_LIVE,
      isAdmin: isAdminToken(authResult.user),
    });
  } catch (err) {
    console.error('GET /api/wallet error:', err);
    res.status(500).json({ message: '지갑 정보를 불러오지 못했습니다.' });
  }
});

app.post('/api/payments/orders', async (req, res) => {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({
      code: authResult.code,
      message: authResult.message,
    });
  }
  if (IS_TOSS_KEY_MISMATCH) {
    return res.status(500).json({
      code: 'TOSS_KEY_MISMATCH',
      message: '결제 키 설정이 일치하지 않습니다. 관리자에게 문의해 주세요.',
    });
  }

  const { packageId } = req.body || {};
  const pkg = findCreditPackage(typeof packageId === 'string' ? packageId : '');
  if (!pkg) {
    return res.status(400).json({
      code: 'INVALID_PACKAGE',
      message: '올바른 크레딧 상품을 선택해 주세요.',
    });
  }

  try {
    const uid = authResult.user.uid;
    const orderId = `cookcut_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const nowIso = new Date().toISOString();

    await db.collection('paymentOrders').doc(orderId).set({
      orderId,
      uid,
      email: authResult.user.email || '',
      displayName: authResult.user.name || '',
      packageId: pkg.id,
      orderName: pkg.name,
      credits: pkg.credits,
      amount: pkg.priceKrw,
      status: 'PENDING',
      isLive: IS_TOSS_LIVE,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    res.json({
      orderId,
      orderName: pkg.name,
      amount: pkg.priceKrw,
      credits: pkg.credits,
      customerKey: `uid_${uid.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40)}`,
      customerEmail: authResult.user.email || undefined,
      customerName: authResult.user.name || '쿡컷 회원',
      isLive: IS_TOSS_LIVE,
    });
  } catch (err) {
    console.error('POST /api/payments/orders error:', err);
    res.status(500).json({
      code: 'ORDER_CREATE_FAILED',
      message: '결제 주문을 생성하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    });
  }
});

app.post('/api/payments/confirm', async (req, res) => {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({
      code: authResult.code,
      message: authResult.message,
    });
  }
  if (IS_TOSS_KEY_MISMATCH) {
    return res.status(500).json({
      code: 'TOSS_KEY_MISMATCH',
      message: '결제 키 설정이 일치하지 않습니다. 관리자에게 문의해 주세요.',
    });
  }

  const paymentKey = typeof req.body?.paymentKey === 'string' ? req.body.paymentKey.trim() : '';
  const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
  const clientAmount = Number(req.body?.amount);

  if (!paymentKey || !orderId || !Number.isFinite(clientAmount) || clientAmount <= 0) {
    return res.status(400).json({
      code: 'INVALID_CONFIRM_PARAMS',
      message: '결제 승인 요청 정보가 올바르지 않습니다.',
    });
  }

  const uid = authResult.user.uid;
  const orderRef = db.collection('paymentOrders').doc(orderId);

  try {
    // 1. Atomic check & lock order against stored authoritative amount
    const lockResult = await db.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists) {
        return { kind: 'NOT_FOUND' };
      }
      const order = snap.data() || {};
      if (order.uid !== uid) {
        return { kind: 'FORBIDDEN' };
      }
      if (order.status === 'DONE') {
        return { kind: 'ALREADY_DONE', order };
      }
      if (order.status === 'CONFIRMING') {
        return { kind: 'IN_PROGRESS' };
      }
      if (Number(order.amount) !== clientAmount) {
        return { kind: 'AMOUNT_MISMATCH', expected: Number(order.amount) };
      }
      tx.update(orderRef, {
        status: 'CONFIRMING',
        paymentKey,
        updatedAt: new Date().toISOString(),
      });
      return { kind: 'LOCKED', order };
    });

    if (lockResult.kind === 'NOT_FOUND') {
      return res.status(404).json({ code: 'ORDER_NOT_FOUND', message: '주문 정보를 찾을 수 없습니다.' });
    }
    if (lockResult.kind === 'FORBIDDEN') {
      return res.status(403).json({ code: 'ORDER_FORBIDDEN', message: '본인의 결제 주문만 승인할 수 있습니다.' });
    }
    if (lockResult.kind === 'AMOUNT_MISMATCH') {
      return res.status(400).json({
        code: 'AMOUNT_MISMATCH',
        message: '결제 금액이 주문 정보와 일치하지 않아 승인이 차단되었습니다.',
      });
    }
    if (lockResult.kind === 'IN_PROGRESS') {
      return res.status(409).json({
        code: 'ALREADY_PROCESSING',
        message: '결제 승인이 이미 처리 중입니다. 잠시 후 확인해 주세요.',
      });
    }
    if (lockResult.kind === 'ALREADY_DONE') {
      const wallet = await getUserWalletSnapshot(uid);
      return res.json({
        ok: true,
        alreadyConfirmed: true,
        creditsAdded: Number(lockResult.order.credits || 0),
        orderName: lockResult.order.orderName,
        amount: Number(lockResult.order.amount || 0),
        method: lockResult.order.method || '결제',
        receiptUrl: lockResult.order.receiptUrl || '',
        approvedAt: lockResult.order.approvedAt || '',
        isLive: Boolean(lockResult.order.isLive),
        wallet,
      });
    }

    const order = lockResult.order;

    // 2. Call Toss Payments Server-to-Server Confirm API
    const encodedSecret = Buffer.from(`${TOSS_SECRET_KEY}:`).toString('base64');
    const tossRes = await fetch('https://api.tosspayments.com/v1/payments/confirm', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${encodedSecret}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': orderId,
      },
      body: JSON.stringify({
        paymentKey,
        orderId,
        amount: Number(order.amount),
      }),
      signal: AbortSignal.timeout(15000),
    });

    const tossData = await tossRes.json().catch(() => ({}));
    if (!tossRes.ok) {
      await orderRef.update({
        status: 'FAILED',
        failCode: String(tossData?.code || `HTTP_${tossRes.status}`),
        failMessage: String(tossData?.message || '결제 승인에 실패했습니다.'),
        updatedAt: new Date().toISOString(),
      });
      return res.status(400).json({
        code: tossData?.code || 'TOSS_CONFIRM_FAILED',
        message: tossData?.message || '토스페이먼츠 결제 승인에 실패했습니다.',
      });
    }

    if (Number(tossData?.totalAmount) !== Number(order.amount) || tossData?.status !== 'DONE') {
      await orderRef.update({
        status: 'FAILED',
        failCode: 'UNEXPECTED_TOSS_STATUS',
        failMessage: `예상치 못한 결제 상태(${tossData?.status || 'unknown'})입니다.`,
        updatedAt: new Date().toISOString(),
      });
      return res.status(400).json({
        code: 'UNEXPECTED_TOSS_STATUS',
        message: '결제 승인 상태 검증에 실패했습니다.',
      });
    }

    const methodLabel = tossData?.easyPay?.provider
      ? `${tossData.method || '간편결제'} (${tossData.easyPay.provider})`
      : String(tossData?.method || '카드');
    const receiptUrl = typeof tossData?.receipt?.url === 'string' ? tossData.receipt.url : '';
    const approvedAt = typeof tossData?.approvedAt === 'string' ? tossData.approvedAt : new Date().toISOString();

    // 3. Atomically mark order DONE and grant credits to userWallets/{uid}
    const walletRef = db.collection('userWallets').doc(uid);
    await db.runTransaction(async (tx) => {
      const [freshOrderSnap, walletSnap] = await Promise.all([
        tx.get(orderRef),
        tx.get(walletRef),
      ]);
      if (freshOrderSnap.data()?.status === 'DONE') return;

      const w = walletSnap.exists ? walletSnap.data() || {} : {};
      const nextCredits = Number(w.credits || 0) + Number(order.credits || 0);
      const nextPurchased = Number(w.totalPurchased || 0) + Number(order.credits || 0);

      tx.update(orderRef, {
        status: 'DONE',
        paymentKey,
        method: methodLabel,
        tossStatus: tossData.status,
        receiptUrl,
        approvedAt,
        updatedAt: new Date().toISOString(),
      });

      tx.set(
        walletRef,
        {
          uid,
          credits: nextCredits,
          totalPurchased: nextPurchased,
          totalUsed: Number(w.totalUsed || 0),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    });

    const wallet = await getUserWalletSnapshot(uid);
    res.json({
      ok: true,
      alreadyConfirmed: false,
      creditsAdded: Number(order.credits || 0),
      orderName: order.orderName,
      amount: Number(order.amount || 0),
      method: methodLabel,
      receiptUrl,
      approvedAt,
      isLive: IS_TOSS_LIVE,
      wallet,
    });
  } catch (err) {
    console.error('POST /api/payments/confirm error:', err);
    await orderRef
      .update({
        status: 'FAILED',
        failCode: 'SERVER_CONFIRM_ERROR',
        failMessage: '서버 승인 처리 중 오류가 발생했습니다.',
        updatedAt: new Date().toISOString(),
      })
      .catch(() => {});
    res.status(500).json({
      code: 'SERVER_CONFIRM_ERROR',
      message: '결제 승인 처리 중 오류가 발생했습니다. 잠시 후 다시 확인해 주세요.',
    });
  }
});

// Toss Payments webhook (re-verifies payment status directly against Toss API)
app.post('/api/payments/webhook', async (req, res) => {
  try {
    const eventType = req.body?.eventType;
    const data = req.body?.data || {};
    const paymentKey = typeof data.paymentKey === 'string' ? data.paymentKey.trim() : '';
    const orderId = typeof data.orderId === 'string' ? data.orderId.trim() : '';

    if (!paymentKey || !orderId) {
      return res.status(200).json({ received: true });
    }

    const orderRef = db.collection('paymentOrders').doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) {
      return res.status(200).json({ received: true });
    }

    // Never trust webhook body blindly — verify directly via Toss API
    const encodedSecret = Buffer.from(`${TOSS_SECRET_KEY}:`).toString('base64');
    const verifyRes = await fetch(
      `https://api.tosspayments.com/v1/payments/${encodeURIComponent(paymentKey)}`,
      {
        headers: { Authorization: `Basic ${encodedSecret}` },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!verifyRes.ok) {
      return res.status(200).json({ received: true, verified: false });
    }
    const verified = await verifyRes.json().catch(() => ({}));
    if (verified.orderId !== orderId) {
      return res.status(200).json({ received: true, verified: false });
    }

    await orderRef.update({
      tossStatus: String(verified.status || ''),
      webhookEventType: String(eventType || ''),
      status: verified.status === 'CANCELED' || verified.status === 'PARTIAL_CANCELED'
        ? 'CANCELED'
        : orderSnap.data()?.status || 'DONE',
      updatedAt: new Date().toISOString(),
    });

    res.status(200).json({ received: true, verified: true });
  } catch (err) {
    console.error('POST /api/payments/webhook error:', err);
    res.status(200).json({ received: true });
  }
});

const SEARCH_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const COOKING_HINT_REGEX = /(레시피|요리|만들기|황금|백종원|뚝딱|류수영|성시경|어남선생|집밥|recipe|cook)/i;
const COOKING_SIGNAL_REGEX = /(레시피|요리|만들기|만드는\s*법|황금레시피|집밥|반찬|간식|안주|한끼|쿠킹|셰프|쉐프|키친|주방|식당|맛집|볶음|찌개|구이|조림|무침|튀김|파스타|스튜|카레|라면|국수|냉면|김밥|초밥|덮밥|비빔밥|볶음밥|샌드위치|샐러드|스테이크|피자|치킨|떡볶이|어묵|김치|된장|고추장|간장|양념|소스|육수|드레싱|디저트|베이킹|케이크|쿠키|브런치|도시락|에어프라이어|전자레인지|원팬|초간단|1분요리|백종원|류수영|어남선생|성시경|뚝딱이형|승우아빠|육식맨|만개의레시피|편스토랑|흑백요리사|수육|티라미수|초콜릿|라떼|에이드|스무디|전골|마라|탕수육|짜장|짬뽕|돈까스|삼겹살|불고기|갈비|닭볶음탕|닭도리탕|오므라이스|리조또|뇨끼|라자냐|타코|부리또|감바스|먹방|\brecipes?\b|\bcooking\b|\bchef\b|\bkitchen\b|\bbaking\b)/i;
const NON_COOKING_REGEX = /(리액트|\breact\b|\bpython\b|파이썬|자바스크립트|\bjavascript\b|\btypescript\b|타입스크립트|\bnext\.?js\b|\bvue\b|\bangular\b|코딩|프로그래밍|개발자|앱\s*개발|웹\s*개발|알고리즘|\bhtml\b|\bcss\b|\bsql\b|도커|쿠버네티스|깃허브|\bgithub\b|사용법|강의|강좌|튜토리얼|물리학|양자역학|양자\s*역학|수학|영어회화|토익|수능|주식|코인|비트코인|부동산|재테크|하이라이트|예고편|뮤비|\bmv\b|playlist|플레이리스트|게임|공략|언박싱|아이폰|갤럭시|맥북|자동차\s*정비|뉴스|속보)/i;

async function searchYouTubeVideos(rawQuery) {
  const cleaned = String(rawQuery || '').trim().slice(0, 80);
  if (!cleaned) return { items: [], notCooking: false };

  // Layer 1A: Immediately block obvious non-cooking queries (0ms, 0 external calls)
  if (NON_COOKING_REGEX.test(cleaned) && !COOKING_SIGNAL_REGEX.test(cleaned)) {
    return { items: [], notCooking: true };
  }

  const searchQuery = COOKING_HINT_REGEX.test(cleaned) ? cleaned : `${cleaned} 레시피`;
  const cacheKey = crypto
    .createHash('sha256')
    .update(`yt_ko_v2:${searchQuery.toLowerCase()}`)
    .digest('hex')
    .slice(0, 24);
  const cacheRef = db.collection('searchCache').doc(cacheKey);

  let results = null;
  let notCooking = false;
  try {
    const cachedSnap = await cacheRef.get();
    if (cachedSnap.exists) {
      const data = cachedSnap.data();
      if (
        Array.isArray(data?.items) &&
        typeof data.cachedAtMs === 'number' &&
        Date.now() - data.cachedAtMs < SEARCH_CACHE_TTL_MS
      ) {
        results = data.items;
        notCooking = Boolean(data.notCooking);
      }
    }
  } catch (err) {
    console.error('Search cache read failed:', err?.message || err);
  }

  if (results === null) {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}&hl=ko&gl=KR`;
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      throw new Error(`YouTube search HTTP ${res.status}`);
    }
    const html = await res.text();
    const match = html.match(/(?:var\s+ytInitialData|window\["ytInitialData"\])\s*=\s*(\{.*?\});/s);
    if (!match) {
      return { items: [], notCooking: false };
    }

    const parsed = JSON.parse(match[1]);
    const sections =
      parsed?.contents?.twoColumnSearchResultsRenderer?.primaryContents
        ?.sectionListRenderer?.contents || [];

    const seen = new Set();
    const collected = [];
    let totalCandidates = 0;

    for (const sec of sections) {
      const contents = sec?.itemSectionRenderer?.contents || [];
      for (const item of contents) {
        const v = item?.videoRenderer;
        if (!v?.videoId || seen.has(v.videoId)) continue;
        if (!/^[a-zA-Z0-9_-]{11}$/.test(v.videoId)) continue;

        const durationText = v.lengthText?.simpleText || '';
        const isLive = (v.badges || []).some(
          (b) => b?.metadataBadgeRenderer?.style === 'BADGE_STYLE_TYPE_LIVE_NOW'
        );
        if (isLive) continue;

        const title = (v.title?.runs || []).map((r) => r.text || '').join('').trim();
        if (!title) continue;

        const channelName =
          v.ownerText?.runs?.[0]?.text ||
          v.longBylineText?.runs?.[0]?.text ||
          'YouTube 요리 채널';
        const viewCountText = v.shortViewCountText?.simpleText || '';

        seen.add(v.videoId);
        totalCandidates += 1;

        // Layer 1B: Strict per-video cooking relevance filter
        const combinedText = `${title} ${channelName}`;
        if (NON_COOKING_REGEX.test(combinedText)) continue;
        if (!COOKING_SIGNAL_REGEX.test(combinedText)) continue;

        collected.push({
          videoId: v.videoId,
          youtubeUrl: `https://www.youtube.com/watch?v=${v.videoId}`,
          title: title.slice(0, 140),
          channelName: channelName.slice(0, 100),
          thumbnailUrl: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
          durationText: durationText || '쇼츠',
          viewCountText,
        });
      }
    }

    // Layer 1C: Cooking ratio gate — if almost none of the results are cooking videos, reject as non-cooking
    const cookingRatio = totalCandidates > 0 ? collected.length / totalCandidates : 0;
    if (totalCandidates >= 3 && (collected.length < 2 || cookingRatio < 0.3)) {
      results = [];
      notCooking = true;
    } else {
      results = collected.slice(0, 12);
      notCooking = results.length === 0;
    }

    cacheRef
      .set({
        query: searchQuery,
        items: results,
        notCooking,
        cachedAtMs: Date.now(),
      })
      .catch(() => {});
  }

  if (results.length === 0) {
    return { items: [], notCooking };
  }

  // Enrich with whether each videoId is already cached in Firestore recipes
  const docRefs = results.map((item) => db.collection('recipes').doc(item.videoId));
  const snaps = await db.getAll(...docRefs);
  const cachedIds = new Set(snaps.filter((s) => s.exists).map((s) => s.id));

  return {
    items: results.map((item) => ({
      ...item,
      isCached: cachedIds.has(item.videoId),
    })),
    notCooking: false,
  };
}

app.get('/api/youtube/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 1 || q.length > 80) {
    return res.status(400).json({ message: '검색어를 1~80자 이내로 입력해 주세요.' });
  }
  try {
    const { items, notCooking } = await searchYouTubeVideos(q);
    res.json({
      query: q,
      items,
      notCooking,
      message: notCooking
        ? '요리·레시피 관련 영상만 검색할 수 있어요. 먹고 싶은 음식 이름(예: 제육볶음, 파스타, 김치찌개)을 입력해 보세요!'
        : undefined,
    });
  } catch (err) {
    console.error('GET /api/youtube/search error:', err);
    res.status(502).json({ message: '유튜브 검색에 실패했습니다. 잠시 후 다시 시도하거나 유튜브 링크를 직접 붙여넣어 주세요.' });
  }
});

app.get('/api/recipes', async (_req, res) => {
  try {
    await ensureCuratedRecipesSeeded();
    const snap = await db
      .collection('recipes')
      .where('isPublic', '==', true)
      .limit(30)
      .get();
    const recipes = snap.docs
      .map((d) => d.data())
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    res.json({ recipes: recipes.length > 0 ? recipes : CURATED_RECIPES });
  } catch (err) {
    console.error('GET /api/recipes error (falling back to curated):', err?.message || err);
    res.json({ recipes: CURATED_RECIPES });
  }
});

app.get('/api/recipes/:videoId', async (req, res) => {
  const videoId = extractYouTubeVideoId(req.params.videoId);
  if (!videoId) {
    return res.status(400).json({ message: '올바른 유튜브 영상 ID가 아닙니다.' });
  }
  try {
    await ensureCuratedRecipesSeeded();
    const doc = await db.collection('recipes').doc(videoId).get();
    if (!doc.exists || doc.data()?.isPublic !== true) {
      const curated = CURATED_RECIPES.find((r) => r.videoId === videoId);
      if (curated) return res.json({ recipe: curated });
      return res.status(404).json({ message: '아직 분석되지 않은 레시피입니다.' });
    }
    res.json({ recipe: doc.data() });
  } catch (err) {
    const curated = CURATED_RECIPES.find((r) => r.videoId === videoId);
    if (curated) return res.json({ recipe: curated });
    console.error('GET /api/recipes/:videoId error:', err?.message || err);
    res.status(500).json({ message: '레시피를 조회하지 못했습니다.' });
  }
});

app.post('/api/analyze', async (req, res) => {
  let reservedDate = null;
  let reservedClientKey = null;
  let reservedCreditUid = null;
  let billingSource = 'byok';

  const refundReservedUsage = async () => {
    if (reservedDate && reservedClientKey) {
      const d = reservedDate;
      const k = reservedClientKey;
      reservedDate = null;
      reservedClientKey = null;
      await refundDailyQuota(d, k);
    }
    if (reservedCreditUid) {
      const uid = reservedCreditUid;
      reservedCreditUid = null;
      await refundUserCredit(uid);
    }
  };

  try {
    await ensureCuratedRecipesSeeded();
    const { youtubeUrl, rawText, model, forceRefresh } = req.body || {};
    const videoId = extractYouTubeVideoId(youtubeUrl);
    if (!videoId) {
      return res.status(400).json({
        code: 'INVALID_URL',
        message: '유효한 유튜브 영상 또는 쇼츠 링크를 입력해 주세요.',
      });
    }

    const existingDoc = await db.collection('recipes').doc(videoId).get();
    if (existingDoc.exists && !forceRefresh) {
      return res.json({
        recipe: existingDoc.data(),
        cached: true,
        billingSource: 'cache',
        usage: {
          model: 'cache',
          promptTokens: 0,
          outputTokens: 0,
          estimatedCostKrw: 0,
        },
      });
    }

    // Require authenticated Google user for any new (non-cached) video analysis
    const authResult = await verifyFirebaseUser(req);
    if (!authResult.ok) {
      return res.status(authResult.status).json({
        code: authResult.code,
        message:
          authResult.code === 'AUTH_REQUIRED'
            ? '신규 유튜브 영상 분석은 Google 로그인 후 이용할 수 있습니다.'
            : authResult.message,
      });
    }
    const decodedToken = authResult.user;

    const headerKey = typeof req.headers['x-gemini-api-key'] === 'string'
      ? req.headers['x-gemini-api-key'].trim()
      : '';
    const serverKey = (process.env.GEMINI_API_KEY || '').trim();
    const apiKey = headerKey || serverKey;
    if (!apiKey) {
      return res.status(400).json({
        code: 'MISSING_API_KEY',
        message: '신규 영상 분석에는 Gemini API 키가 필요합니다. 상단 [API 키] 버튼에 Google AI Studio 키를 입력해 주세요.',
      });
    }

    // Enforce global & per-user daily free quota first; fall back to paid credits if exhausted
    const usingServerKey = !headerKey && Boolean(serverKey);
    if (usingServerKey) {
      const userQuotaKey = `uid_${decodedToken.uid}`;
      const quota = await reserveDailyQuota(userQuotaKey);
      if (quota.ok) {
        reservedDate = quota.date;
        reservedClientKey = userQuotaKey;
        billingSource = 'free_daily';
      } else {
        const creditDeduction = await deductUserCredit(decodedToken.uid);
        if (creditDeduction.ok) {
          reservedCreditUid = decodedToken.uid;
          billingSource = 'paid_credit';
        } else {
          const msg =
            quota.reason === 'DAILY_GLOBAL_LIMIT'
              ? `오늘의 무료 신규 영상 분석 한도(${DAILY_GLOBAL_LIMIT}건)가 모두 소진되었습니다. 크레딧을 충전하면 대기 없이 바로 분석할 수 있어요!`
              : `오늘 무료 분석(${DAILY_USER_LIMIT}편)을 모두 사용했습니다. 크레딧을 충전하거나 내일 자정(KST)에 다시 이용해 주세요!`;
          return res.status(402).json({
            code: 'CREDITS_REQUIRED',
            quotaReason: quota.reason,
            canPurchaseCredits: true,
            message: msg,
          });
        }
      }
    }

    const selectedModel = ALLOWED_MODELS[model] ? model : DEFAULT_MODEL;
    const oembed = await fetchYouTubeOEmbed(videoId);
    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const trimmedRawText = typeof rawText === 'string' ? rawText.trim().slice(0, 15000) : '';
    const useTextOnly = trimmedRawText.length >= 25;

    const instructionPrompt = [
      '당신은 유튜브 요리 영상에서 잡담, 광고, 인트로를 모두 걷어내고 주방에서 스마트폰으로 바로 보며 요리할 수 있는 실전 요리 레시피로 정리하는 전문 셰프 어시스턴트입니다.',
      `참고 영상 제목: ${oembed.title || '(알 수 없음)'}`,
      `참고 채널명: ${oembed.channelName}`,
      '규칙:',
      '1. 모든 텍스트는 자연스러운 한국어로 작성하세요.',
      '2. 재료 계량(amount)은 인분 조절이 가능하도록 숫자(예: 0.5, 1, 200)와 단위(unit)를 분리하세요. 약간/적당량만 amount를 null로 두세요.',
      '3. 조리 단계(steps)는 주방에서 한눈에 읽을 수 있도록 1~2문장으로 핵심 동작·불 세기·시간을 명확히 적으세요. 단계에 재료 양을 언급할 때는 숫자와 단위를 붙여 적으세요(예: 물 600ml, 간장 2큰술).',
      '4. 끓이기, 볶기, 삶기, 재우기, 오븐/에어프라이어 등 대기 시간이 언급되면 반드시 timerSeconds(초)를 채우세요.',
      '5. 영상에서 각 단계가 시작되는 시점(timestampSeconds)을 초 단위로 추정해 채우세요.',
    ].join('\n');

    const parts = useTextOnly
      ? [
          {
            text: `${instructionPrompt}\n\n아래는 사용자가 제공한 영상 설명란/자막/레시피 텍스트입니다. 이를 바탕으로 정확한 JSON 레시피를 추출하세요:\n\n${trimmedRawText}`,
          },
        ]
      : [
          {
            fileData: {
              fileUri: canonicalUrl,
              mimeType: 'video/mp4',
            },
          },
          { text: instructionPrompt },
        ];

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${selectedModel}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
            responseSchema: RECIPE_RESPONSE_SCHEMA,
          },
        }),
        signal: AbortSignal.timeout(90000),
      }
    );

    const geminiJson = await geminiRes.json().catch(() => ({}));
    if (!geminiRes.ok) {
      await refundReservedUsage();
      const errMsg = geminiJson?.error?.message || `Gemini API 오류 (${geminiRes.status})`;
      return res.status(geminiRes.status === 400 || geminiRes.status === 401 || geminiRes.status === 403 ? 400 : 502).json({
        code: 'GEMINI_ERROR',
        message: `분석에 실패했습니다: ${errMsg}`,
      });
    }

    const candidateText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!candidateText) {
      await refundReservedUsage();
      return res.status(502).json({
        code: 'EMPTY_RESPONSE',
        message: '영상에서 레시피 정보를 추출하지 못했습니다. 설명란 텍스트를 함께 붙여넣어 다시 시도해 보세요.',
      });
    }

    let parsed;
    try {
      parsed = JSON.parse(candidateText);
    } catch {
      await refundReservedUsage();
      return res.status(502).json({
        code: 'PARSE_ERROR',
        message: 'AI 응답을 레시피 형식으로 변환하지 못했습니다. 다시 시도해 주세요.',
      });
    }

    if (parsed?.isCookingVideo === false) {
      await refundReservedUsage();
      return res.status(422).json({
        code: 'NOT_COOKING_VIDEO',
        message: '요리·레시피 영상이 아닌 것 같아요. 실제 음식 만드는 유튜브 영상이나 쇼츠를 선택해 주세요!',
      });
    }

    const recipe = normalizeRecipe(
      parsed,
      videoId,
      oembed,
      useTextOnly ? 'gemini_text' : 'gemini_video'
    );

    if (recipe.steps.length === 0) {
      await refundReservedUsage();
      return res.status(422).json({
        code: 'NO_STEPS',
        message: '조리 순서를 찾지 못했습니다. 요리 영상 링크가 맞는지 확인하거나 설명란 텍스트를 함께 입력해 주세요.',
      });
    }

    await db.collection('recipes').doc(videoId).set(recipe);

    const promptTokens = Number(geminiJson?.usageMetadata?.promptTokenCount || 0);
    const outputTokens = Number(geminiJson?.usageMetadata?.candidatesTokenCount || 0);
    const pricing = ALLOWED_MODELS[selectedModel];
    const usdCost =
      (promptTokens / 1_000_000) * pricing.inputPerMillion +
      (outputTokens / 1_000_000) * pricing.outputPerMillion;
    const estimatedCostKrw = Math.round(usdCost * 1400 * 10) / 10;
    const [dailyQuota, wallet] = await Promise.all([
      getDailyQuotaSnapshot(),
      getUserWalletSnapshot(decodedToken.uid),
    ]);

    res.json({
      recipe,
      cached: false,
      billingSource,
      dailyQuota,
      wallet,
      usage: {
        model: selectedModel,
        promptTokens,
        outputTokens,
        estimatedCostKrw,
      },
    });
  } catch (err) {
    await refundReservedUsage();
    console.error('POST /api/analyze error:', err);
    res.status(500).json({
      code: 'SERVER_ERROR',
      message: '레시피 분석 중 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
    });
  }
});

// ============================================================================
// COMMUNITY RECIPE BOARD, COMMENTS, LIKES & CHEF FOLLOW SYSTEM
// ============================================================================
const COMMUNITY_CATEGORIES = ['한식', '양식', '중식', '일식', '분식', '다이어트', '디저트', '기타'];

const SEED_CHEF_PROFILES = [
  {
    uid: 'chef_heesoo_official',
    displayName: '희수 셰프',
    photoURL: '/pixel-art/heesu/win_0.png',
    bio: '잡담 없이 딱 떨어지는 집밥 원터치 레시피를 공유합니다. 팔로우하고 새 레시피 받아보세요!',
    followerCount: 12,
    followingCount: 1,
    postCount: 1,
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
  },
  {
    uid: 'chef_solo_kitchen',
    displayName: '자취요리 연구소',
    photoURL: '',
    bio: '전자레인지·원팬 10분 컷 자취 레시피 전문 🍳 설거지 최소화가 목표입니다.',
    followerCount: 8,
    followingCount: 1,
    postCount: 1,
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
  },
];

const SEED_COMMUNITY_POSTS = [
  {
    id: 'seed_heesoo_butter_soy_egg',
    authorId: 'chef_heesoo_official',
    authorName: '희수 셰프',
    authorPhotoURL: '/pixel-art/heesu/win_0.png',
    title: '5분 컷 바삭 노른자 버터간장 계란밥',
    summary: '버터를 약불에 태우듯 녹여 고소한 풍미를 끌어올리고 반숙 계란과 쯔유를 얹는 실패 없는 한 그릇.',
    category: '한식',
    difficulty: '쉬움',
    baseServings: 1,
    prepMinutes: 5,
    coverImage: '',
    youtubeUrl: '',
    ingredients: [
      { name: '따뜻한 밥', amount: 1, unit: '공기', note: '210g 기준', essential: true, coupangQuery: '햇반 즉석밥' },
      { name: '계란', amount: 2, unit: '개', note: '신선한 특란 추천', essential: true, coupangQuery: '신선 특란' },
      { name: '무염 버터', amount: 15, unit: 'g', note: '약 1큰술', essential: true, coupangQuery: '이즈니 무염버터' },
      { name: '진간장 또는 쯔유', amount: 1.5, unit: '큰술', note: '간장 사용 시 설탕 약간 추가', essential: true, coupangQuery: '쯔유' },
      { name: '쪽파 또는 대파', amount: 1, unit: '큰술', note: '송송 썰기', essential: false, coupangQuery: '쪽파' },
      { name: '조미김', amount: 1, unit: '봉', note: '부숴서 토핑', essential: false, coupangQuery: '도시락 김' },
    ],
    steps: [
      { order: 1, title: '버터 브라운 향 내기', instruction: '작은 팬에 무염 버터 15g을 올리고 약불에서 40초간 보글보글 녹여 고소한 헤이즐넛 향이 나게 합니다.', timerSeconds: 40, timestampSeconds: null, tip: '센 불에 올리면 바로 타버리니 약불을 유지하세요.' },
      { order: 2, title: '테두리 바삭 반숙 프라이', instruction: '계란 2개를 깨 넣고 뚜껑 없이 중약불에서 2분간 익혀 흰자 테두리만 바삭하게 만듭니다.', timerSeconds: 120, timestampSeconds: null, tip: '노른자는 터뜨리지 않고 살려야 밥과 비빌 때 녹진해요.' },
      { order: 3, title: '밥 위에 얹고 간장·김 마무리', instruction: '따뜻한 밥 위에 계란과 팬에 남은 버터를 붓고 간장 1.5큰술, 송송 썬 파, 부순 김을 올려 완성합니다.', timerSeconds: null, timestampSeconds: null, tip: '참기름 0.5작은술과 통깨를 더하면 풍미가 2배 올라갑니다.' },
    ],
    likeCount: 14,
    commentCount: 1,
    createdAt: '2026-12-15T09:00:00.000Z',
    updatedAt: '2026-12-15T09:00:00.000Z',
  },
  {
    id: 'seed_solo_onepan_cream_udon',
    authorId: 'chef_solo_kitchen',
    authorName: '자취요리 연구소',
    authorPhotoURL: '',
    title: '설거지 1개! 원팬 명란 크림 우동',
    summary: '우유와 치즈만으로 꾸덕한 크림 소스를 만들고 우동면을 바로 끓여내는 10분 원팬 레시피.',
    category: '일식',
    difficulty: '쉬움',
    baseServings: 1,
    prepMinutes: 10,
    coverImage: '',
    youtubeUrl: '',
    ingredients: [
      { name: '냉동 우동면', amount: 1, unit: '개', note: '사누끼 면 추천', essential: true, coupangQuery: '냉동 사누끼 우동면' },
      { name: '우유', amount: 250, unit: 'ml', note: '생크림 50ml 섞으면 더 꾸덕함', essential: true, coupangQuery: '우유' },
      { name: '저염 명란젓', amount: 1, unit: '큰술', note: '껍질 제거 후 알만 사용', essential: true, coupangQuery: '저염 백명란' },
      { name: '슬라이스 체다치즈', amount: 1, unit: '장', note: '', essential: true, coupangQuery: '체다 슬라이스 치즈' },
      { name: '다진 마늘', amount: 0.5, unit: '큰술', note: '', essential: true, coupangQuery: '다진마늘' },
      { name: '버터 또는 올리브유', amount: 1, unit: '큰술', note: '', essential: true, coupangQuery: '올리브유' },
    ],
    steps: [
      { order: 1, title: '마늘향 기름 뽑기', instruction: '팬에 버터 1큰술과 다진 마늘 0.5큰술을 넣고 약불에서 1분간 향이 올라올 때까지 볶습니다.', timerSeconds: 60, timestampSeconds: null, tip: '마늘이 갈색으로 변하기 전에 바로 우유를 부어야 쓴맛이 안 납니다.' },
      { order: 2, title: '우유·치즈에 우동면 바로 끓이기', instruction: '우유 250ml와 체다치즈 1장, 냉동 우동면을 넣고 중불에서 4분간 저어가며 면을 풀고 졸입니다.', timerSeconds: 240, timestampSeconds: null, tip: '면을 따로 삶을 필요 없이 우유에 바로 넣으면 전분이 소스를 꾸덕하게 잡아줍니다.' },
      { order: 3, title: '불 끄고 명란 비비기', instruction: '소스가 걸쭉해지면 불을 끄고 명란 1큰술을 넣어 잔열로 30초간 가볍게 섞어 접시에 담습니다.', timerSeconds: 30, timestampSeconds: null, tip: '명란은 센 불에 끓이면 퍽퍽해지니 꼭 불을 끈 뒤 섞으세요!' },
    ],
    likeCount: 9,
    commentCount: 0,
    createdAt: '2026-12-16T11:30:00.000Z',
    updatedAt: '2026-12-16T11:30:00.000Z',
  },
];

const SEED_COMMUNITY_COMMENTS = [
  {
    id: 'seed_comment_1',
    postId: 'seed_heesoo_butter_soy_egg',
    authorId: 'chef_solo_kitchen',
    authorName: '자취요리 연구소',
    authorPhotoURL: '',
    content: '버터 40초 타이머 딱 맞추니까 진짜 고소하고 안 탔어요! 2인분으로 늘려서 계란 4개로 먹었는데 최고 👍',
    likeCount: 3,
    createdAt: '2026-12-16T12:00:00.000Z',
  },
];

let communitySeedPromise = null;
async function ensureCommunitySeeded() {
  if (!communitySeedPromise) {
    communitySeedPromise = (async () => {
      try {
        const snap = await db.collection('communityPosts').limit(1).get();
        if (!snap.empty) return;
        const batch = db.batch();
        for (const p of SEED_CHEF_PROFILES) {
          batch.set(db.collection('userProfiles').doc(p.uid), p, { merge: true });
        }
        for (const post of SEED_COMMUNITY_POSTS) {
          batch.set(db.collection('communityPosts').doc(post.id), post);
        }
        for (const c of SEED_COMMUNITY_COMMENTS) {
          batch.set(db.collection('communityComments').doc(c.id), c);
        }
        await batch.commit();
      } catch (err) {
        console.error('Community seed failed:', err?.message || err);
        communitySeedPromise = null;
      }
    })();
  }
  return communitySeedPromise;
}

async function getOptionalFirebaseUser(req) {
  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  if (!authHeader.startsWith('Bearer ')) return null;
  try {
    const idToken = authHeader.slice('Bearer '.length).trim();
    return await adminAuth.verifyIdToken(idToken);
  } catch {
    return null;
  }
}

async function ensureUserProfile(decodedToken) {
  const uid = decodedToken.uid;
  const ref = db.collection('userProfiles').doc(uid);
  const snap = await ref.get();
  const fallbackName =
    (typeof decodedToken.name === 'string' && decodedToken.name.trim()) ||
    (typeof decodedToken.email === 'string' ? decodedToken.email.split('@')[0] : '') ||
    '쿡컷 셰프';
  const fallbackPhoto = typeof decodedToken.picture === 'string' ? decodedToken.picture : '';
  const nowIso = new Date().toISOString();

  if (!snap.exists) {
    const profile = {
      uid,
      displayName: fallbackName.slice(0, 30),
      photoURL: fallbackPhoto.slice(0, 400),
      bio: '',
      followerCount: 0,
      followingCount: 0,
      postCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await ref.set(profile);
    return profile;
  }
  const existing = snap.data() || {};
  return {
    uid,
    displayName: existing.displayName || fallbackName.slice(0, 30),
    photoURL: existing.photoURL ?? fallbackPhoto.slice(0, 400),
    bio: existing.bio || '',
    followerCount: Number(existing.followerCount || 0),
    followingCount: Number(existing.followingCount || 0),
    postCount: Number(existing.postCount || 0),
    createdAt: existing.createdAt || nowIso,
    updatedAt: existing.updatedAt || nowIso,
  };
}

function sanitizeCoverImage(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https:\/\/[^\s]{5,400}$/.test(trimmed)) return trimmed;
  if (
    /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed) &&
    trimmed.length <= 460000
  ) {
    return trimmed;
  }
  return '';
}

function validateCommunityPostPayload(body) {
  const title = clampString(body?.title, 100, '');
  if (title.length < 2) {
    return { ok: false, message: '요리 제목을 2자 이상 입력해 주세요.' };
  }
  const summary = clampString(body?.summary, 260, '');
  const category = COMMUNITY_CATEGORIES.includes(body?.category) ? body.category : '한식';
  const validDifficulties = ['쉬움', '보통', '도전'];
  const difficulty = validDifficulties.includes(body?.difficulty) ? body.difficulty : '쉬움';

  const baseServingsNum = Number(body?.baseServings);
  const baseServings =
    Number.isFinite(baseServingsNum) && baseServingsNum >= 0.5 && baseServingsNum <= 20
      ? Math.round(baseServingsNum * 2) / 2
      : 2;

  const prepMinutesNum = Number(body?.prepMinutes);
  const prepMinutes =
    Number.isFinite(prepMinutesNum) && prepMinutesNum >= 1 && prepMinutesNum <= 480
      ? Math.round(prepMinutesNum)
      : 15;

  const rawYt = typeof body?.youtubeUrl === 'string' ? body.youtubeUrl.trim() : '';
  let youtubeUrl = '';
  if (rawYt) {
    const vid = extractYouTubeVideoId(rawYt);
    if (!vid) {
      return { ok: false, message: '참고 유튜브 링크 형식이 올바르지 않습니다. (비워두셔도 됩니다)' };
    }
    youtubeUrl = `https://www.youtube.com/watch?v=${vid}`;
  }

  const coverImage = sanitizeCoverImage(body?.coverImage);

  const ingredients = Array.isArray(body?.ingredients)
    ? body.ingredients
        .slice(0, 40)
        .map((item) => {
          const name = clampString(item?.name, 60, '');
          const parsedAmount =
            item?.amount === null || item?.amount === '' || item?.amount === undefined
              ? null
              : Number(item.amount);
          return {
            name,
            amount: Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : null,
            unit: clampString(item?.unit, 20, ''),
            note: clampString(item?.note, 80, ''),
            essential: item?.essential !== false,
            coupangQuery: clampString(item?.coupangQuery || name, 60, ''),
          };
        })
        .filter((i) => i.name.length > 0)
    : [];

  if (ingredients.length === 0) {
    return { ok: false, message: '최소 1개 이상의 재료를 입력해 주세요.' };
  }

  const steps = Array.isArray(body?.steps)
    ? body.steps
        .slice(0, 30)
        .map((step, idx) => {
          const timerSec = Number(step?.timerSeconds);
          const tsSec = Number(step?.timestampSeconds);
          return {
            order: idx + 1,
            title: clampString(step?.title, 60, `${idx + 1}단계`),
            instruction: clampString(step?.instruction, 320, ''),
            timerSeconds:
              Number.isFinite(timerSec) && timerSec > 0
                ? Math.min(Math.round(timerSec), 14400)
                : null,
            timestampSeconds:
              Number.isFinite(tsSec) && tsSec >= 0 ? Math.min(Math.round(tsSec), 36000) : null,
            tip: clampString(step?.tip, 180, ''),
          };
        })
        .filter((s) => s.instruction.length > 0)
    : [];

  if (steps.length === 0) {
    return { ok: false, message: '최소 1개 이상의 조리 단계를 입력해 주세요.' };
  }

  return {
    ok: true,
    data: {
      title,
      summary: summary || `${title} 실전 원터치 레시피입니다.`,
      category,
      difficulty,
      baseServings,
      prepMinutes,
      coverImage,
      youtubeUrl,
      ingredients,
      steps,
    },
  };
}

// List community recipe posts
app.get('/api/community/posts', async (req, res) => {
  const sort = req.query.sort === 'popular' ? 'popular' : 'latest';
  const feed = ['all', 'following', 'mine'].includes(String(req.query.feed))
    ? String(req.query.feed)
    : 'all';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const authorIdFilter = typeof req.query.authorId === 'string' ? req.query.authorId.trim() : '';

  const viewer = await getOptionalFirebaseUser(req);
  const viewerUid = viewer?.uid || null;

  try {
    await ensureCommunitySeeded();

    let followingSet = new Set();
    if (viewerUid) {
      const fSnap = await db
        .collection('userFollows')
        .where('followerUid', '==', viewerUid)
        .limit(200)
        .get();
      followingSet = new Set(fSnap.docs.map((d) => String(d.data()?.targetUid || '')));
    }

    if (feed === 'following' && !viewerUid) {
      return res.json({ posts: [], requiresAuth: true });
    }
    if (feed === 'mine' && !viewerUid) {
      return res.json({ posts: [], requiresAuth: true });
    }

    const snap = await db.collection('communityPosts').limit(100).get();
    let posts = snap.docs.map((d) => d.data()).filter(Boolean);

    if (category && category !== '전체') {
      posts = posts.filter((p) => p.category === category);
    }
    if (authorIdFilter) {
      posts = posts.filter((p) => p.authorId === authorIdFilter);
    }
    if (feed === 'following') {
      posts = posts.filter((p) => followingSet.has(p.authorId));
    } else if (feed === 'mine' && viewerUid) {
      posts = posts.filter((p) => p.authorId === viewerUid);
    }

    if (sort === 'popular') {
      posts.sort(
        (a, b) =>
          Number(b.likeCount || 0) - Number(a.likeCount || 0) ||
          String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );
    } else {
      posts.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    }

    posts = posts.slice(0, 40);

    let likedSet = new Set();
    if (viewerUid && posts.length > 0) {
      const likeRefs = posts.map((p) => db.collection('communityLikes').doc(`${p.id}_${viewerUid}`));
      const likeSnaps = await db.getAll(...likeRefs);
      likedSet = new Set(
        likeSnaps.filter((s) => s.exists).map((s) => String(s.data()?.postId || ''))
      );
    }

    const enriched = posts.map((p) => ({
      ...p,
      likeCount: Number(p.likeCount || 0),
      commentCount: Number(p.commentCount || 0),
      viewerLiked: likedSet.has(p.id),
      viewerFollowingAuthor: followingSet.has(p.authorId),
    }));

    res.json({ posts: enriched });
  } catch (err) {
    console.error('GET /api/community/posts error (falling back to seed):', err?.message || err);
    let fallback = SEED_COMMUNITY_POSTS.map((p) => ({
      ...p,
      viewerLiked: false,
      viewerFollowingAuthor: false,
    }));
    if (category && category !== '전체') {
      fallback = fallback.filter((p) => p.category === category);
    }
    if (feed === 'following' || feed === 'mine') {
      fallback = [];
    }
    res.json({ posts: fallback });
  }
});

// Get single community post + comments + author profile
app.get('/api/community/posts/:postId', async (req, res) => {
  const postId = String(req.params.postId || '').trim();
  if (!postId || postId.length > 80) {
    return res.status(400).json({ message: '잘못된 게시글 ID입니다.' });
  }

  const viewer = await getOptionalFirebaseUser(req);
  const viewerUid = viewer?.uid || null;

  try {
    await ensureCommunitySeeded();
    const postSnap = await db.collection('communityPosts').doc(postId).get();
    if (!postSnap.exists) {
      return res.status(404).json({ message: '레시피 글을 찾을 수 없습니다.' });
    }
    const post = postSnap.data();

    const [commentsSnap, authorSnap, likeSnap, followSnap] = await Promise.all([
      db.collection('communityComments').where('postId', '==', postId).limit(100).get(),
      db.collection('userProfiles').doc(post.authorId).get(),
      viewerUid
        ? db.collection('communityLikes').doc(`${postId}_${viewerUid}`).get()
        : Promise.resolve({ exists: false }),
      viewerUid && viewerUid !== post.authorId
        ? db.collection('userFollows').doc(`${viewerUid}_${post.authorId}`).get()
        : Promise.resolve({ exists: false }),
    ]);

    let comments = commentsSnap.docs
      .map((d) => d.data())
      .filter(Boolean)
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));

    let commentLikedSet = new Set();
    if (viewerUid && comments.length > 0) {
      const cLikeRefs = comments.map((c) =>
        db.collection('commentLikes').doc(`${c.id}_${viewerUid}`)
      );
      const cLikeSnaps = await db.getAll(...cLikeRefs);
      commentLikedSet = new Set(
        cLikeSnaps.filter((s) => s.exists).map((s) => String(s.data()?.commentId || ''))
      );
    }

    comments = comments.map((c) => ({
      ...c,
      likeCount: Number(c.likeCount || 0),
      viewerLiked: commentLikedSet.has(c.id),
    }));

    const authorProfile = authorSnap.exists
      ? authorSnap.data()
      : {
          uid: post.authorId,
          displayName: post.authorName,
          photoURL: post.authorPhotoURL || '',
          bio: '',
          followerCount: 0,
          followingCount: 0,
          postCount: 1,
          createdAt: post.createdAt,
          updatedAt: post.updatedAt,
        };

    res.json({
      post: {
        ...post,
        likeCount: Number(post.likeCount || 0),
        commentCount: Number(post.commentCount || 0),
        viewerLiked: Boolean(likeSnap.exists),
        viewerFollowingAuthor: Boolean(followSnap.exists),
      },
      comments,
      authorProfile,
    });
  } catch (err) {
    const seedPost = SEED_COMMUNITY_POSTS.find((p) => p.id === postId);
    if (seedPost) {
      const authorProfile =
        SEED_CHEF_PROFILES.find((u) => u.uid === seedPost.authorId) || SEED_CHEF_PROFILES[0];
      const comments = SEED_COMMUNITY_COMMENTS.filter((c) => c.postId === postId).map((c) => ({
        ...c,
        viewerLiked: false,
      }));
      return res.json({
        post: { ...seedPost, viewerLiked: false, viewerFollowingAuthor: false },
        comments,
        authorProfile,
      });
    }
    console.error('GET /api/community/posts/:postId error:', err?.message || err);
    res.status(500).json({ message: '게시글을 불러오지 못했습니다.' });
  }
});

// Create new community recipe post
app.post('/api/community/posts', async (req, res) => {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const validated = validateCommunityPostPayload(req.body);
  if (!validated.ok) {
    return res.status(400).json({ message: validated.message });
  }

  try {
    const profile = await ensureUserProfile(authResult.user);
    const postId = `p_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const nowIso = new Date().toISOString();

    const post = {
      id: postId,
      authorId: profile.uid,
      authorName: profile.displayName,
      authorPhotoURL: profile.photoURL,
      ...validated.data,
      likeCount: 0,
      commentCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const postRef = db.collection('communityPosts').doc(postId);
    const profileRef = db.collection('userProfiles').doc(profile.uid);
    await db.runTransaction(async (tx) => {
      const pSnap = await tx.get(profileRef);
      const prevCount = Number(pSnap.data()?.postCount || 0);
      tx.set(postRef, post);
      tx.set(
        profileRef,
        { postCount: prevCount + 1, updatedAt: nowIso },
        { merge: true }
      );
    });

    res.status(201).json({
      post: { ...post, viewerLiked: false, viewerFollowingAuthor: false },
    });
  } catch (err) {
    console.error('POST /api/community/posts error:', err);
    res.status(500).json({ message: '레시피 글을 등록하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
});

// Edit own community recipe post
app.put('/api/community/posts/:postId', async (req, res) => {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const postId = String(req.params.postId || '').trim();
  const validated = validateCommunityPostPayload(req.body);
  if (!validated.ok) {
    return res.status(400).json({ message: validated.message });
  }

  try {
    const postRef = db.collection('communityPosts').doc(postId);
    const snap = await postRef.get();
    if (!snap.exists) {
      return res.status(404).json({ message: '수정할 레시피 글을 찾을 수 없습니다.' });
    }
    const existing = snap.data();
    if (existing.authorId !== authResult.user.uid) {
      return res.status(403).json({ message: '본인이 작성한 글만 수정할 수 있습니다.' });
    }

    const nowIso = new Date().toISOString();
    const updated = {
      ...existing,
      ...validated.data,
      updatedAt: nowIso,
    };
    await postRef.set(updated);

    res.json({ post: updated });
  } catch (err) {
    console.error('PUT /api/community/posts/:postId error:', err);
    res.status(500).json({ message: '레시피 글을 수정하지 못했습니다.' });
  }
});

// Delete own community recipe post
app.delete('/api/community/posts/:postId', async (req, res) => {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const postId = String(req.params.postId || '').trim();
  try {
    const postRef = db.collection('communityPosts').doc(postId);
    const profileRef = db.collection('userProfiles').doc(authResult.user.uid);
    const result = await db.runTransaction(async (tx) => {
      const [postSnap, profSnap] = await Promise.all([tx.get(postRef), tx.get(profileRef)]);
      if (!postSnap.exists) return { status: 404, message: '게시글을 찾을 수 없습니다.' };
      if (postSnap.data()?.authorId !== authResult.user.uid) {
        return { status: 403, message: '본인이 작성한 글만 삭제할 수 있습니다.' };
      }
      tx.delete(postRef);
      if (profSnap.exists) {
        tx.update(profileRef, {
          postCount: Math.max(0, Number(profSnap.data()?.postCount || 0) - 1),
          updatedAt: new Date().toISOString(),
        });
      }
      return { status: 200 };
    });

    if (result.status !== 200) {
      return res.status(result.status).json({ message: result.message });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/community/posts/:postId error:', err);
    res.status(500).json({ message: '게시글을 삭제하지 못했습니다.' });
  }
});

// Toggle like (추천) on a community post
app.post('/api/community/posts/:postId/like', async (req, res) => {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const postId = String(req.params.postId || '').trim();
  const uid = authResult.user.uid;
  const postRef = db.collection('communityPosts').doc(postId);
  const likeRef = db.collection('communityLikes').doc(`${postId}_${uid}`);

  try {
    const outcome = await db.runTransaction(async (tx) => {
      const [postSnap, likeSnap] = await Promise.all([tx.get(postRef), tx.get(likeRef)]);
      if (!postSnap.exists) return { notFound: true };

      const currentCount = Number(postSnap.data()?.likeCount || 0);
      if (likeSnap.exists) {
        const nextCount = Math.max(0, currentCount - 1);
        tx.delete(likeRef);
        tx.update(postRef, { likeCount: nextCount });
        return { liked: false, likeCount: nextCount };
      }
      const nextCount = currentCount + 1;
      tx.set(likeRef, { postId, uid, createdAt: new Date().toISOString() });
      tx.update(postRef, { likeCount: nextCount });
      return { liked: true, likeCount: nextCount };
    });

    if (outcome.notFound) {
      return res.status(404).json({ message: '게시글을 찾을 수 없습니다.' });
    }
    res.json(outcome);
  } catch (err) {
    console.error('POST /api/community/posts/:postId/like error:', err);
    res.status(500).json({ message: '추천 처리에 실패했습니다.' });
  }
});

// Create comment on a community post
app.post('/api/community/posts/:postId/comments', async (req, res) => {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const postId = String(req.params.postId || '').trim();
  const content = clampString(req.body?.content, 500, '');
  if (!content) {
    return res.status(400).json({ message: '댓글 내용을 입력해 주세요.' });
  }

  try {
    const profile = await ensureUserProfile(authResult.user);
    const commentId = `c_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const comment = {
      id: commentId,
      postId,
      authorId: profile.uid,
      authorName: profile.displayName,
      authorPhotoURL: profile.photoURL,
      content,
      likeCount: 0,
      createdAt: nowIso,
    };

    const postRef = db.collection('communityPosts').doc(postId);
    const commentRef = db.collection('communityComments').doc(commentId);

    const outcome = await db.runTransaction(async (tx) => {
      const postSnap = await tx.get(postRef);
      if (!postSnap.exists) return { notFound: true };
      const nextCount = Number(postSnap.data()?.commentCount || 0) + 1;
      tx.set(commentRef, comment);
      tx.update(postRef, { commentCount: nextCount });
      return { commentCount: nextCount };
    });

    if (outcome.notFound) {
      return res.status(404).json({ message: '게시글을 찾을 수 없습니다.' });
    }

    res.status(201).json({
      comment: { ...comment, viewerLiked: false },
      commentCount: outcome.commentCount,
    });
  } catch (err) {
    console.error('POST /api/community/posts/:postId/comments error:', err);
    res.status(500).json({ message: '댓글을 등록하지 못했습니다.' });
  }
});

// Delete comment (by comment author or post author)
app.delete('/api/community/posts/:postId/comments/:commentId', async (req, res) => {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const postId = String(req.params.postId || '').trim();
  const commentId = String(req.params.commentId || '').trim();
  const uid = authResult.user.uid;

  try {
    const postRef = db.collection('communityPosts').doc(postId);
    const commentRef = db.collection('communityComments').doc(commentId);

    const result = await db.runTransaction(async (tx) => {
      const [postSnap, commentSnap] = await Promise.all([tx.get(postRef), tx.get(commentRef)]);
      if (!commentSnap.exists) return { status: 404, message: '댓글을 찾을 수 없습니다.' };
      const commentData = commentSnap.data();
      if (commentData.postId !== postId) {
        return { status: 404, message: '댓글을 찾을 수 없습니다.' };
      }
      const postAuthorId = postSnap.exists ? postSnap.data()?.authorId : '';
      if (commentData.authorId !== uid && postAuthorId !== uid) {
        return { status: 403, message: '본인이 작성한 댓글만 삭제할 수 있습니다.' };
      }
      tx.delete(commentRef);
      let nextCount = 0;
      if (postSnap.exists) {
        nextCount = Math.max(0, Number(postSnap.data()?.commentCount || 0) - 1);
        tx.update(postRef, { commentCount: nextCount });
      }
      return { status: 200, commentCount: nextCount };
    });

    if (result.status !== 200) {
      return res.status(result.status).json({ message: result.message });
    }
    res.json({ ok: true, commentCount: result.commentCount });
  } catch (err) {
    console.error('DELETE comment error:', err);
    res.status(500).json({ message: '댓글을 삭제하지 못했습니다.' });
  }
});

// Toggle like (추천) on a comment
app.post('/api/community/comments/:commentId/like', async (req, res) => {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const commentId = String(req.params.commentId || '').trim();
  const uid = authResult.user.uid;
  const commentRef = db.collection('communityComments').doc(commentId);
  const likeRef = db.collection('commentLikes').doc(`${commentId}_${uid}`);

  try {
    const outcome = await db.runTransaction(async (tx) => {
      const [commentSnap, likeSnap] = await Promise.all([tx.get(commentRef), tx.get(likeRef)]);
      if (!commentSnap.exists) return { notFound: true };
      const currentCount = Number(commentSnap.data()?.likeCount || 0);
      if (likeSnap.exists) {
        const nextCount = Math.max(0, currentCount - 1);
        tx.delete(likeRef);
        tx.update(commentRef, { likeCount: nextCount });
        return { liked: false, likeCount: nextCount };
      }
      const nextCount = currentCount + 1;
      tx.set(likeRef, { commentId, uid, createdAt: new Date().toISOString() });
      tx.update(commentRef, { likeCount: nextCount });
      return { liked: true, likeCount: nextCount };
    });

    if (outcome.notFound) {
      return res.status(404).json({ message: '댓글을 찾을 수 없습니다.' });
    }
    res.json(outcome);
  } catch (err) {
    console.error('POST comment like error:', err);
    res.status(500).json({ message: '댓글 추천 처리에 실패했습니다.' });
  }
});

// Get Chef Profile + authored posts + follow status
app.get('/api/users/:uid/profile', async (req, res) => {
  const targetUid = String(req.params.uid || '').trim();
  if (!targetUid || targetUid.length > 128) {
    return res.status(400).json({ message: '올바른 사용자 ID가 아닙니다.' });
  }

  const viewer = await getOptionalFirebaseUser(req);
  const viewerUid = viewer?.uid || null;

  try {
    await ensureCommunitySeeded();
    const [profileSnap, postsSnap, followSnap] = await Promise.all([
      db.collection('userProfiles').doc(targetUid).get(),
      db.collection('communityPosts').where('authorId', '==', targetUid).limit(30).get(),
      viewerUid && viewerUid !== targetUid
        ? db.collection('userFollows').doc(`${viewerUid}_${targetUid}`).get()
        : Promise.resolve({ exists: false }),
    ]);

    const posts = postsSnap.docs
      .map((d) => d.data())
      .filter(Boolean)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    let profile;
    if (profileSnap.exists) {
      profile = profileSnap.data();
    } else if (viewerUid === targetUid && viewer) {
      profile = await ensureUserProfile(viewer);
    } else if (posts.length > 0) {
      profile = {
        uid: targetUid,
        displayName: posts[0].authorName || '쿡컷 셰프',
        photoURL: posts[0].authorPhotoURL || '',
        bio: '',
        followerCount: 0,
        followingCount: 0,
        postCount: posts.length,
        createdAt: posts[0].createdAt,
        updatedAt: posts[0].updatedAt,
      };
    } else {
      return res.status(404).json({ message: '프로필을 찾을 수 없습니다.' });
    }

    res.json({
      profile: {
        ...profile,
        followerCount: Number(profile.followerCount || 0),
        followingCount: Number(profile.followingCount || 0),
        postCount: Math.max(Number(profile.postCount || 0), posts.length),
      },
      posts,
      viewerFollowing: Boolean(followSnap.exists),
      isSelf: viewerUid === targetUid,
    });
  } catch (err) {
    const seedProfile = SEED_CHEF_PROFILES.find((u) => u.uid === targetUid);
    if (seedProfile) {
      const posts = SEED_COMMUNITY_POSTS.filter((p) => p.authorId === targetUid);
      return res.json({
        profile: seedProfile,
        posts,
        viewerFollowing: false,
        isSelf: false,
      });
    }
    console.error('GET /api/users/:uid/profile error:', err?.message || err);
    res.status(500).json({ message: '프로필을 불러오지 못했습니다.' });
  }
});

// Update own Chef Profile (displayName & bio)
app.patch('/api/users/me/profile', async (req, res) => {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  try {
    const existing = await ensureUserProfile(authResult.user);
    const nextName = clampString(req.body?.displayName, 30, existing.displayName);
    const nextBio =
      typeof req.body?.bio === 'string' ? req.body.bio.trim().slice(0, 140) : existing.bio;
    const nowIso = new Date().toISOString();

    const updated = {
      ...existing,
      displayName: nextName || existing.displayName,
      bio: nextBio,
      updatedAt: nowIso,
    };
    await db.collection('userProfiles').doc(existing.uid).set(updated, { merge: true });
    res.json({ profile: updated });
  } catch (err) {
    console.error('PATCH /api/users/me/profile error:', err);
    res.status(500).json({ message: '프로필을 수정하지 못했습니다.' });
  }
});

// Toggle follow / unfollow another Chef
app.post('/api/users/:uid/follow', async (req, res) => {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const targetUid = String(req.params.uid || '').trim();
  const followerUid = authResult.user.uid;
  if (!targetUid || targetUid === followerUid) {
    return res.status(400).json({ message: '자기 자신은 팔로우할 수 없습니다.' });
  }

  try {
    await ensureUserProfile(authResult.user);
    const followRef = db.collection('userFollows').doc(`${followerUid}_${targetUid}`);
    const targetRef = db.collection('userProfiles').doc(targetUid);
    const followerRef = db.collection('userProfiles').doc(followerUid);

    const outcome = await db.runTransaction(async (tx) => {
      const [followSnap, targetSnap, followerSnap] = await Promise.all([
        tx.get(followRef),
        tx.get(targetRef),
        tx.get(followerRef),
      ]);

      const nowIso = new Date().toISOString();
      const targetFollowers = Number(targetSnap.data()?.followerCount || 0);
      const myFollowing = Number(followerSnap.data()?.followingCount || 0);

      if (followSnap.exists) {
        const nextTargetFollowers = Math.max(0, targetFollowers - 1);
        const nextMyFollowing = Math.max(0, myFollowing - 1);
        tx.delete(followRef);
        tx.set(
          targetRef,
          { uid: targetUid, followerCount: nextTargetFollowers, updatedAt: nowIso },
          { merge: true }
        );
        tx.set(
          followerRef,
          { uid: followerUid, followingCount: nextMyFollowing, updatedAt: nowIso },
          { merge: true }
        );
        return {
          following: false,
          followerCount: nextTargetFollowers,
          followingCount: nextMyFollowing,
        };
      }

      const nextTargetFollowers = targetFollowers + 1;
      const nextMyFollowing = myFollowing + 1;
      tx.set(followRef, { followerUid, targetUid, createdAt: nowIso });
      tx.set(
        targetRef,
        { uid: targetUid, followerCount: nextTargetFollowers, updatedAt: nowIso },
        { merge: true }
      );
      tx.set(
        followerRef,
        { uid: followerUid, followingCount: nextMyFollowing, updatedAt: nowIso },
        { merge: true }
      );
      return {
        following: true,
        followerCount: nextTargetFollowers,
        followingCount: nextMyFollowing,
      };
    });

    res.json(outcome);
  } catch (err) {
    console.error('POST /api/users/:uid/follow error:', err);
    res.status(500).json({ message: '팔로우 처리에 실패했습니다.' });
  }
});

// ============================================================================
// USER CONTENT REPORTING (POSTS & COMMENTS)
// ============================================================================
const REPORT_REASONS = [
  '스팸 / 광고성 게시물',
  '욕설 / 비하 / 혐오 표현',
  '요리와 무관한 콘텐츠',
  '저작권 / 도용 의심',
  '기타',
];

app.post('/api/community/reports', async (req, res) => {
  const authResult = await verifyFirebaseUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const targetType = req.body?.targetType === 'comment' ? 'comment' : req.body?.targetType === 'post' ? 'post' : '';
  const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId.trim() : '';
  const reason = REPORT_REASONS.includes(req.body?.reason) ? req.body.reason : '기타';
  const detail = clampString(req.body?.detail, 300, '');

  if (!targetType || !targetId || targetId.length > 100) {
    return res.status(400).json({ message: '신고 대상이 올바르지 않습니다.' });
  }

  try {
    const reporterUid = authResult.user.uid;
    const reporterEmail = authResult.user.email || '';

    // Prevent duplicate OPEN reports from same reporter on same target
    const existingSnap = await db
      .collection('communityReports')
      .where('targetId', '==', targetId)
      .where('reporterUid', '==', reporterUid)
      .limit(5)
      .get();
    if (existingSnap.docs.some((d) => d.data()?.status === 'OPEN')) {
      return res.status(409).json({ message: '이미 신고 접수된 항목입니다. 관리자가 확인 중입니다.' });
    }

    let postId = targetId;
    let targetTitle = '';
    let targetSnippet = '';
    let targetAuthorId = '';
    let targetAuthorName = '';

    if (targetType === 'post') {
      const postSnap = await db.collection('communityPosts').doc(targetId).get();
      if (!postSnap.exists) {
        return res.status(404).json({ message: '신고할 게시글을 찾을 수 없습니다.' });
      }
      const p = postSnap.data() || {};
      postId = p.id || targetId;
      targetTitle = String(p.title || '').slice(0, 100);
      targetSnippet = String(p.summary || '').slice(0, 180);
      targetAuthorId = String(p.authorId || '');
      targetAuthorName = String(p.authorName || '');
    } else {
      const commentSnap = await db.collection('communityComments').doc(targetId).get();
      if (!commentSnap.exists) {
        return res.status(404).json({ message: '신고할 댓글을 찾을 수 없습니다.' });
      }
      const c = commentSnap.data() || {};
      postId = String(c.postId || '');
      targetTitle = '댓글 신고';
      targetSnippet = String(c.content || '').slice(0, 200);
      targetAuthorId = String(c.authorId || '');
      targetAuthorName = String(c.authorName || '');
    }

    const reportId = `rep_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const report = {
      id: reportId,
      targetType,
      targetId,
      postId,
      targetTitle,
      targetSnippet,
      targetAuthorId,
      targetAuthorName,
      reporterUid,
      reporterEmail,
      reason,
      detail,
      status: 'OPEN',
      resolutionNote: '',
      resolvedBy: '',
      resolvedAt: '',
      createdAt: nowIso,
    };

    await db.collection('communityReports').doc(reportId).set(report);
    res.status(201).json({ ok: true, reportId, message: '신고가 정상적으로 접수되었습니다.' });
  } catch (err) {
    console.error('POST /api/community/reports error:', err);
    res.status(500).json({ message: '신고 접수 중 오류가 발생했습니다.' });
  }
});

// ============================================================================
// ADMIN CONSOLE API (/api/admin/* — Strictly verified via ADMIN_EMAILS)
// ============================================================================
async function writeAdminAuditLog(adminEmail, action, targetId, meta = {}) {
  try {
    const logId = `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    await db.collection('adminAuditLogs').doc(logId).set({
      id: logId,
      adminEmail,
      action,
      targetId,
      meta,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Admin audit log write failed:', err?.message || err);
  }
}

async function adminDeleteCommunityPost(postId, adminEmail) {
  const postRef = db.collection('communityPosts').doc(postId);
  const postSnap = await postRef.get();
  if (!postSnap.exists) return { found: false };
  const postData = postSnap.data() || {};

  // Delete post and decrement author's postCount atomically
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(postRef);
    if (!fresh.exists) return;
    tx.delete(postRef);
    if (postData.authorId) {
      const profRef = db.collection('userProfiles').doc(postData.authorId);
      const profSnap = await tx.get(profRef);
      if (profSnap.exists) {
        tx.update(profRef, {
          postCount: Math.max(0, Number(profSnap.data()?.postCount || 0) - 1),
          updatedAt: new Date().toISOString(),
        });
      }
    }
  });

  // Resolve any open reports referencing this post
  const repSnap = await db
    .collection('communityReports')
    .where('postId', '==', postId)
    .limit(50)
    .get();
  if (!repSnap.empty) {
    const batch = db.batch();
    const nowIso = new Date().toISOString();
    repSnap.docs.forEach((docSnap) => {
      if (docSnap.data()?.status === 'OPEN') {
        batch.update(docSnap.ref, {
          status: 'RESOLVED',
          resolvedBy: adminEmail,
          resolvedAt: nowIso,
          resolutionNote: '관리자에 의해 게시글 삭제됨',
        });
      }
    });
    await batch.commit();
  }

  await writeAdminAuditLog(adminEmail, 'DELETE_POST', postId, {
    title: postData.title || '',
    authorId: postData.authorId || '',
  });
  return { found: true };
}

async function adminDeleteCommunityComment(commentId, adminEmail) {
  const commentRef = db.collection('communityComments').doc(commentId);
  const commentSnap = await commentRef.get();
  if (!commentSnap.exists) return { found: false };
  const cData = commentSnap.data() || {};

  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(commentRef);
    if (!fresh.exists) return;
    tx.delete(commentRef);
    if (cData.postId) {
      const postRef = db.collection('communityPosts').doc(cData.postId);
      const postSnap = await tx.get(postRef);
      if (postSnap.exists) {
        tx.update(postRef, {
          commentCount: Math.max(0, Number(postSnap.data()?.commentCount || 0) - 1),
        });
      }
    }
  });

  const repSnap = await db
    .collection('communityReports')
    .where('targetId', '==', commentId)
    .limit(30)
    .get();
  if (!repSnap.empty) {
    const batch = db.batch();
    const nowIso = new Date().toISOString();
    repSnap.docs.forEach((docSnap) => {
      if (docSnap.data()?.status === 'OPEN') {
        batch.update(docSnap.ref, {
          status: 'RESOLVED',
          resolvedBy: adminEmail,
          resolvedAt: nowIso,
          resolutionNote: '관리자에 의해 댓글 삭제됨',
        });
      }
    });
    await batch.commit();
  }

  await writeAdminAuditLog(adminEmail, 'DELETE_COMMENT', commentId, {
    postId: cData.postId || '',
    authorId: cData.authorId || '',
  });
  return { found: true };
}

app.get('/api/admin/overview', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  try {
    const kstToday = getKstDateKey();
    const [
      ordersSnap,
      walletsSnap,
      postsSnap,
      reportsSnap,
      recipesSnap,
      profilesSnap,
      dailyQuota,
      coupangSummarySnap,
      coupangTodaySnap,
      coupangSettings,
    ] = await Promise.all([
      db.collection('paymentOrders').limit(300).get(),
      db.collection('userWallets').limit(300).get(),
      db.collection('communityPosts').limit(300).get(),
      db.collection('communityReports').limit(300).get(),
      db.collection('recipes').limit(300).get(),
      db.collection('userProfiles').limit(300).get(),
      getDailyQuotaSnapshot(),
      db.collection('coupangStats').doc('summary').get(),
      db.collection('coupangStats').doc(`daily_${kstToday}`).get(),
      getCoupangSettings(),
    ]);

    const orders = ordersSnap.docs.map((d) => d.data()).filter(Boolean);
    const doneOrders = orders.filter((o) => o.status === 'DONE');
    const liveRevenueKrw = doneOrders
      .filter((o) => o.isLive)
      .reduce((acc, o) => acc + Number(o.amount || 0), 0);
    const testRevenueKrw = doneOrders
      .filter((o) => !o.isLive)
      .reduce((acc, o) => acc + Number(o.amount || 0), 0);
    const totalCreditsSold = doneOrders.reduce((acc, o) => acc + Number(o.credits || 0), 0);

    const reports = reportsSnap.docs.map((d) => d.data()).filter(Boolean);
    const openReportsCount = reports.filter((r) => r.status === 'OPEN').length;

    const wallets = walletsSnap.docs.map((d) => d.data()).filter(Boolean);
    const totalRemainingCredits = wallets.reduce((acc, w) => acc + Number(w.credits || 0), 0);

    const coupangClicksTotal = Number(coupangSummarySnap.data()?.totalClicks || 0);
    const coupangClicksToday = Number(coupangTodaySnap.data()?.clicks || 0);
    const coupangActiveMode = getCoupangActiveMode(coupangSettings);

    res.json({
      adminEmail: authResult.user.email,
      isTossLive: IS_TOSS_LIVE,
      coupangActiveMode,
      stats: {
        liveRevenueKrw,
        testRevenueKrw,
        totalPaidOrders: doneOrders.length,
        totalOrdersCount: orders.length,
        totalCreditsSold,
        totalRemainingCredits,
        totalCommunityPosts: postsSnap.size,
        totalCachedRecipes: recipesSnap.size,
        totalProfiles: profilesSnap.size,
        openReportsCount,
        totalReportsCount: reports.length,
        coupangClicksTotal,
        coupangClicksToday,
      },
      dailyQuota,
    });
  } catch (err) {
    console.error('GET /api/admin/overview error:', err);
    res.status(500).json({ message: '관리자 통계를 불러오지 못했습니다.' });
  }
});

app.get('/api/admin/reports', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : 'ALL';

  try {
    const snap = await db.collection('communityReports').limit(200).get();
    let reports = snap.docs.map((d) => d.data()).filter(Boolean);
    if (['OPEN', 'RESOLVED', 'DISMISSED'].includes(statusFilter)) {
      reports = reports.filter((r) => r.status === statusFilter);
    }
    reports.sort((a, b) => {
      if (a.status === 'OPEN' && b.status !== 'OPEN') return -1;
      if (a.status !== 'OPEN' && b.status === 'OPEN') return 1;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
    res.json({ reports });
  } catch (err) {
    console.error('GET /api/admin/reports error:', err);
    res.status(500).json({ message: '신고 내역을 불러오지 못했습니다.' });
  }
});

app.patch('/api/admin/reports/:reportId', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const reportId = String(req.params.reportId || '').trim();
  const action = String(req.body?.action || '').trim(); // 'resolve' | 'dismiss' | 'resolve_and_delete'
  const note = clampString(req.body?.note, 200, '');
  const adminEmail = authResult.user.email || authResult.user.uid;

  if (!['resolve', 'dismiss', 'resolve_and_delete'].includes(action)) {
    return res.status(400).json({ message: '올바른 처리 액션이 아닙니다.' });
  }

  try {
    const repRef = db.collection('communityReports').doc(reportId);
    const repSnap = await repRef.get();
    if (!repSnap.exists) {
      return res.status(404).json({ message: '신고 내역을 찾을 수 없습니다.' });
    }
    const rep = repSnap.data() || {};

    if (action === 'resolve_and_delete') {
      if (rep.targetType === 'post' && rep.targetId) {
        await adminDeleteCommunityPost(rep.targetId, adminEmail);
      } else if (rep.targetType === 'comment' && rep.targetId) {
        await adminDeleteCommunityComment(rep.targetId, adminEmail);
      }
    }

    const nextStatus = action === 'dismiss' ? 'DISMISSED' : 'RESOLVED';
    const nowIso = new Date().toISOString();
    await repRef.update({
      status: nextStatus,
      resolvedBy: adminEmail,
      resolvedAt: nowIso,
      resolutionNote:
        note ||
        (action === 'resolve_and_delete'
          ? '콘텐츠 삭제 및 신고 처리 완료'
          : action === 'dismiss'
            ? '문제 없음(기각)'
            : '검토 완료'),
    });

    await writeAdminAuditLog(adminEmail, `REPORT_${action.toUpperCase()}`, reportId, {
      targetType: rep.targetType,
      targetId: rep.targetId,
    });

    res.json({ ok: true, status: nextStatus });
  } catch (err) {
    console.error('PATCH /api/admin/reports/:reportId error:', err);
    res.status(500).json({ message: '신고 처리 중 오류가 발생했습니다.' });
  }
});

app.get('/api/admin/posts', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  try {
    await ensureCommunitySeeded();
    const [postsSnap, reportsSnap] = await Promise.all([
      db.collection('communityPosts').limit(200).get(),
      db.collection('communityReports').where('status', '==', 'OPEN').limit(200).get(),
    ]);

    const openReportCountByPost = new Map();
    reportsSnap.docs.forEach((d) => {
      const pid = String(d.data()?.postId || '');
      if (pid) openReportCountByPost.set(pid, (openReportCountByPost.get(pid) || 0) + 1);
    });

    const posts = postsSnap.docs
      .map((d) => d.data())
      .filter(Boolean)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .map((p) => ({
        id: p.id,
        title: p.title,
        category: p.category,
        authorId: p.authorId,
        authorName: p.authorName,
        likeCount: Number(p.likeCount || 0),
        commentCount: Number(p.commentCount || 0),
        stepCount: Array.isArray(p.steps) ? p.steps.length : 0,
        openReportCount: openReportCountByPost.get(p.id) || 0,
        createdAt: p.createdAt,
      }));

    res.json({ posts });
  } catch (err) {
    console.error('GET /api/admin/posts error:', err);
    res.status(500).json({ message: '게시판 목록을 불러오지 못했습니다.' });
  }
});

app.delete('/api/admin/posts/:postId', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const postId = String(req.params.postId || '').trim();
  try {
    const result = await adminDeleteCommunityPost(postId, authResult.user.email || authResult.user.uid);
    if (!result.found) {
      return res.status(404).json({ message: '삭제할 게시글을 찾을 수 없습니다.' });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/admin/posts/:postId error:', err);
    res.status(500).json({ message: '게시글 삭제에 실패했습니다.' });
  }
});

app.delete('/api/admin/comments/:commentId', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const commentId = String(req.params.commentId || '').trim();
  try {
    const result = await adminDeleteCommunityComment(commentId, authResult.user.email || authResult.user.uid);
    if (!result.found) {
      return res.status(404).json({ message: '삭제할 댓글을 찾을 수 없습니다.' });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/admin/comments/:commentId error:', err);
    res.status(500).json({ message: '댓글 삭제에 실패했습니다.' });
  }
});

app.get('/api/admin/payments', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  try {
    const [ordersSnap, walletsSnap, profilesSnap] = await Promise.all([
      db.collection('paymentOrders').limit(200).get(),
      db.collection('userWallets').limit(200).get(),
      db.collection('userProfiles').limit(300).get(),
    ]);

    const profileMap = new Map();
    profilesSnap.docs.forEach((d) => {
      const p = d.data();
      if (p?.uid) profileMap.set(p.uid, p);
    });

    const orders = ordersSnap.docs
      .map((d) => d.data())
      .filter(Boolean)
      .sort((a, b) =>
        String(b.approvedAt || b.createdAt || '').localeCompare(String(a.approvedAt || a.createdAt || ''))
      )
      .map((o) => ({
        orderId: o.orderId,
        uid: o.uid,
        email: o.email || '',
        displayName: o.displayName || profileMap.get(o.uid)?.displayName || '회원',
        orderName: o.orderName || '',
        credits: Number(o.credits || 0),
        amount: Number(o.amount || 0),
        status: o.status || 'PENDING',
        method: o.method || '',
        isLive: Boolean(o.isLive),
        receiptUrl: o.receiptUrl || '',
        failMessage: o.failMessage || '',
        createdAt: o.createdAt || '',
        approvedAt: o.approvedAt || '',
      }));

    // Merge user profiles & wallets so admin can also grant credits to any active user
    const walletByUid = new Map();
    walletsSnap.docs.forEach((d) => {
      const w = d.data() || {};
      const uid = w.uid || d.id;
      walletByUid.set(uid, {
        uid,
        displayName: profileMap.get(uid)?.displayName || '',
        email: orders.find((o) => o.uid === uid)?.email || '',
        credits: Number(w.credits || 0),
        totalPurchased: Number(w.totalPurchased || 0),
        totalUsed: Number(w.totalUsed || 0),
        updatedAt: w.updatedAt || '',
      });
    });

    const wallets = Array.from(walletByUid.values()).sort(
      (a, b) => b.credits - a.credits || b.totalPurchased - a.totalPurchased
    );

    res.json({ orders, wallets, isTossLive: IS_TOSS_LIVE });
  } catch (err) {
    console.error('GET /api/admin/payments error:', err);
    res.status(500).json({ message: '결제 현황을 불러오지 못했습니다.' });
  }
});

app.post('/api/admin/wallets/:uid/adjust', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const targetUid = String(req.params.uid || '').trim();
  const delta = Math.round(Number(req.body?.delta));
  const reason = clampString(req.body?.reason, 120, '관리자 수동 조정');

  if (!targetUid || !Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 1000) {
    return res.status(400).json({ message: '조정 크레딧은 -1000 ~ +1000 사이의 0이 아닌 정수여야 합니다.' });
  }

  try {
    const walletRef = db.collection('userWallets').doc(targetUid);
    const nextBalance = await db.runTransaction(async (tx) => {
      const snap = await tx.get(walletRef);
      const data = snap.exists ? snap.data() || {} : {};
      const nextCredits = Math.max(0, Number(data.credits || 0) + delta);
      tx.set(
        walletRef,
        {
          uid: targetUid,
          credits: nextCredits,
          totalPurchased: Number(data.totalPurchased || 0),
          totalUsed: Number(data.totalUsed || 0),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      return nextCredits;
    });

    await writeAdminAuditLog(authResult.user.email || authResult.user.uid, 'ADJUST_CREDITS', targetUid, {
      delta,
      nextBalance,
      reason,
    });

    res.json({ ok: true, uid: targetUid, credits: nextBalance });
  } catch (err) {
    console.error('POST /api/admin/wallets/:uid/adjust error:', err);
    res.status(500).json({ message: '크레딧 조정에 실패했습니다.' });
  }
});

app.get('/api/admin/recipes', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }
  try {
    const snap = await db.collection('recipes').limit(200).get();
    const recipes = snap.docs
      .map((d) => d.data())
      .filter(Boolean)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .map((r) => ({
        videoId: r.videoId,
        title: r.title,
        channelName: r.channelName,
        category: r.category,
        sourceType: r.sourceType,
        stepCount: Array.isArray(r.steps) ? r.steps.length : 0,
        createdAt: r.createdAt,
      }));
    res.json({ recipes });
  } catch (err) {
    console.error('GET /api/admin/recipes error:', err);
    res.status(500).json({ message: '캐시 레시피 목록을 불러오지 못했습니다.' });
  }
});

app.delete('/api/admin/recipes/:videoId', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }
  const videoId = extractYouTubeVideoId(req.params.videoId);
  if (!videoId) {
    return res.status(400).json({ message: '올바른 영상 ID가 아닙니다.' });
  }
  try {
    await db.collection('recipes').doc(videoId).delete();
    await writeAdminAuditLog(authResult.user.email || authResult.user.uid, 'DELETE_CACHED_RECIPE', videoId);
    res.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/admin/recipes/:videoId error:', err);
    res.status(500).json({ message: '캐시 레시피 삭제에 실패했습니다.' });
  }
});

// ============================================================================
// COUPANG PARTNERS AFFILIATE ENGINE (Redirect, HMAC Deeplink API, Analytics)
// ============================================================================
const COUPANG_ALLOWED_HOSTS = new Set([
  'link.coupang.com',
  'www.coupang.com',
  'coupang.com',
  'm.coupang.com',
  'coupa.ng',
]);
const COUPANG_DEEPLINK_PATH = '/v2/providers/affiliate_open_api/apis/openapi/v1/deeplink';
const COUPANG_LINK_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const COUPANG_SETTINGS_CACHE_TTL_MS = 30 * 1000;

let cachedCoupangSettings = null;
let cachedCoupangSettingsAt = 0;

function hasCoupangOpenApiKeys() {
  return Boolean(
    String(process.env.COUPANG_ACCESS_KEY || '').trim() &&
      String(process.env.COUPANG_SECRET_KEY || '').trim()
  );
}

function isSafeCoupangUrl(raw) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && COUPANG_ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function sanitizeCoupangPartnerId(raw) {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  return /^[A-Za-z0-9_-]{3,32}$/.test(cleaned) ? cleaned : '';
}

function sanitizeCoupangSubId(raw) {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return 'cookcut';
  return /^[A-Za-z0-9_-]{1,32}$/.test(cleaned) ? cleaned : 'cookcut';
}

function normalizeCustomCoupangLinks(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    if (out.length >= 100) break;
    const keyword = clampString(item?.keyword, 50, '');
    const url = typeof item?.url === 'string' ? item.url.trim() : '';
    if (!keyword || !isSafeCoupangUrl(url)) continue;
    const keyLower = keyword.toLowerCase();
    if (seen.has(keyLower)) continue;
    seen.add(keyLower);
    out.push({ keyword, url });
  }
  return out;
}

async function getCoupangSettings(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedCoupangSettings && now - cachedCoupangSettingsAt < COUPANG_SETTINGS_CACHE_TTL_MS) {
    return cachedCoupangSettings;
  }

  const envPartnerId = sanitizeCoupangPartnerId(process.env.COUPANG_PARTNER_ID);
  const envSubId = sanitizeCoupangSubId(process.env.COUPANG_SUB_ID || 'cookcut');
  let settings = {
    partnerId: envPartnerId,
    subId: envSubId,
    fallbackUrl: '',
    customLinks: [],
    updatedAt: '',
    updatedBy: '',
  };

  try {
    const snap = await db.collection('coupangSettings').doc('config').get();
    if (snap.exists) {
      const data = snap.data() || {};
      settings = {
        partnerId:
          typeof data.partnerId === 'string'
            ? sanitizeCoupangPartnerId(data.partnerId)
            : envPartnerId,
        subId:
          typeof data.subId === 'string' && data.subId.trim()
            ? sanitizeCoupangSubId(data.subId)
            : envSubId,
        fallbackUrl: isSafeCoupangUrl(data.fallbackUrl) ? data.fallbackUrl.trim() : '',
        customLinks: normalizeCustomCoupangLinks(data.customLinks),
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
        updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
      };
    }
  } catch (err) {
    console.warn('getCoupangSettings fallback to env:', err?.message || err);
  }

  cachedCoupangSettings = settings;
  cachedCoupangSettingsAt = now;
  return settings;
}

function getCoupangActiveMode(settings) {
  if (hasCoupangOpenApiKeys()) return 'openapi';
  if (settings?.partnerId) return 'lptag';
  if (Array.isArray(settings?.customLinks) && settings.customLinks.length > 0) return 'custom';
  if (settings?.fallbackUrl) return 'fallback';
  return 'search';
}

function buildCoupangHmacAuthorization(method, urlPath, query, accessKey, secretKey) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const yy = String(now.getUTCFullYear()).slice(-2);
  const datetime = `${yy}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  const message = `${datetime}${method}${urlPath}${query}`;
  const signature = crypto.createHmac('sha256', secretKey).update(message).digest('hex');
  return `CEA algorithm=HmacSHA256, access-key=${accessKey}, signed-date=${datetime}, signature=${signature}`;
}

async function createCoupangDeeplinkViaApi(targetUrl, subId) {
  const accessKey = String(process.env.COUPANG_ACCESS_KEY || '').trim();
  const secretKey = String(process.env.COUPANG_SECRET_KEY || '').trim();
  if (!accessKey || !secretKey) return null;

  const cleanSubId = sanitizeCoupangSubId(subId);
  const cacheKey = crypto.createHash('sha256').update(`${cleanSubId}|${targetUrl}`).digest('hex');
  const cacheRef = db.collection('coupangLinkCache').doc(cacheKey);

  try {
    const cachedSnap = await cacheRef.get();
    if (cachedSnap.exists) {
      const data = cachedSnap.data() || {};
      const expiresAt = Number(data.expiresAt || 0);
      if (expiresAt > Date.now() && isSafeCoupangUrl(data.shortenUrl)) {
        return data.shortenUrl;
      }
    }
  } catch {
    // ignore cache read failures
  }

  try {
    const authHeader = buildCoupangHmacAuthorization(
      'POST',
      COUPANG_DEEPLINK_PATH,
      '',
      accessKey,
      secretKey
    );
    const resp = await fetch(`https://api-gateway.coupang.com${COUPANG_DEEPLINK_PATH}`, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json;charset=UTF-8',
      },
      body: JSON.stringify({
        coupangUrls: [targetUrl],
        subId: cleanSubId,
      }),
      signal: AbortSignal.timeout(3500),
    });

    if (!resp.ok) {
      console.warn('Coupang Deeplink API non-OK:', resp.status);
      return null;
    }

    const payload = await resp.json().catch(() => null);
    const first = Array.isArray(payload?.data) ? payload.data[0] : null;
    const candidate = first?.shortenUrl || first?.landingUrl || '';
    if (!isSafeCoupangUrl(candidate)) return null;

    cacheRef
      .set({
        targetUrl,
        subId: cleanSubId,
        shortenUrl: candidate,
        createdAt: new Date().toISOString(),
        expiresAt: Date.now() + COUPANG_LINK_CACHE_TTL_MS,
      })
      .catch(() => {});

    return candidate;
  } catch (err) {
    console.warn('Coupang Deeplink API failed:', err?.message || err);
    return null;
  }
}

async function resolveCoupangRedirectTarget(query, settings) {
  const normalizedQuery = clampString(query, 100, '');
  const lowerQuery = normalizedQuery.toLowerCase();
  const encoded = encodeURIComponent(normalizedQuery);
  const baseSearchUrl = `https://www.coupang.com/np/search?q=${encoded}`;

  // 1. Exact match in admin custom links
  const customLinks = Array.isArray(settings?.customLinks) ? settings.customLinks : [];
  const exactMatch = customLinks.find(
    (item) => item.keyword.toLowerCase() === lowerQuery && isSafeCoupangUrl(item.url)
  );
  if (exactMatch) {
    return { url: exactMatch.url, mode: 'custom_exact', matchedKeyword: exactMatch.keyword };
  }

  // 2. Longest substring match in admin custom links (e.g. "돼지고기 앞다리살" -> "돼지고기")
  let bestPartial = null;
  for (const item of customLinks) {
    const kw = item.keyword.toLowerCase();
    if (kw.length >= 2 && lowerQuery.includes(kw) && isSafeCoupangUrl(item.url)) {
      if (!bestPartial || kw.length > bestPartial.keyword.length) {
        bestPartial = item;
      }
    }
  }
  if (bestPartial) {
    return { url: bestPartial.url, mode: 'custom_match', matchedKeyword: bestPartial.keyword };
  }

  // 3. Official Coupang Partners Open API Deeplink (when keys mounted via Secret Manager)
  if (hasCoupangOpenApiKeys()) {
    const deeplink = await createCoupangDeeplinkViaApi(baseSearchUrl, settings.subId);
    if (deeplink) {
      return { url: deeplink, mode: 'openapi', matchedKeyword: '' };
    }
  }

  // 4. Partner ID (lptag) + subId tracked search URL (works immediately after signup!)
  if (settings?.partnerId) {
    const trackedUrl = `${baseSearchUrl}&lptag=${encodeURIComponent(settings.partnerId)}&subid=${encodeURIComponent(settings.subId || 'cookcut')}`;
    return { url: trackedUrl, mode: 'lptag', matchedKeyword: '' };
  }

  // 5. Optional fallback affiliate URL configured in Admin
  if (settings?.fallbackUrl && isSafeCoupangUrl(settings.fallbackUrl)) {
    return { url: settings.fallbackUrl, mode: 'fallback', matchedKeyword: '' };
  }

  // 6. Clean Coupang search URL
  return { url: baseSearchUrl, mode: 'search', matchedKeyword: '' };
}

function recordCoupangClick(query, recipeTitle, mode) {
  const cleanQuery = clampString(query, 80, '');
  if (!cleanQuery) return;
  const cleanRecipe = clampString(recipeTitle, 80, '');
  const kstDate = getKstDateKey();
  const nowIso = new Date().toISOString();
  const kwId = crypto.createHash('sha256').update(cleanQuery.toLowerCase()).digest('hex').slice(0, 24);

  Promise.allSettled([
    db
      .collection('coupangStats')
      .doc('summary')
      .set(
        {
          totalClicks: FieldValue.increment(1),
          lastClickedAt: nowIso,
          lastQuery: cleanQuery,
          lastMode: mode,
        },
        { merge: true }
      ),
    db
      .collection('coupangStats')
      .doc(`daily_${kstDate}`)
      .set(
        {
          date: kstDate,
          clicks: FieldValue.increment(1),
          updatedAt: nowIso,
        },
        { merge: true }
      ),
    db
      .collection('coupangKeywords')
      .doc(kwId)
      .set(
        {
          keyword: cleanQuery,
          clicks: FieldValue.increment(1),
          lastRecipe: cleanRecipe,
          lastMode: mode,
          updatedAt: nowIso,
        },
        { merge: true }
      ),
  ]).catch(() => {});
}

// Public Coupang affiliate redirect + click tracking endpoint
app.get('/api/go/coupang', async (req, res) => {
  const q = clampString(typeof req.query.q === 'string' ? req.query.q : '', 100, '');
  const recipe = clampString(typeof req.query.recipe === 'string' ? req.query.recipe : '', 80, '');

  if (!q) {
    return res.redirect(302, 'https://www.coupang.com');
  }

  try {
    const settings = await getCoupangSettings();
    const resolved = await resolveCoupangRedirectTarget(q, settings);
    recordCoupangClick(q, recipe, resolved.mode);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer-when-downgrade');
    return res.redirect(302, resolved.url);
  } catch (err) {
    console.error('GET /api/go/coupang error:', err?.message || err);
    return res.redirect(302, `https://www.coupang.com/np/search?q=${encodeURIComponent(q)}`);
  }
});

// Admin: Get Coupang Partners settings + click analytics
app.get('/api/admin/coupang', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  try {
    const kstToday = getKstDateKey();
    const [settings, summarySnap, todaySnap, keywordsSnap] = await Promise.all([
      getCoupangSettings(true),
      db.collection('coupangStats').doc('summary').get(),
      db.collection('coupangStats').doc(`daily_${kstToday}`).get(),
      db.collection('coupangKeywords').limit(150).get(),
    ]);

    const topKeywords = keywordsSnap.docs
      .map((d) => d.data())
      .filter((k) => k && k.keyword)
      .sort((a, b) => Number(b.clicks || 0) - Number(a.clicks || 0))
      .slice(0, 15)
      .map((k) => ({
        keyword: k.keyword,
        clicks: Number(k.clicks || 0),
        lastRecipe: k.lastRecipe || '',
        lastMode: k.lastMode || '',
        updatedAt: k.updatedAt || '',
      }));

    res.json({
      settings,
      hasApiKeys: hasCoupangOpenApiKeys(),
      activeMode: getCoupangActiveMode(settings),
      stats: {
        totalClicks: Number(summarySnap.data()?.totalClicks || 0),
        todayClicks: Number(todaySnap.data()?.clicks || 0),
        lastClickedAt: summarySnap.data()?.lastClickedAt || '',
        topKeywords,
      },
    });
  } catch (err) {
    console.error('GET /api/admin/coupang error:', err);
    res.status(500).json({ message: '쿠팡 파트너스 설정을 불러오지 못했습니다.' });
  }
});

// Admin: Save Coupang Partners settings live (no redeploy needed!)
app.put('/api/admin/coupang', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const rawPartnerId = typeof req.body?.partnerId === 'string' ? req.body.partnerId.trim() : '';
  const rawSubId = typeof req.body?.subId === 'string' ? req.body.subId.trim() : 'cookcut';
  const rawFallbackUrl = typeof req.body?.fallbackUrl === 'string' ? req.body.fallbackUrl.trim() : '';
  const rawCustomLinks = Array.isArray(req.body?.customLinks) ? req.body.customLinks : [];

  if (rawPartnerId && !/^[A-Za-z0-9_-]{3,32}$/.test(rawPartnerId)) {
    return res.status(400).json({
      message: '파트너스 ID(lptag)는 영문·숫자 3~32자 형식이어야 합니다. (예: AF1234567)',
    });
  }
  if (rawSubId && !/^[A-Za-z0-9_-]{1,32}$/.test(rawSubId)) {
    return res.status(400).json({
      message: '채널 ID(subId)는 영문·숫자·하이픈(-) 1~32자만 사용할 수 있습니다.',
    });
  }
  if (rawFallbackUrl && !isSafeCoupangUrl(rawFallbackUrl)) {
    return res.status(400).json({
      message: '기본 제휴 링크는 https://link.coupang.com/ 또는 https://www.coupang.com/ 주소만 입력할 수 있습니다.',
    });
  }

  for (const item of rawCustomLinks) {
    const kw = typeof item?.keyword === 'string' ? item.keyword.trim() : '';
    const u = typeof item?.url === 'string' ? item.url.trim() : '';
    if (!kw && !u) continue;
    if (!kw || !isSafeCoupangUrl(u)) {
      return res.status(400).json({
        message: `커스텀 링크 "${kw || '(빈 키워드)'}"의 주소가 올바른 쿠팡 링크(https://link.coupang.com/...)가 아닙니다.`,
      });
    }
  }

  const nextSettings = {
    partnerId: rawPartnerId,
    subId: rawSubId || 'cookcut',
    fallbackUrl: rawFallbackUrl,
    customLinks: normalizeCustomCoupangLinks(rawCustomLinks),
    updatedAt: new Date().toISOString(),
    updatedBy: authResult.user.email || authResult.user.uid,
  };

  try {
    await db.collection('coupangSettings').doc('config').set(nextSettings);
    cachedCoupangSettings = nextSettings;
    cachedCoupangSettingsAt = Date.now();

    await writeAdminAuditLog(authResult.user.email || authResult.user.uid, 'UPDATE_COUPANG_SETTINGS', 'config', {
      hasPartnerId: Boolean(nextSettings.partnerId),
      subId: nextSettings.subId,
      customLinksCount: nextSettings.customLinks.length,
    });

    res.json({
      ok: true,
      settings: nextSettings,
      hasApiKeys: hasCoupangOpenApiKeys(),
      activeMode: getCoupangActiveMode(nextSettings),
    });
  } catch (err) {
    console.error('PUT /api/admin/coupang error:', err);
    res.status(500).json({ message: '쿠팡 파트너스 설정 저장에 실패했습니다.' });
  }
});

// Admin: Dry-run test how any ingredient keyword resolves right now
app.post('/api/admin/coupang/test', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }
  const q = clampString(req.body?.query, 100, '돼지고기');
  try {
    const settings = await getCoupangSettings(true);
    const resolved = await resolveCoupangRedirectTarget(q, settings);
    res.json({ query: q, ...resolved });
  } catch (err) {
    console.error('POST /api/admin/coupang/test error:', err);
    res.status(500).json({ message: '링크 테스트 중 오류가 발생했습니다.' });
  }
});

// ============================================================================
// SEO, DYNAMIC OPEN GRAPH, JSON-LD RECIPE SCHEMA & SITEMAP.XML
// ============================================================================
const SITE_ORIGIN = String(process.env.SITE_ORIGIN || 'https://cook.heesoo.online').replace(/\/+$/, '');
const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og-image.png`;
const SITEMAP_CACHE_TTL_MS = 10 * 60 * 1000;
let cachedSitemapXml = '';
let cachedSitemapAt = 0;

function escapeHtmlAttr(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/-->/g, '--\\>');
}

function formatRecipeIngredientsForLd(ingredients) {
  if (!Array.isArray(ingredients)) return [];
  return ingredients
    .slice(0, 40)
    .map((ing) => {
      const name = String(ing?.name || '').trim();
      const amount = ing?.amount !== null && ing?.amount !== undefined && ing?.amount !== '' ? String(ing.amount) : '';
      const unit = String(ing?.unit || '').trim();
      const qty = `${amount}${unit}`.trim();
      return qty ? `${name} ${qty}` : name;
    })
    .filter(Boolean);
}

function formatRecipeStepsForLd(steps) {
  if (!Array.isArray(steps)) return [];
  return steps
    .slice(0, 30)
    .map((s, idx) => ({
      '@type': 'HowToStep',
      position: Number(s?.order || idx + 1),
      name: String(s?.title || `${idx + 1}단계`).trim(),
      text: String(s?.instruction || s?.title || '').trim(),
    }))
    .filter((s) => s.text);
}

function buildSeoHeadMarkup({
  title,
  description,
  keywords,
  canonicalUrl,
  robots = 'index, follow, max-image-preview:large',
  ogType = 'website',
  ogImage = DEFAULT_OG_IMAGE,
  ogImageWidth = 1200,
  ogImageHeight = 630,
  ogImageAlt = '쿡컷 CookCut 실전 요리 모드 미리보기',
  jsonLd = null,
}) {
  const googleVer = String(process.env.GOOGLE_SITE_VERIFICATION || '').trim();
  const naverVer = String(process.env.NAVER_SITE_VERIFICATION || '').trim();

  const lines = [
    `<title>${escapeHtmlAttr(title)}</title>`,
    `<meta name="description" content="${escapeHtmlAttr(description)}" />`,
    keywords ? `<meta name="keywords" content="${escapeHtmlAttr(keywords)}" />` : '',
    `<meta name="author" content="쿡컷 CookCut" />`,
    `<meta name="robots" content="${escapeHtmlAttr(robots)}" />`,
    `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`,
    googleVer ? `<meta name="google-site-verification" content="${escapeHtmlAttr(googleVer)}" />` : '',
    naverVer ? `<meta name="naver-site-verification" content="${escapeHtmlAttr(naverVer)}" />` : '',
    `<meta property="og:type" content="${escapeHtmlAttr(ogType)}" />`,
    `<meta property="og:site_name" content="쿡컷 CookCut" />`,
    `<meta property="og:locale" content="ko_KR" />`,
    `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`,
    `<meta property="og:description" content="${escapeHtmlAttr(description)}" />`,
    `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`,
    `<meta property="og:image" content="${escapeHtmlAttr(ogImage)}" />`,
    ogImageWidth ? `<meta property="og:image:width" content="${escapeHtmlAttr(ogImageWidth)}" />` : '',
    ogImageHeight ? `<meta property="og:image:height" content="${escapeHtmlAttr(ogImageHeight)}" />` : '',
    `<meta property="og:image:alt" content="${escapeHtmlAttr(ogImageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtmlAttr(ogImage)}" />`,
    jsonLd ? `<script type="application/ld+json">${safeJsonLd(jsonLd)}</script>` : '',
  ].filter(Boolean);

  return lines.join('\n    ');
}

function buildDefaultHomeJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        name: '쿡컷 CookCut',
        alternateName: ['CookCut', '쿡컷'],
        url: `${SITE_ORIGIN}/`,
        inLanguage: 'ko-KR',
        description:
          '유튜브 요리 영상 잡담 컷! 인분 자동 계량표, 장보기 체크리스트, 1줄 조리 순서와 원클릭 타이머를 제공하는 실전 요리 모드 웹앱.',
      },
      {
        '@type': 'WebApplication',
        name: '쿡컷 CookCut',
        url: `${SITE_ORIGIN}/`,
        applicationCategory: 'FoodAndDrinkApplication',
        operatingSystem: 'Web, iOS, Android',
        inLanguage: 'ko-KR',
        image: DEFAULT_OG_IMAGE,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'KRW',
        },
      },
    ],
  };
}

async function resolveSeoForRequest(req) {
  const pathname = req.path || '/';
  const tab = typeof req.query?.tab === 'string' ? req.query.tab : '';

  // 1. Private / utility routes: noindex
  if (pathname.startsWith('/admin') || pathname.startsWith('/payment')) {
    return {
      noIndexHeader: true,
      markup: buildSeoHeadMarkup({
        title: pathname.startsWith('/admin')
          ? 'CookCut Admin — 쿡컷 관리자 콘솔'
          : '결제 처리 중 — 쿡컷 CookCut',
        description: '쿡컷 서비스 관리 및 결제 처리 페이지입니다.',
        canonicalUrl: `${SITE_ORIGIN}${pathname}`,
        robots: 'noindex, nofollow',
      }),
    };
  }

  // 2. YouTube AI Recipe Deep Link: /r/:videoId
  const recipeMatch = pathname.match(/^\/r\/([a-zA-Z0-9_-]{6,32})\/?$/);
  if (recipeMatch) {
    const videoId = recipeMatch[1];
    try {
      const snap = await db.collection('recipes').doc(videoId).get();
      if (snap.exists) {
        const r = snap.data() || {};
        const servings = Number(r.baseServings || 2);
        const prepMins = Math.max(1, Number(r.prepMinutes || 15));
        const ingNames = Array.isArray(r.ingredients)
          ? r.ingredients
              .slice(0, 6)
              .map((i) => i?.name)
              .filter(Boolean)
              .join(', ')
          : '';
        const title = `${r.title} 레시피 (${servings}인분 · 약 ${prepMins}분) — 쿡컷 CookCut`;
        const desc = clampString(
          `${r.summary || ''} ${ingNames ? `주요 재료: ${ingNames}. ` : ''}인분 자동 계량표와 원터치 요리 타이머로 바로 따라 하세요.`,
          160,
          '인분 자동 계량표와 원터치 요리 타이머로 바로 따라 하는 실전 요리 레시피.'
        );
        const image =
          (typeof r.thumbnailUrl === 'string' && r.thumbnailUrl.startsWith('https://')
            ? r.thumbnailUrl
            : '') ||
          (/^[a-zA-Z0-9_-]{11}$/.test(videoId)
            ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
            : DEFAULT_OG_IMAGE);
        const canonicalUrl = `${SITE_ORIGIN}/r/${videoId}`;
        const recipeLd = {
          '@context': 'https://schema.org',
          '@type': 'Recipe',
          name: r.title,
          description: r.summary || desc,
          image: [image],
          author: {
            '@type': 'Person',
            name: r.channelName || '쿡컷 CookCut',
          },
          datePublished: r.createdAt || undefined,
          prepTime: `PT${prepMins}M`,
          totalTime: `PT${prepMins}M`,
          recipeYield: `${servings}인분`,
          recipeCategory: r.category || '요리',
          recipeCuisine: 'Korean',
          keywords: [r.title, r.category, r.channelName, '레시피', '쿡컷'].filter(Boolean).join(', '),
          recipeIngredient: formatRecipeIngredientsForLd(r.ingredients),
          recipeInstructions: formatRecipeStepsForLd(r.steps),
          url: canonicalUrl,
          video:
            r.youtubeUrl && /^[a-zA-Z0-9_-]{11}$/.test(videoId)
              ? {
                  '@type': 'VideoObject',
                  name: r.title,
                  description: r.summary || r.title,
                  thumbnailUrl: [image],
                  contentUrl: r.youtubeUrl,
                  embedUrl: `https://www.youtube.com/embed/${videoId}`,
                  uploadDate: r.createdAt || new Date().toISOString(),
                }
              : undefined,
        };

        return {
          noIndexHeader: false,
          markup: buildSeoHeadMarkup({
            title,
            description: desc,
            keywords: `${r.title}, ${r.title} 레시피, ${r.category || '요리'}, ${ingNames}, 쿡컷`,
            canonicalUrl,
            ogType: 'article',
            ogImage: image,
            ogImageWidth: image === DEFAULT_OG_IMAGE ? 1200 : 480,
            ogImageHeight: image === DEFAULT_OG_IMAGE ? 630 : 360,
            ogImageAlt: `${r.title} 요리 미리보기`,
            jsonLd: recipeLd,
          }),
        };
      }
    } catch (err) {
      console.warn('SEO /r/:videoId lookup failed:', err?.message || err);
    }
  }

  // 3. Community Recipe Post Deep Link: /c/:postId
  const postMatch = pathname.match(/^\/c\/([a-zA-Z0-9_-]{4,80})\/?$/);
  if (postMatch) {
    const postId = postMatch[1];
    try {
      let post = null;
      const snap = await db.collection('communityPosts').doc(postId).get();
      if (snap.exists) {
        post = snap.data();
      } else {
        post = SEED_COMMUNITY_POSTS.find((p) => p.id === postId) || null;
      }

      if (post) {
        const servings = Number(post.baseServings || 2);
        const prepMins = Math.max(1, Number(post.prepMinutes || 15));
        const ingNames = Array.isArray(post.ingredients)
          ? post.ingredients
              .slice(0, 6)
              .map((i) => i?.name)
              .filter(Boolean)
              .join(', ')
          : '';
        const title = `${post.title} — ${post.authorName || '쿡컷 셰프'}의 실전 레시피 | 쿡컷 CookCut`;
        const desc = clampString(
          `${post.summary || ''} (${servings}인분 · 약 ${prepMins}분) ${ingNames ? `재료: ${ingNames}. ` : ''}원터치 요리 모드와 타이머로 따라 해보세요.`,
          160,
          '원터치 요리 모드와 인분 자동 계량으로 바로 따라 하는 커뮤니티 실전 레시피.'
        );
        const image =
          typeof post.coverImageUrl === 'string' && post.coverImageUrl.startsWith('https://')
            ? post.coverImageUrl
            : DEFAULT_OG_IMAGE;
        const canonicalUrl = `${SITE_ORIGIN}/c/${postId}`;
        const recipeLd = {
          '@context': 'https://schema.org',
          '@type': 'Recipe',
          name: post.title,
          description: post.summary || desc,
          image: [image],
          author: {
            '@type': 'Person',
            name: post.authorName || '쿡컷 셰프',
          },
          datePublished: post.createdAt || undefined,
          dateModified: post.updatedAt || post.createdAt || undefined,
          prepTime: `PT${prepMins}M`,
          totalTime: `PT${prepMins}M`,
          recipeYield: `${servings}인분`,
          recipeCategory: post.category || '요리',
          recipeCuisine: 'Korean',
          keywords: [post.title, post.category, ...(Array.isArray(post.tags) ? post.tags : []), '쿡컷']
            .filter(Boolean)
            .join(', '),
          recipeIngredient: formatRecipeIngredientsForLd(post.ingredients),
          recipeInstructions: formatRecipeStepsForLd(post.steps),
          url: canonicalUrl,
          interactionStatistic: [
            {
              '@type': 'InteractionCounter',
              interactionType: 'https://schema.org/LikeAction',
              userInteractionCount: Number(post.likeCount || 0),
            },
            {
              '@type': 'InteractionCounter',
              interactionType: 'https://schema.org/CommentAction',
              userInteractionCount: Number(post.commentCount || 0),
            },
          ],
        };

        return {
          noIndexHeader: false,
          markup: buildSeoHeadMarkup({
            title,
            description: desc,
            keywords: `${post.title}, ${post.category || '요리'}, ${post.authorName || ''}, ${ingNames}, 쿡컷 레시피`,
            canonicalUrl,
            ogType: 'article',
            ogImage: image,
            ogImageWidth: image === DEFAULT_OG_IMAGE ? 1200 : undefined,
            ogImageHeight: image === DEFAULT_OG_IMAGE ? 630 : undefined,
            ogImageAlt: `${post.title} 레시피 미리보기`,
            jsonLd: recipeLd,
          }),
        };
      }
    } catch (err) {
      console.warn('SEO /c/:postId lookup failed:', err?.message || err);
    }
  }

  // 4. Shorts / Reels Link-in-Bio Hub (/shorts)
  if (pathname === '/shorts' || pathname === '/shorts/') {
    return {
      noIndexHeader: false,
      markup: buildSeoHeadMarkup({
        title: '쇼츠·릴스 레시피 모아보기 — 쿡컷 CookCut',
        description:
          '유튜브 쇼츠·인스타 릴스에서 본 초간단 자취 요리 레시피를 1~4인분 자동 계량, 원터치 타이머, 쿠팡 재료 바로 담기로 지금 바로 요리하세요.',
        keywords:
          '쇼츠 레시피, 릴스 레시피, 자취 요리 모음, 10분 요리, 원터치 요리 모드, 쿡컷',
        canonicalUrl: `${SITE_ORIGIN}/shorts`,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: '쇼츠·릴스 레시피 모아보기 — 쿡컷 CookCut',
          url: `${SITE_ORIGIN}/shorts`,
          inLanguage: 'ko-KR',
          description: '쇼츠·릴스에서 본 실전 요리 레시피 링크 허브',
        },
      }),
    };
  }

  // 5. Community tab landing (?tab=community)
  if (tab === 'community') {
    return {
      noIndexHeader: false,
      markup: buildSeoHeadMarkup({
        title: '커뮤니티 레시피 게시판 — 쿡컷 CookCut',
        description:
          '요리 고수들이 공유한 원터치 실전 레시피를 인분 자동 계량과 타이머로 바로 따라 만들고, 마음에 드는 셰프를 팔로우해 보세요.',
        keywords: '레시피 공유, 자취 요리 레시피, 원터치 레시피, 요리 커뮤니티, 쿡컷',
        canonicalUrl: `${SITE_ORIGIN}/?tab=community`,
        jsonLd: buildDefaultHomeJsonLd(),
      }),
    };
  }

  // 6. Default Homepage
  return {
    noIndexHeader: false,
    markup: buildSeoHeadMarkup({
      title: '쿡컷 CookCut — 유튜브 잡담 컷! 실전 요리 모드 & 내 요리책',
      description:
        '유튜브 요리 영상 링크만 넣으면 인분 자동 계량표, 장보기 체크리스트, 1줄 조리 순서와 원클릭 타이머로 바꿔주는 실전 요리 모드.',
      keywords:
        '쿡컷, CookCut, 유튜브 요리 레시피, 레시피 정리, 인분 계량기, 요리 타이머, 자취 요리, 장보기 체크리스트, 레시피 공유',
      canonicalUrl: `${SITE_ORIGIN}/`,
      jsonLd: buildDefaultHomeJsonLd(),
    }),
  };
}

// Unified Shorts / Reels Link-in-Bio Recipe Feed
app.get('/api/shorts/feed', async (_req, res) => {
  try {
    await ensureCommunitySeeded();
    const [postsSnap, recipesSnap] = await Promise.all([
      db.collection('communityPosts').limit(60).get(),
      db.collection('recipes').limit(60).get(),
    ]);

    const communityItems = postsSnap.docs
      .map((d) => d.data())
      .filter((p) => p && p.id && p.title)
      .map((p) => ({
        kind: 'community',
        id: p.id,
        title: p.title,
        summary: p.summary || '',
        category: p.category || '요리',
        authorName: p.authorName || '쿡컷 셰프',
        prepMinutes: Number(p.prepMinutes || 15),
        baseServings: Number(p.baseServings || 2),
        difficulty: p.difficulty || '쉬움',
        thumbnailUrl: p.coverImageUrl || '',
        stepCount: Array.isArray(p.steps) ? p.steps.length : 0,
        ingredientCount: Array.isArray(p.ingredients) ? p.ingredients.length : 0,
        likeCount: Number(p.likeCount || 0),
        commentCount: Number(p.commentCount || 0),
        sharePath: `/c/${p.id}`,
        createdAt: p.createdAt || '',
        post: p,
      }));

    const youtubeItems = recipesSnap.docs
      .map((d) => d.data())
      .filter((r) => r && r.videoId && r.title)
      .map((r) => ({
        kind: 'youtube',
        id: r.videoId,
        title: r.title,
        summary: r.summary || '',
        category: r.category || '요리',
        authorName: r.channelName || 'YouTube 요리 채널',
        prepMinutes: Number(r.prepMinutes || 15),
        baseServings: Number(r.baseServings || 2),
        difficulty: r.difficulty || '쉬움',
        thumbnailUrl:
          r.thumbnailUrl ||
          (/^[a-zA-Z0-9_-]{11}$/.test(r.videoId)
            ? `https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg`
            : ''),
        stepCount: Array.isArray(r.steps) ? r.steps.length : 0,
        ingredientCount: Array.isArray(r.ingredients) ? r.ingredients.length : 0,
        likeCount: 0,
        commentCount: 0,
        sharePath: `/r/${r.videoId}`,
        createdAt: r.createdAt || '',
        recipe: r,
      }));

    const items = [...communityItems, ...youtubeItems].sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );

    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ items });
  } catch (err) {
    console.error('GET /api/shorts/feed error:', err?.message || err);
    const fallback = SEED_COMMUNITY_POSTS.map((p) => ({
      kind: 'community',
      id: p.id,
      title: p.title,
      summary: p.summary,
      category: p.category,
      authorName: p.authorName,
      prepMinutes: p.prepMinutes,
      baseServings: p.baseServings,
      difficulty: p.difficulty,
      thumbnailUrl: p.coverImageUrl || '',
      stepCount: p.steps.length,
      ingredientCount: p.ingredients.length,
      likeCount: p.likeCount,
      commentCount: p.commentCount,
      sharePath: `/c/${p.id}`,
      createdAt: p.createdAt,
      post: p,
    }));
    res.json({ items: fallback });
  }
});

// Generate English Cinematic Google Flow (Veo 3.1 / Omni Flash 1.2) & Google Vids prompts
const flowPromptRateMap = new Map();
const FLOW_PROMPT_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

app.post('/api/shorts/flow-prompts', async (req, res) => {
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const title = clampString(req.body?.title, 100, '');
  const summary = clampString(req.body?.summary, 240, '');
  const category = clampString(req.body?.category, 40, '요리');
  const prepMinutes = Math.max(1, Math.min(180, Number(req.body?.prepMinutes) || 15));
  const baseServings = Math.max(1, Math.min(20, Number(req.body?.baseServings) || 2));
  const ingredients = Array.isArray(req.body?.ingredients)
    ? req.body.ingredients.slice(0, 12).map((x) => clampString(String(x || ''), 60, '')).filter(Boolean)
    : [];
  const steps = Array.isArray(req.body?.steps)
    ? req.body.steps.slice(0, 8).map((x) => clampString(String(x || ''), 140, '')).filter(Boolean)
    : [];

  if (!title) {
    return res.status(400).json({ message: '요리 제목이 필요합니다.' });
  }

  const cacheHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ title, summary, ingredients: ingredients.slice(0, 8), steps: steps.slice(0, 5) }))
    .digest('hex')
    .slice(0, 28);
  const cacheRef = db.collection('flowPromptCache').doc(cacheHash);

  try {
    const cachedSnap = await cacheRef.get();
    if (cachedSnap.exists) {
      const c = cachedSnap.data() || {};
      if (Number(c.expiresAt || 0) > Date.now() && c.oneShot15s && Array.isArray(c.scenes)) {
        return res.json({
          dishEn: c.dishEn || title,
          oneShot15s: c.oneShot15s,
          scenes: c.scenes,
          vidsOutline: c.vidsOutline || '',
          cached: true,
        });
      }
    }
  } catch {
    // ignore cache read failures
  }

  const serverKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!serverKey) {
    return res.status(503).json({ message: '서버 AI 키가 설정되어 있지 않습니다.' });
  }

  // Lightweight per-client daily rate limit (15 generations/day)
  const rateKey = `${getKstDateKey()}:${getClientKey(req)}`;
  const prevCount = Number(flowPromptRateMap.get(rateKey) || 0);
  if (prevCount >= 15) {
    return res.status(429).json({
      message: '오늘 AI 프롬프트 생성 한도(15회)에 도달했습니다. 기본 프롬프트를 사용해 주세요.',
    });
  }

  const promptText = `You are a world-class viral Korean food cinematography director creating prompts for Google Flow (Veo 3.1 Lite & Omni Flash 1.2) vertical 9:16 cooking Shorts with native ASMR cooking audio.

Recipe details:
- Korean Title: ${title}
- Category: ${category}
- Prep Time: ${prepMinutes} minutes (${baseServings} servings)
- Summary: ${summary}
- Key Ingredients: ${ingredients.join(', ')}
- Steps: ${steps.map((s, i) => `${i + 1}. ${s}`).join(' | ')}

Return ONLY valid JSON matching this exact schema:
{
  "dishEn": "Appetizing natural English name of the dish",
  "oneShot15s": "One cohesive 15-second vertical 9:16 multi-beat cinematic cooking video prompt in English for Omni Flash 1.2, describing 3 quick visual beats (sizzling ingredient drop -> dramatic pan cooking -> glossy steamy final scoop) with warm kitchen lighting, shallow depth of field, rich natural ASMR audio (oil sizzling, crispy crunch, bubbling sauce, no background music), strictly ending with: 9:16 vertical, photorealistic macro food cinematography, no on-screen text, no watermarks.",
  "scenes": [
    {
      "label": "Scene 1 · 훅 인트로 (6초)",
      "duration": "6s",
      "prompt": "Vivid English Veo 3.1 prompt for opening appetizing hook clip (9:16 vertical, warm studio kitchen light, ASMR sound, no text overlay)"
    },
    {
      "label": "Scene 2 · 핵심 조리 액션 (8초)",
      "duration": "8s",
      "prompt": "Vivid English Veo 3.1 prompt for dynamic cooking action in pan/pot matching the actual ingredients and steps (9:16 vertical, steam & sizzle ASMR audio, no text overlay)"
    },
    {
      "label": "Scene 3 · 완성 클로즈업 & 한입 (6초)",
      "duration": "6s",
      "prompt": "Vivid English Veo 3.1 prompt for glossy finished plating, chopsticks/spoon lift with rising steam (9:16 vertical, crispy/juicy ASMR audio, no text overlay)"
    }
  ],
  "vidsOutline": "Concise Korean Google Vids storyboard timeline (0~6s, 6~14s, 14~20s, 20~22s CookCut PNG ending) with short punchy Korean on-screen subtitle lines ready to paste into Google Vids."
}`;

  try {
    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_MODEL}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': serverKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: promptText }] }],
          generationConfig: {
            temperature: 0.7,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(25000),
      }
    );

    if (!geminiRes.ok) {
      console.warn('POST /api/shorts/flow-prompts Gemini error:', geminiRes.status);
      return res.status(502).json({ message: 'AI 프롬프트 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.' });
    }

    const data = await geminiRes.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = JSON.parse(rawText);

    if (!parsed?.oneShot15s || !Array.isArray(parsed?.scenes) || parsed.scenes.length < 2) {
      return res.status(502).json({ message: 'AI 응답 형식이 올바르지 않습니다.' });
    }

    flowPromptRateMap.set(rateKey, prevCount + 1);

    const payload = {
      dishEn: clampString(parsed.dishEn, 120, title),
      oneShot15s: clampString(parsed.oneShot15s, 1200, ''),
      scenes: parsed.scenes.slice(0, 3).map((s, idx) => ({
        label: clampString(s?.label, 60, `Scene ${idx + 1}`),
        duration: clampString(s?.duration, 16, '6s'),
        prompt: clampString(s?.prompt, 900, ''),
      })),
      vidsOutline: clampString(parsed.vidsOutline, 1500, ''),
    };

    cacheRef
      .set({
        ...payload,
        title,
        createdAt: new Date().toISOString(),
        expiresAt: Date.now() + FLOW_PROMPT_CACHE_TTL_MS,
      })
      .catch(() => {});

    return res.json({ ...payload, cached: false });
  } catch (err) {
    console.error('POST /api/shorts/flow-prompts error:', err?.message || err);
    return res.status(500).json({ message: '프롬프트 생성 중 오류가 발생했습니다.' });
  }
});

// Admin-Only 1-Click Flow MP4 Auto-Finisher (overlays 3 timed captions + last-3s CTA badge, preserves ASMR audio)
const shortsComposeUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      const ext = file.fieldname === 'video' ? '.mp4' : '.png';
      cb(null, `cookcut_compose_${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${file.fieldname}${ext}`);
    },
  }),
  limits: {
    fileSize: 30 * 1024 * 1024, // 30MB max (safe under Cloud Run 32MB HTTP/1.1 cap)
    files: 6,
  },
});

function runFfmpegAsync(bin, args, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, _stdout, stderr) => {
      if (err) {
        return reject(new Error(stderr ? String(stderr).slice(-600) : err.message));
      }
      return resolve();
    });
  });
}

function probeVideoDurationSec(bin, videoPath) {
  return new Promise((resolve) => {
    execFile(bin, ['-i', videoPath], { timeout: 10000 }, (_err, _stdout, stderr) => {
      const match = String(stderr || '').match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (match) {
        const sec = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
        if (Number.isFinite(sec) && sec > 0.5) return resolve(sec);
      }
      resolve(10);
    });
  });
}

app.post('/api/admin/shorts/compose', async (req, res) => {
  // Verify admin BEFORE accepting multipart files to prevent unauthenticated uploads
  const authResult = await verifyAdminUser(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ code: authResult.code, message: authResult.message });
  }

  const uploadFields = shortsComposeUpload.fields([
    { name: 'video', maxCount: 1 },
    { name: 'cap1', maxCount: 1 },
    { name: 'cap2', maxCount: 1 },
    { name: 'cap3', maxCount: 1 },
    { name: 'badge', maxCount: 1 },
  ]);

  uploadFields(req, res, async (uploadErr) => {
    if (uploadErr) {
      const isSize = uploadErr?.code === 'LIMIT_FILE_SIZE';
      return res.status(400).json({
        message: isSize
          ? '영상 파일은 최대 30MB까지 업로드할 수 있습니다.'
          : '파일 업로드 처리 중 오류가 발생했습니다.',
      });
    }

    const files = req.files || {};
    const videoFile = Array.isArray(files.video) ? files.video[0] : null;
    const cap1File = Array.isArray(files.cap1) ? files.cap1[0] : null;
    const cap2File = Array.isArray(files.cap2) ? files.cap2[0] : null;
    const cap3File = Array.isArray(files.cap3) ? files.cap3[0] : null;
    const badgeFile = Array.isArray(files.badge) ? files.badge[0] : null;

    const tempPaths = [videoFile, cap1File, cap2File, cap3File, badgeFile]
      .filter(Boolean)
      .map((f) => f.path);

    const outPath = path.join(
      os.tmpdir(),
      `cookcut_short_out_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.mp4`
    );
    tempPaths.push(outPath);

    const cleanupTemps = () => {
      for (const p of tempPaths) {
        fs.promises.unlink(p).catch(() => {});
      }
    };

    if (!videoFile) {
      cleanupTemps();
      return res.status(400).json({ message: '합성할 원본 MP4 영상을 먼저 선택해 주세요.' });
    }

    const ffmpegBin = ffmpegStaticPath || 'ffmpeg';

    try {
      const rawDur = Number(req.body?.duration);
      const detectedDur =
        Number.isFinite(rawDur) && rawDur >= 1.5 && rawDur <= 65
          ? rawDur
          : await probeVideoDurationSec(ffmpegBin, videoFile.path);
      const duration = Math.max(2, Math.min(65, detectedDur));

      const rawBadgeSec = Number(req.body?.badgeSeconds);
      const badgeSec = Number.isFinite(rawBadgeSec)
        ? Math.max(1, Math.min(duration, rawBadgeSec))
        : Math.min(3.2, duration * 0.35);

      const t1 = Number((duration / 3).toFixed(2));
      const t2 = Number(((duration * 2) / 3).toFixed(2));
      const tEnd = Number(duration.toFixed(2));
      const badgeStart = Number(Math.max(0, duration - badgeSec).toFixed(2));

      const args = ['-y', '-i', videoFile.path];
      const overlays = [];

      const pushOverlay = (fileObj, start, end) => {
        if (!fileObj) return;
        const inputIdx = overlays.length + 1;
        args.push('-i', fileObj.path);
        overlays.push({ inputIdx, start, end });
      };

      pushOverlay(cap1File, 0, t1);
      pushOverlay(cap2File, t1, t2);
      pushOverlay(cap3File, t2, tEnd);
      pushOverlay(badgeFile, badgeStart, tEnd);

      const filterParts = [
        '[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1[v0]',
      ];

      let lastLabel = 'v0';
      overlays.forEach((ov, i) => {
        const nextLabel = `v${i + 1}`;
        filterParts.push(
          `[${lastLabel}][${ov.inputIdx}:v]overlay=0:0:enable='between(t,${ov.start},${ov.end})'[${nextLabel}]`
        );
        lastLabel = nextLabel;
      });

      args.push(
        '-filter_complex',
        filterParts.join(';'),
        '-map',
        `[${lastLabel}]`,
        '-map',
        '0:a?',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '21',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
        outPath
      );

      await runFfmpegAsync(ffmpegBin, args, 90000);

      const outBuffer = await fs.promises.readFile(outPath);
      const safeStem = clampString(req.body?.filename, 40, 'cookcut_short')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'cookcut_short';

      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Content-Disposition', `attachment; filename="${safeStem}.mp4"`);
      res.setHeader('Cache-Control', 'no-store');
      cleanupTemps();
      return res.send(outBuffer);
    } catch (err) {
      cleanupTemps();
      console.error('POST /api/admin/shorts/compose error:', err?.message || err);
      return res.status(500).json({
        message: 'MP4 자막·배지 합성에 실패했습니다. 영상 형식을 확인해 주세요.',
      });
    }
  });
});

// Dynamic XML Sitemap (auto-includes all public community posts & cached YouTube recipes)
app.get('/sitemap.xml', async (_req, res) => {
  const now = Date.now();
  if (cachedSitemapXml && now - cachedSitemapAt < SITEMAP_CACHE_TTL_MS) {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=600');
    return res.send(cachedSitemapXml);
  }

  try {
    const [postsSnap, recipesSnap] = await Promise.all([
      db.collection('communityPosts').limit(500).get(),
      db.collection('recipes').limit(500).get(),
    ]);

    const todayIso = new Date().toISOString().slice(0, 10);
    const urls = [
      { loc: `${SITE_ORIGIN}/`, lastmod: todayIso, changefreq: 'daily', priority: '1.0' },
      { loc: `${SITE_ORIGIN}/shorts`, lastmod: todayIso, changefreq: 'daily', priority: '0.95' },
      { loc: `${SITE_ORIGIN}/?tab=community`, lastmod: todayIso, changefreq: 'daily', priority: '0.9' },
    ];

    const seenPostIds = new Set();
    postsSnap.docs.forEach((d) => {
      const p = d.data() || {};
      const id = String(p.id || d.id || '').trim();
      if (!id || seenPostIds.has(id)) return;
      seenPostIds.add(id);
      urls.push({
        loc: `${SITE_ORIGIN}/c/${encodeURIComponent(id)}`,
        lastmod: String(p.updatedAt || p.createdAt || todayIso).slice(0, 10),
        changefreq: 'weekly',
        priority: '0.8',
      });
    });

    if (seenPostIds.size === 0) {
      SEED_COMMUNITY_POSTS.forEach((p) => {
        urls.push({
          loc: `${SITE_ORIGIN}/c/${encodeURIComponent(p.id)}`,
          lastmod: String(p.updatedAt || p.createdAt || todayIso).slice(0, 10),
          changefreq: 'weekly',
          priority: '0.8',
        });
      });
    }

    const seenVideoIds = new Set();
    recipesSnap.docs.forEach((d) => {
      const r = d.data() || {};
      const vid = String(r.videoId || d.id || '').trim();
      if (!vid || seenVideoIds.has(vid)) return;
      seenVideoIds.add(vid);
      urls.push({
        loc: `${SITE_ORIGIN}/r/${encodeURIComponent(vid)}`,
        lastmod: String(r.updatedAt || r.createdAt || todayIso).slice(0, 10),
        changefreq: 'weekly',
        priority: '0.8',
      });
    });

    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      urls
        .map(
          (u) =>
            `  <url>\n` +
            `    <loc>${escapeXml(u.loc)}</loc>\n` +
            `    <lastmod>${escapeXml(u.lastmod)}</lastmod>\n` +
            `    <changefreq>${escapeXml(u.changefreq)}</changefreq>\n` +
            `    <priority>${escapeXml(u.priority)}</priority>\n` +
            `  </url>`
        )
        .join('\n') +
      `\n</urlset>\n`;

    cachedSitemapXml = xml;
    cachedSitemapAt = now;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=600');
    return res.send(xml);
  } catch (err) {
    console.error('GET /sitemap.xml error:', err?.message || err);
    const fallbackXml =
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      `  <url><loc>${SITE_ORIGIN}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>\n` +
      `</urlset>\n`;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    return res.send(fallbackXml);
  }
});

const distDir = path.join(__dirname, 'dist');
if (fs.existsSync(distDir)) {
  const indexHtmlPath = path.join(distDir, 'index.html');
  const indexHtmlTemplate = fs.existsSync(indexHtmlPath)
    ? fs.readFileSync(indexHtmlPath, 'utf8')
    : '';

  app.use((req, res, next) => {
    if (req.path === '/sw.js' || req.path === '/manifest.webmanifest') {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    } else if (req.path === '/robots.txt') {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
    next();
  });

  // index: false ensures '/', '/r/:videoId', '/c/:postId', '/admin' all get dynamic SEO meta & JSON-LD
  app.use(express.static(distDir, { index: false }));

  app.use(async (req, res, next) => {
    if ((req.method === 'GET' || req.method === 'HEAD') && !req.path.startsWith('/api/')) {
      try {
        const seo = await resolveSeoForRequest(req);
        if (seo.noIndexHeader) {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
        if (req.method === 'HEAD') {
          return res.status(200).end();
        }
        if (indexHtmlTemplate.includes('<!-- SEO_HEAD_START -->')) {
          const html = indexHtmlTemplate.replace(
            /<!-- SEO_HEAD_START -->[\s\S]*?<!-- SEO_HEAD_END -->/,
            `<!-- SEO_HEAD_START -->\n    ${seo.markup}\n    <!-- SEO_HEAD_END -->`
          );
          return res.send(html);
        }
        return res.sendFile(indexHtmlPath);
      } catch (err) {
        console.error('Dynamic SEO render fallback:', err?.message || err);
        return res.sendFile(indexHtmlPath);
      }
    }
    return next();
  });
}

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(PORT, HOST, () => {
  console.log(`CookCut server listening at http://localhost:${PORT}`);
});
