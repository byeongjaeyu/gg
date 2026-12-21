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
  Loader2,
  Lock,
  LogIn,
  MessageSquareText,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatRelativeKo } from '../utils/community';

interface AdminOverview {
  adminEmail: string;
  isTossLive: boolean;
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
  };
  dailyQuota: {
    date: string;
    used: number;
    limit: number;
    remaining: number;
    perUserLimit: number;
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

type AdminTab = 'reports' | 'posts' | 'payments' | 'recipes';

interface AdminDashboardProps {
  user: User | null;
  authReady: boolean;
  onRequestSignIn: () => Promise<unknown>;
  onSignOut: () => Promise<void>;
  onExitAdmin: () => void;
  onOpenPostById: (postId: string) => void;
}

export function AdminDashboard({
  user,
  authReady,
  onRequestSignIn,
  onSignOut,
  onExitAdmin,
  onOpenPostById,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('reports');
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

      const [repRes, postRes, payRes, recRes] = await Promise.all([
        authedFetch('/api/admin/reports'),
        authedFetch('/api/admin/posts'),
        authedFetch('/api/admin/payments'),
        authedFetch('/api/admin/recipes'),
      ]);

      const [repData, postData, payData, recData] = await Promise.all([
        repRes.json().catch(() => ({})),
        postRes.json().catch(() => ({})),
        payRes.json().catch(() => ({})),
        recRes.json().catch(() => ({})),
      ]);

      setReports(Array.isArray(repData.reports) ? repData.reports : []);
      setPosts(Array.isArray(postData.posts) ? postData.posts : []);
      setOrders(Array.isArray(payData.orders) ? payData.orders : []);
      setWallets(Array.isArray(payData.wallets) ? payData.wallets : []);
      setCachedRecipes(Array.isArray(recData.recipes) ? recData.recipes : []);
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
          </div>

          <div className="admin-header-actions">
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
            className={`admin-kpi-card ${(stats?.openReportsCount ?? 0) > 0 ? 'has-alert' : ''}`}
          >
            <div className="admin-kpi-top">
              <span>미처리 신고</span>
              <AlertTriangle size={16} />
            </div>
            <strong>{stats?.openReportsCount ?? 0}건</strong>
            <small>전체 누적 신고 {stats?.totalReportsCount ?? 0}건</small>
          </div>

          <div className="admin-kpi-card">
            <div className="admin-kpi-top">
              <span>커뮤니티 게시판</span>
              <MessageSquareText size={16} />
            </div>
            <strong>{stats?.totalCommunityPosts ?? 0}개</strong>
            <small>셰프 프로필 {stats?.totalProfiles ?? 0}명 · AI 캐시 {stats?.totalCachedRecipes ?? 0}편</small>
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

            {/* TAB 4: AI CACHED RECIPES */}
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
                              <button
                                type="button"
                                className="btn btn-danger compact"
                                onClick={() => void handleDeleteCachedRecipe(r.videoId, r.title)}
                                disabled={busyId === r.videoId}
                              >
                                <Trash2 size={13} /> 캐시 삭제
                              </button>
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
