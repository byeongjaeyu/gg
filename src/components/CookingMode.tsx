import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Share2,
  ShoppingCart,
  Sun,
  Timer,
  Video,
  VideoOff,
} from 'lucide-react';
import type { ActiveTimer, AnalyzeUsage, Recipe, SavedRecipe } from '../types';
import {
  buildCoupangSearchUrl,
  formatSeconds,
  formatTimerLabel,
  playTimerDoneChime,
  scaleAmount,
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
}

const QUICK_SERVINGS = [1, 2, 3, 4];

export function CookingMode({
  recipe,
  savedEntry,
  lastUsage,
  isSaving,
  onBack,
  onSaveCookbook,
  onDeleteSaved,
}: CookingModeProps) {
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

  const [showVideo, setShowVideo] = useState<boolean>(true);
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [wakeLockSupported, setWakeLockSupported] = useState<boolean>(false);
  const [timers, setTimers] = useState<ActiveTimer[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => {
    setServings(savedEntry?.customServings ?? recipe.baseServings ?? 2);
    setCheckedIngredients(savedEntry?.checkedIngredients ?? []);
    setCompletedSteps(savedEntry?.completedSteps ?? []);
    setPersonalMemo(savedEntry?.personalMemo ?? '');
    setCookCount(savedEntry?.cookCount ?? 0);
    setHasUnsavedChanges(false);
  }, [recipe.videoId, savedEntry?.id]);

  useEffect(() => {
    setWakeLockSupported('wakeLock' in navigator);
    return () => {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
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

  const handleResetProgress = () => {
    setCompletedSteps([]);
    setCheckedIngredients([]);
    void persistIfSaved({
      customServings: servings,
      checkedIngredients: [],
      completedSteps: [],
      personalMemo,
      cookCount,
    });
    setToast('체크 상태를 초기화했습니다.');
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
      const scaled = scaleAmount(ing.amount, recipe.baseServings, servings);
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
    if (!showVideo) setShowVideo(true);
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
    }, showVideo ? 0 : 250);
    setToast(`영상 ${formatSeconds(seconds)} 구간으로 이동했습니다.`);
  };

  const startStepTimer = (order: number, title: string, seconds: number) => {
    const id = `step-${order}`;
    setTimers((prev) => {
      const exists = prev.find((t) => t.id === id);
      if (exists) {
        return prev.map((t) =>
          t.id === id
            ? { ...t, totalSeconds: seconds, remainingSeconds: seconds, running: true, finished: false }
            : t
        );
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

  return (
    <div className={`cooking-mode ${timers.length > 0 ? 'has-timers' : ''}`}>
      {/* Sticky top toolbar */}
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
            {wakeLockSupported && (
              <button
                type="button"
                className={`btn btn-ghost compact ${wakeLockActive ? 'active-pill' : ''}`}
                onClick={toggleWakeLock}
                title="요리 중 화면 꺼짐 방지"
              >
                <Sun size={16} />
                <span className="hide-mobile">{wakeLockActive ? '화면 유지 중' : '화면 유지'}</span>
              </button>
            )}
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
              {isSaving
                ? '저장 중...'
                : savedEntry
                  ? hasUnsavedChanges
                    ? '변경 저장'
                    : '요리책 저장됨'
                  : '내 요리책에 저장'}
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
        {/* Recipe Hero Header */}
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
            {lastUsage && (
              <span className="meta-badge cost">
                {lastUsage.model === 'cache'
                  ? '캐시 즉시 로드 · 0원'
                  : `분석 완료 · 약 ${lastUsage.estimatedCostKrw}원`}
              </span>
            )}
          </div>

          <h1 className="recipe-main-title">{recipe.title}</h1>
          <p className="recipe-summary">{recipe.summary}</p>
          <div className="recipe-source-row">
            <span>출처: {recipe.channelName}</span>
            <div className="source-actions">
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

        {/* Main 2-column Kitchen Workspace */}
        <div className="cooking-workspace">
          {/* Left column: Servings + Shopping / Prep Checklist */}
          <section className="ingredients-panel" aria-label="인분 조절 및 재료 체크리스트">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">재료 &amp; 장보기</h2>
                <p className="panel-subtitle">
                  집에 있는 재료를 체크하세요 · 부족한 재료 {missingIngredients.length}개
                </p>
              </div>
              <button type="button" className="btn btn-ghost compact" onClick={handleCopyMissing}>
                <Copy size={14} />
                없는 재료 복사
              </button>
            </div>

            {/* Servings scaler */}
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

            {/* Ingredient list */}
            <ul className="ingredient-list">
              {recipe.ingredients.map((ing, idx) => {
                const isChecked = checkedIngredients.includes(ing.name);
                const scaled = scaleAmount(ing.amount, recipe.baseServings, servings);
                const quantityLabel = scaled ? `${scaled}${ing.unit}` : ing.unit || '적당량';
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
                        {ing.note && <span className="ingredient-note">{ing.note}</span>}
                      </div>
                      <span className="ingredient-qty">{quantityLabel}</span>
                    </button>

                    {!isChecked && ing.coupangQuery && (
                      <a
                        href={buildCoupangSearchUrl(ing.coupangQuery)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="coupang-btn"
                        title={`${ing.name} 쿠팡에서 바로 찾기`}
                      >
                        <ShoppingCart size={13} />
                        <span>담기</span>
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="affiliate-caption">
              * 없는 재료 [담기] 버튼을 통해 쿠팡에서 바로 검색·구매할 수 있습니다.
            </p>
          </section>

          {/* Right column: 1-line Cooking Steps + Multi-Timers + Personal Memo */}
          <section className="steps-panel" aria-label="실전 조리 순서">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">실전 조리 순서</h2>
                <p className="panel-subtitle">
                  잡담 없이 핵심 동작만 · 단계별 타이머와 영상 점프를 바로 쓰세요
                </p>
              </div>
              {(completedSteps.length > 0 || checkedIngredients.length > 0) && (
                <button type="button" className="btn btn-ghost compact" onClick={handleResetProgress}>
                  <RotateCcw size={14} />
                  진행 초기화
                </button>
              )}
            </div>

            <ol className="step-list">
              {recipe.steps.map((step) => {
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
                        {step.timestampSeconds !== null && (
                          <button
                            type="button"
                            className="step-tool-btn timestamp"
                            onClick={() => seekVideoTo(step.timestampSeconds!)}
                            title="이 단계 영상 구간으로 이동"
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
                              startStepTimer(step.order, step.title, step.timerSeconds!)
                            }
                          >
                            <Timer size={13} />
                            {formatTimerLabel(step.timerSeconds)} 타이머
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="step-instruction">{step.instruction}</p>
                    {step.tip && <p className="step-tip">팁 · {step.tip}</p>}
                  </li>
                );
              })}
            </ol>

            {/* Personal Cookbook Memo & Finish Button */}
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
                placeholder="예: 우리 집 입맛엔 간장 반 스푼 덜 넣기, 청양고추 1개 추가하면 딱 좋음"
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
              {savedEntry && (
                <div className="memo-remove-row">
                  <button
                    type="button"
                    className="text-link-btn danger"
                    onClick={() => onDeleteSaved(recipe.videoId)}
                  >
                    내 요리책에서 삭제
                  </button>
                </div>
              )}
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
        onAddMinute={(id) =>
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
          )
        }
        onReset={(id) =>
          setTimers((prev) =>
            prev.map((t) =>
              t.id === id
                ? { ...t, remainingSeconds: t.totalSeconds, running: false, finished: false }
                : t
            )
          )
        }
        onRemove={(id) => setTimers((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
