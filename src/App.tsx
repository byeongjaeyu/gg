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
  LogIn,
  LogOut,
  Search,
  Sparkles,
  Trash2,
  Utensils,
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
import type { AnalyzeUsage, Recipe, SavedRecipe } from './types';
import { extractYouTubeVideoId } from './utils/cooking';
import { CookingMode } from './components/CookingMode';
import { ApiKeyModal } from './components/ApiKeyModal';

const API_KEY_STORAGE = 'cookcut_gemini_api_key';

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

  // Analyzer form state
  const [youtubeUrl, setYoutubeUrl] = useState<string>('');
  const [rawText, setRawText] = useState<string>('');
  const [showTextOption, setShowTextOption] = useState<boolean>(false);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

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

  const handleAnalyzeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnalyzeError(null);

    const videoId = extractYouTubeVideoId(youtubeUrl);
    if (!videoId) {
      setAnalyzeError('유효한 유튜브 링크(일반 영상 또는 쇼츠)를 붙여넣어 주세요.');
      return;
    }

    // Fast path: if already in loaded public cache, open immediately!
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

    const activeUser = auth.currentUser;
    if (!activeUser) {
      setAnalyzeError('신규 유튜브 영상 분석은 Google 로그인 후 이용할 수 있습니다.');
      await handleSignIn();
      return;
    }

    setIsAnalyzing(true);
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
          youtubeUrl: youtubeUrl.trim(),
          rawText: rawText.trim() || undefined,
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
        openRecipe(data.recipe, data.usage || null);
        setYoutubeUrl('');
        setRawText('');
      }
    } catch {
      setAnalyzeError('네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setIsAnalyzing(false);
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
              {/* Hero URL Analyzer */}
              <section className="hero-section">
                <div className="hero-copy">
                  <h1>
                    유튜브 잡담은 컷,
                    <br />
                    바로 켜는 <em>실전 요리 모드</em>
                  </h1>
                  <p>
                    15분 요리 영상에서 인분별 재료 계량표, 장보기 체크리스트, 1줄 조리 순서와
                    원클릭 타이머만 뽑아드립니다. 저장해 두면 다음 요리 때도 그대로 다시 열 수 있어요.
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
                        placeholder={
                          user
                            ? '유튜브 요리 영상 또는 쇼츠 링크를 붙여넣으세요 (youtube.com / youtu.be)'
                            : 'Google 로그인 후 새 유튜브 요리 영상을 분석할 수 있습니다'
                        }
                        className="url-input"
                        disabled={isAnalyzing || !user}
                      />
                    </div>
                    {user ? (
                      <button
                        type="submit"
                        className="btn btn-primary analyzer-submit"
                        disabled={isAnalyzing}
                      >
                        <Sparkles size={17} />
                        {isAnalyzing ? '레시피 추출 중...' : '요리 모드 열기'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-dark analyzer-submit"
                        onClick={handleSignIn}
                      >
                        <LogIn size={17} />
                        로그인 후 분석하기
                      </button>
                    )}
                  </div>

                  <div className="analyzer-options-row">
                    <span className="analyzer-hint-pill">
                      {user ? (
                        <>
                          분석 완료 즉시 <strong>전체화면 원터치 스텝·타이머 모드</strong>로 열립니다
                        </>
                      ) : (
                        <>
                          신규 영상 분석은 <strong>Google 로그인 회원 전용</strong>입니다 · 아래 캐시 레시피는 바로 열 수 있어요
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
                        placeholder="유튜브 영상 설명란이나 고정댓글에 적힌 재료/레시피를 붙여넣으면 영상 대신 텍스트만 분석해 토큰 비용을 1/100로 아낍니다."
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
    </div>
  );
}
export default App;
