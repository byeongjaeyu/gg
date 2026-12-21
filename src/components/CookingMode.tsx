import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  LayoutList,
  Maximize2,
  MessageCircle,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Share2,
  ShoppingBag,
  ShoppingCart,
  Sun,
  Timer,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import type { ActiveTimer, AnalyzeUsage, Recipe, SavedRecipe } from '../types';
import {
  buildCoupangSearchUrl,
  formatSeconds,
  formatTimerLabel,
  playTimerDoneChime,
  scaleAmount,
  scaleRecipeText,
  scaleRecipeTextSegments,
} from '../utils/cooking';
import { TimerDock } from './TimerDock';

interface CookingModeProps {
  recipe: Recipe;
  savedEntry: SavedRecipe | null;
  lastUsage: AnalyzeUsage | null;
  isSaving: boolean;
  onBack: () => void;
  onSaveCookbook: (state: {
    customServings: number;
    checkedIngredients: string[];
    completedSteps: number[];
    personalMemo: string;
    cookCount: number;
  }) => Promise<boolean>;
  onDeleteSaved: (videoId: string) => Promise<void>;
  onOpenCommunityPost?: () => void;
  onOpenShortsKit?: () => void;
}

const QUICK_SERVINGS = [1, 2, 3, 4];
const QUICK_CUSTOM_TIMERS = [60, 180, 300];

export function CookingMode({
  recipe,
  savedEntry,
  lastUsage,
  isSaving,
  onBack,
  onSaveCookbook,
  onDeleteSaved,
  onOpenCommunityPost,
  onOpenShortsKit,
}: CookingModeProps) {
  const [viewMode, setViewMode] = useState<'fullscreen' | 'overview'>('fullscreen');
  // slideIndex: 0 = 재료 준비, 1..steps.length = 조리 단계, steps.length + 1 = 요리 완료 & 메모
  const [slideIndex, setSlideIndex] = useState<number>(0);
  const [peekIngredients, setPeekIngredients] = useState<boolean>(false);

  const [servings, setServings] = useState<number>(
    savedEntry?.customServings ?? recipe.baseServings ?? 2
  );
  const [checkedIngredients, setCheckedIngredients] = useState<string[]>(
    savedEntry?.checkedIngredients ?? []
  );
  const [completedSteps, setCompletedSteps] = useState<number[]>(
    savedEntry?.completedSteps ?? []
  );
  const [personalMemo, setPersonalMemo] = useState<string>(savedEntry?.personalMemo ?? '');
  const [cookCount, setCookCount] = useState<number>(savedEntry?.cookCount ?? 0);

  const [showVideo, setShowVideo] = useState<boolean>(false);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [wakeLockSupported, setWakeLockSupported] = useState<boolean>(false);
  const [timers, setTimers] = useState<ActiveTimer[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const stepStripRef = useRef<HTMLElement | null>(null);

  const totalSlides = recipe.steps.length + 2; // 0(재료) + N(단계) + last(완료)
  const finishSlideIndex = recipe.steps.length + 1;
  const currentStep =
    slideIndex >= 1 && slideIndex <= recipe.steps.length
      ? recipe.steps[slideIndex - 1]
      : null;

  useEffect(() => {
    const activeBtn = stepStripRef.current?.querySelector<HTMLButtonElement>('.fs-step-dot.is-current');
    activeBtn?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [slideIndex, viewMode]);

  useEffect(() => {
    setServings(savedEntry?.customServings ?? recipe.baseServings ?? 2);
    setCheckedIngredients(savedEntry?.checkedIngredients ?? []);
    setCompletedSteps(savedEntry?.completedSteps ?? []);
    setPersonalMemo(savedEntry?.personalMemo ?? '');
    setCookCount(savedEntry?.cookCount ?? 0);
    setHasUnsavedChanges(false);
    setViewMode('fullscreen');
    setShowVideo(false);
    setPeekIngredients(false);

    // If reopening a saved recipe with partial progress, jump right to the next unfinished step!
    if (savedEntry && savedEntry.completedSteps.length > 0) {
      const nextStepIdx = recipe.steps.findIndex(
        (s) => !savedEntry.completedSteps.includes(s.order)
      );
      if (nextStepIdx >= 0) {
        setSlideIndex(nextStepIdx + 1);
      } else {
        setSlideIndex(0);
      }
    } else {
      setSlideIndex(0);
    }
  }, [recipe.videoId, savedEntry?.id]);

  useEffect(() => {
    setWakeLockSupported('wakeLock' in navigator);
    // Lock body scroll while in immersive full-screen cooking mode
    if (viewMode === 'fullscreen') {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    }
  }, [viewMode]);

  useEffect(() => {
    return () => {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Countdown tick for all running timers
  useEffect(() => {
    const hasRunning = timers.some((t) => t.running && !t.finished);
    if (!hasRunning) return;
    const interval = window.setInterval(() => {
      let chimeTriggered = false;
      setTimers((prev) =>
        prev.map((timer) => {
          if (!timer.running || timer.finished) return timer;
          if (timer.remainingSeconds <= 1) {
            chimeTriggered = true;
            return { ...timer, remainingSeconds: 0, running: false, finished: true };
          }
          return { ...timer, remainingSeconds: timer.remainingSeconds - 1 };
        })
      );
      if (chimeTriggered) {
        playTimerDoneChime();
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timers]);

  // Keyboard shortcuts in full-screen mode (ArrowLeft, ArrowRight, Escape)
  useEffect(() => {
    if (viewMode !== 'fullscreen') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setSlideIndex((idx) => Math.min(finishSlideIndex, idx + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSlideIndex((idx) => Math.max(0, idx - 1));
      } else if (e.key === 'Escape') {
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, finishSlideIndex, onBack]);

  const missingIngredients = useMemo(
    () => recipe.ingredients.filter((ing) => !checkedIngredients.includes(ing.name)),
    [recipe.ingredients, checkedIngredients]
  );

  const progressPercent = useMemo(() => {
    if (recipe.steps.length === 0) return 0;
    return Math.round((completedSteps.length / recipe.steps.length) * 100);
  }, [completedSteps.length, recipe.steps.length]);

  const toggleWakeLock = async () => {
    if (!('wakeLock' in navigator)) return;
    try {
      if (wakeLockActive && wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
        setWakeLockActive(false);
        setToast('화면 꺼짐 방지를 해제했습니다.');
      } else {
        const sentinel = await (
          navigator as unknown as {
            wakeLock: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
          }
        ).wakeLock.request('screen');
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        setToast('요리하는 동안 화면이 꺼지지 않습니다.');
      }
    } catch {
      setToast('이 브라우저에서는 화면 켜짐 유지를 지원하지 않습니다.');
    }
  };

  const persistIfSaved = async (nextState: {
    customServings: number;
    checkedIngredients: string[];
    completedSteps: number[];
    personalMemo: string;
    cookCount: number;
  }) => {
    if (savedEntry) {
      await onSaveCookbook(nextState);
      setHasUnsavedChanges(false);
    } else {
      setHasUnsavedChanges(true);
    }
  };

  const handleServingsChange = (next: number) => {
    const clamped = Math.min(12, Math.max(0.5, Math.round(next * 2) / 2));
    setServings(clamped);
    void persistIfSaved({
      customServings: clamped,
      checkedIngredients,
      completedSteps,
      personalMemo,
      cookCount,
    });
  };

  const toggleIngredient = (name: string) => {
    const next = checkedIngredients.includes(name)
      ? checkedIngredients.filter((n) => n !== name)
      : [...checkedIngredients, name];
    setCheckedIngredients(next);
    void persistIfSaved({
      customServings: servings,
      checkedIngredients: next,
      completedSteps,
      personalMemo,
      cookCount,
    });
  };

  const toggleStep = (order: number) => {
    const next = completedSteps.includes(order)
      ? completedSteps.filter((n) => n !== order)
      : [...completedSteps, order];
    setCompletedSteps(next);
    void persistIfSaved({
      customServings: servings,
      checkedIngredients,
      completedSteps: next,
      personalMemo,
      cookCount,
    });
  };

  const markStepDoneAndAdvance = () => {
    if (slideIndex === 0) {
      setSlideIndex(1);
      return;
    }
    if (currentStep) {
      const nextCompleted = completedSteps.includes(currentStep.order)
        ? completedSteps
        : [...completedSteps, currentStep.order];
      setCompletedSteps(nextCompleted);

      if (slideIndex === recipe.steps.length) {
        const nextCount = cookCount + 1;
        setCookCount(nextCount);
        setSlideIndex(finishSlideIndex);
        void persistIfSaved({
          customServings: servings,
          checkedIngredients,
          completedSteps: nextCompleted,
          personalMemo,
          cookCount: nextCount,
        });
      } else {
        setSlideIndex(slideIndex + 1);
        void persistIfSaved({
          customServings: servings,
          checkedIngredients,
          completedSteps: nextCompleted,
          personalMemo,
          cookCount,
        });
      }
    }
  };

  const handleResetProgress = () => {
    setCompletedSteps([]);
    setCheckedIngredients([]);
    setSlideIndex(0);
    void persistIfSaved({
      customServings: servings,
      checkedIngredients: [],
      completedSteps: [],
      personalMemo,
      cookCount,
    });
    setToast('진행 상태를 처음부터 초기화했습니다.');
  };

  const handleSaveNow = async () => {
    const ok = await onSaveCookbook({
      customServings: servings,
      checkedIngredients,
      completedSteps,
      personalMemo,
      cookCount,
    });
    if (ok) {
      setHasUnsavedChanges(false);
      setToast('현재 실전 요리 모드 상태 그대로 내 요리책에 저장했습니다!');
    }
  };

  const handleCompleteCook = async () => {
    const nextCount = cookCount + 1;
    setCookCount(nextCount);
    const allStepOrders = recipe.steps.map((s) => s.order);
    setCompletedSteps(allStepOrders);
    const ok = await onSaveCookbook({
      customServings: servings,
      checkedIngredients,
      completedSteps: allStepOrders,
      personalMemo,
      cookCount: nextCount,
    });
    if (ok) {
      setHasUnsavedChanges(false);
      setToast(`요리 완료! 지금까지 ${nextCount}번 만들었어요.`);
    }
  };

  const handleCopyMissing = async () => {
    if (missingIngredients.length === 0) {
      setToast('모든 재료가 준비되었습니다!');
      return;
    }
    const lines = missingIngredients.map((ing) => {
      const scaled = scaleAmount(ing.amount, recipe.baseServings, servings, ing.unit);
      const qty = scaled ? `${scaled}${ing.unit}` : ing.unit;
      return `- ${ing.name}${qty ? ` (${qty})` : ''}`;
    });
    const text = `[${recipe.title} · ${servings}인분 장보기]\n${lines.join('\n')}`;
    try {
      await navigator.clipboard.writeText(text);
      setToast(`없는 재료 ${missingIngredients.length}개를 복사했습니다.`);
    } catch {
      setToast('클립보드 복사에 실패했습니다.');
    }
  };

  const handleShareLink = async () => {
    const shareUrl = `${window.location.origin}/r/${recipe.videoId}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setToast('실전 요리 모드 공유 링크를 복사했습니다!');
    } catch {
      setToast(shareUrl);
    }
  };

  const seekVideoTo = (seconds: number) => {
    const wasHidden = !showVideo;
    if (wasHidden) setShowVideo(true);
    window.setTimeout(() => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [seconds, true] }),
        '*'
      );
      win.postMessage(
        JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
        '*'
      );
    }, wasHidden ? 350 : 0);
    setToast(`영상 ${formatSeconds(seconds)} 구간으로 이동했습니다.`);
  };

  const startOrToggleStepTimer = (order: number, title: string, seconds: number) => {
    const id = `step-${order}`;
    setTimers((prev) => {
      const existing = prev.find((t) => t.id === id);
      if (existing) {
        if (existing.finished) {
          return prev.map((t) =>
            t.id === id
              ? { ...t, totalSeconds: seconds, remainingSeconds: seconds, running: true, finished: false }
              : t
          );
        }
        return prev.map((t) => (t.id === id ? { ...t, running: !t.running } : t));
      }
      return [
        ...prev,
        {
          id,
          label: `${order}단계 · ${title}`,
          totalSeconds: seconds,
          remainingSeconds: seconds,
          running: true,
          finished: false,
        },
      ];
    });
  };

  const addMinuteToTimer = (id: string) => {
    setTimers((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              totalSeconds: t.totalSeconds + 60,
              remainingSeconds: t.remainingSeconds + 60,
              finished: false,
              running: true,
            }
          : t
      )
    );
  };

  const resetTimer = (id: string) => {
    setTimers((prev) =>
      prev.map((t) =>
        t.id === id
          ? { ...t, remainingSeconds: t.totalSeconds, running: false, finished: false }
          : t
      )
    );
  };

  const removeTimer = (id: string) => {
    setTimers((prev) => prev.filter((t) => t.id !== id));
  };

  const activeStepTimer = currentStep
    ? timers.find((t) => t.id === `step-${currentStep.order}`) || null
    : null;

  const otherRunningTimers = timers.filter(
    (t) => !currentStep || t.id !== `step-${currentStep.order}`
  );

  // Touch swipe handlers for full-screen one-touch deck
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(dx) < 60) return;
    if (dx < 0 && slideIndex < finishSlideIndex) {
      setSlideIndex((i) => i + 1);
    } else if (dx > 0 && slideIndex > 0) {
      setSlideIndex((i) => i - 1);
    }
  };

  const hasVideo = Boolean(recipe.youtubeUrl && /^[a-zA-Z0-9_-]{11}$/.test(recipe.videoId));
  const isCommunityPost = recipe.sourceType === 'community';
  const isServingsScaled = Math.abs(servings - (recipe.baseServings || 1)) >= 0.001;

  const formatIngredientQty = (ing: { amount: number | null; unit: string }) => {
    const scaled = scaleAmount(ing.amount, recipe.baseServings, servings, ing.unit);
    if (scaled) return `${scaled}${ing.unit}`;
    if (ing.unit) return scaleRecipeText(ing.unit, recipe.baseServings, servings);
    return '적당량';
  };

  const renderScaledProse = (text: string) => {
    const segments = scaleRecipeTextSegments(text, recipe.baseServings, servings);
    return segments.map((seg, idx) =>
      seg.scaled ? (
        <mark key={idx} className="scaled-qty">
          {seg.text}
        </mark>
      ) : (
        <span key={idx}>{seg.text}</span>
      )
    );
  };

  // =========================================================================
  // FULL-SCREEN ONE-TOUCH STEP-BY-STEP COOKING MODE (DEFAULT)
  // =========================================================================
  if (viewMode === 'fullscreen') {
    return (
      <div
        className="fs-cook-overlay"
        role="dialog"
        aria-modal="true"
        aria-label={`${recipe.title} 전체화면 요리 모드`}
      >
        {/* Top HUD */}
        <header className="fs-top-bar">
          <div className="fs-top-left">
            <button
              type="button"
              className="fs-icon-btn"
              onClick={onBack}
              aria-label="목록으로 나가기"
            >
              <X size={20} />
            </button>
            <div className="fs-title-group">
              <strong className="fs-dish-title">{recipe.title}</strong>
              <span className="fs-dish-meta">
                {servings}인분 · 약 {recipe.prepMinutes}분
                {lastUsage?.model === 'cache' ? ' · 캐시 즉시 로드' : ''}
              </span>
            </div>
          </div>

          <div className="fs-top-actions">
            {wakeLockSupported && (
              <button
                type="button"
                className={`fs-pill-btn ${wakeLockActive ? 'is-warm' : ''}`}
                onClick={toggleWakeLock}
                title="요리 중 화면 꺼짐 방지"
              >
                <Sun size={15} />
                <span className="hide-mobile">{wakeLockActive ? '화면 유지 중' : '화면 유지'}</span>
              </button>
            )}
            {hasVideo && (
              <button
                type="button"
                className={`fs-pill-btn ${showVideo ? 'is-active' : ''}`}
                onClick={() => setShowVideo((v) => !v)}
                title="원본 유튜브 영상 열기/닫기"
              >
                {showVideo ? <VideoOff size={15} /> : <Video size={15} />}
                <span className="hide-mobile">{showVideo ? '영상 닫기' : '영상 보기'}</span>
              </button>
            )}
            <button
              type="button"
              className="fs-pill-btn"
              onClick={() => setViewMode('overview')}
              title="전체 한눈에 보기"
            >
              <LayoutList size={15} />
              <span className="hide-mobile">전체 보기</span>
            </button>
            {isCommunityPost && onOpenCommunityPost ? (
              <button
                type="button"
                className="fs-pill-btn is-accent"
                onClick={onOpenCommunityPost}
              >
                <MessageCircle size={15} />
                <span className="hide-mobile">댓글·추천</span>
              </button>
            ) : (
              <button
                type="button"
                className={`fs-pill-btn ${savedEntry ? 'is-saved' : 'is-accent'}`}
                onClick={handleSaveNow}
                disabled={isSaving}
              >
                {savedEntry ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
                <span className="hide-mobile">
                  {isSaving ? '저장 중' : savedEntry ? '저장됨' : '저장'}
                </span>
              </button>
            )}
          </div>
        </header>

        {/* Segmented Step Progress Bar */}
        <nav ref={stepStripRef} className="fs-step-strip" aria-label="조리 단계 이동">
          <div className="fs-step-strip-inner">
            <button
              type="button"
              className={`fs-step-dot ${slideIndex === 0 ? 'is-current' : ''}`}
              onClick={() => setSlideIndex(0)}
            >
              재료
            </button>
            {recipe.steps.map((step, idx) => {
              const stepSlide = idx + 1;
              const done = completedSteps.includes(step.order);
              const isRunning = timers.some((t) => t.id === `step-${step.order}` && t.running);
              return (
                <button
                  key={step.order}
                  type="button"
                  className={`fs-step-dot ${slideIndex === stepSlide ? 'is-current' : ''} ${done ? 'is-done' : ''}`}
                  onClick={() => setSlideIndex(stepSlide)}
                >
                  {done ? <Check size={13} strokeWidth={3} /> : step.order}
                  {isRunning && <span className="fs-dot-pulse" />}
                </button>
              );
            })}
            <button
              type="button"
              className={`fs-step-dot ${slideIndex === finishSlideIndex ? 'is-current' : ''}`}
              onClick={() => setSlideIndex(finishSlideIndex)}
            >
              완료
            </button>
          </div>
        </nav>

        {/* Background Active Timers Ribbon (when timers from other steps are running!) */}
        {otherRunningTimers.length > 0 && (
          <div className="fs-bg-timers" aria-label="진행 중인 다른 단계 타이머">
            {otherRunningTimers.map((t) => (
              <div
                key={t.id}
                className={`fs-bg-timer-pill ${t.finished ? 'is-finished' : ''}`}
              >
                <Timer size={14} />
                <span className="fs-bg-timer-name">{t.label}</span>
                <strong className="fs-bg-timer-time">
                  {t.finished ? '완료!' : formatSeconds(t.remainingSeconds)}
                </strong>
                {!t.finished && (
                  <button
                    type="button"
                    className="fs-mini-btn"
                    onClick={() =>
                      setTimers((prev) =>
                        prev.map((x) => (x.id === t.id ? { ...x, running: !x.running } : x))
                      )
                    }
                    aria-label={t.running ? '일시정지' : '재개'}
                  >
                    {t.running ? <Pause size={12} /> : <Play size={12} />}
                  </button>
                )}
                <button
                  type="button"
                  className="fs-mini-btn"
                  onClick={() => removeTimer(t.id)}
                  aria-label="닫기"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        {toast && (
          <div className="fs-toast" role="status">
            {toast}
          </div>
        )}

        {/* Main Body: Step Stage + Optional Closable Side Video Panel */}
        <div className={`fs-body ${showVideo ? 'with-video' : ''}`}>
          {/* Center Swipeable Stage */}
          <main
            className="fs-stage"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            <div className="fs-stage-card">
            {/* SLIDE 0: INGREDIENTS & SERVINGS */}
            {slideIndex === 0 && (
              <div className="fs-prep-view">
                <div className="fs-stage-kicker">
                  <span className="fs-kicker-badge">STEP 0 · 재료 준비</span>
                  <span className="fs-kicker-sub">출처: {recipe.channelName}</span>
                </div>

                <h1 className="fs-stage-heading">{recipe.title}</h1>
                <p className="fs-stage-summary">{recipe.summary}</p>

                <div className="servings-bar fs-servings">
                  <div className="servings-stepper">
                    <button
                      type="button"
                      className="stepper-btn"
                      onClick={() => handleServingsChange(servings - 0.5)}
                      aria-label="인분 줄이기"
                    >
                      <Minus size={18} />
                    </button>
                    <div className="servings-display">
                      <strong>{servings}인분</strong>
                      <span>영상 기준 {recipe.baseServings}인분</span>
                    </div>
                    <button
                      type="button"
                      className="stepper-btn"
                      onClick={() => handleServingsChange(servings + 0.5)}
                      aria-label="인분 늘리기"
                    >
                      <Plus size={18} />
                    </button>
                  </div>
                  <div className="quick-servings">
                    {QUICK_SERVINGS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`quick-pill ${servings === n ? 'is-active' : ''}`}
                        onClick={() => handleServingsChange(n)}
                      >
                        {n}인분
                      </button>
                    ))}
                  </div>
                </div>

                <div className="fs-prep-list-header">
                  <span>
                    준비할 재료 ({recipe.ingredients.length - missingIngredients.length}/
                    {recipe.ingredients.length} 준비됨)
                  </span>
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={handleCopyMissing}
                  >
                    <Copy size={14} /> 없는 재료 복사
                  </button>
                </div>

                <p className="coupang-ftc-notice">
                  이 페이지의 재료 구매 링크는 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.
                </p>

                <ul className="ingredient-list">
                  {recipe.ingredients.map((ing, idx) => {
                    const isChecked = checkedIngredients.includes(ing.name);
                    const quantityLabel = formatIngredientQty(ing);
                    const coupangQuery = (ing.coupangQuery || ing.name || '').trim();
                    return (
                      <li
                        key={`${ing.name}-${idx}`}
                        className={`ingredient-row ${isChecked ? 'is-checked' : ''}`}
                      >
                        <button
                          type="button"
                          className="ingredient-check-area"
                          onClick={() => toggleIngredient(ing.name)}
                          aria-pressed={isChecked}
                        >
                          <span className={`check-box ${isChecked ? 'checked' : ''}`}>
                            {isChecked && <Check size={13} strokeWidth={3} />}
                          </span>
                          <div className="ingredient-info">
                            <div className="ingredient-name-line">
                              <span className="ingredient-name">{ing.name}</span>
                              {!ing.essential && <span className="optional-tag">선택</span>}
                            </div>
                            {ing.note && (
                              <span className="ingredient-note">
                                {renderScaledProse(ing.note)}
                              </span>
                            )}
                          </div>
                          <span className={`ingredient-qty ${isServingsScaled ? 'is-scaled' : ''}`}>
                            {quantityLabel}
                          </span>
                        </button>
                        {!isChecked && coupangQuery && (
                          <a
                            href={buildCoupangSearchUrl(coupangQuery, recipe.title)}
                            target="_blank"
                            rel="noopener noreferrer sponsored"
                            className="coupang-btn"
                            title={`${ing.name} 쿠팡에서 보기`}
                          >
                            <ShoppingCart size={13} />
                            <span>담기</span>
                          </a>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* SLIDES 1..N: ONE-TOUCH STEP + GIANT TIMER */}
            {currentStep && (
              <div className="fs-step-view">
                <div className="fs-stage-kicker">
                  <span className="fs-kicker-badge">
                    STEP {currentStep.order} / {recipe.steps.length}
                  </span>
                  <div className="fs-kicker-tools">
                    <button
                      type="button"
                      className="fs-inline-chip"
                      onClick={() => setPeekIngredients((v) => !v)}
                    >
                      <ShoppingBag size={14} />
                      {peekIngredients ? '재료 닫기' : `재료 보기 (${servings}인분)`}
                    </button>
                    {currentStep.timestampSeconds !== null && (
                      <button
                        type="button"
                        className="fs-inline-chip video"
                        onClick={() => seekVideoTo(currentStep.timestampSeconds!)}
                      >
                        <Play size={13} />
                        {formatSeconds(currentStep.timestampSeconds)} 영상 보기
                      </button>
                    )}
                  </div>
                </div>

                {peekIngredients && (
                  <div className="fs-peek-drawer">
                    {recipe.ingredients.map((ing, i) => {
                      const qty = formatIngredientQty(ing);
                      return (
                        <span key={`${ing.name}-${i}`} className="fs-peek-tag">
                          {ing.name} <strong>{qty}</strong>
                        </span>
                      );
                    })}
                  </div>
                )}

                {isServingsScaled && (
                  <div className="fs-scaled-notice">
                    {servings}인분 기준으로 설명 속 계량도 자동 환산됨 (원본 {recipe.baseServings}인분)
                  </div>
                )}

                <h1 className="fs-step-big-title">{currentStep.title}</h1>
                <p className="fs-step-big-text">{renderScaledProse(currentStep.instruction)}</p>

                {currentStep.tip && (
                  <div className="fs-step-tip-box">
                    <strong>셰프 팁</strong>
                    <span>{renderScaledProse(currentStep.tip)}</span>
                  </div>
                )}

                {/* GIANT ONE-TOUCH TIMER HERO */}
                {currentStep.timerSeconds !== null && currentStep.timerSeconds > 0 ? (
                  <div
                    className={`fs-timer-hero ${activeStepTimer?.finished ? 'is-finished' : ''} ${activeStepTimer?.running ? 'is-running' : ''}`}
                  >
                    <div className="fs-timer-hero-top">
                      <span className="fs-timer-hero-label">
                        <Timer size={18} />
                        이 단계 추천 타이머 ({formatTimerLabel(currentStep.timerSeconds)})
                      </span>
                      {activeStepTimer && (
                        <button
                          type="button"
                          className="fs-timer-reset-link"
                          onClick={() => resetTimer(activeStepTimer.id)}
                        >
                          <RotateCcw size={14} /> 초기화
                        </button>
                      )}
                    </div>

                    <div className="fs-timer-digits">
                      {activeStepTimer
                        ? activeStepTimer.finished
                          ? '완료!'
                          : formatSeconds(activeStepTimer.remainingSeconds)
                        : formatSeconds(currentStep.timerSeconds)}
                    </div>

                    {activeStepTimer && (
                      <div className="fs-timer-bar-track">
                        <div
                          className="fs-timer-bar-fill"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.max(
                                0,
                                ((activeStepTimer.totalSeconds - activeStepTimer.remainingSeconds) /
                                  Math.max(1, activeStepTimer.totalSeconds)) *
                                  100
                              )
                            )}%`,
                          }}
                        />
                      </div>
                    )}

                    <div className="fs-timer-btn-row">
                      <button
                        type="button"
                        className="fs-timer-main-btn"
                        onClick={() =>
                          startOrToggleStepTimer(
                            currentStep.order,
                            currentStep.title,
                            currentStep.timerSeconds!
                          )
                        }
                      >
                        {activeStepTimer?.running ? (
                          <>
                            <Pause size={20} /> 일시정지
                          </>
                        ) : activeStepTimer?.finished ? (
                          <>
                            <RotateCcw size={20} /> 다시 시작
                          </>
                        ) : (
                          <>
                            <Play size={20} />
                            {activeStepTimer ? '이어서 시작' : '원터치 타이머 시작'}
                          </>
                        )}
                      </button>

                      {activeStepTimer && (
                        <button
                          type="button"
                          className="fs-timer-sub-btn"
                          onClick={() => addMinuteToTimer(activeStepTimer.id)}
                        >
                          <Plus size={16} /> 1분
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="fs-custom-timer-bar">
                    <span>필요하면 바로 타이머 켜기:</span>
                    <div className="fs-custom-timer-pills">
                      {QUICK_CUSTOM_TIMERS.map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          className="fs-inline-chip"
                          onClick={() =>
                            startOrToggleStepTimer(currentStep.order, currentStep.title, sec)
                          }
                        >
                          <Timer size={13} /> {formatTimerLabel(sec)}
                        </button>
                      ))}
                    </div>
                    {activeStepTimer && (
                      <div className="fs-inline-active-timer">
                        <strong>
                          {activeStepTimer.finished
                            ? '완료!'
                            : formatSeconds(activeStepTimer.remainingSeconds)}
                        </strong>
                        <button
                          type="button"
                          className="fs-inline-chip"
                          onClick={() =>
                            startOrToggleStepTimer(
                              currentStep.order,
                              currentStep.title,
                              activeStepTimer.totalSeconds
                            )
                          }
                        >
                          {activeStepTimer.running ? '일시정지' : '재개'}
                        </button>
                        <button
                          type="button"
                          className="fs-inline-chip"
                          onClick={() => addMinuteToTimer(activeStepTimer.id)}
                        >
                          +1분
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* FINAL SLIDE: COMPLETION & COOKBOOK SAVE */}
            {slideIndex === finishSlideIndex && (
              <div className="fs-finish-view">
                <div className="fs-finish-badge">
                  <ChefHat size={34} />
                </div>
                <h1 className="fs-stage-heading">요리가 완성되었습니다!</h1>
                <p className="fs-stage-summary">
                  {recipe.title} ({servings}인분) · 총 {recipe.steps.length}단계 완료
                  {cookCount > 0 ? ` · 누적 ${cookCount}회 요리함` : ''}
                </p>

                <div className="fs-finish-memo">
                  <label htmlFor="fs-memo-input" className="field-label">
                    다음 요리를 위한 나만의 한 줄 메모
                  </label>
                  <textarea
                    id="fs-memo-input"
                    value={personalMemo}
                    onChange={(e) => {
                      setPersonalMemo(e.target.value.slice(0, 500));
                      setHasUnsavedChanges(true);
                    }}
                    placeholder="예: 간장 반 스푼 줄이고 청양고추 1개 넣으니 딱 맞음!"
                    rows={3}
                    className="memo-textarea"
                  />
                </div>

                <div className="fs-finish-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleSaveNow}
                    disabled={isSaving}
                  >
                    <BookmarkCheck size={18} />
                    {isSaving
                      ? '저장 중...'
                      : savedEntry
                        ? '요리책에 메모·상태 업데이트'
                        : '실전 요리 모드 그대로 내 요리책에 저장'}
                  </button>
                  <div className="fs-finish-sub-actions">
                    <button type="button" className="btn btn-ghost" onClick={handleShareLink}>
                      <Share2 size={16} /> 링크 공유
                    </button>
                    {onOpenShortsKit && (
                      <button type="button" className="btn btn-secondary" onClick={onOpenShortsKit}>
                        <Video size={16} /> 쇼츠 키트
                      </button>
                    )}
                    <button type="button" className="btn btn-ghost" onClick={handleResetProgress}>
                      <RotateCcw size={16} /> 처음부터 다시
                    </button>
                  </div>
                  {savedEntry && (
                    <button
                      type="button"
                      className="text-link-btn danger"
                      onClick={() => onDeleteSaved(recipe.videoId)}
                    >
                      내 요리책에서 삭제
                    </button>
                  )}
                </div>
              </div>
            )}
            </div>
          </main>

          {showVideo && (
            <aside className="fs-video-side" aria-label="원본 요리 영상 패널">
              <div className="fs-video-side-header">
                <div className="fs-video-side-title">
                  <Video size={16} />
                  <span>원본 요리 영상</span>
                </div>
                <div className="fs-video-side-controls">
                  <a
                    href={recipe.youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="fs-video-ext-link"
                    title="YouTube에서 열기"
                  >
                    YouTube <ExternalLink size={13} />
                  </a>
                  <button
                    type="button"
                    className="fs-video-close-btn"
                    onClick={() => setShowVideo(false)}
                    aria-label="영상 섹션 닫기"
                  >
                    <X size={15} />
                    닫기
                  </button>
                </div>
              </div>

              <div className="fs-video-box">
                <iframe
                  ref={iframeRef}
                  src={`https://www.youtube.com/embed/${recipe.videoId}?enablejsapi=1&rel=0`}
                  title={recipe.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>

              {recipe.steps.some((s) => s.timestampSeconds !== null) && (
                <div className="fs-video-chapters">
                  <span className="fs-video-chapters-label">구간 바로가기</span>
                  <div className="fs-video-chapter-list">
                    {recipe.steps
                      .filter((s) => s.timestampSeconds !== null)
                      .map((s) => (
                        <button
                          key={s.order}
                          type="button"
                          className={`fs-chapter-btn ${currentStep?.order === s.order ? 'is-current' : ''}`}
                          onClick={() => seekVideoTo(s.timestampSeconds!)}
                        >
                          <span className="fs-chapter-time">
                            {formatSeconds(s.timestampSeconds!)}
                          </span>
                          <span className="fs-chapter-name">
                            {s.order}. {s.title}
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>

        {/* Bottom Giant One-Touch Thumb Navigation */}
        <footer className="fs-bottom-nav">
          <div className="fs-bottom-nav-inner">
            <button
              type="button"
              className="fs-nav-prev"
              onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
              disabled={slideIndex === 0}
            >
              <ArrowLeft size={20} />
              이전
            </button>

            {slideIndex < finishSlideIndex ? (
              <button
                type="button"
                className="fs-nav-next"
                onClick={markStepDoneAndAdvance}
              >
                {slideIndex === 0
                  ? '요리 시작하기 (1단계)'
                  : slideIndex === recipe.steps.length
                    ? '요리 완료!'
                    : `다음 단계 (${slideIndex + 1}/${recipe.steps.length})`}
                <ArrowRight size={20} />
              </button>
            ) : (
              <button
                type="button"
                className="fs-nav-next done"
                onClick={async () => {
                  if (hasUnsavedChanges || !savedEntry) {
                    await handleSaveNow();
                  }
                  onBack();
                }}
                disabled={isSaving}
              >
                <CheckCircle2 size={20} />
                {hasUnsavedChanges || !savedEntry ? '저장하고 나가기' : '목록으로 돌아가기'}
              </button>
            )}
          </div>
        </footer>
      </div>
    );
  }

  // =========================================================================
  // OVERVIEW (FULL SCROLLABLE LIST) VIEW — OPTIONAL TOGGLE
  // =========================================================================
  return (
    <div className={`cooking-mode ${timers.length > 0 ? 'has-timers' : ''}`}>
      <div className="cooking-toolbar">
        <div className="cooking-toolbar-inner">
          <button type="button" className="btn btn-ghost compact" onClick={onBack}>
            <ArrowLeft size={17} />
            목록
          </button>

          <div className="cooking-toolbar-title">
            <span className="toolbar-dish-name">{recipe.title}</span>
            <span className="toolbar-progress">
              {completedSteps.length}/{recipe.steps.length} 단계 완료 ({progressPercent}%)
            </span>
          </div>

          <div className="cooking-toolbar-actions">
            <button
              type="button"
              className="btn btn-dark compact"
              onClick={() => setViewMode('fullscreen')}
            >
              <Maximize2 size={15} />
              <span>전체화면 원터치 모드</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost compact"
              onClick={handleShareLink}
              title="레시피 링크 복사"
            >
              <Share2 size={16} />
              <span className="hide-mobile">공유</span>
            </button>
            <button
              type="button"
              className={`btn compact ${savedEntry ? 'btn-saved' : 'btn-primary'}`}
              onClick={handleSaveNow}
              disabled={isSaving}
            >
              {savedEntry ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
              {isSaving ? '저장 중...' : savedEntry ? '요리책 저장됨' : '내 요리책에 저장'}
            </button>
          </div>
        </div>
      </div>

      {toast && (
        <div className="toast-banner" role="status">
          {toast}
        </div>
      )}

      <div className="cooking-container">
        <section className="recipe-header-card">
          <div className="recipe-meta-badges">
            <span className="meta-badge category">{recipe.category}</span>
            <span className="meta-badge">
              <Clock size={13} /> 약 {recipe.prepMinutes}분
            </span>
            <span className="meta-badge">
              <Flame size={13} /> 난이도 {recipe.difficulty}
            </span>
            {cookCount > 0 && (
              <span className="meta-badge cooked">
                <ChefHat size={13} /> {cookCount}회 요리함
              </span>
            )}
          </div>

          <h1 className="recipe-main-title">{recipe.title}</h1>
          <p className="recipe-summary">{recipe.summary}</p>
          <div className="recipe-source-row">
            <span>출처: {recipe.channelName}</span>
            <div className="source-actions">
              {onOpenShortsKit && (
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={onOpenShortsKit}
                >
                  <Video size={14} />
                  쇼츠 키트
                </button>
              )}
              <button
                type="button"
                className="text-link-btn"
                onClick={() => setShowVideo((v) => !v)}
              >
                {showVideo ? <VideoOff size={14} /> : <Video size={14} />}
                {showVideo ? '영상 접기' : '원본 영상 보기'}
              </button>
              <a
                href={recipe.youtubeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-link-btn"
              >
                YouTube 열기
                <ExternalLink size={13} />
              </a>
            </div>
          </div>

          {showVideo && (
            <div className="video-frame-wrap">
              <iframe
                ref={iframeRef}
                src={`https://www.youtube.com/embed/${recipe.videoId}?enablejsapi=1&rel=0`}
                title={recipe.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          )}
        </section>

        <div className="cooking-workspace">
          <section className="ingredients-panel" aria-label="인분 조절 및 재료 체크리스트">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">재료 &amp; 장보기</h2>
                <p className="panel-subtitle">
                  부족한 재료 {missingIngredients.length}개
                </p>
              </div>
              <button type="button" className="btn btn-ghost compact" onClick={handleCopyMissing}>
                <Copy size={14} />
                없는 재료 복사
              </button>
            </div>

            <div className="servings-bar">
              <div className="servings-stepper">
                <button
                  type="button"
                  className="stepper-btn"
                  onClick={() => handleServingsChange(servings - 0.5)}
                  aria-label="인분 줄이기"
                >
                  <Minus size={16} />
                </button>
                <div className="servings-display">
                  <strong>{servings}인분</strong>
                  <span>영상 기준 {recipe.baseServings}인분</span>
                </div>
                <button
                  type="button"
                  className="stepper-btn"
                  onClick={() => handleServingsChange(servings + 0.5)}
                  aria-label="인분 늘리기"
                >
                  <Plus size={16} />
                </button>
              </div>
              <div className="quick-servings">
                {QUICK_SERVINGS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`quick-pill ${servings === n ? 'is-active' : ''}`}
                    onClick={() => handleServingsChange(n)}
                  >
                    {n}인분
                  </button>
                ))}
              </div>
            </div>

            <p className="coupang-ftc-notice">
              이 페이지의 재료 구매 링크는 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.
            </p>

            <ul className="ingredient-list">
              {recipe.ingredients.map((ing, idx) => {
                const isChecked = checkedIngredients.includes(ing.name);
                const quantityLabel = formatIngredientQty(ing);
                const coupangQuery = (ing.coupangQuery || ing.name || '').trim();
                return (
                  <li
                    key={`${ing.name}-${idx}`}
                    className={`ingredient-row ${isChecked ? 'is-checked' : ''}`}
                  >
                    <button
                      type="button"
                      className="ingredient-check-area"
                      onClick={() => toggleIngredient(ing.name)}
                      aria-pressed={isChecked}
                    >
                      <span className={`check-box ${isChecked ? 'checked' : ''}`}>
                        {isChecked && <Check size={13} strokeWidth={3} />}
                      </span>
                      <div className="ingredient-info">
                        <div className="ingredient-name-line">
                          <span className="ingredient-name">{ing.name}</span>
                          {!ing.essential && <span className="optional-tag">선택</span>}
                        </div>
                        {ing.note && (
                          <span className="ingredient-note">
                            {renderScaledProse(ing.note)}
                          </span>
                        )}
                      </div>
                      <span className={`ingredient-qty ${isServingsScaled ? 'is-scaled' : ''}`}>
                        {quantityLabel}
                      </span>
                    </button>

                    {!isChecked && coupangQuery && (
                      <a
                        href={buildCoupangSearchUrl(coupangQuery, recipe.title)}
                        target="_blank"
                        rel="noopener noreferrer sponsored"
                        className="coupang-btn"
                        title={`${ing.name} 쿠팡에서 보기`}
                      >
                        <ShoppingCart size={13} />
                        <span>담기</span>
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="steps-panel" aria-label="실전 조리 순서">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">실전 조리 순서</h2>
                <p className="panel-subtitle">
                  {isServingsScaled
                    ? `${servings}인분 기준으로 설명 속 계량도 자동 환산되었습니다`
                    : '단계를 누르면 전체화면 원터치 모드로 바로 이동합니다'}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary compact"
                onClick={() => {
                  setSlideIndex(1);
                  setViewMode('fullscreen');
                }}
              >
                <Maximize2 size={14} /> 1단계부터 시작
              </button>
            </div>

            <ol className="step-list">
              {recipe.steps.map((step, idx) => {
                const isDone = completedSteps.includes(step.order);
                return (
                  <li key={step.order} className={`step-card ${isDone ? 'is-done' : ''}`}>
                    <div className="step-card-header">
                      <button
                        type="button"
                        className="step-check-btn"
                        onClick={() => toggleStep(step.order)}
                        aria-pressed={isDone}
                      >
                        <span className={`step-num ${isDone ? 'done' : ''}`}>
                          {isDone ? <Check size={15} strokeWidth={3} /> : step.order}
                        </span>
                        <span className="step-title">{step.title}</span>
                      </button>

                      <div className="step-tools">
                        <button
                          type="button"
                          className="step-tool-btn timestamp"
                          onClick={() => {
                            setSlideIndex(idx + 1);
                            setViewMode('fullscreen');
                          }}
                        >
                          <Maximize2 size={12} /> 크게 보기
                        </button>
                        {step.timestampSeconds !== null && (
                          <button
                            type="button"
                            className="step-tool-btn timestamp"
                            onClick={() => seekVideoTo(step.timestampSeconds!)}
                          >
                            <Play size={12} />
                            {formatSeconds(step.timestampSeconds)}
                          </button>
                        )}
                        {step.timerSeconds !== null && step.timerSeconds > 0 && (
                          <button
                            type="button"
                            className="step-tool-btn timer"
                            onClick={() =>
                              startOrToggleStepTimer(step.order, step.title, step.timerSeconds!)
                            }
                          >
                            <Timer size={13} />
                            {formatTimerLabel(step.timerSeconds)} 타이머
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="step-instruction">{renderScaledProse(step.instruction)}</p>
                    {step.tip && <p className="step-tip">팁 · {renderScaledProse(step.tip)}</p>}
                  </li>
                );
              })}
            </ol>

            <div className="memo-card">
              <div className="memo-card-header">
                <h3>나만의 요리 메모</h3>
                <span>내 요리책에 저장하면 다음 요리 때도 그대로 보입니다</span>
              </div>
              <textarea
                value={personalMemo}
                onChange={(e) => {
                  setPersonalMemo(e.target.value.slice(0, 500));
                  setHasUnsavedChanges(true);
                }}
                placeholder="예: 간장 반 스푼 덜 넣기, 청양고추 1개 추가"
                rows={3}
                className="memo-textarea"
              />
              <div className="memo-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleSaveNow}
                  disabled={isSaving}
                >
                  <BookmarkCheck size={16} />
                  {savedEntry ? '현재 상태·메모 업데이트' : '요리책에 상태 저장'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleCompleteCook}
                  disabled={isSaving}
                >
                  <CheckCircle2 size={16} />
                  오늘 요리 완료! ({cookCount}회)
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>

      <TimerDock
        timers={timers}
        onToggle={(id) =>
          setTimers((prev) =>
            prev.map((t) => (t.id === id ? { ...t, running: !t.running } : t))
          )
        }
        onAddMinute={addMinuteToTimer}
        onReset={resetTimer}
        onRemove={removeTimer}
      />
    </div>
  );
}
