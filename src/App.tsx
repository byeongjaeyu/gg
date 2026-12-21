import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  AlertCircle,
  BookMarked,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  ExternalLink,
  Flame,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  MessageSquareText,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Utensils,
  X,
  Zap,
} from 'lucide-react';
import {
  auth,
  db,
  getStandaloneBrowserUrl,
  handleFirestoreError,
  isEmbeddedPreview,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import type {
  AnalyzeUsage,
  CommunityPost,
  PaymentConfig,
  Recipe,
  SavedRecipe,
  UserWallet,
  YouTubeSearchItem,
} from './types';
import { extractYouTubeVideoId } from './utils/cooking';
import { communityPostToRecipe } from './utils/community';
import { CookingMode } from './components/CookingMode';
import { ApiKeyModal } from './components/ApiKeyModal';
import { PixelCookingLoader } from './components/PixelCookingLoader';
import { CreditShopModal } from './components/CreditShopModal';
import { PwaInstallPrompt } from './components/PwaInstallPrompt';
import { CommunityBoard } from './components/CommunityBoard';
import { CommunityComposerModal } from './components/CommunityComposerModal';
import { CommunityPostModal } from './components/CommunityPostModal';
import { ChefProfileModal } from './components/ChefProfileModal';
import { AdminDashboard } from './components/AdminDashboard';
import { ShortsLinkHub } from './components/ShortsLinkHub';
import { ShortsKitModal } from './components/ShortsKitModal';

const API_KEY_STORAGE = 'cookcut_gemini_api_key';
const QUICK_SEARCH_KEYWORDS = ['제육볶음', '김치찌개', '닭도리탕', '알리오 올리오', '된장찌개', '계란볶음밥'];

type ActiveTab = 'discover' | 'community' | 'cookbook';

interface PaymentResultModalState {
  status: 'confirming' | 'success' | 'fail';
  title: string;
  message: string;
  creditsAdded?: number;
  balance?: number;
  method?: string;
  receiptUrl?: string;
  isLive?: boolean;
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/');
  });
  const [isShortsHubRoute, setIsShortsHubRoute] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.location.pathname === '/shorts' || window.location.pathname === '/shorts/';
  });
  const [shortsKitTarget, setShortsKitTarget] = useState<{
    recipe: Recipe;
    shareUrl: string;
  } | null>(null);
  const [authBanner, setAuthBanner] = useState<{
    message: string;
    showBrowserLink: boolean;
  } | null>(null);

  const [publicRecipes, setPublicRecipes] = useState<Recipe[]>([]);
  const [savedRecipes, setSavedRecipes] = useState<SavedRecipe[]>([]);
  const [loadingRecipes, setLoadingRecipes] = useState<boolean>(true);

  const [activeTab, setActiveTab] = useState<ActiveTab>('discover');
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [lastUsage, setLastUsage] = useState<AnalyzeUsage | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('전체');

  // Community Board, Composer, Post Detail & Chef Profile state
  const [communityRefreshNonce, setCommunityRefreshNonce] = useState<number>(0);
  const [composerOpen, setComposerOpen] = useState<boolean>(false);
  const [editingPost, setEditingPost] = useState<CommunityPost | null>(null);
  const [activePostModal, setActivePostModal] = useState<{
    postId: string;
    initialPost?: CommunityPost | null;
  } | null>(null);
  const [activeChefUid, setActiveChefUid] = useState<string | null>(null);
  const [playingCommunityPost, setPlayingCommunityPost] = useState<CommunityPost | null>(null);

  // Unified search / URL analyzer state
  const [youtubeUrl, setYoutubeUrl] = useState<string>('');
  const [rawText, setRawText] = useState<string>('');
  const [showTextOption, setShowTextOption] = useState<boolean>(false);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analyzingVideoId, setAnalyzingVideoId] = useState<string | null>(null);
  const [analyzingDishTitle, setAnalyzingDishTitle] = useState<string>('');
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [needsCreditsCta, setNeedsCreditsCta] = useState<boolean>(false);

  // In-app YouTube search state
  const [isSearchingYt, setIsSearchingYt] = useState<boolean>(false);
  const [searchQueryLabel, setSearchQueryLabel] = useState<string>('');
  const [ytSearchResults, setYtSearchResults] = useState<YouTubeSearchItem[]>([]);

  // API key modal state
  const [apiKey, setApiKey] = useState<string>(() => {
    try {
      return localStorage.getItem(API_KEY_STORAGE) || '';
    } catch {
      return '';
    }
  });
  const [hasServerKey, setHasServerKey] = useState<boolean>(false);
  const [dailyQuota, setDailyQuota] = useState<{
    used: number;
    limit: number;
    remaining: number;
    perUserLimit: number;
  } | null>(null);
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState<boolean>(false);
  const [isSavingCookbook, setIsSavingCookbook] = useState<boolean>(false);

  // Toss Payments & Credit Wallet state
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfig | null>(null);
  const [wallet, setWallet] = useState<UserWallet | null>(null);
  const [creditShopOpen, setCreditShopOpen] = useState<boolean>(false);
  const [paymentResult, setPaymentResult] = useState<PaymentResultModalState | null>(null);

  // Normalize 127.0.0.1 to localhost on load
  useEffect(() => {
    if (window.location.hostname === '127.0.0.1') {
      const next = new URL(window.location.href);
      next.hostname = 'localhost';
      window.location.replace(next.toString());
    }
  }, []);

  // Sync dynamic SEO title, meta description, and canonical URL across SPA views
  useEffect(() => {
    const origin = 'https://cook.heesoo.online';
    let title = '쿡컷 CookCut — 유튜브 잡담 컷! 실전 요리 모드 & 내 요리책';
    let description =
      '유튜브 요리 영상 링크만 넣으면 인분 자동 계량표, 장보기 체크리스트, 1줄 조리 순서와 원클릭 타이머로 바꿔주는 실전 요리 모드.';
    let canonical = `${origin}/`;

    if (isAdminRoute) {
      title = 'CookCut Admin — 쿡컷 관리자 콘솔';
      description = '쿡컷 서비스 관리 콘솔';
      canonical = `${origin}/admin`;
    } else if (isShortsHubRoute && !selectedRecipe) {
      title = '쇼츠·릴스 레시피 모아보기 — 쿡컷 CookCut';
      description =
        '쇼츠·릴스에서 본 초간단 자취 요리 레시피를 1~4인분 자동 계량, 원터치 타이머, 쿠팡 재료 바로 담기로 바로 요리하세요.';
      canonical = `${origin}/shorts`;
    } else if (playingCommunityPost) {
      title = `${playingCommunityPost.title} — ${playingCommunityPost.authorName}의 레시피 | 쿡컷 CookCut`;
      description =
        playingCommunityPost.summary ||
        `${playingCommunityPost.baseServings}인분 · 약 ${playingCommunityPost.prepMinutes}분 원터치 요리 모드`;
      canonical = `${origin}/c/${playingCommunityPost.id}`;
    } else if (selectedRecipe) {
      title = `${selectedRecipe.title} 레시피 (${selectedRecipe.baseServings}인분 · 약 ${selectedRecipe.prepMinutes}분) — 쿡컷 CookCut`;
      description =
        selectedRecipe.summary ||
        '인분 자동 계량표와 원터치 요리 타이머로 바로 따라 하는 실전 요리 모드.';
      canonical = `${origin}/r/${selectedRecipe.videoId}`;
    } else if (activePostModal?.initialPost) {
      const p = activePostModal.initialPost;
      title = `${p.title} — ${p.authorName}의 실전 레시피 | 쿡컷 CookCut`;
      description = p.summary || `${p.baseServings}인분 · 약 ${p.prepMinutes}분 실전 레시피`;
      canonical = `${origin}/c/${p.id}`;
    } else if (activeTab === 'community') {
      title = '커뮤니티 레시피 게시판 — 쿡컷 CookCut';
      description =
        '요리 고수들이 공유한 원터치 실전 레시피를 인분 자동 계량과 타이머로 바로 따라 만들어 보세요.';
      canonical = `${origin}/?tab=community`;
    } else if (activeTab === 'cookbook') {
      title = '내 요리책 — 쿡컷 CookCut';
      description = '저장해 둔 실전 요리 모드 레시피, 나만의 인분 설정과 요리 메모를 한곳에서 관리하세요.';
      canonical = `${origin}/?tab=cookbook`;
    }

    document.title = title;
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) descEl.setAttribute('content', description);
    const canonEl = document.querySelector('link[rel="canonical"]');
    if (canonEl) canonEl.setAttribute('href', canonical);
  }, [isAdminRoute, isShortsHubRoute, selectedRecipe, playingCommunityPost, activePostModal, activeTab]);

  // Support PWA manifest shortcut (?tab=cookbook / ?tab=community), /c/:postId deep link, and Android Share Target
  useEffect(() => {
    const communityMatch = window.location.pathname.match(/^\/c\/([a-zA-Z0-9_-]{3,80})$/);
    if (communityMatch) {
      setActiveTab('community');
      setActivePostModal({ postId: communityMatch[1] });
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'cookbook') {
      setActiveTab('cookbook');
    } else if (params.get('tab') === 'community') {
      setActiveTab('community');
    }

    const sharedRaw = [
      params.get('shared_url') || '',
      params.get('shared_text') || '',
      params.get('shared_title') || '',
    ]
      .join(' ')
      .trim();

    if (sharedRaw) {
      const urlMatch = sharedRaw.match(/https?:\/\/[^\s]+/);
      const candidate = urlMatch ? urlMatch[0] : sharedRaw;
      const sharedVideoId = extractYouTubeVideoId(candidate);
      if (sharedVideoId) {
        setYoutubeUrl(`https://www.youtube.com/watch?v=${sharedVideoId}`);
        setActiveTab('discover');
      } else if (sharedRaw.length > 0) {
        setYoutubeUrl(sharedRaw.slice(0, 80));
        setActiveTab('discover');
      }
      // Clean share params from URL without losing preview flags
      params.delete('shared_url');
      params.delete('shared_text');
      params.delete('shared_title');
      const nextSearch = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`
      );
    }
  }, []);

  // Health check, payment config, & curated recipes bootstrap
  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => {
        if (active) {
          setHasServerKey(Boolean(d.hasServerGeminiKey));
          if (d.dailyQuota) setDailyQuota(d.dailyQuota);
        }
      })
      .catch(() => {});

    fetch('/api/payments/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg) => {
        if (active && cfg?.clientKey) {
          setPaymentConfig(cfg as PaymentConfig);
        }
      })
      .catch(() => {});

    fetch('/api/recipes')
      .then((r) => r.json())
      .then((d) => {
        if (active && Array.isArray(d.recipes) && d.recipes.length > 0) {
          setPublicRecipes((prev) => (prev.length > 0 ? prev : d.recipes));
          setLoadingRecipes(false);
        }
      })
      .catch(() => {
        if (active) setLoadingRecipes(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Realtime subscription to public cached recipes
  useEffect(() => {
    const q = query(collection(db, 'recipes'), where('isPublic', '==', true));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => d.data() as Recipe)
          .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
        if (items.length > 0) {
          setPublicRecipes(items);
        }
        setLoadingRecipes(false);
      },
      (err) => {
        setLoadingRecipes(false);
        try {
          handleFirestoreError(err, OperationType.LIST, 'recipes');
        } catch {
          // Handled via console error; API fallback still works
        }
      }
    );
    return () => unsub();
  }, []);

  // Auth state + user-scoped personal cookbook subscription
  useEffect(() => {
    let savedUnsub: Unsubscribe | null = null;
    const authUnsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      savedUnsub?.();
      savedUnsub = null;

      if (!currentUser) {
        setSavedRecipes([]);
        return;
      }

      const savedQuery = query(
        collection(db, 'savedRecipes'),
        where('ownerId', '==', currentUser.uid)
      );
      savedUnsub = onSnapshot(
        savedQuery,
        (snap) => {
          const items = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<SavedRecipe, 'id'>) }))
            .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
          setSavedRecipes(items);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'savedRecipes');
          } catch {
            // Structured error logged
          }
        }
      );
    });

    return () => {
      savedUnsub?.();
      authUnsub();
    };
  }, []);

  // Keep /admin route synced with browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      setIsAdminRoute(
        window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/')
      );
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Load server-authoritative credit wallet + admin flag whenever signed-in user changes
  useEffect(() => {
    if (!user) {
      setWallet(null);
      setIsAdmin(false);
      return;
    }
    let active = true;
    user
      .getIdToken()
      .then((idToken) =>
        fetch('/api/wallet', {
          headers: { Authorization: `Bearer ${idToken}` },
        })
      )
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active) {
          if (data?.wallet) setWallet(data.wallet as UserWallet);
          setIsAdmin(Boolean(data?.isAdmin));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user]);

  // Handle Toss Payments redirect callbacks (/payment/success & /payment/fail)
  useEffect(() => {
    const pathname = window.location.pathname;
    if (pathname !== '/payment/success' && pathname !== '/payment/fail') return;

    const params = new URLSearchParams(window.location.search);

    if (pathname === '/payment/fail') {
      const failMessage = params.get('message') || '결제가 취소되었거나 완료되지 않았습니다.';
      const failCode = params.get('code') || '';
      window.history.replaceState({}, '', '/');
      setPaymentResult({
        status: 'fail',
        title: failCode === 'PAY_PROCESS_CANCELED' ? '결제가 취소되었습니다' : '결제에 실패했습니다',
        message: failMessage,
      });
      return;
    }

    // /payment/success — wait until Firebase auth initializes
    if (!authReady) return;
    if (!user) {
      setPaymentResult({
        status: 'fail',
        title: '로그인 확인이 필요합니다',
        message: '결제 승인을 완료하려면 먼저 Google 로그인을 해주세요.',
      });
      return;
    }

    const paymentKey = params.get('paymentKey') || '';
    const orderId = params.get('orderId') || '';
    const amount = Number(params.get('amount') || 0);

    if (!paymentKey || !orderId || !Number.isFinite(amount) || amount <= 0) {
      window.history.replaceState({}, '', '/');
      setPaymentResult({
        status: 'fail',
        title: '결제 정보가 올바르지 않습니다',
        message: '필수 결제 승인 파라미터가 누락되었습니다. 다시 시도해 주세요.',
      });
      return;
    }

    let cancelled = false;
    window.history.replaceState({}, '', '/');
    setPaymentResult({
      status: 'confirming',
      title: '토스페이먼츠 결제 승인 확인 중...',
      message: '잠시만 기다려 주세요. 승인이 완료되면 크레딧이 즉시 충전됩니다.',
    });

    (async () => {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch('/api/payments/confirm', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ paymentKey, orderId, amount }),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;

        if (!res.ok || !data.ok) {
          setPaymentResult({
            status: 'fail',
            title: '결제 승인에 실패했습니다',
            message: data.message || '결제 승인 처리 중 문제가 발생했습니다.',
          });
          return;
        }

        if (data.wallet) {
          setWallet(data.wallet as UserWallet);
        }
        setNeedsCreditsCta(false);
        setAnalyzeError(null);
        setPaymentResult({
          status: 'success',
          title: `크레딧 ${data.creditsAdded}회가 충전되었습니다!`,
          message: `${data.orderName || '쿡컷 AI 분석권'} 결제가 완료되었습니다.`,
          creditsAdded: Number(data.creditsAdded || 0),
          balance: Number(data.wallet?.credits ?? 0),
          method: data.method || '결제',
          receiptUrl: data.receiptUrl || '',
          isLive: Boolean(data.isLive),
        });
      } catch {
        if (!cancelled) {
          setPaymentResult({
            status: 'fail',
            title: '네트워크 오류',
            message: '결제 승인 확인 중 통신 오류가 발생했습니다. 잠시 후 충전 내역을 확인해 주세요.',
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Deep link support: /r/:videoId
  useEffect(() => {
    const match = window.location.pathname.match(/^\/r\/([a-zA-Z0-9_-]{11})$/);
    if (!match) return;
    const targetId = match[1];
    const fromPublic = publicRecipes.find((r) => r.videoId === targetId);
    if (fromPublic) {
      setSelectedRecipe(fromPublic);
      return;
    }
    const fromSaved = savedRecipes.find((s) => s.videoId === targetId);
    if (fromSaved) {
      setSelectedRecipe(fromSaved.recipeSnapshot);
      return;
    }
    fetch(`/api/recipes/${targetId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.recipe) setSelectedRecipe(d.recipe);
      })
      .catch(() => {});
  }, [publicRecipes, savedRecipes]);

  const savedByVideoId = useMemo(() => {
    const map = new Map<string, SavedRecipe>();
    for (const item of savedRecipes) {
      map.set(item.videoId, item);
    }
    return map;
  }, [savedRecipes]);

  const categories = useMemo(() => {
    const set = new Set<string>(['전체']);
    publicRecipes.forEach((r) => {
      if (r.category) set.add(r.category);
    });
    return Array.from(set);
  }, [publicRecipes]);

  const filteredPublicRecipes = useMemo(() => {
    if (categoryFilter === '전체') return publicRecipes;
    return publicRecipes.filter((r) => r.category === categoryFilter);
  }, [publicRecipes, categoryFilter]);

  const openRecipe = (recipe: Recipe, usage: AnalyzeUsage | null = null) => {
    setPlayingCommunityPost(null);
    setSelectedRecipe(recipe);
    setLastUsage(usage);
    window.history.pushState({}, '', `/r/${recipe.videoId}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openCommunityCookingMode = (post: CommunityPost) => {
    setActivePostModal(null);
    setPlayingCommunityPost(post);
    setSelectedRecipe(communityPostToRecipe(post));
    setLastUsage(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeRecipe = () => {
    setSelectedRecipe(null);
    setPlayingCommunityPost(null);
    setLastUsage(null);
    if (window.location.pathname.startsWith('/r/')) {
      window.history.pushState({}, '', '/');
    }
  };

  const handleSignIn = async (): Promise<User | null> => {
    setAuthBanner(null);
    const result = await signInWithGoogle();
    if (result.user) {
      return result.user;
    }
    if (result.errorMessage) {
      setAuthBanner({
        message: result.errorMessage,
        showBrowserLink: result.needsBrowserFallback,
      });
    }
    return null;
  };

  const analyzeYouTubeVideo = async (
    urlOrId: string,
    optionalRawText?: string,
    dishTitle?: string
  ) => {
    setAnalyzeError(null);
    const videoId = extractYouTubeVideoId(urlOrId);
    if (!videoId) {
      setAnalyzeError('유효한 유튜브 링크가 아닙니다.');
      return;
    }

    // Fast path: if already in loaded public cache, open immediately with 0 tokens!
    const existing = publicRecipes.find((r) => r.videoId === videoId);
    if (existing) {
      openRecipe(existing, {
        model: 'cache',
        promptTokens: 0,
        outputTokens: 0,
        estimatedCostKrw: 0,
      });
      setYoutubeUrl('');
      setRawText('');
      return;
    }

    // Double-check backend cache before requiring login (in case recipe was cached by another user)
    try {
      const cacheRes = await fetch(`/api/recipes/${videoId}`);
      if (cacheRes.ok) {
        const cacheData = await cacheRes.json().catch(() => ({}));
        if (cacheData?.recipe) {
          setPublicRecipes((prev) => {
            const without = prev.filter((r) => r.videoId !== cacheData.recipe.videoId);
            return [cacheData.recipe, ...without];
          });
          openRecipe(cacheData.recipe, {
            model: 'cache',
            promptTokens: 0,
            outputTokens: 0,
            estimatedCostKrw: 0,
          });
          setYoutubeUrl('');
          setRawText('');
          return;
        }
      }
    } catch {
      // Proceed to authenticated analysis check
    }

    const activeUser = auth.currentUser;
    if (!activeUser) {
      setAnalyzeError('신규 유튜브 영상 분석은 Google 로그인 후 이용할 수 있습니다.');
      await handleSignIn();
      return;
    }

    setIsAnalyzing(true);
    setAnalyzingVideoId(videoId);
    setAnalyzingDishTitle(dishTitle || '');
    try {
      const idToken = await activeUser.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      };
      if (apiKey.trim()) {
        headers['x-gemini-api-key'] = apiKey.trim();
      }

      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          youtubeUrl: `https://www.youtube.com/watch?v=${videoId}`,
          rawText: optionalRawText?.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === 'MISSING_API_KEY') {
          setApiKeyModalOpen(true);
        } else if (data.code === 'AUTH_REQUIRED' || data.code === 'INVALID_AUTH_TOKEN') {
          await handleSignIn();
        } else if (data.code === 'CREDITS_REQUIRED' || data.canPurchaseCredits) {
          setNeedsCreditsCta(true);
          setCreditShopOpen(true);
        }
        setAnalyzeError(data.message || '레시피 분석에 실패했습니다.');
        return;
      }

      setNeedsCreditsCta(false);
      if (data.dailyQuota) {
        setDailyQuota(data.dailyQuota);
      }
      if (data.wallet) {
        setWallet(data.wallet as UserWallet);
      }

      if (data.recipe) {
        setPublicRecipes((prev) => {
          const without = prev.filter((r) => r.videoId !== data.recipe.videoId);
          return [data.recipe, ...without];
        });
        setYtSearchResults((prev) =>
          prev.map((item) =>
            item.videoId === data.recipe.videoId ? { ...item, isCached: true } : item
          )
        );
        openRecipe(data.recipe, data.usage || null);
        setYoutubeUrl('');
        setRawText('');
      }
    } catch {
      setAnalyzeError('네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setIsAnalyzing(false);
      setAnalyzingVideoId(null);
      setAnalyzingDishTitle('');
    }
  };

  const runYouTubeSearch = async (queryText: string) => {
    const cleaned = queryText.trim();
    if (!cleaned) return;
    setAnalyzeError(null);
    setIsSearchingYt(true);
    setSearchQueryLabel(cleaned);
    try {
      const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(cleaned)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAnalyzeError(data.message || '유튜브 검색에 실패했습니다.');
        setYtSearchResults([]);
        return;
      }
      const items = Array.isArray(data.items) ? (data.items as YouTubeSearchItem[]) : [];
      setYtSearchResults(items);
      if (items.length === 0) {
        setAnalyzeError(
          data.message ||
            `'${cleaned}' 관련 요리 영상을 찾지 못했습니다. 먹고 싶은 음식 이름으로 검색해 보세요.`
        );
      }
    } catch {
      setAnalyzeError('유튜브 검색 중 네트워크 오류가 발생했습니다.');
    } finally {
      setIsSearchingYt(false);
    }
  };

  const handleAnalyzeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const input = youtubeUrl.trim();
    if (!input) {
      setAnalyzeError('요리 이름(예: 제육볶음)이나 유튜브 영상 링크를 입력해 주세요.');
      return;
    }
    const videoId = extractYouTubeVideoId(input);
    if (videoId) {
      await analyzeYouTubeVideo(videoId, rawText);
    } else {
      await runYouTubeSearch(input);
    }
  };

  const handleSaveCookbook = async (state: {
    customServings: number;
    checkedIngredients: string[];
    completedSteps: number[];
    personalMemo: string;
    cookCount: number;
  }): Promise<boolean> => {
    if (!selectedRecipe) return false;

    let activeUser = auth.currentUser;
    if (!activeUser) {
      activeUser = await handleSignIn();
      if (!activeUser) return false;
    }

    setIsSavingCookbook(true);
    const savedId = `${activeUser.uid}_${selectedRecipe.videoId}`;
    const existing = savedByVideoId.get(selectedRecipe.videoId);
    const now = new Date().toISOString();

    const payload: Omit<SavedRecipe, 'id'> = {
      ownerId: activeUser.uid,
      videoId: selectedRecipe.videoId,
      recipeTitle: selectedRecipe.title.slice(0, 140),
      thumbnailUrl: selectedRecipe.thumbnailUrl.slice(0, 300),
      channelName: selectedRecipe.channelName.slice(0, 100),
      category: selectedRecipe.category.slice(0, 40),
      prepMinutes: selectedRecipe.prepMinutes,
      customServings: state.customServings,
      checkedIngredients: state.checkedIngredients.slice(0, 50),
      completedSteps: state.completedSteps.slice(0, 40),
      personalMemo: state.personalMemo.slice(0, 500),
      cookCount: state.cookCount,
      recipeSnapshot: selectedRecipe,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    try {
      await setDoc(doc(db, 'savedRecipes', savedId), payload);
      return true;
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `savedRecipes/${savedId}`);
      } catch {
        setAuthBanner({
          message: '요리책 저장 중 권한 오류가 발생했습니다. 다시 로그인 후 시도해 주세요.',
          showBrowserLink: isEmbeddedPreview(),
        });
      }
      return false;
    } finally {
      setIsSavingCookbook(false);
    }
  };

  const handleDeleteSaved = async (videoId: string) => {
    const activeUser = auth.currentUser;
    if (!activeUser) return;
    const savedId = `${activeUser.uid}_${videoId}`;
    try {
      await deleteDoc(doc(db, 'savedRecipes', savedId));
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `savedRecipes/${savedId}`);
      } catch {
        setAuthBanner({
          message: '저장된 레시피를 삭제하지 못했습니다.',
          showBrowserLink: false,
        });
      }
    }
  };

  const handleSaveApiKey = (nextKey: string) => {
    setApiKey(nextKey);
    try {
      if (nextKey) {
        localStorage.setItem(API_KEY_STORAGE, nextKey);
      } else {
        localStorage.removeItem(API_KEY_STORAGE);
      }
    } catch {
      // Ignore storage errors
    }
  };

  const openShortsKitByPostId = async (postId: string) => {
    try {
      const res = await fetch(`/api/community/posts/${encodeURIComponent(postId)}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.post) {
        setShortsKitTarget({
          recipe: communityPostToRecipe(data.post),
          shareUrl: `https://cook.heesoo.online/c/${data.post.id}`,
        });
      }
    } catch {
      // ignore
    }
  };

  const openShortsKitByVideoId = async (videoId: string) => {
    const local = publicRecipes.find((r) => r.videoId === videoId);
    if (local) {
      setShortsKitTarget({
        recipe: local,
        shareUrl: `https://cook.heesoo.online/r/${local.videoId}`,
      });
      return;
    }
    try {
      const res = await fetch(`/api/recipes/${encodeURIComponent(videoId)}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.recipe) {
        setShortsKitTarget({
          recipe: data.recipe,
          shareUrl: `https://cook.heesoo.online/r/${data.recipe.videoId}`,
        });
      }
    } catch {
      // ignore
    }
  };

  if (isAdminRoute) {
    return (
      <>
        <AdminDashboard
          user={user}
          authReady={authReady}
          onRequestSignIn={handleSignIn}
          onSignOut={signOutUser}
          onExitAdmin={() => {
            setIsAdminRoute(false);
            setIsShortsHubRoute(false);
            window.history.pushState({}, '', '/');
          }}
          onOpenPostById={(postId) => setActivePostModal({ postId })}
          onOpenShortsHub={() => {
            setIsAdminRoute(false);
            setIsShortsHubRoute(true);
            window.history.pushState({}, '', '/shorts');
          }}
          onOpenShortsKitByPostId={(postId) => void openShortsKitByPostId(postId)}
          onOpenShortsKitByVideoId={(videoId) => void openShortsKitByVideoId(videoId)}
        />
        <CommunityPostModal
          postId={activePostModal?.postId || null}
          initialPost={activePostModal?.initialPost || null}
          user={user}
          onRequestSignIn={handleSignIn}
          onClose={() => setActivePostModal(null)}
          onPlayCookingMode={(post) => {
            setIsAdminRoute(false);
            window.history.pushState({}, '', '/');
            openCommunityCookingMode(post);
          }}
          onOpenChefProfile={(uid) => setActiveChefUid(uid)}
          onEditPost={(post) => {
            setActivePostModal(null);
            setEditingPost(post);
            setComposerOpen(true);
          }}
          onMutated={() => setCommunityRefreshNonce((n) => n + 1)}
          onOpenShortsKit={
            isAdmin
              ? (post) => {
                  setShortsKitTarget({
                    recipe: communityPostToRecipe(post),
                    shareUrl: `https://cook.heesoo.online/c/${post.id}`,
                  });
                }
              : undefined
          }
        />
        <ChefProfileModal
          uid={activeChefUid}
          user={user}
          onRequestSignIn={handleSignIn}
          onClose={() => setActiveChefUid(null)}
          onSelectPost={(post) => setActivePostModal({ postId: post.id, initialPost: post })}
          onFollowChanged={() => setCommunityRefreshNonce((n) => n + 1)}
        />
        {shortsKitTarget && (
          <ShortsKitModal
            recipe={shortsKitTarget.recipe}
            shareUrl={shortsKitTarget.shareUrl}
            user={user}
            onClose={() => setShortsKitTarget(null)}
          />
        )}
      </>
    );
  }

  if (isShortsHubRoute && !selectedRecipe) {
    return (
      <>
        <ShortsLinkHub
          onGoHome={() => {
            setIsShortsHubRoute(false);
            setActiveTab('discover');
            window.history.pushState({}, '', '/');
          }}
          onPlayRecipe={(recipe, post) => {
            if (post) {
              openCommunityCookingMode(post);
            } else {
              openRecipe(recipe);
            }
          }}
          onOpenShortsKit={
            isAdmin
              ? (recipe, shareUrl) => {
                  setShortsKitTarget({ recipe, shareUrl });
                }
              : undefined
          }
        />
        {shortsKitTarget && isAdmin && (
          <ShortsKitModal
            recipe={shortsKitTarget.recipe}
            shareUrl={shortsKitTarget.shareUrl}
            user={user}
            onClose={() => setShortsKitTarget(null)}
          />
        )}
      </>
    );
  }

  return (
    <div className="app-shell">
      {/* Top Global Header */}
      <header className="site-header">
        <div className="site-header-inner">
          <button
            type="button"
            className="brand-btn"
            onClick={() => {
              closeRecipe();
              setActiveTab('discover');
            }}
          >
            <span className="brand-mark">
              <Utensils size={18} />
            </span>
            <span className="brand-text">
              <strong>쿡컷</strong>
              <small>CookCut</small>
            </span>
          </button>

          <nav className="header-nav" aria-label="메인 탐색">
            <button
              type="button"
              className={`nav-tab ${!selectedRecipe && activeTab === 'discover' ? 'is-active' : ''}`}
              onClick={() => {
                closeRecipe();
                setActiveTab('discover');
              }}
            >
              레시피 홈
            </button>
            <button
              type="button"
              className={`nav-tab ${!selectedRecipe && activeTab === 'community' ? 'is-active' : ''}`}
              onClick={() => {
                closeRecipe();
                setActiveTab('community');
              }}
            >
              <MessageSquareText size={15} />
              레시피 게시판
            </button>
            <button
              type="button"
              className={`nav-tab ${!selectedRecipe && activeTab === 'cookbook' ? 'is-active' : ''}`}
              onClick={() => {
                closeRecipe();
                setActiveTab('cookbook');
              }}
            >
              <BookMarked size={15} />
              내 요리책
              {savedRecipes.length > 0 && (
                <span className="nav-count">{savedRecipes.length}</span>
              )}
            </button>
          </nav>

          <div className="header-actions">
            {isAdmin && (
              <button
                type="button"
                className="btn admin-jump-btn compact"
                onClick={() => {
                  window.history.pushState({}, '', '/admin');
                  setIsAdminRoute(true);
                }}
                title="관리자 콘솔 (/admin)"
              >
                <ShieldCheck size={14} />
                <span className="hide-mobile">관리자</span>
              </button>
            )}

            <button
              type="button"
              className="btn credit-pill-btn compact"
              onClick={() => setCreditShopOpen(true)}
              title="AI 분석 크레딧 충전"
            >
              <Coins size={15} />
              <span>
                {user && wallet && wallet.credits > 0
                  ? `크레딧 ${wallet.credits}`
                  : '크레딧 충전'}
              </span>
            </button>

            {!hasServerKey && (
              <button
                type="button"
                className={`btn btn-ghost compact ${apiKey ? 'key-ready' : ''}`}
                onClick={() => setApiKeyModalOpen(true)}
              >
                <KeyRound size={15} />
                <span className="hide-mobile">{apiKey ? 'API 키 등록됨' : 'API 키'}</span>
                {apiKey && <span className="status-dot" />}
              </button>
            )}

            {authReady &&
              (user ? (
                <div className="user-pill">
                  <button
                    type="button"
                    className="user-profile-trigger"
                    onClick={() => setActiveChefUid(user.uid)}
                    title="내 셰프 프로필 보기"
                  >
                    {user.photoURL ? (
                      <img src={user.photoURL} alt="" className="user-avatar" />
                    ) : (
                      <span className="user-avatar-fallback">
                        {(user.displayName || user.email || 'U').slice(0, 1)}
                      </span>
                    )}
                    <span className="user-name hide-mobile">
                      {user.displayName || user.email?.split('@')[0]}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="icon-btn-subtle"
                    onClick={() => signOutUser()}
                    title="로그아웃"
                    aria-label="로그아웃"
                  >
                    <LogOut size={15} />
                  </button>
                </div>
              ) : (
                <button type="button" className="btn btn-dark compact" onClick={handleSignIn}>
                  <LogIn size={15} />
                  <span>Google로 로그인</span>
                </button>
              ))}
          </div>
        </div>
      </header>

      {/* Auth fallback banner (embedded preview / popup blocked) */}
      {authBanner && (
        <div className="alert-strip" role="alert">
          <div className="alert-strip-inner">
            <span>{authBanner.message}</span>
            {authBanner.showBrowserLink && (
              <a
                href={getStandaloneBrowserUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="alert-link"
              >
                Open in Browser to Sign In
                <ExternalLink size={14} />
              </a>
            )}
            <button
              type="button"
              className="alert-close"
              onClick={() => setAuthBanner(null)}
            >
              닫기
            </button>
          </div>
        </div>
      )}

      {selectedRecipe ? (
        <CookingMode
          recipe={selectedRecipe}
          savedEntry={savedByVideoId.get(selectedRecipe.videoId) || null}
          lastUsage={lastUsage}
          isSaving={isSavingCookbook}
          onBack={closeRecipe}
          onSaveCookbook={handleSaveCookbook}
          onDeleteSaved={handleDeleteSaved}
          onOpenCommunityPost={
            playingCommunityPost
              ? () => {
                  const target = playingCommunityPost;
                  closeRecipe();
                  setActiveTab('community');
                  setActivePostModal({ postId: target.id, initialPost: target });
                }
              : undefined
          }
          onOpenShortsKit={
            isAdmin
              ? () => {
                  const shareUrl = playingCommunityPost
                    ? `https://cook.heesoo.online/c/${playingCommunityPost.id}`
                    : `https://cook.heesoo.online/r/${selectedRecipe.videoId}`;
                  setShortsKitTarget({ recipe: selectedRecipe, shareUrl });
                }
              : undefined
          }
        />
      ) : (
        <main className="main-content">
          {activeTab === 'community' ? (
            <CommunityBoard
              user={user}
              refreshNonce={communityRefreshNonce}
              onRequestSignIn={handleSignIn}
              onOpenComposer={() => {
                setEditingPost(null);
                setComposerOpen(true);
              }}
              onOpenPostDetail={(post) => {
                setActivePostModal({ postId: post.id, initialPost: post });
              }}
              onPlayCookingMode={openCommunityCookingMode}
              onOpenChefProfile={(uid) => setActiveChefUid(uid)}
            />
          ) : activeTab === 'discover' ? (
            <>
              {/* Hero Unified Search & URL Analyzer */}
              <section className="hero-section">
                <div className="hero-copy">
                  <h1>
                    유튜브 잡담은 컷,
                    <br />
                    바로 켜는 <em>실전 요리 모드</em>
                  </h1>
                  <p>
                    먹고 싶은 요리 이름을 바로 검색하거나 유튜브 링크를 넣으면, 인분 계량표와
                    전체화면 원터치 스텝·타이머 모드로 바꿔드립니다.
                  </p>
                </div>

                <form onSubmit={handleAnalyzeSubmit} className="analyzer-card">
                  <div className="analyzer-input-row">
                    <div className="url-input-wrap">
                      <Search size={18} className="url-input-icon" />
                      <input
                        id="youtube-url-input"
                        type="text"
                        value={youtubeUrl}
                        onChange={(e) => setYoutubeUrl(e.target.value)}
                        placeholder="요리 이름 검색 (예: 제육볶음, 류수영 파스타) 또는 유튜브 링크"
                        className="url-input"
                        disabled={isAnalyzing || isSearchingYt}
                      />
                    </div>
                    <button
                      type="submit"
                      className="btn btn-primary analyzer-submit"
                      disabled={isAnalyzing || isSearchingYt}
                    >
                      {isAnalyzing ? (
                        <>
                          <Loader2 size={17} className="spin" />
                          레시피 추출 중...
                        </>
                      ) : isSearchingYt ? (
                        <>
                          <Loader2 size={17} className="spin" />
                          유튜브 검색 중...
                        </>
                      ) : extractYouTubeVideoId(youtubeUrl) ? (
                        <>
                          <Sparkles size={17} />
                          요리 모드 열기
                        </>
                      ) : (
                        <>
                          <Search size={17} />
                          유튜브 검색
                        </>
                      )}
                    </button>
                  </div>

                  {/* 1-tap Quick Dish Search Chips */}
                  <div className="quick-search-row" aria-label="인기 요리 바로 검색">
                    <span className="quick-search-label">바로 검색</span>
                    {QUICK_SEARCH_KEYWORDS.map((kw) => (
                      <button
                        key={kw}
                        type="button"
                        className={`quick-search-chip ${searchQueryLabel === kw && ytSearchResults.length > 0 ? 'is-active' : ''}`}
                        onClick={() => {
                          setYoutubeUrl(kw);
                          void runYouTubeSearch(kw);
                        }}
                        disabled={isSearchingYt || isAnalyzing}
                      >
                        {kw}
                      </button>
                    ))}
                  </div>

                  <div className="analyzer-options-row">
                    <span className="analyzer-hint-pill">
                      {user ? (
                        <>
                          검색된 영상을 누르면 <strong>전체화면 원터치 스텝·타이머 모드</strong>로 바로 추출됩니다
                        </>
                      ) : (
                        <>
                          검색·캐시 레시피는 무료 · 신규 영상 추출은 <strong>Google 로그인 후</strong> 이용 가능
                        </>
                      )}
                    </span>

                    {user && (
                      <button
                        type="button"
                        className="text-link-btn"
                        onClick={() => setShowTextOption((v) => !v)}
                      >
                        {showTextOption ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                        설명란/재료 텍스트 함께 넣기 (선택)
                      </button>
                    )}
                  </div>

                  {user && showTextOption && (
                    <div className="raw-text-box">
                      <textarea
                        value={rawText}
                        onChange={(e) => setRawText(e.target.value)}
                        placeholder="유튜브 링크와 함께 설명란/고정댓글 레시피를 붙여넣으면 텍스트만 빠르게 분석합니다."
                        rows={3}
                        className="memo-textarea"
                      />
                    </div>
                  )}

                  {hasServerKey && dailyQuota && (
                    <div className="quota-credit-row">
                      <p className="field-hint" style={{ marginBottom: 0 }}>
                        오늘 무료 분석 <strong>{dailyQuota.remaining}/{dailyQuota.limit}</strong>건 남음
                        {user && wallet ? (
                          <>
                            {' '}· 내 크레딧 <strong>{wallet.credits}회</strong>
                          </>
                        ) : (
                          <> (계정당 일 {dailyQuota.perUserLimit}편 · 캐시 레시피 무제한)</>
                        )}
                      </p>
                      <button
                        type="button"
                        className="text-link-btn credit-inline-link"
                        onClick={() => setCreditShopOpen(true)}
                      >
                        <Coins size={14} /> 크레딧 충전
                      </button>
                    </div>
                  )}

                  {analyzeError && (
                    <div className="inline-error inline-error-flex" role="alert">
                      <span>{analyzeError}</span>
                      {needsCreditsCta && (
                        <button
                          type="button"
                          className="btn btn-primary compact"
                          onClick={() => setCreditShopOpen(true)}
                        >
                          <Coins size={14} /> 크레딧 충전하기
                        </button>
                      )}
                    </div>
                  )}
                </form>
              </section>

              {/* Live YouTube Search Results */}
              {(isSearchingYt || ytSearchResults.length > 0) && (
                <section className="yt-search-section" aria-label="유튜브 요리 검색 결과">
                  <div className="section-head">
                    <div>
                      <h2>‘{searchQueryLabel}’ 유튜브 요리 영상</h2>
                      <p>
                        원하는 영상을 클릭하면 잡담을 걷어내고 바로 전체화면 요리 모드를 열어드립니다.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost compact"
                      onClick={() => {
                        setYtSearchResults([]);
                        setSearchQueryLabel('');
                      }}
                    >
                      <X size={15} />
                      검색 결과 닫기
                    </button>
                  </div>

                  {isSearchingYt ? (
                    <div className="recipe-grid">
                      {[1, 2, 3, 4].map((n) => (
                        <div key={n} className="recipe-card skeleton" />
                      ))}
                    </div>
                  ) : (
                    <div className="recipe-grid">
                      {ytSearchResults.map((item) => {
                        const isCachedNow =
                          item.isCached || publicRecipes.some((r) => r.videoId === item.videoId);
                        const isThisAnalyzing = analyzingVideoId === item.videoId;
                        return (
                          <article
                            key={item.videoId}
                            className={`recipe-card yt-result-card ${isThisAnalyzing ? 'is-busy' : ''}`}
                            onClick={() => {
                              if (isAnalyzing) return;
                              void analyzeYouTubeVideo(item.videoId, undefined, item.title);
                            }}
                          >
                            <div className="recipe-thumb-wrap">
                              <img
                                src={item.thumbnailUrl}
                                alt={item.title}
                                className="recipe-thumb"
                                loading="lazy"
                              />
                              <span className="thumb-badge">{item.durationText}</span>
                              {isCachedNow ? (
                                <span className="thumb-saved-badge">
                                  <Zap size={12} /> 바로 열기 (0원)
                                </span>
                              ) : user ? (
                                <span className="thumb-extract-badge">
                                  <Sparkles size={12} /> 요리 모드 추출
                                </span>
                              ) : (
                                <span className="thumb-lock-badge">
                                  <Lock size={11} /> 로그인 후 추출
                                </span>
                              )}

                              {isThisAnalyzing && (
                                <div className="card-busy-overlay">
                                  <Loader2 size={24} className="spin" />
                                  <span>AI 레시피 추출 중...</span>
                                </div>
                              )}
                            </div>

                            <div className="recipe-card-body">
                              <h3 className="recipe-card-title yt-title">{item.title}</h3>
                              <div className="recipe-card-meta">
                                <span className="yt-channel-name">{item.channelName}</span>
                                {item.viewCountText && <span>조회 {item.viewCountText}</span>}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Public Cached Recipes */}
              <section className="library-section">
                <div className="section-head">
                  <div>
                    <h2>바로 열어보는 캐시 레시피</h2>
                    <p>이미 분석된 인기 요리는 기다림 없이 토큰 0원으로 실전 요리 모드가 열립니다.</p>
                  </div>
                  <div className="category-pills">
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        className={`cat-pill ${categoryFilter === cat ? 'is-active' : ''}`}
                        onClick={() => setCategoryFilter(cat)}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                {loadingRecipes ? (
                  <div className="recipe-grid">
                    {[1, 2, 3, 4].map((n) => (
                      <div key={n} className="recipe-card skeleton" />
                    ))}
                  </div>
                ) : (
                  <div className="recipe-grid">
                    {filteredPublicRecipes.map((recipe) => {
                      const saved = savedByVideoId.get(recipe.videoId);
                      return (
                        <article
                          key={recipe.videoId}
                          className="recipe-card"
                          onClick={() =>
                            openRecipe(recipe, {
                              model: 'cache',
                              promptTokens: 0,
                              outputTokens: 0,
                              estimatedCostKrw: 0,
                            })
                          }
                        >
                          <div className="recipe-thumb-wrap">
                            <img
                              src={recipe.thumbnailUrl}
                              alt={recipe.title}
                              className="recipe-thumb"
                              loading="lazy"
                            />
                            <span className="thumb-badge">{recipe.category}</span>
                            {saved && (
                              <span className="thumb-saved-badge">
                                <BookMarked size={12} /> 내 요리책
                              </span>
                            )}
                          </div>
                          <div className="recipe-card-body">
                            <h3 className="recipe-card-title">{recipe.title}</h3>
                            <p className="recipe-card-summary">{recipe.summary}</p>
                            <div className="recipe-card-meta">
                              <span>
                                <Clock size={13} /> {recipe.prepMinutes}분
                              </span>
                              <span>
                                <Flame size={13} /> {recipe.difficulty}
                              </span>
                              <span>단계 {recipe.steps.length}개</span>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          ) : (
            /* Personal Cookbook Tab */
            <section className="cookbook-section">
              <div className="section-head">
                <div>
                  <h1>내 요리책</h1>
                  <p>
                    저장해 둔 요리를 누르면 내가 맞춘 인분, 보유 재료 체크, 나만의 메모까지
                    실전 요리 모드 그대로 열립니다.
                  </p>
                </div>
              </div>

              {!user ? (
                <div className="empty-cookbook">
                  <ChefHat size={40} className="empty-icon" />
                  <h2>나만의 실전 요리책을 만들어 보세요</h2>
                  <p>
                    Google로 로그인하면 저장한 레시피의 인분 설정, 재료 체크 상태, 요리 메모가
                    어느 기기에서나 그대로 유지됩니다.
                  </p>
                  <button type="button" className="btn btn-primary" onClick={handleSignIn}>
                    <LogIn size={16} />
                    Google로 로그인하고 요리책 열기
                  </button>
                </div>
              ) : savedRecipes.length === 0 ? (
                <div className="empty-cookbook">
                  <BookMarked size={40} className="empty-icon" />
                  <h2>아직 저장된 요리가 없어요</h2>
                  <p>
                    레시피 홈에서 요리를 열어보고 상단 [내 요리책에 저장]을 누르면 여기에 차곡차곡
                    쌓입니다.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setActiveTab('discover')}
                  >
                    인기 레시피 둘러보기
                  </button>
                </div>
              ) : (
                <div className="recipe-grid">
                  {savedRecipes.map((saved) => (
                    <article
                      key={saved.id}
                      className="recipe-card saved-card"
                      onClick={() => openRecipe(saved.recipeSnapshot)}
                    >
                      <div className="recipe-thumb-wrap">
                        <img
                          src={saved.thumbnailUrl}
                          alt={saved.recipeTitle}
                          className="recipe-thumb"
                          loading="lazy"
                        />
                        <span className="thumb-badge">{saved.customServings}인분 저장</span>
                        {saved.cookCount > 0 && (
                          <span className="thumb-saved-badge">
                            <ChefHat size={12} /> {saved.cookCount}회 완성
                          </span>
                        )}
                      </div>
                      <div className="recipe-card-body">
                        <div className="saved-card-top">
                          <h3 className="recipe-card-title">{saved.recipeTitle}</h3>
                          <button
                            type="button"
                            className="icon-btn-subtle danger"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteSaved(saved.videoId);
                            }}
                            aria-label={`${saved.recipeTitle} 삭제`}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                        <p className="recipe-card-memo">
                          {saved.personalMemo
                            ? `메모 · ${saved.personalMemo}`
                            : `${saved.channelName} · 준비된 재료 ${saved.checkedIngredients.length}개`}
                        </p>
                        <div className="recipe-card-meta">
                          <span>
                            <Clock size={13} /> {saved.prepMinutes}분
                          </span>
                          <span>
                            진행 {saved.completedSteps.length}/{saved.recipeSnapshot.steps.length}단계
                          </span>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}
        </main>
      )}

      {/* Dedicated Mobile Bottom Tab Bar (visible on <= 768px when browsing) */}
      {!selectedRecipe && (
        <nav className="mobile-bottom-nav" aria-label="모바일 하단 탐색">
          <button
            type="button"
            className={`mobile-tab-btn ${activeTab === 'discover' && !creditShopOpen ? 'is-active' : ''}`}
            onClick={() => {
              setActiveTab('discover');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <Utensils size={19} />
            <span>홈</span>
          </button>
          <button
            type="button"
            className={`mobile-tab-btn ${activeTab === 'community' && !creditShopOpen ? 'is-active' : ''}`}
            onClick={() => {
              setActiveTab('community');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <MessageSquareText size={19} />
            <span>게시판</span>
          </button>
          <button
            type="button"
            className={`mobile-tab-btn ${activeTab === 'cookbook' && !creditShopOpen ? 'is-active' : ''}`}
            onClick={() => {
              setActiveTab('cookbook');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <span className="mobile-tab-icon-wrap">
              <BookMarked size={19} />
              {savedRecipes.length > 0 && (
                <span className="mobile-tab-badge">{savedRecipes.length}</span>
              )}
            </span>
            <span>요리책</span>
          </button>
          <button
            type="button"
            className={`mobile-tab-btn ${creditShopOpen ? 'is-active' : ''}`}
            onClick={() => setCreditShopOpen(true)}
          >
            <span className="mobile-tab-icon-wrap">
              <Coins size={19} />
              {user && wallet && wallet.credits > 0 && (
                <span className="mobile-tab-badge">{wallet.credits}</span>
              )}
            </span>
            <span>크레딧</span>
          </button>
        </nav>
      )}

      <CommunityComposerModal
        isOpen={composerOpen}
        user={user}
        editingPost={editingPost}
        onClose={() => {
          setComposerOpen(false);
          setEditingPost(null);
        }}
        onSaved={(savedPost) => {
          setCommunityRefreshNonce((n) => n + 1);
          setActiveTab('community');
          setActivePostModal({ postId: savedPost.id, initialPost: savedPost });
        }}
      />

      <CommunityPostModal
        postId={activePostModal?.postId || null}
        initialPost={activePostModal?.initialPost || null}
        user={user}
        onRequestSignIn={handleSignIn}
        onClose={() => {
          setActivePostModal(null);
          if (window.location.pathname.startsWith('/c/')) {
            window.history.replaceState({}, '', '/');
          }
        }}
        onPlayCookingMode={openCommunityCookingMode}
        onOpenChefProfile={(uid) => setActiveChefUid(uid)}
        onEditPost={(post) => {
          setActivePostModal(null);
          setEditingPost(post);
          setComposerOpen(true);
        }}
        onMutated={() => setCommunityRefreshNonce((n) => n + 1)}
        onOpenShortsKit={
          isAdmin
            ? (post) => {
                setShortsKitTarget({
                  recipe: communityPostToRecipe(post),
                  shareUrl: `https://cook.heesoo.online/c/${post.id}`,
                });
              }
            : undefined
        }
      />

      {shortsKitTarget && isAdmin && (
        <ShortsKitModal
          recipe={shortsKitTarget.recipe}
          shareUrl={shortsKitTarget.shareUrl}
          user={user}
          onClose={() => setShortsKitTarget(null)}
        />
      )}

      <ChefProfileModal
        uid={activeChefUid}
        user={user}
        onRequestSignIn={handleSignIn}
        onClose={() => setActiveChefUid(null)}
        onSelectPost={(post) => {
          setActiveTab('community');
          setActivePostModal({ postId: post.id, initialPost: post });
        }}
        onFollowChanged={() => setCommunityRefreshNonce((n) => n + 1)}
      />

      <CreditShopModal
        isOpen={creditShopOpen}
        user={user}
        paymentConfig={paymentConfig}
        wallet={wallet}
        onRequestSignIn={handleSignIn}
        onClose={() => setCreditShopOpen(false)}
      />

      {paymentResult && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="결제 결과"
          onClick={(e) => {
            if (e.target === e.currentTarget && paymentResult.status !== 'confirming') {
              setPaymentResult(null);
            }
          }}
        >
          <div className="modal-card payment-result-card">
            <div className={`payment-result-icon ${paymentResult.status}`}>
              {paymentResult.status === 'confirming' ? (
                <Loader2 size={32} className="spin" />
              ) : paymentResult.status === 'success' ? (
                <CheckCircle2 size={32} />
              ) : (
                <AlertCircle size={32} />
              )}
            </div>
            <h2 className="payment-result-title">{paymentResult.title}</h2>
            <p className="payment-result-msg">{paymentResult.message}</p>

            {paymentResult.status === 'success' && (
              <div className="payment-result-summary">
                <div>
                  <span>충전 크레딧</span>
                  <strong>+{paymentResult.creditsAdded}회</strong>
                </div>
                <div>
                  <span>현재 보유 잔액</span>
                  <strong>{paymentResult.balance}회</strong>
                </div>
                {paymentResult.method && (
                  <div>
                    <span>결제 수단</span>
                    <strong>
                      {paymentResult.method}
                      {!paymentResult.isLive && ' (테스트)'}
                    </strong>
                  </div>
                )}
              </div>
            )}

            <div className="payment-result-actions">
              {paymentResult.receiptUrl && (
                <a
                  href={paymentResult.receiptUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost"
                >
                  영수증 보기 <ExternalLink size={14} />
                </a>
              )}
              {paymentResult.status === 'fail' && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setPaymentResult(null);
                    setCreditShopOpen(true);
                  }}
                >
                  다시 시도하기
                </button>
              )}
              {paymentResult.status !== 'confirming' && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setPaymentResult(null)}
                >
                  확인
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <ApiKeyModal
        isOpen={apiKeyModalOpen}
        currentKey={apiKey}
        hasServerKey={hasServerKey}
        onSave={handleSaveApiKey}
        onClear={() => handleSaveApiKey('')}
        onClose={() => setApiKeyModalOpen(false)}
      />

      <PwaInstallPrompt
        hidden={
          Boolean(selectedRecipe) ||
          creditShopOpen ||
          Boolean(paymentResult) ||
          composerOpen ||
          Boolean(activePostModal) ||
          Boolean(activeChefUid)
        }
      />

      <PixelCookingLoader
        visible={
          isAnalyzing ||
          new URLSearchParams(window.location.search).get('previewLoader') === '1'
        }
        dishHint={
          analyzingDishTitle ||
          (new URLSearchParams(window.location.search).get('previewLoader') === '1'
            ? '제육볶음 황금레시피'
            : '')
        }
      />
    </div>
  );
}
export default App;
