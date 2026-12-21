import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowDown,
  ArrowUp,
  ImagePlus,
  Loader2,
  Plus,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import type { CommunityPost } from '../types';
import { COMPOSER_CATEGORIES, compressCoverImage } from '../utils/community';

interface DraftIngredient {
  name: string;
  amount: string;
  unit: string;
  note: string;
  essential: boolean;
}

interface DraftStep {
  title: string;
  instruction: string;
  timerMinutes: string;
  timerSeconds: string;
  tip: string;
}

interface CommunityComposerModalProps {
  isOpen: boolean;
  user: User | null;
  editingPost?: CommunityPost | null;
  onClose: () => void;
  onSaved: (post: CommunityPost) => void;
}

const EMPTY_ING: DraftIngredient = {
  name: '',
  amount: '',
  unit: 'g',
  note: '',
  essential: true,
};

const EMPTY_STEP: DraftStep = {
  title: '',
  instruction: '',
  timerMinutes: '',
  timerSeconds: '',
  tip: '',
};

export function CommunityComposerModal({
  isOpen,
  user,
  editingPost,
  onClose,
  onSaved,
}: CommunityComposerModalProps) {
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [category, setCategory] = useState('한식');
  const [difficulty, setDifficulty] = useState<'쉬움' | '보통' | '도전'>('쉬움');
  const [baseServings, setBaseServings] = useState('2');
  const [prepMinutes, setPrepMinutes] = useState('15');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [ingredients, setIngredients] = useState<DraftIngredient[]>([
    { ...EMPTY_ING },
    { ...EMPTY_ING, unit: '큰술' },
  ]);
  const [steps, setSteps] = useState<DraftStep[]>([
    { ...EMPTY_STEP, title: '재료 손질 및 준비' },
    { ...EMPTY_STEP, title: '불 올리고 조리하기' },
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (editingPost) {
      setTitle(editingPost.title);
      setSummary(editingPost.summary);
      setCategory(editingPost.category || '한식');
      setDifficulty(editingPost.difficulty || '쉬움');
      setBaseServings(String(editingPost.baseServings || 2));
      setPrepMinutes(String(editingPost.prepMinutes || 15));
      setYoutubeUrl(editingPost.youtubeUrl || '');
      setCoverImage(editingPost.coverImage || '');
      setIngredients(
        editingPost.ingredients.length > 0
          ? editingPost.ingredients.map((i) => ({
              name: i.name,
              amount: i.amount !== null ? String(i.amount) : '',
              unit: i.unit || '',
              note: i.note || '',
              essential: i.essential !== false,
            }))
          : [{ ...EMPTY_ING }]
      );
      setSteps(
        editingPost.steps.length > 0
          ? editingPost.steps.map((s) => {
              const total = s.timerSeconds || 0;
              return {
                title: s.title,
                instruction: s.instruction,
                timerMinutes: total >= 60 ? String(Math.floor(total / 60)) : '',
                timerSeconds: total % 60 > 0 ? String(total % 60) : '',
                tip: s.tip || '',
              };
            })
          : [{ ...EMPTY_STEP }]
      );
    } else {
      setTitle('');
      setSummary('');
      setCategory('한식');
      setDifficulty('쉬움');
      setBaseServings('2');
      setPrepMinutes('15');
      setYoutubeUrl('');
      setCoverImage('');
      setIngredients([
        { ...EMPTY_ING },
        { ...EMPTY_ING, unit: '큰술' },
      ]);
      setSteps([
        { ...EMPTY_STEP, title: '재료 준비' },
        { ...EMPTY_STEP, title: '볶기 / 끓이기' },
      ]);
    }
  }, [isOpen, editingPost]);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    setError(null);
    try {
      const compressed = await compressCoverImage(file);
      setCoverImage(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : '사진 업로드에 실패했습니다.');
    } finally {
      setUploadingImg(false);
    }
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    setSteps((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setError('로그인이 필요합니다.');
      return;
    }
    setError(null);

    const cleanedIngredients = ingredients
      .map((i) => ({
        name: i.name.trim(),
        amount: i.amount.trim() === '' ? null : Number(i.amount),
        unit: i.unit.trim(),
        note: i.note.trim(),
        essential: i.essential,
        coupangQuery: i.name.trim(),
      }))
      .filter((i) => i.name.length > 0);

    if (cleanedIngredients.length === 0) {
      setError('최소 1개 이상의 재료를 입력해 주세요.');
      return;
    }

    const cleanedSteps = steps
      .map((s, idx) => {
        const mins = Math.max(0, Number(s.timerMinutes) || 0);
        const secs = Math.max(0, Number(s.timerSeconds) || 0);
        const totalTimer = Math.round(mins * 60 + secs);
        return {
          order: idx + 1,
          title: s.title.trim() || `${idx + 1}단계`,
          instruction: s.instruction.trim(),
          timerSeconds: totalTimer > 0 ? totalTimer : null,
          timestampSeconds: null,
          tip: s.tip.trim(),
        };
      })
      .filter((s) => s.instruction.length > 0);

    if (cleanedSteps.length === 0) {
      setError('최소 1개 이상의 조리 단계 설명을 입력해 주세요.');
      return;
    }

    setSubmitting(true);
    try {
      const token = await user.getIdToken();
      const url = editingPost
        ? `/api/community/posts/${editingPost.id}`
        : '/api/community/posts';
      const method = editingPost ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          summary: summary.trim(),
          category,
          difficulty,
          baseServings: Number(baseServings) || 2,
          prepMinutes: Number(prepMinutes) || 15,
          youtubeUrl: youtubeUrl.trim(),
          coverImage,
          ingredients: cleanedIngredients,
          steps: cleanedSteps,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.post) {
        setError(data.message || '레시피 저장에 실패했습니다.');
        return;
      }
      onSaved(data.post as CommunityPost);
      onClose();
    } catch {
      setError('네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop credit-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={editingPost ? '레시피 수정' : '새 원터치 레시피 올리기'}
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form className="modal-card composer-modal-card" onSubmit={handleSubmit}>
        <div className="modal-header credit-modal-header">
          <div>
            <h2>{editingPost ? '내 레시피 수정하기' : '원터치 레시피 올리기'}</h2>
            <p className="credit-modal-sub">
              단계별 설명과 타이머를 적으면 바로 전체화면 요리 모드로 공유됩니다
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label="닫기"
          >
            <X size={18} />
          </button>
        </div>

        <div className="composer-body">
          {/* Basic Info */}
          <div className="composer-section">
            <label className="composer-label">
              요리 제목 *
              <input
                type="text"
                className="composer-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="예: 5분 컷 바삭 노른자 버터간장 계란밥"
                maxLength={100}
                required
              />
            </label>

            <label className="composer-label">
              한 줄 소개
              <input
                type="text"
                className="composer-input"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="예: 약불에 버터 향을 살려 실패 없이 만드는 초간단 한 그릇"
                maxLength={260}
              />
            </label>

            <div className="composer-meta-grid">
              <label className="composer-label">
                카테고리
                <select
                  className="composer-input"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {COMPOSER_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="composer-label">
                난이도
                <select
                  className="composer-input"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as '쉬움' | '보통' | '도전')}
                >
                  <option value="쉬움">쉬움</option>
                  <option value="보통">보통</option>
                  <option value="도전">도전</option>
                </select>
              </label>
              <label className="composer-label">
                기준 인분
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="20"
                  className="composer-input"
                  value={baseServings}
                  onChange={(e) => setBaseServings(e.target.value)}
                />
              </label>
              <label className="composer-label">
                예상 시간(분)
                <input
                  type="number"
                  min="1"
                  max="480"
                  className="composer-input"
                  value={prepMinutes}
                  onChange={(e) => setPrepMinutes(e.target.value)}
                />
              </label>
            </div>

            {/* Optional Cover Photo + YouTube */}
            <div className="composer-media-row">
              <div className="composer-photo-box">
                <label className="btn btn-ghost compact composer-photo-btn">
                  <ImagePlus size={15} />
                  <span>{uploadingImg ? '압축 중...' : coverImage ? '대표 사진 변경' : '완성 사진 첨부 (선택)'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoSelect}
                    style={{ display: 'none' }}
                  />
                </label>
                {coverImage && (
                  <div className="composer-photo-preview">
                    <img src={coverImage} alt="대표 사진 미리보기" />
                    <button
                      type="button"
                      className="composer-photo-remove"
                      onClick={() => setCoverImage('')}
                      aria-label="사진 제거"
                    >
                      <X size={13} />
                    </button>
                  </div>
                )}
              </div>
              <label className="composer-label" style={{ flex: 1 }}>
                참고 유튜브 링크 (선택)
                <input
                  type="text"
                  className="composer-input"
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  placeholder="https://youtu.be/... (없으면 비워두세요)"
                />
              </label>
            </div>
          </div>

          {/* Ingredients Builder */}
          <div className="composer-section">
            <div className="composer-section-head">
              <h3>재료 계량표 *</h3>
              <button
                type="button"
                className="btn btn-ghost compact"
                onClick={() => setIngredients((prev) => [...prev, { ...EMPTY_ING }])}
              >
                <Plus size={14} /> 재료 추가
              </button>
            </div>
            <div className="composer-ing-list">
              {ingredients.map((ing, idx) => (
                <div key={idx} className="composer-ing-row">
                  <input
                    type="text"
                    className="composer-input ing-name"
                    value={ing.name}
                    onChange={(e) =>
                      setIngredients((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                      )
                    }
                    placeholder="재료명 (예: 돼지고기)"
                  />
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="composer-input ing-amt"
                    value={ing.amount}
                    onChange={(e) =>
                      setIngredients((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x))
                      )
                    }
                    placeholder="양(숫자)"
                  />
                  <input
                    type="text"
                    className="composer-input ing-unit"
                    value={ing.unit}
                    onChange={(e) =>
                      setIngredients((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x))
                      )
                    }
                    placeholder="단위(g/큰술)"
                  />
                  <input
                    type="text"
                    className="composer-input ing-note"
                    value={ing.note}
                    onChange={(e) =>
                      setIngredients((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, note: e.target.value } : x))
                      )
                    }
                    placeholder="손질/팁 (선택)"
                  />
                  <button
                    type="button"
                    className="icon-btn-subtle danger"
                    onClick={() =>
                      setIngredients((prev) =>
                        prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev
                      )
                    }
                    aria-label="재료 삭제"
                    disabled={ingredients.length <= 1}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* One-Touch Cooking Steps Builder */}
          <div className="composer-section">
            <div className="composer-section-head">
              <h3>원터치 조리 스텝 *</h3>
              <button
                type="button"
                className="btn btn-ghost compact"
                onClick={() => setSteps((prev) => [...prev, { ...EMPTY_STEP }])}
              >
                <Plus size={14} /> 단계 추가
              </button>
            </div>
            <div className="composer-step-list">
              {steps.map((step, idx) => (
                <div key={idx} className="composer-step-card">
                  <div className="composer-step-top">
                    <span className="composer-step-badge">STEP {idx + 1}</span>
                    <input
                      type="text"
                      className="composer-input"
                      value={step.title}
                      onChange={(e) =>
                        setSteps((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x))
                        )
                      }
                      placeholder="짧은 단계 제목 (예: 고기 겉면 바짝 굽기)"
                    />
                    <div className="composer-step-controls">
                      <button
                        type="button"
                        className="icon-btn-subtle"
                        onClick={() => moveStep(idx, -1)}
                        disabled={idx === 0}
                        aria-label="위로 이동"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn-subtle"
                        onClick={() => moveStep(idx, 1)}
                        disabled={idx === steps.length - 1}
                        aria-label="아래로 이동"
                      >
                        <ArrowDown size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn-subtle danger"
                        onClick={() =>
                          setSteps((prev) =>
                            prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev
                          )
                        }
                        disabled={steps.length <= 1}
                        aria-label="단계 삭제"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    className="composer-input composer-textarea"
                    value={step.instruction}
                    onChange={(e) =>
                      setSteps((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, instruction: e.target.value } : x
                        )
                      )
                    }
                    placeholder="한눈에 읽는 조리 설명 (예: 팬에 물 200ml와 간장 2큰술을 넣고 중불에서 3분간 끓입니다)"
                  />

                  <div className="composer-step-bottom">
                    <div className="composer-timer-inputs">
                      <Timer size={14} />
                      <span>타이머</span>
                      <input
                        type="number"
                        min="0"
                        max="240"
                        className="composer-input mini-num"
                        value={step.timerMinutes}
                        onChange={(e) =>
                          setSteps((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, timerMinutes: e.target.value } : x
                            )
                          )
                        }
                        placeholder="분"
                      />
                      <span>분</span>
                      <input
                        type="number"
                        min="0"
                        max="59"
                        className="composer-input mini-num"
                        value={step.timerSeconds}
                        onChange={(e) =>
                          setSteps((prev) =>
                            prev.map((x, i) =>
                              i === idx ? { ...x, timerSeconds: e.target.value } : x
                            )
                          )
                        }
                        placeholder="초"
                      />
                      <span>초</span>
                    </div>
                    <input
                      type="text"
                      className="composer-input composer-tip-input"
                      value={step.tip}
                      onChange={(e) =>
                        setSteps((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, tip: e.target.value } : x))
                        )
                      }
                      placeholder="실패 방지 한 줄 팁 (선택)"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {error && (
            <div className="toss-error-box" role="alert" style={{ margin: 0 }}>
              {error}
            </div>
          )}
        </div>

        <div className="credit-modal-footer">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onClose}
            disabled={submitting}
          >
            취소
          </button>
          <button
            type="submit"
            className="btn btn-primary credit-pay-btn"
            disabled={submitting}
          >
            {submitting ? (
              <>
                <Loader2 size={16} className="spin" /> 저장 중...
              </>
            ) : editingPost ? (
              '수정 완료'
            ) : (
              '레시피 게시판에 올리기'
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
