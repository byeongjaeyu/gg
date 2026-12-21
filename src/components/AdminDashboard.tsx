import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Coins,
  CreditCard,
  Database,
  ExternalLink,
  Flag,
  Link2,
  Loader2,
  Lock,
  LogIn,
  MessageSquareText,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Trash2,
  Video,
  XCircle,
} from 'lucide-react';
import { communityPostToRecipe, formatRelativeKo } from '../utils/community';
import type { CommunityPost, Recipe } from '../types';
import { ShortsStudioWorkbench } from './ShortsStudioWorkbench';

interface ShortsStudioFeedItem {
  kind: 'community' | 'youtube';
  id: string;
  title: string;
  category: string;
  prepMinutes: number;
  baseServings: number;
  sharePath: string;
  post?: CommunityPost;
  recipe?: Recipe;
}

interface AdminOverview {
  adminEmail: string;
  isTossLive: boolean;
  coupangActiveMode?: 'openapi' | 'lptag' | 'custom' | 'fallback' | 'search';
  stats: {
    liveRevenueKrw: number;
    testRevenueKrw: number;
    totalPaidOrders: number;
    totalOrdersCount: number;
    totalCreditsSold: number;
    totalRemainingCredits: number;
    totalCommunityPosts: number;
    totalCachedRecipes: number;
    totalProfiles: number;
    openReportsCount: number;
    totalReportsCount: number;
    coupangClicksTotal?: number;
    coupangClicksToday?: number;
  };
  dailyQuota: {
    date: string;
    used: number;
    limit: number;
    remaining: number;
    perUserLimit: number;
  };
}

interface CoupangCustomLink {
  keyword: string;
  url: string;
}

interface CoupangTopKeyword {
  keyword: string;
  clicks: number;
  lastRecipe: string;
  lastMode: string;
  updatedAt: string;
}

interface AdminCoupangData {
  settings: {
    partnerId: string;
    subId: string;
    fallbackUrl: string;
    customLinks: CoupangCustomLink[];
    updatedAt: string;
    updatedBy: string;
  };
  hasApiKeys: boolean;
  activeMode: 'openapi' | 'lptag' | 'custom' | 'fallback' | 'search';
  stats: {
    totalClicks: number;
    todayClicks: number;
    lastClickedAt: string;
    topKeywords: CoupangTopKeyword[];
  };
}

interface AdminReport {
  id: string;
  targetType: 'post' | 'comment';
  targetId: string;
  postId: string;
  targetTitle: string;
  targetSnippet: string;
  targetAuthorId: string;
  targetAuthorName: string;
  reporterUid: string;
  reporterEmail: string;
  reason: string;
  detail: string;
  status: 'OPEN' | 'RESOLVED' | 'DISMISSED';
  resolutionNote: string;
  resolvedBy: string;
  resolvedAt: string;
  createdAt: string;
}

interface AdminPostItem {
  id: string;
  title: string;
  category: string;
  authorId: string;
  authorName: string;
  likeCount: number;
  commentCount: number;
  stepCount: number;
  openReportCount: number;
  createdAt: string;
}

interface AdminOrderItem {
  orderId: string;
  uid: string;
  email: string;
  displayName: string;
  orderName: string;
  credits: number;
  amount: number;
  status: string;
  method: string;
  isLive: boolean;
  receiptUrl: string;
  failMessage: string;
  createdAt: string;
  approvedAt: string;
}

interface AdminWalletItem {
  uid: string;
  displayName: string;
  email: string;
  credits: number;
  totalPurchased: number;
  totalUsed: number;
  updatedAt: string;
}

interface AdminCachedRecipeItem {
  videoId: string;
  title: string;
  channelName: string;
  category: string;
  sourceType: string;
  stepCount: number;
  createdAt: string;
}

type AdminTab = 'shorts' | 'coupang' | 'reports' | 'posts' | 'payments' | 'recipes';

const COUPANG_MODE_LABELS: Record<string, string> = {
  openapi: 'Open API 자동 딥링크',
  lptag: '파트너스 ID (lptag) 연동',
  custom: '커스텀 제휴 링크 연동',
  custom_exact: '커스텀 정확 매칭',
  custom_match: '커스텀 키워드 매칭',
  fallback: '기본 제휴 링크 폴백',
  search: '기본 검색 (미설정)',
};

interface AdminDashboardProps {
  user: User | null;
  authReady: boolean;
  onRequestSignIn: () => Promise<unknown>;
  onSignOut: () => Promise<void>;
  onExitAdmin: () => void;
  onOpenPostById: (postId: string) => void;
  onOpenShortsHub?: () => void;
  onOpenShortsKitByPostId?: (postId: string) => void;
  onOpenShortsKitByVideoId?: (videoId: string) => void;
}

export function AdminDashboard({
  user,
  authReady,
  onRequestSignIn,
  onSignOut,
  onExitAdmin,
  onOpenPostById,
  onOpenShortsHub,
  onOpenShortsKitByPostId,
  onOpenShortsKitByVideoId,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('shorts');
  const [loading, setLoading] = useState<boolean>(true);
  const [forbidden, setForbidden] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [reportFilter, setReportFilter] = useState<'OPEN' | 'ALL'>('OPEN');

  const [posts, setPosts] = useState<AdminPostItem[]>([]);
  const [postQuery, setPostQuery] = useState<string>('');

  const [orders, setOrders] = useState<AdminOrderItem[]>([]);
  const [wallets, setWallets] = useState<AdminWalletItem[]>([]);
  const [orderStatusFilter, setOrderStatusFilter] = useState<'ALL' | 'DONE' | 'FAILED' | 'PENDING'>('ALL');

  const [cachedRecipes, setCachedRecipes] = useState<AdminCachedRecipeItem[]>([]);
  const [shortsFeed, setShortsFeed] = useState<ShortsStudioFeedItem[]>([]);
  const [selectedStudioKey, setSelectedStudioKey] = useState<string>('');
  const [studioMode, setStudioMode] = useState<'recipe' | 'custom'>('recipe');
  const [studioQuery, setStudioQuery] = useState<string>('');
  const [customDishTitle, setCustomDishTitle] = useState<string>('5분 버터간장 계란밥');
  const [customIngredientsText, setCustomIngredientsText] = useState<string>('버터, 계란, 진간장, 밥, 참깨');

  const [coupangData, setCoupangData] = useState<AdminCoupangData | null>(null);
  const [cpPartnerId, setCpPartnerId] = useState<string>('');
  const [cpSubId, setCpSubId] = useState<string>('cookcut');
  const [cpFallbackUrl, setCpFallbackUrl] = useState<string>('');
  const [cpCustomLinks, setCpCustomLinks] = useState<CoupangCustomLink[]>([]);
  const [cpSaving, setCpSaving] = useState<boolean>(false);
  const [cpTestQuery, setCpTestQuery] = useState<string>('돼지고기');
  const [cpTestResult, setCpTestResult] = useState<{
    query: string;
    url: string;
    mode: string;
    matchedKeyword?: string;
  } | null>(null);
  const [cpTesting, setCpTesting] = useState<boolean>(false);

  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const authedFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      if (!user) throw new Error('AUTH_REQUIRED');
      const token = await user.getIdToken();
      return fetch(url, {
        ...init,
        headers: {
          ...(init?.headers || {}),
          Authorization: `Bearer ${token}`,
        },
      });
    },
    [user]
  );

  const loadAll = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setForbidden(false);
    try {
      const ovRes = await authedFetch('/api/admin/overview');
      if (ovRes.status === 403) {
        setForbidden(true);
        setOverview(null);
        return;
      }
      const ovData = await ovRes.json().catch(() => ({}));
      if (!ovRes.ok) {
        setError(ovData.message || '관리자 데이터를 불러오지 못했습니다.');
        return;
      }
      setOverview(ovData as AdminOverview);

      const [repRes, postRes, payRes, recRes, cpRes, feedRes] = await Promise.all([
        authedFetch('/api/admin/reports'),
        authedFetch('/api/admin/posts'),
        authedFetch('/api/admin/payments'),
        authedFetch('/api/admin/recipes'),
        authedFetch('/api/admin/coupang'),
        fetch('/api/shorts/feed'),
      ]);

      const [repData, postData, payData, recData, cpJson, feedJson] = await Promise.all([
        repRes.json().catch(() => ({})),
        postRes.json().catch(() => ({})),
        payRes.json().catch(() => ({})),
        recRes.json().catch(() => ({})),
        cpRes.json().catch(() => ({})),
        feedRes.json().catch(() => ({})),
      ]);

      setReports(Array.isArray(repData.reports) ? repData.reports : []);
      setPosts(Array.isArray(postData.posts) ? postData.posts : []);
      setOrders(Array.isArray(payData.orders) ? payData.orders : []);
      setWallets(Array.isArray(payData.wallets) ? payData.wallets : []);
      setCachedRecipes(Array.isArray(recData.recipes) ? recData.recipes : []);
      const feedItems: ShortsStudioFeedItem[] = Array.isArray(feedJson.items) ? feedJson.items : [];
      setShortsFeed(feedItems);
      setSelectedStudioKey((prev) => {
        if (prev && feedItems.some((it) => `${it.kind}:${it.id}` === prev)) return prev;
        return feedItems[0] ? `${feedItems[0].kind}:${feedItems[0].id}` : '';
      });
      if (cpRes.ok && cpJson?.settings) {
        const typed = cpJson as AdminCoupangData;
        setCoupangData(typed);
        setCpPartnerId(typed.settings.partnerId || '');
        setCpSubId(typed.settings.subId || 'cookcut');
        setCpFallbackUrl(typed.settings.fallbackUrl || '');
        setCpCustomLinks(Array.isArray(typed.settings.customLinks) ? typed.settings.customLinks : []);
      }
    } catch {
      setError('네트워크 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  }, [user, authedFetch]);

  useEffect(() => {
    if (!authReady) return;
    void loadAll();
  }, [authReady, loadAll]);

  const handleSaveCoupangSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setCpSaving(true);
    try {
      const cleanedLinks = cpCustomLinks
        .map((row) => ({ keyword: row.keyword.trim(), url: row.url.trim() }))
        .filter((row) => row.keyword || row.url);

      const res = await authedFetch('/api/admin/coupang', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          partnerId: cpPartnerId.trim(),
          subId: cpSubId.trim() || 'cookcut',
          fallbackUrl: cpFallbackUrl.trim(),
          customLinks: cleanedLinks,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setToast('쿠팡 파트너스 설정이 즉시 반영되었습니다!');
        setCpTestResult(null);
        await loadAll();
      } else {
        setToast(data.message || '쿠팡 설정 저장에 실패했습니다.');
      }
    } finally {
      setCpSaving(false);
    }
  };

  const handleTestCoupangLink = async () => {
    const q = cpTestQuery.trim() || '돼지고기';
    setCpTesting(true);
    try {
      const res = await authedFetch('/api/admin/coupang/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setCpTestResult(data);
      } else {
        setToast(data.message || '링크 테스트에 실패했습니다.');
      }
    } finally {
      setCpTesting(false);
    }
  };

  const handleQuickAddCustomKeyword = (keyword: string) => {
    const exists = cpCustomLinks.some(
      (item) => item.keyword.trim().toLowerCase() === keyword.trim().toLowerCase()
    );
    if (exists) {
      setToast(`"${keyword}" 항목이 이미 커스텀 링크 목록에 있습니다.`);
      return;
    }
    setCpCustomLinks((prev) => [{ keyword, url: '' }, ...prev]);
    setToast(`"${keyword}" 추가됨 — 쿠팡 단축 링크를 붙여넣고 저장하세요.`);
  };

  const handleReportAction = async (
    reportId: string,
    action: 'resolve' | 'dismiss' | 'resolve_and_delete'
  ) => {
    if (action === 'resolve_and_delete') {
      if (!window.confirm('신고된 게시글/댓글을 영구 삭제하고 신고를 처리할까요?')) return;
    }
    setBusyId(reportId);
    try {
      const res = await authedFetch(`/api/admin/reports/${encodeURIComponent(reportId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setToast(
          action === 'resolve_and_delete'
            ? '콘텐츠를 삭제하고 신고를 처리했습니다.'
            : action === 'dismiss'
              ? '신고를 기각 처리했습니다.'
              : '신고를 검토 완료 처리했습니다.'
        );
        await loadAll();
      } else {
        setToast(data.message || '처리에 실패했습니다.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePost = async (postId: string, title: string) => {
    if (!window.confirm(`"${title}" 게시글을 관리자 권한으로 삭제할까요?`)) return;
    setBusyId(postId);
    try {
      const res = await authedFetch(`/api/admin/posts/${encodeURIComponent(postId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setToast('게시글을 삭제했습니다.');
        await loadAll();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleAdjustCredits = async (uid: string, delta: number) => {
    const label = delta > 0 ? `+${delta}회 지급` : `${delta}회 차감`;
    if (!window.confirm(`회원(${uid.slice(0, 8)}...)에게 크레딧 ${label}할까요?`)) return;
    setBusyId(`wallet_${uid}`);
    try {
      const res = await authedFetch(`/api/admin/wallets/${encodeURIComponent(uid)}/adjust`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delta, reason: `어드민 콘솔 수동 ${label}` }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setToast(`크레딧 ${label} 완료! 현재 잔액: ${data.credits}회`);
        await loadAll();
      } else {
        setToast(data.message || '크레딧 조정에 실패했습니다.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteCachedRecipe = async (videoId: string, title: string) => {
    if (!window.confirm(`AI 캐시 레시피 "${title}" (${videoId})를 삭제할까요?`)) return;
    setBusyId(videoId);
    try {
      const res = await authedFetch(`/api/admin/recipes/${encodeURIComponent(videoId)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setToast('AI 캐시 레시피를 삭제했습니다.');
        await loadAll();
      }
    } finally {
      setBusyId(null);
    }
  };

  const filteredReports = useMemo(
    () => (reportFilter === 'OPEN' ? reports.filter((r) => r.status === 'OPEN') : reports),
    [reports, reportFilter]
  );

  const filteredPosts = useMemo(() => {
    const q = postQuery.trim().toLowerCase();
    if (!q) return posts;
    return posts.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [posts, postQuery]);

  const filteredOrders = useMemo(() => {
    if (orderStatusFilter === 'ALL') return orders;
    if (orderStatusFilter === 'FAILED') {
      return orders.filter((o) => o.status === 'FAILED' || o.status === 'CANCELED');
    }
    return orders.filter((o) => o.status === orderStatusFilter);
  }, [orders, orderStatusFilter]);

  const filteredStudioFeed = useMemo(() => {
    const q = studioQuery.trim().toLowerCase();
    if (!q) return shortsFeed;
    return shortsFeed.filter(
      (it) => it.title.toLowerCase().includes(q) || it.category.toLowerCase().includes(q)
    );
  }, [shortsFeed, studioQuery]);

  const activeStudioTarget = useMemo<{ recipe: Recipe; shareUrl: string }>(() => {
    if (studioMode === 'custom') {
      const title = customDishTitle.trim() || '5분 초간단 자취요리';
      const ingNames = customIngredientsText
        .split(/[,/\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return {
        recipe: {
          videoId: 'custom_short',
          youtubeUrl: 'https://cook.heesoo.online/shorts',
          title,
          channelName: '쿡컷 쇼츠',
          thumbnailUrl: '',
          summary: `${title} 초간단 실전 레시피`,
          category: '자취요리',
          difficulty: '쉬움',
          prepMinutes: 10,
          baseServings: 1,
          ingredients: ingNames.map((name) => ({
            name,
            amount: null,
            unit: '적당량',
            note: '',
            essential: true,
            coupangQuery: name,
          })),
          steps: [
            {
              order: 1,
              title: `${ingNames.slice(0, 2).join(' + ') || title} 준비`,
              instruction: '재료를 한입 크기로 손질해 주세요.',
              timerSeconds: null,
              timestampSeconds: null,
              tip: '',
            },
            {
              order: 2,
              title: '센 불에 빠르게 볶기',
              instruction: '지글지글 맛있게 익혀 완성합니다.',
              timerSeconds: 120,
              timestampSeconds: null,
              tip: '',
            },
          ],
          sourceType: 'curated',
          isPublic: true,
          createdAt: '',
        },
        shareUrl: 'https://cook.heesoo.online/shorts',
      };
    }

    const picked =
      shortsFeed.find((it) => `${it.kind}:${it.id}` === selectedStudioKey) || shortsFeed[0];
    if (picked) {
      const resolvedRecipe =
        picked.kind === 'community' && picked.post
          ? communityPostToRecipe(picked.post)
          : picked.recipe;
      if (resolvedRecipe) {
        return {
          recipe: resolvedRecipe,
          shareUrl: `https://cook.heesoo.online${picked.sharePath}`,
        };
      }
    }

    return {
      recipe: {
        videoId: 'cookcut_home',
        youtubeUrl: 'https://cook.heesoo.online/shorts',
        title: customDishTitle.trim() || '10분 초간단 집밥',
        channelName: '쿡컷',
        thumbnailUrl: '',
        summary: '인분 자동 계량 + 원터치 요리 타이머',
        category: '자취요리',
        difficulty: '쉬움',
        prepMinutes: 10,
        baseServings: 1,
        ingredients: [
          { name: '버터', amount: 1, unit: '큰술', note: '', essential: true, coupangQuery: '버터' },
          { name: '계란', amount: 2, unit: '개', note: '', essential: true, coupangQuery: '계란' },
          { name: '진간장', amount: 1, unit: '큰술', note: '', essential: true, coupangQuery: '진간장' },
        ],
        steps: [
          {
            order: 1,
            title: '버터에 계란 노릇하게 굽기',
            instruction: '가장자리가 바삭해지게 구워주세요.',
            timerSeconds: 90,
            timestampSeconds: null,
            tip: '',
          },
          {
            order: 2,
            title: '간장 한 바퀴 두르고 완성',
            instruction: '따뜻한 밥 위에 올려 비벼 드세요.',
            timerSeconds: null,
            timestampSeconds: null,
            tip: '',
          },
        ],
        sourceType: 'curated',
        isPublic: true,
        createdAt: '',
      },
      shareUrl: 'https://cook.heesoo.online/shorts',
    };
  }, [studioMode, customDishTitle, customIngredientsText, shortsFeed, selectedStudioKey]);

  // 1. Auth loading
  if (!authReady) {
    return (
      <div className="admin-gate-shell">
        <div className="admin-gate-card">
          <Loader2 size={28} className="spin" />
          <p>관리자 세션을 확인 중입니다...</p>
        </div>
      </div>
    );
  }

  // 2. Not logged in
  if (!user) {
    return (
      <div className="admin-gate-shell">
        <div className="admin-gate-card">
          <span className="admin-gate-icon">
            <Lock size={26} />
          </span>
          <h1>CookCut Admin</h1>
          <p>관리자 전용 페이지입니다. 등록된 관리자 Google 계정으로 로그인해 주세요.</p>
          <div className="admin-gate-actions">
            <button type="button" className="btn btn-primary" onClick={() => void onRequestSignIn()}>
              <LogIn size={16} /> 관리자 Google 로그인
            </button>
            <button type="button" className="btn btn-ghost" onClick={onExitAdmin}>
              <ArrowLeft size={15} /> 서비스로 돌아가기
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Forbidden (non-admin Google user)
  if (forbidden) {
    return (
      <div className="admin-gate-shell">
        <div className="admin-gate-card">
          <span className="admin-gate-icon danger">
            <ShieldAlert size={28} />
          </span>
          <h1>접근 권한이 없습니다 (403)</h1>
          <p>
            현재 로그인된 계정(<strong>{user.email}</strong>)에는 관리자 권한이 없습니다.
          </p>
          <div className="admin-gate-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={async () => {
                await onSignOut();
                await onRequestSignIn();
              }}
            >
              다른 계정으로 로그인
            </button>
            <button type="button" className="btn btn-primary" onClick={onExitAdmin}>
              <ArrowLeft size={15} /> 쿡컷 홈으로 이동
            </button>
          </div>
        </div>
      </div>
    );
  }

  const stats = overview?.stats;

  return (
    <div className="admin-shell">
      {/* Admin Header */}
      <header className="admin-header">
        <div className="admin-header-inner">
          <div className="admin-brand">
            <span className="admin-brand-badge">
              <ShieldCheck size={18} />
            </span>
            <div>
              <strong>CookCut Admin</strong>
              <span>{overview?.adminEmail || user.email}</span>
            </div>
            {overview && (
              <span className={`admin-mode-pill ${overview.isTossLive ? 'live' : 'test'}`}>
                {overview.isTossLive ? 'LIVE 결제' : 'TEST 결제'}
              </span>
            )}
            {overview && (
              <button
                type="button"
                className={`admin-mode-pill clickable ${
                  overview.coupangActiveMode && overview.coupangActiveMode !== 'search'
                    ? 'live'
                    : 'warn'
                }`}
                onClick={() => setActiveTab('coupang')}
                title="쿠팡 파트너스 설정 열기"
              >
                {overview.coupangActiveMode && overview.coupangActiveMode !== 'search'
                  ? '쿠팡 수익 ON'
                  : '쿠팡 미설정'}
              </button>
            )}
          </div>

          <div className="admin-header-actions">
            {onOpenShortsHub && (
              <button
                type="button"
                className="btn btn-secondary compact"
                onClick={onOpenShortsHub}
                title="쇼츠·릴스 프로필 링크 허브 (/shorts)"
              >
                <Video size={14} />
                <span className="hide-mobile">쇼츠 허브</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost compact"
              onClick={() => void loadAll()}
              disabled={loading}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              <span className="hide-mobile">새로고침</span>
            </button>
            <button type="button" className="btn btn-dark compact" onClick={onExitAdmin}>
              <ArrowLeft size={14} />
              <span>서비스 홈</span>
            </button>
          </div>
        </div>
      </header>

      {toast && (
        <div className="admin-toast" role="status">
          {toast}
        </div>
      )}

      <main className="admin-main">
        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}

        {/* KPI Overview Grid */}
        <section className="admin-kpi-grid" aria-label="핵심 운영 지표">
          <div className="admin-kpi-card">
            <div className="admin-kpi-top">
              <span>결제 매출 (실결제)</span>
              <CreditCard size={16} />
            </div>
            <strong>₩{(stats?.liveRevenueKrw ?? 0).toLocaleString('ko-KR')}</strong>
            <small>
              테스트 ₩{(stats?.testRevenueKrw ?? 0).toLocaleString('ko-KR')} · 완료{' '}
              {stats?.totalPaidOrders ?? 0}건
            </small>
          </div>

          <div
            className="admin-kpi-card is-clickable"
            onClick={() => setActiveTab('coupang')}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') setActiveTab('coupang');
            }}
          >
            <div className="admin-kpi-top">
              <span>쿠팡 파트너스 클릭</span>
              <ShoppingCart size={16} />
            </div>
            <strong>{(stats?.coupangClicksTotal ?? 0).toLocaleString('ko-KR')}회</strong>
            <small>
              오늘 {stats?.coupangClicksToday ?? 0}회 ·{' '}
              {COUPANG_MODE_LABELS[overview?.coupangActiveMode || 'search']}
            </small>
          </div>

          <div
            className={`admin-kpi-card ${(stats?.openReportsCount ?? 0) > 0 ? 'has-alert' : ''}`}
          >
            <div className="admin-kpi-top">
              <span>미처리 신고</span>
              <AlertTriangle size={16} />
            </div>
            <strong>{stats?.openReportsCount ?? 0}건</strong>
            <small>
              게시글 {stats?.totalCommunityPosts ?? 0}개 · 셰프 {stats?.totalProfiles ?? 0}명
            </small>
          </div>

          <div className="admin-kpi-card">
            <div className="admin-kpi-top">
              <span>오늘 AI 무료 할당</span>
              <Coins size={16} />
            </div>
            <strong>
              {overview?.dailyQuota.used ?? 0} / {overview?.dailyQuota.limit ?? 25}
            </strong>
            <small>
              판매 크레딧 {stats?.totalCreditsSold ?? 0}회 · 미사용 잔액 {stats?.totalRemainingCredits ?? 0}회
            </small>
          </div>
        </section>

        {/* Admin Section Tabs */}
        <nav className="admin-tabs" aria-label="관리자 메뉴">
          <button
            type="button"
            className={`admin-tab-btn ${activeTab === 'shorts' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('shorts')}
          >
            <Video size={15} />
            <span>쇼츠 만들기</span>
          </button>
          <button
            type="button"
            className={`admin-tab-btn ${activeTab === 'coupang' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('coupang')}
          >
            <ShoppingCart size={15} />
            <span>쿠팡 파트너스</span>
            <span className="admin-tab-count-pill">{stats?.coupangClicksTotal ?? 0}</span>
          </button>
          <button
            type="button"
            className={`admin-tab-btn ${activeTab === 'reports' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('reports')}
          >
            <Flag size={15} />
            <span>신고 관리</span>
            {(stats?.openReportsCount ?? 0) > 0 && (
              <span className="admin-tab-alert-badge">{stats?.openReportsCount}</span>
            )}
          </button>
          <button
            type="button"
            className={`admin-tab-btn ${activeTab === 'posts' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('posts')}
          >
            <MessageSquareText size={15} />
            <span>게시판 관리 ({posts.length})</span>
          </button>
          <button
            type="button"
            className={`admin-tab-btn ${activeTab === 'payments' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('payments')}
          >
            <CreditCard size={15} />
            <span>결제 · 크레딧 ({orders.length})</span>
          </button>
          <button
            type="button"
            className={`admin-tab-btn ${activeTab === 'recipes' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('recipes')}
          >
            <Database size={15} />
            <span>AI 캐시 ({cachedRecipes.length})</span>
          </button>
        </nav>

        {loading && !overview ? (
          <div className="community-empty-box">
            <Loader2 size={24} className="spin" />
            <p>운영 데이터를 불러오는 중...</p>
          </div>
        ) : (
          <>
            {/* TAB 0: 1-SCREEN SHORTS STUDIO */}
            {activeTab === 'shorts' && (
              <section className="admin-panel">
                <div className="admin-panel-head">
                  <div>
                    <h2>원클릭 쇼츠 스튜디오 (Flow → 쿠팡/쿡컷 자동 마감)</h2>
                    <p className="admin-muted" style={{ margin: '4px 0 0' }}>
                      이동 없이 한 화면에서 레시피 선택 → Flow 프롬프트 복사 → MP4 배지 합성 → 실제 클릭 링크 복사까지 끝냅니다.
                    </p>
                  </div>
                  <div className="community-sort-group">
                    <button
                      type="button"
                      className={`comm-sort-btn ${studioMode === 'recipe' ? 'is-active' : ''}`}
                      onClick={() => setStudioMode('recipe')}
                    >
                      등록 레시피 ({shortsFeed.length})
                    </button>
                    <button
                      type="button"
                      className={`comm-sort-btn ${studioMode === 'custom' ? 'is-active' : ''}`}
                      onClick={() => setStudioMode('custom')}
                    >
                      직접 요리명 입력
                    </button>
                  </div>
                </div>

                <div className="shorts-studio-picker">
                  {studioMode === 'recipe' ? (
                    <div className="shorts-studio-picker-row">
                      <label className="admin-search-box" aria-label="레시피 검색">
                        <Search size={15} />
                        <input
                          type="search"
                          value={studioQuery}
                          onChange={(e) => setStudioQuery(e.target.value)}
                          placeholder="레시피 필터링 (예: 김치, 제육, 계란)"
                        />
                      </label>
                      <select
                        className="shorts-studio-select"
                        aria-label="쇼츠를 만들 레시피 선택"
                        value={selectedStudioKey}
                        onChange={(e) => setSelectedStudioKey(e.target.value)}
                      >
                        {filteredStudioFeed.map((item) => {
                          const key = `${item.kind}:${item.id}`;
                          return (
                            <option key={key} value={key}>
                              [{item.kind === 'community' ? '커뮤니티' : 'AI캐시'}] {item.title} ({item.prepMinutes}분)
                            </option>
                          );
                        })}
                        {filteredStudioFeed.length === 0 && (
                          <option value="">검색 결과 없음 — &lsquo;직접 요리명 입력&rsquo;을 이용해 보세요</option>
                        )}
                      </select>
                    </div>
                  ) : (
                    <div className="shorts-compose-two-col">
                      <div className="shorts-compose-field">
                        <label htmlFor="admin-custom-dish">요리 이름</label>
                        <input
                          id="admin-custom-dish"
                          type="text"
                          value={customDishTitle}
                          onChange={(e) => setCustomDishTitle(e.target.value)}
                          placeholder="예: 5분 버터간장 계란밥"
                        />
                      </div>
                      <div className="shorts-compose-field">
                        <label htmlFor="admin-custom-ings">핵심 재료 (쉼표로 구분 → 쿠팡 링크 자동 생성)</label>
                        <input
                          id="admin-custom-ings"
                          type="text"
                          value={customIngredientsText}
                          onChange={(e) => setCustomIngredientsText(e.target.value)}
                          placeholder="예: 버터, 계란, 진간장, 밥"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <ShortsStudioWorkbench
                  recipe={activeStudioTarget.recipe}
                  shareUrl={activeStudioTarget.shareUrl}
                  user={user}
                  coupangModeLabel={
                    COUPANG_MODE_LABELS[overview?.coupangActiveMode || 'search'] || '쿠팡 연동'
                  }
                />
              </section>
            )}

            {/* TAB 1: REPORTS */}
            {activeTab === 'reports' && (
              <section className="admin-panel">
                <div className="admin-panel-head">
                  <h2>신고 접수 현황</h2>
                  <div className="community-sort-group">
                    <button
                      type="button"
                      className={`comm-sort-btn ${reportFilter === 'OPEN' ? 'is-active' : ''}`}
                      onClick={() => setReportFilter('OPEN')}
                    >
                      미처리만 ({reports.filter((r) => r.status === 'OPEN').length})
                    </button>
                    <button
                      type="button"
                      className={`comm-sort-btn ${reportFilter === 'ALL' ? 'is-active' : ''}`}
                      onClick={() => setReportFilter('ALL')}
                    >
                      전체 ({reports.length})
                    </button>
                  </div>
                </div>

                {filteredReports.length === 0 ? (
                  <div className="community-empty-box">
                    <CheckCircle2 size={30} style={{ color: '#2f7d4d' }} />
                    <h3>{reportFilter === 'OPEN' ? '미처리 신고가 없습니다!' : '접수된 신고가 없습니다'}</h3>
                    <p>커뮤니티가 깨끗하게 운영되고 있어요.</p>
                  </div>
                ) : (
                  <div className="admin-list">
                    {filteredReports.map((rep) => (
                      <div key={rep.id} className={`admin-report-card status-${rep.status.toLowerCase()}`}>
                        <div className="admin-report-top">
                          <div className="admin-badges-row">
                            <span className={`admin-status-pill ${rep.status.toLowerCase()}`}>
                              {rep.status === 'OPEN'
                                ? '미처리'
                                : rep.status === 'RESOLVED'
                                  ? '처리 완료'
                                  : '기각'}
                            </span>
                            <span className="admin-type-pill">
                              {rep.targetType === 'post' ? '게시글' : '댓글'}
                            </span>
                            <span className="admin-reason-pill">{rep.reason}</span>
                          </div>
                          <span className="admin-time">{formatRelativeKo(rep.createdAt)}</span>
                        </div>

                        <div className="admin-report-body">
                          <strong>{rep.targetTitle || '신고 대상'}</strong>
                          <p className="admin-snippet">“{rep.targetSnippet || '(내용 없음)'}”</p>
                          {rep.detail && <p className="admin-report-detail">신고 메모: {rep.detail}</p>}
                          <div className="admin-report-meta">
                            <span>작성자: {rep.targetAuthorName || rep.targetAuthorId}</span>
                            <span>신고자: {rep.reporterEmail || rep.reporterUid}</span>
                          </div>
                          {rep.resolutionNote && (
                            <p className="admin-resolution-note">
                              처리 기록: {rep.resolutionNote} ({rep.resolvedBy})
                            </p>
                          )}
                        </div>

                        <div className="admin-report-actions">
                          {rep.postId && (
                            <button
                              type="button"
                              className="btn btn-ghost compact"
                              onClick={() => onOpenPostById(rep.postId)}
                            >
                              원문 보기 <ExternalLink size={12} />
                            </button>
                          )}
                          {rep.status === 'OPEN' && (
                            <>
                              <button
                                type="button"
                                className="btn btn-danger compact"
                                onClick={() => void handleReportAction(rep.id, 'resolve_and_delete')}
                                disabled={busyId === rep.id}
                              >
                                <Trash2 size={13} /> 콘텐츠 삭제 + 처리
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary compact"
                                onClick={() => void handleReportAction(rep.id, 'resolve')}
                                disabled={busyId === rep.id}
                              >
                                <CheckCircle2 size={13} /> 검토 완료
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost compact"
                                onClick={() => void handleReportAction(rep.id, 'dismiss')}
                                disabled={busyId === rep.id}
                              >
                                <XCircle size={13} /> 기각
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* TAB 2: COMMUNITY POSTS */}
            {activeTab === 'posts' && (
              <section className="admin-panel">
                <div className="admin-panel-head">
                  <h2>커뮤니티 게시글 관리 ({filteredPosts.length})</h2>
                  <div className="admin-search-box">
                    <Search size={14} />
                    <input
                      type="text"
                      value={postQuery}
                      onChange={(e) => setPostQuery(e.target.value)}
                      placeholder="제목·작성자·카테고리 검색"
                    />
                  </div>
                </div>

                {filteredPosts.length === 0 ? (
                  <div className="community-empty-box">
                    <p>표시할 게시글이 없습니다.</p>
                  </div>
                ) : (
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>카테고리</th>
                          <th>제목</th>
                          <th>작성자</th>
                          <th>반응</th>
                          <th>신고</th>
                          <th>작성일</th>
                          <th>관리</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredPosts.map((p) => (
                          <tr key={p.id}>
                            <td>
                              <span className="meta-badge category">{p.category}</span>
                            </td>
                            <td className="admin-cell-title">
                              <strong>{p.title}</strong>
                              <small>{p.stepCount}단계</small>
                            </td>
                            <td>{p.authorName}</td>
                            <td className="admin-nowrap">
                              추천 {p.likeCount} · 댓글 {p.commentCount}
                            </td>
                            <td>
                              {p.openReportCount > 0 ? (
                                <span className="admin-status-pill open">신고 {p.openReportCount}</span>
                              ) : (
                                <span className="admin-muted">0</span>
                              )}
                            </td>
                            <td className="admin-nowrap">
                              {p.createdAt ? new Date(p.createdAt).toLocaleDateString('ko-KR') : '-'}
                            </td>
                            <td className="admin-nowrap">
                              <div className="admin-row-actions">
                                {onOpenShortsKitByPostId && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary compact"
                                    onClick={() => onOpenShortsKitByPostId(p.id)}
                                  >
                                    <Video size={13} /> 쇼츠 키트
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-ghost compact"
                                  onClick={() => onOpenPostById(p.id)}
                                >
                                  보기
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-danger compact"
                                  onClick={() => void handleDeletePost(p.id, p.title)}
                                  disabled={busyId === p.id}
                                >
                                  <Trash2 size={13} /> 삭제
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {/* TAB 3: PAYMENTS & WALLETS */}
            {activeTab === 'payments' && (
              <div className="admin-payments-stack">
                <section className="admin-panel">
                  <div className="admin-panel-head">
                    <h2>토스페이먼츠 결제 내역 ({filteredOrders.length})</h2>
                    <div className="community-sort-group">
                      {(['ALL', 'DONE', 'FAILED', 'PENDING'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={`comm-sort-btn ${orderStatusFilter === st ? 'is-active' : ''}`}
                          onClick={() => setOrderStatusFilter(st)}
                        >
                          {st === 'ALL'
                            ? '전체'
                            : st === 'DONE'
                              ? '완료'
                              : st === 'FAILED'
                                ? '실패/취소'
                                : '대기'}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredOrders.length === 0 ? (
                    <div className="community-empty-box">
                      <CreditCard size={28} />
                      <h3>결제 내역이 아직 없습니다</h3>
                      <p>사용자가 크레딧을 충전하면 주문번호·결제수단·영수증이 여기에 실시간 집계됩니다.</p>
                    </div>
                  ) : (
                    <div className="admin-table-wrap">
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th>상태</th>
                            <th>구매자</th>
                            <th>상품</th>
                            <th>금액</th>
                            <th>결제수단</th>
                            <th>일시</th>
                            <th>영수증</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredOrders.map((o) => (
                            <tr key={o.orderId}>
                              <td className="admin-nowrap">
                                <span
                                  className={`admin-status-pill ${
                                    o.status === 'DONE'
                                      ? 'resolved'
                                      : o.status === 'PENDING' || o.status === 'CONFIRMING'
                                        ? 'pending'
                                        : 'open'
                                  }`}
                                >
                                  {o.status}
                                </span>
                                <span className={`admin-env-tag ${o.isLive ? 'live' : 'test'}`}>
                                  {o.isLive ? 'LIVE' : 'TEST'}
                                </span>
                              </td>
                              <td>
                                <strong>{o.displayName}</strong>
                                <small className="admin-sub-cell">{o.email || o.uid.slice(0, 10)}</small>
                              </td>
                              <td>
                                <strong>{o.orderName}</strong>
                                <small className="admin-sub-cell">+{o.credits}회</small>
                              </td>
                              <td className="admin-nowrap">
                                <strong>₩{o.amount.toLocaleString('ko-KR')}</strong>
                              </td>
                              <td className="admin-nowrap">{o.method || '-'}</td>
                              <td className="admin-nowrap">
                                {o.approvedAt || o.createdAt
                                  ? new Date(o.approvedAt || o.createdAt).toLocaleString('ko-KR', {
                                      month: '2-digit',
                                      day: '2-digit',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })
                                  : '-'}
                              </td>
                              <td className="admin-nowrap">
                                {o.receiptUrl ? (
                                  <a
                                    href={o.receiptUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="receipt-link"
                                  >
                                    영수증 <ExternalLink size={11} />
                                  </a>
                                ) : o.failMessage ? (
                                  <span className="admin-fail-msg" title={o.failMessage}>
                                    {o.failMessage.slice(0, 24)}
                                  </span>
                                ) : (
                                  '-'
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className="admin-panel">
                  <div className="admin-panel-head">
                    <h2>회원 크레딧 지갑 · 수동 지급/차감 ({wallets.length})</h2>
                  </div>

                  {wallets.length === 0 ? (
                    <div className="community-empty-box">
                      <Coins size={26} />
                      <p>크레딧 지갑 기록이 있는 회원이 아직 없습니다.</p>
                    </div>
                  ) : (
                    <div className="admin-table-wrap">
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th>회원</th>
                            <th>보유 크레딧</th>
                            <th>누적 충전</th>
                            <th>누적 사용</th>
                            <th>CS 수동 조정</th>
                          </tr>
                        </thead>
                        <tbody>
                          {wallets.map((w) => (
                            <tr key={w.uid}>
                              <td>
                                <strong>{w.displayName || '회원'}</strong>
                                <small className="admin-sub-cell">{w.email || w.uid}</small>
                              </td>
                              <td className="admin-nowrap">
                                <strong>{w.credits}회</strong>
                              </td>
                              <td className="admin-nowrap">{w.totalPurchased}회</td>
                              <td className="admin-nowrap">{w.totalUsed}회</td>
                              <td className="admin-nowrap">
                                <div className="admin-row-actions">
                                  <button
                                    type="button"
                                    className="btn btn-ghost compact"
                                    onClick={() => void handleAdjustCredits(w.uid, 5)}
                                    disabled={busyId === `wallet_${w.uid}`}
                                  >
                                    +5
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary compact"
                                    onClick={() => void handleAdjustCredits(w.uid, 10)}
                                    disabled={busyId === `wallet_${w.uid}`}
                                  >
                                    +10
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost compact danger-text"
                                    onClick={() => void handleAdjustCredits(w.uid, -5)}
                                    disabled={busyId === `wallet_${w.uid}` || w.credits === 0}
                                  >
                                    -5
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* TAB 4: COUPANG PARTNERS MONETIZATION */}
            {activeTab === 'coupang' && (
              <div className="admin-payments-stack">
                <section className="admin-panel">
                  <div className="admin-panel-head">
                    <div>
                      <h2>쿠팡 파트너스 수익 링크 설정</h2>
                      <p className="admin-panel-sub">
                        저장 즉시 모든 레시피의 [담기] 버튼(`/api/go/coupang`)에 실시간 반영됩니다. (재배포 불필요)
                      </p>
                    </div>
                    <span
                      className={`admin-status-pill ${
                        coupangData?.activeMode && coupangData.activeMode !== 'search'
                          ? 'resolved'
                          : 'open'
                      }`}
                    >
                      {COUPANG_MODE_LABELS[coupangData?.activeMode || 'search']}
                    </span>
                  </div>

                  <div className="admin-cp-status-row">
                    <div className="admin-cp-stat">
                      <span>오늘 클릭</span>
                      <strong>{(coupangData?.stats.todayClicks ?? 0).toLocaleString('ko-KR')}회</strong>
                    </div>
                    <div className="admin-cp-stat">
                      <span>누적 클릭</span>
                      <strong>{(coupangData?.stats.totalClicks ?? 0).toLocaleString('ko-KR')}회</strong>
                    </div>
                    <div className="admin-cp-stat">
                      <span>공식 Open API 키</span>
                      <strong>{coupangData?.hasApiKeys ? 'Secret 연결됨 (자동)' : '미연결 (15만원 달성 후)'}</strong>
                    </div>
                  </div>

                  <form className="admin-cp-form" onSubmit={handleSaveCoupangSettings}>
                    <div className="admin-cp-grid">
                      <label className="admin-cp-field">
                        <span>파트너스 ID (lptag)</span>
                        <input
                          type="text"
                          value={cpPartnerId}
                          onChange={(e) => setCpPartnerId(e.target.value)}
                          placeholder="예: AF1234567"
                          maxLength={32}
                        />
                        <small>
                          쿠팡 파트너스 가입 후 내 링크에 나오는 <code>AF...</code> ID를 넣으면 모든 재료 검색 링크에 수익 추적이 붙습니다.
                        </small>
                      </label>

                      <label className="admin-cp-field">
                        <span>채널 ID (subId)</span>
                        <input
                          type="text"
                          value={cpSubId}
                          onChange={(e) => setCpSubId(e.target.value)}
                          placeholder="cookcut"
                          maxLength={32}
                        />
                        <small>쿠팡 파트너스 리포트에서 쿡컷 유입을 구분할 태그입니다.</small>
                      </label>
                    </div>

                    <label className="admin-cp-field">
                      <span>기본 제휴 링크 폴백 (선택 사항)</span>
                      <input
                        type="url"
                        value={cpFallbackUrl}
                        onChange={(e) => setCpFallbackUrl(e.target.value)}
                        placeholder="https://link.coupang.com/a/..."
                        maxLength={500}
                      />
                      <small>
                        파트너스 ID나 커스텀 링크가 없을 때 대신 이동할 쿠팡 파트너스 링크입니다. (비워두면 일반 검색)
                      </small>
                    </label>

                    <div className="admin-cp-custom-block">
                      <div className="admin-cp-custom-head">
                        <div>
                          <strong>인기 재료별 커스텀 수익 링크 ({cpCustomLinks.length}/100)</strong>
                          <small>
                            Open API 승인 전에도 자주 클릭되는 재료(돼지고기, 진간장, 굴소스 등)에 쿠팡 파트너스 단축 링크를 직접 연결할 수 있어요.
                          </small>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary compact"
                          onClick={() =>
                            setCpCustomLinks((prev) => [...prev, { keyword: '', url: '' }])
                          }
                          disabled={cpCustomLinks.length >= 100}
                        >
                          <Plus size={14} /> 링크 추가
                        </button>
                      </div>

                      {cpCustomLinks.length === 0 ? (
                        <div className="admin-cp-empty-note">
                          등록된 커스텀 재료 링크가 없습니다. 아래 인기 클릭 재료나 <strong>링크 추가</strong> 버튼으로 추가해 보세요.
                        </div>
                      ) : (
                        <div className="admin-cp-link-list">
                          {cpCustomLinks.map((row, idx) => (
                            <div key={idx} className="admin-cp-link-row">
                              <input
                                type="text"
                                className="admin-cp-kw-input"
                                value={row.keyword}
                                onChange={(e) =>
                                  setCpCustomLinks((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, keyword: e.target.value } : item
                                    )
                                  )
                                }
                                placeholder="재료 키워드 (예: 돼지고기)"
                                maxLength={50}
                              />
                              <input
                                type="url"
                                className="admin-cp-url-input"
                                value={row.url}
                                onChange={(e) =>
                                  setCpCustomLinks((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, url: e.target.value } : item
                                    )
                                  )
                                }
                                placeholder="https://link.coupang.com/a/..."
                                maxLength={500}
                              />
                              <button
                                type="button"
                                className="btn btn-ghost compact danger-text"
                                onClick={() =>
                                  setCpCustomLinks((prev) => prev.filter((_, i) => i !== idx))
                                }
                                aria-label="링크 삭제"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="admin-cp-form-footer">
                      <span className="admin-muted">
                        {coupangData?.settings.updatedAt
                          ? `마지막 수정: ${formatRelativeKo(coupangData.settings.updatedAt)} (${coupangData.settings.updatedBy || '관리자'})`
                          : '아직 저장된 설정이 없습니다.'}
                      </span>
                      <button type="submit" className="btn btn-primary" disabled={cpSaving}>
                        {cpSaving ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
                        {cpSaving ? '저장 중...' : '쿠팡 설정 저장'}
                      </button>
                    </div>
                  </form>
                </section>

                {/* Live Redirect Tester */}
                <section className="admin-panel">
                  <div className="admin-panel-head">
                    <h2>
                      <Link2 size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
                      실시간 링크 변환 테스트
                    </h2>
                  </div>
                  <div className="admin-cp-test-row">
                    <input
                      type="text"
                      value={cpTestQuery}
                      onChange={(e) => setCpTestQuery(e.target.value)}
                      placeholder="테스트할 재료명 입력 (예: 돼지고기, 진간장)"
                    />
                    <button
                      type="button"
                      className="btn btn-dark compact"
                      onClick={() => void handleTestCoupangLink()}
                      disabled={cpTesting}
                    >
                      {cpTesting ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
                      이동 URL 확인
                    </button>
                  </div>
                  {cpTestResult && (
                    <div className="admin-cp-test-result">
                      <div className="admin-badges-row">
                        <span className="admin-status-pill resolved">
                          {COUPANG_MODE_LABELS[cpTestResult.mode] || cpTestResult.mode}
                        </span>
                        {cpTestResult.matchedKeyword && (
                          <span className="admin-type-pill">매칭: {cpTestResult.matchedKeyword}</span>
                        )}
                      </div>
                      <a
                        href={cpTestResult.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="admin-cp-preview-url"
                      >
                        {cpTestResult.url} <ExternalLink size={12} />
                      </a>
                    </div>
                  )}
                </section>

                {/* Top Clicked Keywords */}
                <section className="admin-panel">
                  <div className="admin-panel-head">
                    <h2>인기 클릭 재료 TOP {coupangData?.stats.topKeywords.length ?? 0}</h2>
                  </div>

                  {!coupangData || coupangData.stats.topKeywords.length === 0 ? (
                    <div className="community-empty-box">
                      <ShoppingCart size={28} />
                      <h3>아직 재료 클릭 기록이 없습니다</h3>
                      <p>사용자가 레시피에서 [담기] 버튼을 누르면 인기 재료 순위가 자동으로 집계됩니다.</p>
                    </div>
                  ) : (
                    <div className="admin-table-wrap">
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th>순위</th>
                            <th>재료 키워드</th>
                            <th>클릭 수</th>
                            <th>최근 레시피</th>
                            <th>적용 모드</th>
                            <th>관리</th>
                          </tr>
                        </thead>
                        <tbody>
                          {coupangData.stats.topKeywords.map((kw, idx) => (
                            <tr key={kw.keyword}>
                              <td className="admin-nowrap">
                                <strong>#{idx + 1}</strong>
                              </td>
                              <td>
                                <strong>{kw.keyword}</strong>
                              </td>
                              <td className="admin-nowrap">
                                <strong>{kw.clicks.toLocaleString('ko-KR')}회</strong>
                              </td>
                              <td>{kw.lastRecipe || '-'}</td>
                              <td className="admin-nowrap">
                                <span className="admin-type-pill">
                                  {COUPANG_MODE_LABELS[kw.lastMode] || kw.lastMode || '-'}
                                </span>
                              </td>
                              <td className="admin-nowrap">
                                <button
                                  type="button"
                                  className="btn btn-ghost compact"
                                  onClick={() => handleQuickAddCustomKeyword(kw.keyword)}
                                >
                                  <Plus size={12} /> 링크 지정
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* 3-Step Setup Guide */}
                <section className="admin-panel admin-cp-guide">
                  <h2>쿠팡 파트너스 3단계 수익화 가이드</h2>
                  <ol className="admin-cp-guide-list">
                    <li>
                      <strong>가입 및 채널 등록:</strong>{' '}
                      <a
                        href="https://partners.coupang.com"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        partners.coupang.com
                      </a>
                      에서 가입하고 웹사이트 주소에 <code>https://cook.heesoo.online</code>을 등록하세요.
                    </li>
                    <li>
                      <strong>즉시 수익 시작 (현재):</strong> 가입 직후 받은 <code>AF...</code> ID를 위{' '}
                      <strong>파트너스 ID (lptag)</strong> 칸에 저장하고, 많이 클릭되는 재료는 쿠팡 파트너스 단축 링크를 커스텀 링크에 등록하세요. (공정위 문구는 이미 모든 레시피 화면에 자동 표시됩니다!)
                    </li>
                    <li>
                      <strong>Open API 자동 전환 (누적 매출 15만 원 달성 후):</strong> 최종 승인 후 발급되는{' '}
                      <code>COUPANG_ACCESS_KEY</code>, <code>COUPANG_SECRET_KEY</code>를 Cloud Secret Manager에 연결하면 모든 재료 링크가 공식 HMAC-SHA256 단축 딥링크로 자동 변환·캐싱됩니다.
                    </li>
                  </ol>
                </section>
              </div>
            )}

            {/* TAB 5: AI CACHED RECIPES */}
            {activeTab === 'recipes' && (
              <section className="admin-panel">
                <div className="admin-panel-head">
                  <h2>AI 캐시 유튜브 레시피 ({cachedRecipes.length})</h2>
                </div>

                {cachedRecipes.length === 0 ? (
                  <div className="community-empty-box">
                    <p>캐시된 레시피가 없습니다.</p>
                  </div>
                ) : (
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>카테고리</th>
                          <th>요리명</th>
                          <th>채널</th>
                          <th>출처</th>
                          <th>단계</th>
                          <th>관리</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cachedRecipes.map((r) => (
                          <tr key={r.videoId}>
                            <td>
                              <span className="meta-badge category">{r.category}</span>
                            </td>
                            <td className="admin-cell-title">
                              <strong>{r.title}</strong>
                              <small>{r.videoId}</small>
                            </td>
                            <td>{r.channelName}</td>
                            <td className="admin-nowrap">{r.sourceType}</td>
                            <td className="admin-nowrap">{r.stepCount}단계</td>
                            <td className="admin-nowrap">
                              <div className="admin-row-actions">
                                {onOpenShortsKitByVideoId && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary compact"
                                    onClick={() => onOpenShortsKitByVideoId(r.videoId)}
                                  >
                                    <Video size={13} /> 쇼츠 키트
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-danger compact"
                                  onClick={() => void handleDeleteCachedRecipe(r.videoId, r.title)}
                                  disabled={busyId === r.videoId}
                                >
                                  <Trash2 size={13} /> 캐시 삭제
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
