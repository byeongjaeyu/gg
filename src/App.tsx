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
  BookMarked,
  ChefHat,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Flame,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Search,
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
import type { AnalyzeUsage, Recipe, SavedRecipe, YouTubeSearchItem } from './types';
import { extractYouTubeVideoId } from './utils/cooking';
import { CookingMode } from './components/CookingMode';
import { ApiKeyModal } from './components/ApiKeyModal';
import { PixelCookingLoader } from './components/PixelCookingLoader';

const API_KEY_STORAGE = 'cookcut_gemini_api_key';
const QUICK_SEARCH_KEYWORDS = ['제육볶음', '김치찌개', '닭도리탕', '알리오 올리오', '된장찌개', '계란볶음밥'];

type ActiveTab = 'discover' | 'cookbook';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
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

  // Unified search / URL analyzer state
  const [youtubeUrl, setYoutubeUrl] = useState<string>('');
  const [rawText, setRawText] = useState<string>('');
  const [showTextOption, setShowTextOption] = useState<boolean>(false);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analyzingVideoId, setAnalyzingVideoId] = useState<string | null>(null);
  const [analyzingDishTitle, setAnalyzingDishTitle] = useState<string>('');
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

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

  // Normalize 127.0.0.1 to localhost on load
  useEffect(() => {
    if (window.location.hostname === '127.0.0.1') {
      const next = new URL(window.location.href);
      next.hostname = 'localhost';
      window.location.replace(next.toString());
    }
  }, []);

  // Health check + ensure backend seeds curated recipes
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
    setSelectedRecipe(recipe);
    setLastUsage(usage);
    window.history.pushState({}, '', `/r/${recipe.videoId}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeRecipe = () => {
    setSelectedRecipe(null);
    setLastUsage(null);
    window.history.pushState({}, '', '/');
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
        }
        setAnalyzeError(data.message || '레시피 분석에 실패했습니다.');
        return;
      }

      if (data.dailyQuota) {
        setDailyQuota(data.dailyQuota);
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
        />
      ) : (
        <main className="main-content">
          {activeTab === 'discover' ? (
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
                    <p className="field-hint" style={{ marginBottom: 0 }}>
                      오늘 무료 신규 분석 <strong>{dailyQuota.remaining}/{dailyQuota.limit}</strong>건 남음
                      (로그인 계정당 하루 {dailyQuota.perUserLimit}편 · 이미 캐시된 레시피는 무제한)
                    </p>
                  )}

                  {analyzeError && (
                    <div className="inline-error" role="alert">
                      {analyzeError}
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
            className={`mobile-tab-btn ${activeTab === 'discover' ? 'is-active' : ''}`}
            onClick={() => {
              setActiveTab('discover');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <Utensils size={20} />
            <span>레시피 홈</span>
          </button>
          <button
            type="button"
            className={`mobile-tab-btn ${activeTab === 'cookbook' ? 'is-active' : ''}`}
            onClick={() => {
              setActiveTab('cookbook');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <span className="mobile-tab-icon-wrap">
              <BookMarked size={20} />
              {savedRecipes.length > 0 && (
                <span className="mobile-tab-badge">{savedRecipes.length}</span>
              )}
            </span>
            <span>내 요리책</span>
          </button>
        </nav>
      )}

      <ApiKeyModal
        isOpen={apiKeyModalOpen}
        currentKey={apiKey}
        hasServerKey={hasServerKey}
        onSave={handleSaveApiKey}
        onClear={() => handleSaveApiKey('')}
        onClose={() => setApiKeyModalOpen(false)}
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
