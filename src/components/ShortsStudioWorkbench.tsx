import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Loader2,
  Play,
  ShoppingCart,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import type { Recipe } from '../types';

export interface ShortsStudioWorkbenchProps {
  recipe: Recipe;
  shareUrl: string;
  user: User | null;
  coupangModeLabel?: string;
}

type BadgePresetKey = 'profile_coupang' | 'profile_cookcut' | 'coupang_deal';

const BADGE_PRESETS: Array<{
  key: BadgePresetKey;
  label: string;
  title: string;
  sub: string;
}> = [
  {
    key: 'profile_coupang',
    label: '쿠팡 + 쿡컷 올인원 (추천)',
    title: '🛒 재료 쿠팡 담기 · 1~4인분 계량',
    sub: '👆 프로필 링크에서 바로 열기 (cook.heesoo.online)',
  },
  {
    key: 'profile_cookcut',
    label: '쿡컷 원터치 레시피',
    title: '⏱️ 원터치 타이머 · 자동 계량 레시피',
    sub: '👆 프로필 링크 클릭 · 무료 실전 요리모드',
  },
  {
    key: 'coupang_deal',
    label: '쿠팡 장보기 강조',
    title: '🛒 오늘 요리 재료 쿠팡 바로담기',
    sub: '프로필 링크 · 쿠팡파트너스 제휴 포함',
  },
];

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(word).width > maxWidth) {
        let slice = '';
        for (const ch of word) {
          if (ctx.measureText(slice + ch).width > maxWidth) {
            lines.push(slice);
            slice = ch;
            if (lines.length >= maxLines) break;
          } else {
            slice += ch;
          }
        }
        current = slice;
      } else {
        current = word;
      }
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length + 3) {
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, -1)}…`;
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function renderTopCaptionOverlayBlob(text: string, accentYellow = false): Promise<Blob | null> {
  const trimmed = text.trim();
  if (!trimmed) return Promise.resolve(null);
  const c = document.createElement('canvas');
  c.width = 720;
  c.height = 1280;
  const ctx = c.getContext('2d');
  if (!ctx) return Promise.resolve(null);

  ctx.clearRect(0, 0, 720, 1280);
  ctx.font = '800 36px "Noto Sans KR", sans-serif';
  const lines = wrapCanvasLines(ctx, trimmed, 580, 2);
  const lineH = 48;
  const padX = 36;
  const padY = 22;
  const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width), 180);
  const boxW = Math.min(640, maxLineW + padX * 2);
  const boxH = lines.length * lineH + padY * 2 - 8;
  const boxX = (720 - boxW) / 2;
  const boxY = 148;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.32)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 24);
  ctx.fillStyle = 'rgba(20, 14, 10, 0.72)';
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 24);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.stroke();

  ctx.fillStyle = accentYellow ? '#FFD166' : '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((line, idx) => {
    const ty = boxY + padY + lineH * idx + lineH / 2 - 4;
    ctx.fillText(line, 360, ty);
  });

  return new Promise((resolve) => c.toBlob((blob) => resolve(blob), 'image/png'));
}

function renderBottomBadgeOverlayBlob(badgeText: string, subText: string): Promise<Blob | null> {
  const trimmed = badgeText.trim();
  if (!trimmed) return Promise.resolve(null);
  const c = document.createElement('canvas');
  c.width = 720;
  c.height = 1280;
  const ctx = c.getContext('2d');
  if (!ctx) return Promise.resolve(null);

  ctx.clearRect(0, 0, 720, 1280);

  // YouTube Shorts / Instagram Reels safe zone (well above bottom 22% UI)
  const boxW = 620;
  const boxH = subText.trim() ? 106 : 76;
  const boxX = (720 - boxW) / 2;
  const boxY = 884;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.38)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 28);
  ctx.fillStyle = 'rgba(217, 79, 30, 0.92)';
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 28);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 242, 232, 0.45)';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (subText.trim()) {
    ctx.font = '800 27px "Noto Sans KR", sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(trimmed.slice(0, 34), 360, boxY + 37);
    ctx.font = '700 21px "Noto Sans KR", sans-serif';
    ctx.fillStyle = '#FFE8D9';
    ctx.fillText(subText.trim().slice(0, 44), 360, boxY + 75);
  } else {
    ctx.font = '800 27px "Noto Sans KR", sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(trimmed.slice(0, 34), 360, boxY + boxH / 2);
  }

  return new Promise((resolve) => c.toBlob((blob) => resolve(blob), 'image/png'));
}

export function ShortsStudioWorkbench({
  recipe,
  shareUrl,
  user,
  coupangModeLabel,
}: ShortsStudioWorkbenchProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [aiOneShotPrompt, setAiOneShotPrompt] = useState<string | null>(null);
  const [aiPromptCached, setAiPromptCached] = useState<boolean>(false);
  const [flowLoading, setFlowLoading] = useState<boolean>(false);
  const [flowError, setFlowError] = useState<string | null>(null);

  // MP4 Composer state
  const [sourceVideoFile, setSourceVideoFile] = useState<File | null>(null);
  const [sourceVideoUrl, setSourceVideoUrl] = useState<string>('');
  const [sourceDuration, setSourceDuration] = useState<number>(10);
  const [previewTime, setPreviewTime] = useState<number>(0);
  const [cap1Text, setCap1Text] = useState<string>('');
  const [cap2Text, setCap2Text] = useState<string>('');
  const [cap3Text, setCap3Text] = useState<string>('');
  const [badgePreset, setBadgePreset] = useState<BadgePresetKey>('profile_coupang');
  const [badgeTitle, setBadgeTitle] = useState<string>(BADGE_PRESETS[0].title);
  const [badgeSub, setBadgeSub] = useState<string>(BADGE_PRESETS[0].sub);
  const [badgeMode, setBadgeMode] = useState<'last3' | 'last4' | 'always'>('last3');
  const [composing, setComposing] = useState<boolean>(false);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [composedResultUrl, setComposedResultUrl] = useState<string>('');
  const [composedFileName, setComposedFileName] = useState<string>('cookcut_short.mp4');
  const [showComposedPreview, setShowComposedPreview] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [includeCoupangLinks, setIncludeCoupangLinks] = useState<boolean>(true);
  const [showExtras, setShowExtras] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Reset prompts & auto-fill captions cleanly whenever the selected recipe changes
  useEffect(() => {
    setAiOneShotPrompt(null);
    setAiPromptCached(false);
    setFlowError(null);
    setCap1Text(`딱 ${recipe.prepMinutes}분 컷! ${recipe.title}`);
    setCap2Text(
      recipe.steps[0]?.title ||
        `${recipe.ingredients.slice(0, 2).map((i) => i.name).join(' + ')} 핵심 포인트!`
    );
    setCap3Text(
      recipe.steps[recipe.steps.length - 1]?.title || '오늘 한 끼는 이걸로 종결!'
    );
    setComposedResultUrl('');
    setShowComposedPreview(false);
  }, [recipe]);

  useEffect(() => {
    return () => {
      if (sourceVideoUrl) URL.revokeObjectURL(sourceVideoUrl);
    };
  }, [sourceVideoUrl]);

  useEffect(() => {
    return () => {
      if (composedResultUrl) URL.revokeObjectURL(composedResultUrl);
    };
  }, [composedResultUrl]);

  const cleanShareUrl = shareUrl || `https://cook.heesoo.online/r/${recipe.videoId}`;
  const hubUrl = 'https://cook.heesoo.online/shorts';

  const defaultOneShotPrompt = useMemo(() => {
    const ingNames = recipe.ingredients
      .slice(0, 5)
      .map((i) => i.name)
      .join(', ');
    return `Cinematic 15-second vertical cooking video of Korean dish "${recipe.title}" (${ingNames || 'fresh home ingredients'}). Fast 3-beat visual sequence: (1) sizzling hot pan with fresh ingredients hitting glistening oil, (2) dynamic high-heat stirring and glossy sauce caramelizing with rising steam, (3) mouthwatering plated dish lifted with chopsticks in warm golden kitchen light. Rich natural ASMR cooking audio: crisp sizzle, bubbling sauce, gentle cookware clink, no background music. 9:16 vertical, photorealistic macro food cinematography, shallow depth of field, no on-screen text, no watermarks.`;
  }, [recipe]);

  const activePrompt = aiOneShotPrompt || defaultOneShotPrompt;

  const topCoupangItems = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ name: string; url: string }> = [];
    for (const ing of recipe.ingredients) {
      const name = String(ing.name || '').trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      list.push({
        name,
        url: `https://cook.heesoo.online/api/go/coupang?q=${encodeURIComponent(name)}&recipe=${encodeURIComponent(recipe.title)}`,
      });
      if (list.length >= 3) break;
    }
    return list;
  }, [recipe.ingredients, recipe.title]);

  const uploadDescriptionText = useMemo(() => {
    const dishTag = recipe.title.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 18);
    const catTag = (recipe.category || '요리').replace(/\s+/g, '');
    const coupangLines =
      includeCoupangLinks && topCoupangItems.length > 0
        ? `\n🛒 영상 속 핵심 재료 바로 담기\n${topCoupangItems.map((it) => `• ${it.name}: ${it.url}`).join('\n')}\n`
        : '';

    return `딱 ${recipe.prepMinutes}분 컷! ${recipe.title} (${recipe.baseServings}인분 기준) 🍳

👉 원터치 레시피 · 1~4인분 자동 계량 · 쿠팡 장보기 체크리스트
${cleanShareUrl}
📌 쇼츠 전 레시피 모아보기 (프로필 링크): ${hubUrl}
${coupangLines}
※ 이 영상의 링크는 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.

#${dishTag} #${catTag} #자취요리 #초간단레시피 #10분요리 #집밥 #쿡컷`;
  }, [recipe, cleanShareUrl, includeCoupangLinks, topCoupangItems]);

  const copyToClipboard = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
    } catch {
      // ignore
    }
  };

  // Single-click "Gemini Translate + Auto Copy"
  const handleAiTranslateAndCopy = async () => {
    if (flowLoading) return;
    if (aiOneShotPrompt) {
      await copyToClipboard('flow_prompt', aiOneShotPrompt);
      return;
    }
    if (!user) {
      setFlowError('관리자 로그인 후 이용할 수 있습니다.');
      return;
    }
    setFlowLoading(true);
    setFlowError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/shorts/flow-prompts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: recipe.title,
          summary: recipe.summary,
          category: recipe.category,
          prepMinutes: recipe.prepMinutes,
          baseServings: recipe.baseServings,
          ingredients: recipe.ingredients.slice(0, 10).map((i) => i.name),
          steps: recipe.steps.slice(0, 6).map((s) => `${s.title}: ${s.instruction}`),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFlowError(data.message || 'AI 영어 번역에 실패했습니다. 아래 기본 프롬프트를 바로 복사해 쓰실 수 있습니다.');
        return;
      }
      const nextPrompt = data.oneShot15s || defaultOneShotPrompt;
      setAiOneShotPrompt(nextPrompt);
      setAiPromptCached(Boolean(data.cached));
      await copyToClipboard('flow_prompt', nextPrompt);
    } catch {
      setFlowError('네트워크 오류가 발생했습니다. 기본 프롬프트를 바로 복사해 쓰실 수 있습니다.');
    } finally {
      setFlowLoading(false);
    }
  };

  const handleApplyBadgePreset = (key: BadgePresetKey) => {
    const found = BADGE_PRESETS.find((p) => p.key === key);
    if (!found) return;
    setBadgePreset(key);
    setBadgeTitle(found.title);
    setBadgeSub(found.sub);
    setShowComposedPreview(false);
  };

  const handleSelectSourceVideo = (file: File | null | undefined) => {
    if (!file) return;
    setComposeError(null);
    if (!file.type.startsWith('video/') && !/\.(mp4|mov|webm|m4v)$/i.test(file.name)) {
      setComposeError('MP4, MOV 또는 WebM 영상 파일을 선택해 주세요.');
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      setComposeError('영상 파일은 최대 30MB까지 업로드할 수 있습니다.');
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    setSourceVideoFile(file);
    setSourceVideoUrl(nextUrl);
    setPreviewTime(0);
    setComposedResultUrl('');
    setShowComposedPreview(false);
  };

  const triggerDownloadUrl = (url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleComposeFinalMp4 = async () => {
    if (composing) return;
    if (!user) {
      setComposeError('관리자 로그인 후 이용할 수 있습니다.');
      return;
    }
    if (!sourceVideoFile) {
      setComposeError('먼저 Google Flow에서 받은 원본 MP4 영상을 올려주세요.');
      return;
    }

    setComposing(true);
    setComposeError(null);
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      const [cap1Blob, cap2Blob, cap3Blob, badgeBlob] = await Promise.all([
        renderTopCaptionOverlayBlob(cap1Text, false),
        renderTopCaptionOverlayBlob(cap2Text, false),
        renderTopCaptionOverlayBlob(cap3Text, true),
        renderBottomBadgeOverlayBlob(badgeTitle, badgeSub),
      ]);

      const badgeSeconds =
        badgeMode === 'always'
          ? Math.max(10, Math.ceil(sourceDuration))
          : badgeMode === 'last4'
            ? 4
            : 3;

      const safeStem = `cookcut_${
        recipe.title
          .replace(/[^a-zA-Z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 24) || 'short'
      }`;

      const formData = new FormData();
      formData.append('video', sourceVideoFile, sourceVideoFile.name || 'source.mp4');
      if (cap1Blob) formData.append('cap1', cap1Blob, 'cap1.png');
      if (cap2Blob) formData.append('cap2', cap2Blob, 'cap2.png');
      if (cap3Blob) formData.append('cap3', cap3Blob, 'cap3.png');
      if (badgeBlob) formData.append('badge', badgeBlob, 'badge.png');
      formData.append('duration', String(Number(sourceDuration.toFixed(2))));
      formData.append('badgeSeconds', String(badgeSeconds));
      formData.append('filename', safeStem);

      const token = await user.getIdToken();
      const res = await fetch('/api/admin/shorts/compose', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setComposeError(errData.message || 'MP4 합성에 실패했습니다. 잠시 후 다시 시도해 주세요.');
        return;
      }

      const mp4Blob = await res.blob();
      const downloadName = `${safeStem}.mp4`;
      const resultUrl = URL.createObjectURL(mp4Blob);
      setComposedFileName(downloadName);
      setComposedResultUrl(resultUrl);
      setShowComposedPreview(true);
      triggerDownloadUrl(resultUrl, downloadName);
    } catch {
      setComposeError('네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setComposing(false);
    }
  };

  const t1 = sourceDuration / 3;
  const t2 = (sourceDuration * 2) / 3;
  const liveTopCaption =
    previewTime < t1 ? cap1Text.trim() : previewTime < t2 ? cap2Text.trim() : cap3Text.trim();
  const liveTopCaptionAccent = previewTime >= t2;
  const badgeStartPreview =
    badgeMode === 'always'
      ? 0
      : Math.max(0, sourceDuration - (badgeMode === 'last4' ? 4 : 3));
  const showLiveBadge = Boolean(badgeTitle.trim()) && previewTime >= badgeStartPreview;

  return (
    <div className="shorts-workbench">
      {/* STEP 1: Single Flow Prompt */}
      <section className="shorts-step-card">
        <div className="shorts-step-head">
          <div className="shorts-step-title">
            <span className="shorts-step-num">1</span>
            <div>
              <strong>Google Flow 영상 뽑기 (프롬프트 1개만 복사)</strong>
              <p>버튼 눌러 복사 → Flow에 붙여넣기 → 9:16 MP4 다운로드</p>
            </div>
          </div>
          <div className="shorts-step-actions">
            <button
              type="button"
              className="btn btn-primary compact"
              onClick={() => void handleAiTranslateAndCopy()}
              disabled={flowLoading}
            >
              {flowLoading ? (
                <Loader2 size={14} className="spin" />
              ) : copiedKey === 'flow_prompt' ? (
                <Check size={14} />
              ) : (
                <Wand2 size={14} />
              )}
              {flowLoading
                ? '번역 중...'
                : copiedKey === 'flow_prompt'
                  ? '프롬프트 복사됨!'
                  : aiOneShotPrompt
                    ? '영어 프롬프트 복사'
                    : 'AI 번역 + 바로 복사'}
            </button>
            <a
              href="https://labs.google/fx/tools/flow"
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-dark compact"
            >
              Flow 열기 <ExternalLink size={13} />
            </a>
          </div>
        </div>

        <div className="shorts-prompt-box-wrap">
          <pre className="shorts-flow-prompt-text">{activePrompt}</pre>
          <div className="shorts-prompt-meta-row">
            <span className={`shorts-flow-badge ${aiOneShotPrompt ? '' : 'default'}`}>
              {aiOneShotPrompt
                ? aiPromptCached
                  ? 'Gemini AI 정밀 영문 (캐시)'
                  : 'Gemini AI 정밀 영문 완료'
                : '기본 영문 (위 버튼 누르면 요리 맞춤 번역)'}
            </span>
            <button
              type="button"
              className="btn btn-ghost compact"
              onClick={() => void copyToClipboard('flow_raw', activePrompt)}
            >
              {copiedKey === 'flow_raw' ? <Check size={13} /> : <Copy size={13} />}
              {copiedKey === 'flow_raw' ? '복사됨' : '그대로 복사'}
            </button>
          </div>
        </div>
        {flowError && <div className="inline-error">{flowError}</div>}
      </section>

      {/* STEP 2: Drop Flow MP4 -> Auto-Overlay Captions + Coupang/CookCut Badge */}
      <section className="shorts-step-card">
        <div className="shorts-step-head">
          <div className="shorts-step-title">
            <span className="shorts-step-num">2</span>
            <div>
              <strong>Flow MP4 올리기 → 자막 · 쿠팡/쿡컷 배지 자동 합성</strong>
              <p>원본 영상·ASMR 소리 그대로 두고 안전영역 자막과 프로필 링크 유도 배지만 입힙니다.</p>
            </div>
          </div>
          {coupangModeLabel && (
            <span className="shorts-flow-badge">
              <ShoppingCart size={12} /> {coupangModeLabel}
            </span>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
          style={{ display: 'none' }}
          onChange={(e) => {
            handleSelectSourceVideo(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {!sourceVideoUrl ? (
          <div
            className={`shorts-compose-dropzone ${isDragging ? 'is-dragging' : ''}`}
            role="button"
            tabIndex={0}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleSelectSourceVideo(e.dataTransfer.files?.[0]);
            }}
          >
            <span className="shorts-compose-drop-icon">
              <Upload size={22} />
            </span>
            <strong>여기에 Flow 원본 MP4 끌어다 놓기 (또는 클릭)</strong>
            <p>최대 30MB · 9:16(720×1280) 자동 최적화 · ASMR 소리 100% 유지</p>
          </div>
        ) : (
          <div className="shorts-compose-layout">
            <div className="shorts-compose-preview-col">
              <div className="shorts-live-stage">
                {showComposedPreview && composedResultUrl ? (
                  <video
                    key={composedResultUrl}
                    src={composedResultUrl}
                    className="shorts-live-video"
                    controls
                    playsInline
                    loop
                  />
                ) : (
                  <>
                    <video
                      key={sourceVideoUrl}
                      src={sourceVideoUrl}
                      className="shorts-live-video"
                      controls
                      playsInline
                      loop
                      onLoadedMetadata={(e) => {
                        const d = e.currentTarget.duration;
                        if (Number.isFinite(d) && d > 0.5) {
                          setSourceDuration(d);
                        }
                      }}
                      onTimeUpdate={(e) => {
                        setPreviewTime(e.currentTarget.currentTime);
                      }}
                    />
                    {liveTopCaption && (
                      <div
                        className={`shorts-live-cap ${liveTopCaptionAccent ? 'is-accent' : ''}`}
                      >
                        {liveTopCaption}
                      </div>
                    )}
                    {showLiveBadge && (
                      <div className="shorts-live-badge">
                        <strong>{badgeTitle}</strong>
                        {badgeSub.trim() && <span>{badgeSub}</span>}
                      </div>
                    )}
                  </>
                )}
              </div>
              <div className="shorts-live-meta">
                {showComposedPreview && composedResultUrl
                  ? '합성 완성본 MP4'
                  : `실시간 미리보기 · ${sourceDuration.toFixed(1)}초`}
              </div>
              {composedResultUrl && (
                <button
                  type="button"
                  className="btn btn-ghost compact"
                  onClick={() => setShowComposedPreview((prev) => !prev)}
                >
                  <Play size={13} />
                  {showComposedPreview ? '편집 미리보기' : '합성본 재생'}
                </button>
              )}
            </div>

            <div className="shorts-compose-fields">
              <div className="shorts-compose-filebar">
                <span className="shorts-compose-filename" title={sourceVideoFile?.name}>
                  {sourceVideoFile?.name} (
                  {((sourceVideoFile?.size || 0) / (1024 * 1024)).toFixed(1)}MB)
                </span>
                <button
                  type="button"
                  className="btn btn-ghost compact"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={composing}
                >
                  영상 교체
                </button>
              </div>

              <div className="shorts-compose-field">
                <label>하단 배지 프리셋 (1클릭 선택)</label>
                <div className="shorts-format-switch">
                  {BADGE_PRESETS.map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      className={`shorts-pill-btn ${badgePreset === preset.key ? 'is-active' : ''}`}
                      onClick={() => handleApplyBadgePreset(preset.key)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="shorts-compose-two-col">
                <div className="shorts-compose-field">
                  <label htmlFor="wb-cap-1">초반 자막 (0~{t1.toFixed(1)}초)</label>
                  <input
                    id="wb-cap-1"
                    type="text"
                    maxLength={48}
                    value={cap1Text}
                    onChange={(e) => {
                      setCap1Text(e.target.value);
                      setShowComposedPreview(false);
                    }}
                  />
                </div>
                <div className="shorts-compose-field">
                  <label htmlFor="wb-cap-2">중반 자막 ({t1.toFixed(1)}~{t2.toFixed(1)}초)</label>
                  <input
                    id="wb-cap-2"
                    type="text"
                    maxLength={48}
                    value={cap2Text}
                    onChange={(e) => {
                      setCap2Text(e.target.value);
                      setShowComposedPreview(false);
                    }}
                  />
                </div>
              </div>

              <div className="shorts-compose-field">
                <label htmlFor="wb-cap-3">
                  후반 강조 자막 ({t2.toFixed(1)}~{sourceDuration.toFixed(1)}초 · 골드)
                </label>
                <input
                  id="wb-cap-3"
                  type="text"
                  maxLength={48}
                  value={cap3Text}
                  onChange={(e) => {
                    setCap3Text(e.target.value);
                    setShowComposedPreview(false);
                  }}
                />
              </div>

              <div className="shorts-compose-two-col">
                <div className="shorts-compose-field">
                  <label htmlFor="wb-badge-title">배지 메인 문구 (비우면 숨김)</label>
                  <input
                    id="wb-badge-title"
                    type="text"
                    maxLength={36}
                    value={badgeTitle}
                    onChange={(e) => {
                      setBadgeTitle(e.target.value);
                      setShowComposedPreview(false);
                    }}
                  />
                </div>
                <div className="shorts-compose-field">
                  <label htmlFor="wb-badge-sub">배지 보조 문구</label>
                  <input
                    id="wb-badge-sub"
                    type="text"
                    maxLength={44}
                    value={badgeSub}
                    onChange={(e) => {
                      setBadgeSub(e.target.value);
                      setShowComposedPreview(false);
                    }}
                  />
                </div>
              </div>

              <div className="shorts-compose-footer-row">
                <div className="shorts-format-switch">
                  <button
                    type="button"
                    className={`shorts-pill-btn ${badgeMode === 'last3' ? 'is-active' : ''}`}
                    onClick={() => {
                      setBadgeMode('last3');
                      setShowComposedPreview(false);
                    }}
                  >
                    마지막 3초
                  </button>
                  <button
                    type="button"
                    className={`shorts-pill-btn ${badgeMode === 'last4' ? 'is-active' : ''}`}
                    onClick={() => {
                      setBadgeMode('last4');
                      setShowComposedPreview(false);
                    }}
                  >
                    마지막 4초
                  </button>
                  <button
                    type="button"
                    className={`shorts-pill-btn ${badgeMode === 'always' ? 'is-active' : ''}`}
                    onClick={() => {
                      setBadgeMode('always');
                      setShowComposedPreview(false);
                    }}
                  >
                    전체 표시
                  </button>
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleComposeFinalMp4()}
                  disabled={composing}
                >
                  {composing ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
                  {composing ? 'MP4 합성 중...' : '완성 MP4 자동 합성 & 다운로드'}
                </button>
              </div>
            </div>
          </div>
        )}

        {composeError && <div className="inline-error">{composeError}</div>}

        {composedResultUrl && (
          <div className="shorts-compose-done">
            <strong>
              <Check size={15} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              완성 MP4 저장 완료! 바로 쇼츠·릴스에 올리고 아래 3단계 링크만 붙여넣으세요.
            </strong>
            <button
              type="button"
              className="btn btn-primary compact"
              onClick={() => triggerDownloadUrl(composedResultUrl, composedFileName)}
            >
              <Download size={14} /> 다시 다운로드
            </button>
          </div>
        )}
      </section>

      {/* STEP 3: Clickable Links + Upload Description + Coupang Disclosure */}
      <section className="shorts-step-card">
        <div className="shorts-step-head">
          <div className="shorts-step-title">
            <span className="shorts-step-num">3</span>
            <div>
              <strong>실제 클릭되는 링크 &amp; 업로드 설명 복사</strong>
              <p>
                영상 안 글자는 터치가 안 됩니다! <strong>채널 프로필 링크</strong>나{' '}
                <strong>스토리 링크 스티커</strong>에 아래 링크를 걸어야 바로 이동합니다.
              </p>
            </div>
          </div>
        </div>

        <div className="shorts-clickable-link-grid">
          <div className="shorts-link-tile">
            <div className="shorts-link-tile-head">
              <strong>유튜브·인스타 프로필용 허브 링크 (1회만 등록)</strong>
              <button
                type="button"
                className="btn btn-secondary compact"
                onClick={() => void copyToClipboard('hub_url', hubUrl)}
              >
                {copiedKey === 'hub_url' ? <Check size={13} /> : <Copy size={13} />}
                {copiedKey === 'hub_url' ? '복사됨' : '복사'}
              </button>
            </div>
            <a href={hubUrl} target="_blank" rel="noopener noreferrer" className="shorts-link-code">
              <Link2 size={13} /> {hubUrl}
            </a>
            <small>쇼츠에 올라간 모든 레시피가 자동 노출 → 원터치 요리 + 쿠팡 담기로 바로 연결</small>
          </div>

          <div className="shorts-link-tile">
            <div className="shorts-link-tile-head">
              <strong>이 레시피 직링크 (스토리 스티커 · 설명란용)</strong>
              <button
                type="button"
                className="btn btn-secondary compact"
                onClick={() => void copyToClipboard('recipe_url', cleanShareUrl)}
              >
                {copiedKey === 'recipe_url' ? <Check size={13} /> : <Copy size={13} />}
                {copiedKey === 'recipe_url' ? '복사됨' : '복사'}
              </button>
            </div>
            <a
              href={cleanShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="shorts-link-code"
            >
              <Link2 size={13} /> {cleanShareUrl}
            </a>
            <small>누르면 바로 &ldquo;{recipe.title}&rdquo; 1~4인분 계량 + 쿠팡 담기 화면이 열립니다</small>
          </div>
        </div>

        <div className="shorts-copy-block">
          <div className="shorts-copy-block-head">
            <label className="shorts-inline-check">
              <input
                type="checkbox"
                checked={includeCoupangLinks}
                onChange={(e) => setIncludeCoupangLinks(e.target.checked)}
              />
              <span>
                핵심 재료 쿠팡파트너스 직링크 ({topCoupangItems.length}개) + 공정위 문구 자동 포함
              </span>
            </label>
            <button
              type="button"
              className="btn btn-primary compact"
              onClick={() => void copyToClipboard('upload_desc', uploadDescriptionText)}
            >
              {copiedKey === 'upload_desc' ? <Check size={14} /> : <Copy size={14} />}
              {copiedKey === 'upload_desc' ? '복사 완료!' : '설명·캡션 전체 복사'}
            </button>
          </div>
          <pre className="shorts-script-box compact">{uploadDescriptionText}</pre>
        </div>

        {/* Optional collapsible extras so main UI stays dead simple */}
        <button
          type="button"
          className="shorts-extras-toggle"
          onClick={() => setShowExtras((prev) => !prev)}
        >
          {showExtras ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          <span>재료별 쿠팡 파트너스 단축 링크 개별 복사 ({topCoupangItems.length}개)</span>
        </button>

        {showExtras && (
          <div className="shorts-extras-box">
            {topCoupangItems.length === 0 ? (
              <p className="admin-muted" style={{ margin: 0 }}>
                등록된 재료가 없습니다.
              </p>
            ) : (
              <div className="shorts-coupang-chip-list">
                {topCoupangItems.map((item) => {
                  const key = `cp_${item.name}`;
                  return (
                    <div key={key} className="shorts-coupang-chip-row">
                      <div>
                        <strong>{item.name}</strong>
                        <span className="admin-muted">{item.url}</span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost compact"
                        onClick={() => void copyToClipboard(key, item.url)}
                      >
                        {copiedKey === key ? <Check size={13} /> : <Copy size={13} />}
                        {copiedKey === key ? '복사됨' : '링크 복사'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
