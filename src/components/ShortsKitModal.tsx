import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Play,
  Scissors,
  Sparkles,
  Upload,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import type { Recipe } from '../types';

interface ShortsKitModalProps {
  recipe: Recipe;
  shareUrl: string;
  user: User | null;
  onClose: () => void;
}

type KitTab = 'flow' | 'compose' | 'caption' | 'script' | 'card';
type ScriptFormat = 'recipe_short' | 'tool_viral';
type CardTemplate = 'cover' | 'summary';

interface FlowPromptBundle {
  dishEn: string;
  oneShot15s: string;
  scenes: Array<{
    label: string;
    duration: string;
    prompt: string;
  }>;
  vidsOutline: string;
  aiGenerated?: boolean;
  cached?: boolean;
}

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

  // Place cleanly in YouTube Shorts / Reels safe zone (above bottom 22% UI!)
  const boxW = 604;
  const boxH = subText.trim() ? 104 : 74;
  const boxX = (720 - boxW) / 2;
  const boxY = 890;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.38)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;
  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 28);
  ctx.fillStyle = 'rgba(217, 79, 30, 0.90)';
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 28);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 242, 232, 0.45)';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (subText.trim()) {
    ctx.font = '800 28px "Noto Sans KR", sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(trimmed.slice(0, 34), 360, boxY + 36);
    ctx.font = '700 22px "Noto Sans KR", sans-serif';
    ctx.fillStyle = '#FFE8D9';
    ctx.fillText(subText.trim().slice(0, 42), 360, boxY + 74);
  } else {
    ctx.font = '800 28px "Noto Sans KR", sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(trimmed.slice(0, 34), 360, boxY + boxH / 2);
  }

  return new Promise((resolve) => c.toBlob((blob) => resolve(blob), 'image/png'));
}

export function ShortsKitModal({ recipe, shareUrl, user, onClose }: ShortsKitModalProps) {
  const [tab, setTab] = useState<KitTab>('flow');
  const [scriptFormat, setScriptFormat] = useState<ScriptFormat>('recipe_short');
  const [cardTemplate, setCardTemplate] = useState<CardTemplate>('cover');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [aiFlowBundle, setAiFlowBundle] = useState<FlowPromptBundle | null>(null);
  const [flowLoading, setFlowLoading] = useState<boolean>(false);
  const [flowError, setFlowError] = useState<string | null>(null);

  // 1-Click MP4 Auto-Finisher state
  const [sourceVideoFile, setSourceVideoFile] = useState<File | null>(null);
  const [sourceVideoUrl, setSourceVideoUrl] = useState<string>('');
  const [sourceDuration, setSourceDuration] = useState<number>(10);
  const [previewTime, setPreviewTime] = useState<number>(0);
  const [cap1Text, setCap1Text] = useState<string>(() => `딱 ${recipe.prepMinutes}분 컷! ${recipe.title}`);
  const [cap2Text, setCap2Text] = useState<string>(
    () => recipe.steps[0]?.title || `${recipe.ingredients.slice(0, 2).map((i) => i.name).join(' + ')} 핵심 포인트!`
  );
  const [cap3Text, setCap3Text] = useState<string>(
    () => recipe.steps[recipe.steps.length - 1]?.title || '오늘 저녁은 이걸로 끝!'
  );
  const [badgeTitle, setBadgeTitle] = useState<string>('1~4인분 자동 계량 · 원터치 타이머');
  const [badgeSub, setBadgeSub] = useState<string>('고정댓글 · 프로필 링크 cook.heesoo.online/shorts');
  const [badgeMode, setBadgeMode] = useState<'last3' | 'last4' | 'always'>('last3');
  const [composing, setComposing] = useState<boolean>(false);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [composedResultUrl, setComposedResultUrl] = useState<string>('');
  const [composedFileName, setComposedFileName] = useState<string>('cookcut_short.mp4');
  const [showComposedPreview, setShowComposedPreview] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const handleSelectSourceVideo = (file: File | null | undefined) => {
    if (!file) return;
    setComposeError(null);
    if (!file.type.startsWith('video/') && !/\.(mp4|mov|webm|m4v)$/i.test(file.name)) {
      setComposeError('MP4, MOV 또는 WebM 영상 파일을 선택해 주세요.');
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      setComposeError('영상 파일은 최대 30MB까지 업로드할 수 있습니다. (Flow 10~15초 클립은 보통 4~12MB)');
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
      // Ensure Noto Sans KR is ready before drawing crisp Korean overlays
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

      const safeStem =
        `cookcut_${recipe.title.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'short'}`;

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

  const cleanShareUrl = shareUrl || `https://cook.heesoo.online/r/${recipe.videoId}`;
  const hubUrl = 'https://cook.heesoo.online/shorts';

  const topIngredients = useMemo(
    () =>
      recipe.ingredients.slice(0, 6).map((ing) => {
        const qty = ing.amount !== null ? `${ing.amount}${ing.unit}` : ing.unit || '적당량';
        return `${ing.name} ${qty}`.trim();
      }),
    [recipe.ingredients]
  );

  const defaultFlowBundle = useMemo<FlowPromptBundle>(() => {
    const ingNames = recipe.ingredients
      .slice(0, 5)
      .map((i) => i.name)
      .join(', ');
    const stepSummary = recipe.steps
      .slice(0, 3)
      .map((s) => s.title)
      .join(' -> ');

    return {
      dishEn: recipe.title,
      oneShot15s: `Cinematic 15-second vertical cooking video of Korean dish "${recipe.title}" (${ingNames}). Fast 3-beat visual sequence: (1) sizzling hot pan with fresh ingredients dropping into glistening oil, (2) dynamic high-heat stirring and glossy sauce caramelizing with rising steam, (3) mouthwatering plated dish lifted with chopsticks in warm golden kitchen light. Rich natural ASMR cooking audio: crisp sizzle, bubbling sauce, gentle clink of cookware, no background music. 9:16 vertical, photorealistic macro food cinematography, shallow depth of field, no on-screen text, no watermarks.`,
      scenes: [
        {
          label: 'Scene 1 · 훅 인트로 (6초)',
          duration: '6s',
          prompt: `Extreme macro vertical close-up of fresh ingredients (${ingNames}) hitting a hot sizzling pan for "${recipe.title}". Oil splatters delicately, aromatic steam rises into warm golden kitchen lighting. Rich natural ASMR sizzling sound, no music. 9:16 vertical, photorealistic food commercial cinematography, no text overlay.`,
        },
        {
          label: 'Scene 2 · 핵심 조리 액션 (8초)',
          duration: '8s',
          prompt: `Dynamic low-angle close-up cooking "${recipe.title}" (${stepSummary}). Glossy sauce coating the ingredients in a pan, lively stir-frying motion, rising steam catching warm rim light, shallow depth of field. Natural ASMR bubbling and sizzling cooking sounds, no music. 9:16 vertical, photorealistic macro cinematography, no text overlay.`,
        },
        {
          label: 'Scene 3 · 완성 클로즈업 & 한입 (6초)',
          duration: '6s',
          prompt: `Slow cinematic push-in on freshly plated glossy "${recipe.title}" on a minimalist ceramic dish. A pair of chopsticks lifts a generous steaming bite toward camera, glistening texture, warm cozy Korean home kitchen ambiance. Subtle crisp and juicy ASMR sound, no music. 9:16 vertical, photorealistic food cinematography, no text overlay.`,
        },
      ],
      vidsOutline: `[Google Vids 22초 조립 타임라인]
• 0~6초 (Scene 1 클립): 자막 "딱 ${recipe.prepMinutes}분 컷! ${recipe.title}"
• 6~14초 (Scene 2 클립): 자막 "핵심 재료: ${ingNames}"
• 14~20초 (Scene 3 클립): 자막 "잡담 없이 원터치 타이머로 따라 하기"
• 20~22초 (쿡컷 9:16 PNG 카드 삽입): 자막 "인분 자동 계량 👉 프로필 링크 cook.heesoo.online/shorts"`,
      aiGenerated: false,
    };
  }, [recipe]);

  const activeFlow = aiFlowBundle || defaultFlowBundle;

  const handleGenerateAiFlowPrompts = async () => {
    if (flowLoading) return;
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
        setFlowError(data.message || 'AI 프롬프트 생성에 실패했습니다.');
        return;
      }
      setAiFlowBundle({
        dishEn: data.dishEn || recipe.title,
        oneShot15s: data.oneShot15s || defaultFlowBundle.oneShot15s,
        scenes: Array.isArray(data.scenes) && data.scenes.length > 0 ? data.scenes : defaultFlowBundle.scenes,
        vidsOutline: data.vidsOutline || defaultFlowBundle.vidsOutline,
        aiGenerated: true,
        cached: Boolean(data.cached),
      });
    } catch {
      setFlowError('네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setFlowLoading(false);
    }
  };

  // Format 1: "꿀팁 툴 소개" 바이럴형 대본
  const toolViralScript = useMemo(() => {
    return `[포맷 1 · 꿀팁 툴 소개 바이럴형 (20~25초)]

🎬 0~3초 (훅 · 시선 고정)
"유튜브 요리 영상 보면서 손에 양념 묻은 채로 10초 뒤로 감기하는 사람?"
👉 화면: 폰으로 유튜브 영상 앞뒤로 넘기며 헤매는 컷 (또는 쿡컷 화면 바로 시작)

🎬 3~8초 (문제 해결 · 셰프 희수 로딩)
"이제 영상 링크만 여기 넣으면 잡담 다 잘라주고 실전 요리 모드로 바꿔줍니다!"
👉 화면: cook.heesoo.online에서 "${recipe.title}" 검색 → 귀여운 셰프 희수 도트 로딩 1초 스쳐 지나가기

🎬 8~16초 (킬러 기능 · 인분 자동 계량)
"1인분에서 3인분 누르면? 재료표뿐만 아니라 조리 설명 속 계량까지 주황색으로 자동 환산!"
👉 화면: 1인분 ↔ 3인분 탭할 때마다 숫자가 실시간 바뀌는 장면 클로즈업

🎬 16~22초 (원터치 스텝 + 타이머 + 쿠팡 담기)
"한 단계씩 크게 보면서 원터치 타이머 바로 켜고, 없는 재료는 옆에서 바로 장바구니!"
👉 화면: 전체화면 스텝 넘기기 → 타이머 시작 → [담기] 버튼 살짝 보여주기

🎬 22~25초 (CTA 마무리)
"광고 없는 무료 실전 요리 모드 👉 프로필 링크 cook.heesoo.online/shorts 에서 바로 써보세요!"`;
  }, [recipe.title]);

  // Format 2: "오늘의 N분 자취요리" 양산형 대본
  const recipeShortScript = useMemo(() => {
    const stepLines = recipe.steps
      .slice(0, 5)
      .map((s) => `  • ${s.order}단계 (${s.title}): ${s.instruction}`)
      .join('\n');

    return `[포맷 2 · 오늘의 ${recipe.prepMinutes}분 자취요리 양산형 (20~25초)]

🎬 0~3초 (훅 · 완성샷 + 시간 강조)
"딱 ${recipe.prepMinutes}분 만에 끝내는 ${recipe.title}! 배달 시키지 말고 이거 해드세요."
👉 화면: 완성된 ${recipe.title} 클로즈업 (김 모락모락 / 한 숟갈 컷)

🎬 3~8초 (재료 한눈에 공개)
"재료는 ${recipe.ingredients.slice(0, 4).map((i) => i.name).join(', ')} 딱 이 정도면 끝! (${recipe.baseServings}인분 기준)"
👉 화면: 재료 손질 컷 + 9:16 쿡컷 재료 카드 오버레이

🎬 8~20초 (핵심 조리 스텝 빠르게)
${stepLines}
👉 화면: 2배속 빠른 조리 컷 + 타이머 자막

🎬 20~25초 (고정댓글/프로필 유도 CTA)
"1~4인분 자동 계량표랑 원터치 타이머, 없는 재료 장보기 체크리스트까지 고정댓글·프로필 링크에 정리해 뒀어요! 👉 cook.heesoo.online/shorts"`;
  }, [recipe]);

  const pinnedCommentText = useMemo(() => {
    return `🍳 [${recipe.title}] 실전 원터치 레시피 바로 열기
👉 ${cleanShareUrl}

✅ 1~4인분 버튼만 누르면 재료·설명 계량 자동 환산!
⏱️ 각 단계별 원터치 요리 타이머 내장
🛒 없는 재료 체크리스트 & 쿠팡 바로 담기 지원

📌 쇼츠에 올라온 모든 레시피 모아보기
👉 ${hubUrl}`;
  }, [recipe.title, cleanShareUrl]);

  const reelsCaptionText = useMemo(() => {
    const dishTag = recipe.title.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 18);
    const catTag = (recipe.category || '요리').replace(/\s+/g, '');
    return `딱 ${recipe.prepMinutes}분 컷! ${recipe.title} (${recipe.baseServings}인분 기준) 🍳

${recipe.summary}

[핵심 재료]
${topIngredients.map((t) => `• ${t}`).join('\n')}

👉 인분 자동 계량 + 원터치 타이머 + 장보기 체크리스트는
프로필 링크(cook.heesoo.online/shorts)에서 바로 열 수 있어요!

#${dishTag} #${catTag} #자취요리 #초간단레시피 #10분요리 #집밥레시피 #레시피공유 #쿡컷 #CookCut`;
  }, [recipe, topIngredients]);

  const copyToClipboard = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // ignore
    }
  };

  // Render crisp 1080x1920 9:16 Vertical Shorts/Reels PNG on Canvas
  const renderCardCanvas = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 1080;
    const H = 1920;
    canvas.width = W;
    canvas.height = H;

    // Warm cream background
    ctx.fillStyle = '#FAF6F0';
    ctx.fillRect(0, 0, W, H);

    // Subtle warm terracotta & honey blobs
    ctx.fillStyle = 'rgba(217, 79, 30, 0.10)';
    ctx.beginPath();
    ctx.arc(960, 210, 320, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(235, 160, 90, 0.11)';
    ctx.beginPath();
    ctx.arc(120, 1680, 360, 0, Math.PI * 2);
    ctx.fill();

    // Main outer card
    drawRoundedRect(ctx, 56, 72, W - 112, H - 144, 48);
    ctx.fillStyle = '#FFFDF9';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#EADFD2';
    ctx.stroke();

    const fontBold = '800 40px "Noto Sans KR", sans-serif';
    const fontReg = '500 32px "Noto Sans KR", sans-serif';

    // Top Brand Header
    drawRoundedRect(ctx, 108, 128, 76, 76, 22);
    ctx.fillStyle = '#D94F1E';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(132, 148, 6, 36);
    ctx.fillRect(124, 148, 5, 18);
    ctx.fillRect(140, 148, 5, 18);
    ctx.fillRect(156, 148, 8, 36);

    ctx.font = '800 38px "Noto Sans KR", sans-serif';
    ctx.fillStyle = '#2A1D15';
    ctx.textBaseline = 'middle';
    ctx.fillText('쿡컷 CookCut', 204, 166);

    // Top-right meta pill
    const badgeText = `${recipe.category} · 약 ${recipe.prepMinutes}분`;
    ctx.font = '700 28px "Noto Sans KR", sans-serif';
    const badgeW = Math.min(340, ctx.measureText(badgeText).width + 52);
    drawRoundedRect(ctx, W - 108 - badgeW, 136, badgeW, 60, 30);
    ctx.fillStyle = '#FFF1E8';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#F5CCB7';
    ctx.stroke();
    ctx.fillStyle = '#C74315';
    ctx.textAlign = 'center';
    ctx.fillText(badgeText, W - 108 - badgeW / 2, 167);
    ctx.textAlign = 'left';

    // Load Chef Heesoo pixel sprite
    const heesooImg = await new Promise<HTMLImageElement | null>((resolve) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = '/pixel-art/heesu/win_0.png';
    });

    if (cardTemplate === 'cover') {
      // VIRAL HOOK COVER CARD
      drawRoundedRect(ctx, 108, 270, 440, 68, 34);
      ctx.fillStyle = '#2A1D15';
      ctx.fill();
      ctx.font = '800 30px "Noto Sans KR", sans-serif';
      ctx.fillStyle = '#FFF8F0';
      ctx.textAlign = 'center';
      ctx.fillText(`딱 ${recipe.prepMinutes}분 컷 · 실전 요리 모드`, 108 + 220, 305);
      ctx.textAlign = 'left';

      // Giant Dish Title
      ctx.font = '800 84px "Noto Sans KR", sans-serif';
      ctx.fillStyle = '#231812';
      const titleLines = wrapCanvasLines(ctx, recipe.title, W - 216, 3);
      let y = 420;
      for (const line of titleLines) {
        ctx.fillText(line, 108, y);
        y += 108;
      }

      // Summary
      ctx.font = '500 36px "Noto Sans KR", sans-serif';
      ctx.fillStyle = '#635147';
      const sumLines = wrapCanvasLines(ctx, recipe.summary || '잡담은 컷! 인분 자동 계량과 원터치 타이머로 바로 따라 하세요.', W - 216, 3);
      y += 24;
      for (const line of sumLines) {
        ctx.fillText(line, 108, y);
        y += 54;
      }

      // Big feature highlight box with Chef Heesoo
      const boxY = Math.max(y + 54, 880);
      drawRoundedRect(ctx, 108, boxY, W - 216, 470, 36);
      ctx.fillStyle = '#FFF6EE';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#F3C7AA';
      ctx.stroke();

      if (heesooImg) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(heesooImg, W - 108 - 220, boxY + 46, 190, 190);
        ctx.imageSmoothingEnabled = true;
      }

      ctx.font = '800 34px "Noto Sans KR", sans-serif';
      ctx.fillStyle = '#C74315';
      ctx.fillText('쿡컷에서 바로 켜는 3가지', 152, boxY + 86);

      const bullets = [
        `✓  ${recipe.baseServings}인분 ↔ 4인분 자동 계량`,
        `✓  총 ${recipe.steps.length}단계 원터치 + 내장 타이머`,
        `✓  재료 ${recipe.ingredients.length}개 장보기 체크리스트`,
      ];
      ctx.font = '700 34px "Noto Sans KR", sans-serif';
      ctx.fillStyle = '#2A1D15';
      bullets.forEach((b, idx) => {
        ctx.fillText(b, 152, boxY + 178 + idx * 84);
      });
    } else {
      // SUMMARY RECIPE CARD (Ingredients + Steps)
      ctx.font = '800 60px "Noto Sans KR", sans-serif';
      ctx.fillStyle = '#231812';
      const titleLines = wrapCanvasLines(ctx, recipe.title, W - 216, 2);
      let y = 280;
      for (const line of titleLines) {
        ctx.fillText(line, 108, y);
        y += 78;
      }

      ctx.font = '700 30px "Noto Sans KR", sans-serif';
      ctx.fillStyle = '#D94F1E';
      ctx.fillText(`기준 ${recipe.baseServings}인분 · 약 ${recipe.prepMinutes}분 · 난이도 ${recipe.difficulty}`, 108, y + 12);
      y += 74;

      // Ingredients Card
      drawRoundedRect(ctx, 108, y, W - 216, 290, 28);
      ctx.fillStyle = '#FAF3EA';
      ctx.fill();
      ctx.font = '800 30px "Noto Sans KR", sans-serif';
      ctx.fillStyle = '#2A1D15';
      ctx.fillText('핵심 재료', 142, y + 50);

      ctx.font = '600 28px "Noto Sans KR", sans-serif';
      ctx.fillStyle = '#4A3A31';
      const ingToShow = topIngredients.slice(0, 6);
      ingToShow.forEach((item, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const ix = 142 + col * 410;
        const iy = y + 114 + row * 56;
        const shortItem = item.length > 16 ? `${item.slice(0, 15)}…` : item;
        ctx.fillText(`• ${shortItem}`, ix, iy);
      });

      y += 330;

      // Steps list (up to 5 steps)
      ctx.font = '800 32px "Noto Sans KR", sans-serif';
      ctx.fillStyle = '#2A1D15';
      ctx.fillText('1줄 조리 순서', 108, y + 20);
      y += 66;

      const stepsToShow = recipe.steps.slice(0, 5);
      for (const step of stepsToShow) {
        if (y > 1470) break;
        drawRoundedRect(ctx, 108, y, W - 216, 134, 24);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ECE0D3';
        ctx.stroke();

        // Step number badge
        drawRoundedRect(ctx, 132, y + 36, 62, 62, 18);
        ctx.fillStyle = '#D94F1E';
        ctx.fill();
        ctx.font = '800 32px "Noto Sans KR", sans-serif';
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.fillText(String(step.order), 163, y + 68);
        ctx.textAlign = 'left';

        ctx.font = '800 30px "Noto Sans KR", sans-serif';
        ctx.fillStyle = '#231812';
        const stepTitle = step.title.length > 22 ? `${step.title.slice(0, 21)}…` : step.title;
        ctx.fillText(stepTitle, 216, y + 46);

        ctx.font = '500 25px "Noto Sans KR", sans-serif';
        ctx.fillStyle = '#635147';
        const stepDescLines = wrapCanvasLines(ctx, step.instruction, W - 360, 1);
        ctx.fillText(stepDescLines[0] || '', 216, y + 92);

        y += 152;
      }
    }

    // Bottom CTA Footer Bar (always crisp & unmistakable)
    drawRoundedRect(ctx, 108, H - 296, W - 216, 164, 34);
    ctx.fillStyle = '#2A1D15';
    ctx.fill();

    ctx.font = fontReg;
    ctx.fillStyle = '#F5CCB7';
    ctx.textAlign = 'center';
    ctx.fillText('인분 자동 계량 · 원터치 타이머 · 재료 바로 담기', W / 2, H - 242);

    ctx.font = fontBold;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('프로필 링크 👉 cook.heesoo.online/shorts', W / 2, H - 178);
    ctx.textAlign = 'left';
  }, [recipe, cardTemplate, topIngredients]);

  useEffect(() => {
    if (tab !== 'card') return;
    void renderCardCanvas();
  }, [tab, renderCardCanvas]);

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    const safeName = recipe.title.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 30) || 'cookcut';
    link.download = `cookcut_shorts_${safeName}_${cardTemplate}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card credit-modal-card shorts-kit-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="쇼츠·릴스 제작 키트"
      >
        <div className="credit-modal-header">
          <div className="credit-modal-title-group">
            <span className="credit-modal-icon">
              <Video size={20} />
            </span>
            <div>
              <h2>쇼츠·릴스 제작 키트</h2>
              <p>{recipe.title}</p>
            </div>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        <div className="shorts-kit-tabs" role="tablist">
          <button
            type="button"
            className={`shorts-kit-tab ${tab === 'flow' ? 'is-active' : ''}`}
            onClick={() => setTab('flow')}
          >
            <Film size={15} />
            <span>Flow · Vids</span>
          </button>
          <button
            type="button"
            className={`shorts-kit-tab ${tab === 'compose' ? 'is-active' : ''}`}
            onClick={() => setTab('compose')}
          >
            <Scissors size={15} />
            <span>영상 마감 MP4</span>
          </button>
          <button
            type="button"
            className={`shorts-kit-tab ${tab === 'script' ? 'is-active' : ''}`}
            onClick={() => setTab('script')}
          >
            <FileText size={15} />
            <span>25초 대본</span>
          </button>
          <button
            type="button"
            className={`shorts-kit-tab ${tab === 'caption' ? 'is-active' : ''}`}
            onClick={() => setTab('caption')}
          >
            <MessageSquare size={15} />
            <span>고정댓글·캡션</span>
          </button>
          <button
            type="button"
            className={`shorts-kit-tab ${tab === 'card' ? 'is-active' : ''}`}
            onClick={() => setTab('card')}
          >
            <ImageIcon size={15} />
            <span>9:16 카드</span>
          </button>
        </div>

        <div className="credit-modal-body shorts-kit-body">
          {tab === 'flow' && (
            <div className="shorts-kit-section">
              <div className="shorts-flow-banner">
                <div className="shorts-flow-banner-top">
                  <strong>Google Flow · Vids 실사 ASMR 쇼츠 프롬프트</strong>
                  <span className={`shorts-flow-badge ${activeFlow.aiGenerated ? '' : 'default'}`}>
                    {activeFlow.aiGenerated
                      ? activeFlow.cached
                        ? 'Gemini AI 정밀 번역 (캐시)'
                        : 'Gemini AI 정밀 번역 완료'
                      : '기본 영문 템플릿'}
                  </span>
                </div>
                <p>
                  Google AI Pro의 월 <strong>1,000 Flow 크레딧</strong>으로 9:16 실사 요리 영상(ASMR
                  포함)을 무료 생성한 뒤, 다운받은 MP4를 바로 옆{' '}
                  <strong>[영상 마감 MP4]</strong> 탭에 넣으면 상단 자막 + 하단 CTA 배지가 자연스럽게
                  자동 합성됩니다!
                </p>
                <div className="shorts-flow-launch-row">
                  <button
                    type="button"
                    className="btn btn-primary compact"
                    onClick={() => void handleGenerateAiFlowPrompts()}
                    disabled={flowLoading}
                  >
                    {flowLoading ? <Loader2 size={14} className="spin" /> : <Wand2 size={14} />}
                    {flowLoading
                      ? 'Gemini 시네마틱 번역 중...'
                      : activeFlow.aiGenerated
                        ? 'AI 프롬프트 다시 확인'
                        : 'Gemini 영어 시네마틱 정밀 생성'}
                  </button>
                  <a
                    href="https://labs.google/fx/tools/flow"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-dark compact"
                  >
                    Google Flow 열기 <ExternalLink size={13} />
                  </a>
                  <a
                    href="https://docs.google.com/videos"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-ghost compact"
                  >
                    Google Vids 열기 <ExternalLink size={13} />
                  </a>
                </div>
                {flowError && <div className="inline-error">{flowError}</div>}
              </div>

              {/* 1. 15-second All-in-One Prompt (Omni Flash 1.2) */}
              <div className="shorts-flow-scene-card">
                <div className="shorts-copy-block-head">
                  <strong>원샷 15초 풀영상 (Omni Flash 1.2 · 9:16)</strong>
                  <button
                    type="button"
                    className="btn btn-secondary compact"
                    onClick={() => void copyToClipboard('flow_oneshot', activeFlow.oneShot15s)}
                  >
                    {copiedKey === 'flow_oneshot' ? <Check size={14} /> : <Copy size={14} />}
                    {copiedKey === 'flow_oneshot' ? '복사됨' : '프롬프트 복사'}
                  </button>
                </div>
                <pre className="shorts-flow-prompt-text">{activeFlow.oneShot15s}</pre>
              </div>

              {/* 2. 3-Scene Split Prompts (Veo 3.1 Lite · 10 credits/clip) */}
              <div className="shorts-flow-scene-list">
                {activeFlow.scenes.map((scene, idx) => {
                  const key = `flow_scene_${idx}`;
                  return (
                    <div key={key} className="shorts-flow-scene-card">
                      <div className="shorts-copy-block-head">
                        <strong>
                          {scene.label} <span className="admin-muted">· Veo 3.1</span>
                        </strong>
                        <button
                          type="button"
                          className="btn btn-ghost compact"
                          onClick={() => void copyToClipboard(key, scene.prompt)}
                        >
                          {copiedKey === key ? <Check size={14} /> : <Copy size={14} />}
                          {copiedKey === key ? '복사됨' : '복사'}
                        </button>
                      </div>
                      <pre className="shorts-flow-prompt-text">{scene.prompt}</pre>
                    </div>
                  );
                })}
              </div>

              {/* 3. Google Vids Assembly Outline */}
              <div className="shorts-copy-block">
                <div className="shorts-copy-block-head">
                  <strong>Google Vids 조립 · 자막 타임라인</strong>
                  <button
                    type="button"
                    className="btn btn-secondary compact"
                    onClick={() => void copyToClipboard('flow_vids', activeFlow.vidsOutline)}
                  >
                    {copiedKey === 'flow_vids' ? <Check size={14} /> : <Copy size={14} />}
                    {copiedKey === 'flow_vids' ? '복사됨' : '타임라인 복사'}
                  </button>
                </div>
                <pre className="shorts-script-box compact">{activeFlow.vidsOutline}</pre>
              </div>
            </div>
          )}

          {tab === 'compose' && (
            <div className="shorts-kit-section">
              <div className="shorts-flow-banner">
                <div className="shorts-flow-banner-top">
                  <strong>Flow 원본 MP4 원클릭 자동 마감 (자막 + 안전영역 배지)</strong>
                  <span className="shorts-flow-badge">ASMR 소리 100% 유지 · 끊김 없음</span>
                </div>
                <p>
                  Google Flow에서 받은 원본 <code>.mp4</code>만 올리면 뚝 끊기는 정지 엔딩컷 없이,
                  쇼츠·릴스 안전영역에 <strong>3단 타이밍 자막 + 마지막 3초 반투명 CTA 배지</strong>만
                  자연스럽게 입혀 바로 업로드 가능한 MP4로 뽑아줍니다.
                </p>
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
                  <strong>Google Flow 원본 MP4 끌어다 놓기 또는 클릭</strong>
                  <p>
                    최대 30MB · 9:16 세로(720×1280) 자동 최적화 · H.264 / AAC 쇼츠·릴스 표준 출력
                  </p>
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
                        ? '합성 완성본 MP4 미리보기'
                        : `실시간 오버레이 미리보기 · 총 ${sourceDuration.toFixed(1)}초`}
                    </div>
                    {composedResultUrl && (
                      <button
                        type="button"
                        className="btn btn-ghost compact"
                        onClick={() => setShowComposedPreview((prev) => !prev)}
                      >
                        <Play size={13} />
                        {showComposedPreview ? '자막 편집 미리보기' : '합성 완성본 재생'}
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
                      <label htmlFor="shorts-cap-1">
                        초반 자막 (0 ~ {t1.toFixed(1)}초)
                      </label>
                      <input
                        id="shorts-cap-1"
                        type="text"
                        maxLength={48}
                        value={cap1Text}
                        onChange={(e) => {
                          setCap1Text(e.target.value);
                          setShowComposedPreview(false);
                        }}
                        placeholder="예: 딱 5분 컷! 버터간장 계란밥"
                      />
                    </div>

                    <div className="shorts-compose-field">
                      <label htmlFor="shorts-cap-2">
                        중반 자막 ({t1.toFixed(1)} ~ {t2.toFixed(1)}초)
                      </label>
                      <input
                        id="shorts-cap-2"
                        type="text"
                        maxLength={48}
                        value={cap2Text}
                        onChange={(e) => {
                          setCap2Text(e.target.value);
                          setShowComposedPreview(false);
                        }}
                        placeholder="예: 버터 지글지글 + 진간장 한 바퀴!"
                      />
                    </div>

                    <div className="shorts-compose-field">
                      <label htmlFor="shorts-cap-3">
                        후반 강조 자막 ({t2.toFixed(1)} ~ {sourceDuration.toFixed(1)}초 · 골드 강조)
                      </label>
                      <input
                        id="shorts-cap-3"
                        type="text"
                        maxLength={48}
                        value={cap3Text}
                        onChange={(e) => {
                          setCap3Text(e.target.value);
                          setShowComposedPreview(false);
                        }}
                        placeholder="예: 오늘 야식은 이걸로 종결!"
                      />
                    </div>

                    <div className="shorts-compose-field">
                      <label htmlFor="shorts-badge-title">하단 CTA 배지 메인 문구 (비우면 배지 숨김)</label>
                      <input
                        id="shorts-badge-title"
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
                      <label htmlFor="shorts-badge-sub">하단 CTA 배지 보조 문구</label>
                      <input
                        id="shorts-badge-sub"
                        type="text"
                        maxLength={44}
                        value={badgeSub}
                        onChange={(e) => {
                          setBadgeSub(e.target.value);
                          setShowComposedPreview(false);
                        }}
                      />
                    </div>

                    <div className="shorts-compose-field">
                      <label>하단 CTA 배지 노출 시점</label>
                      <div className="shorts-format-switch">
                        <button
                          type="button"
                          className={`shorts-pill-btn ${badgeMode === 'last3' ? 'is-active' : ''}`}
                          onClick={() => {
                            setBadgeMode('last3');
                            setShowComposedPreview(false);
                          }}
                        >
                          마지막 3초 (추천)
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
                    </div>

                    <div className="shorts-kit-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => void handleComposeFinalMp4()}
                        disabled={composing}
                      >
                        {composing ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
                        {composing ? 'MP4 자막·배지 합성 중...' : '완성 MP4 자동 합성 & 다운로드'}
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
                    완성 MP4 생성 완료! 바로 유튜브 쇼츠·인스타 릴스에 올리세요.
                  </strong>
                  <div className="shorts-compose-done-actions">
                    <button
                      type="button"
                      className="btn btn-primary compact"
                      onClick={() => triggerDownloadUrl(composedResultUrl, composedFileName)}
                    >
                      <Download size={14} /> 다시 다운로드
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary compact"
                      onClick={() => setTab('caption')}
                    >
                      고정댓글·캡션 복사하기
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'script' && (
            <div className="shorts-kit-section">
              <div className="shorts-format-switch">
                <button
                  type="button"
                  className={`shorts-pill-btn ${scriptFormat === 'recipe_short' ? 'is-active' : ''}`}
                  onClick={() => setScriptFormat('recipe_short')}
                >
                  포맷 2 · 오늘의 {recipe.prepMinutes}분 자취요리
                </button>
                <button
                  type="button"
                  className={`shorts-pill-btn ${scriptFormat === 'tool_viral' ? 'is-active' : ''}`}
                  onClick={() => setScriptFormat('tool_viral')}
                >
                  포맷 1 · 꿀팁 툴 소개 바이럴
                </button>
              </div>

              <pre className="shorts-script-box">
                {scriptFormat === 'recipe_short' ? recipeShortScript : toolViralScript}
              </pre>

              <div className="shorts-kit-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    void copyToClipboard(
                      'script',
                      scriptFormat === 'recipe_short' ? recipeShortScript : toolViralScript
                    )
                  }
                >
                  {copiedKey === 'script' ? <Check size={16} /> : <Copy size={16} />}
                  {copiedKey === 'script' ? '대본 복사 완료!' : '25초 대본 전체 복사'}
                </button>
              </div>
            </div>
          )}

          {tab === 'caption' && (
            <div className="shorts-kit-section">
              <div className="shorts-copy-block">
                <div className="shorts-copy-block-head">
                  <strong>유튜브 쇼츠 고정댓글 (레시피 직링크 포함)</strong>
                  <button
                    type="button"
                    className="btn btn-secondary compact"
                    onClick={() => void copyToClipboard('pin', pinnedCommentText)}
                  >
                    {copiedKey === 'pin' ? <Check size={14} /> : <Copy size={14} />}
                    {copiedKey === 'pin' ? '복사됨' : '고정댓글 복사'}
                  </button>
                </div>
                <pre className="shorts-script-box compact">{pinnedCommentText}</pre>
              </div>

              <div className="shorts-copy-block">
                <div className="shorts-copy-block-head">
                  <strong>인스타 릴스 · 틱톡 본문 &amp; 해시태그</strong>
                  <button
                    type="button"
                    className="btn btn-secondary compact"
                    onClick={() => void copyToClipboard('reels', reelsCaptionText)}
                  >
                    {copiedKey === 'reels' ? <Check size={14} /> : <Copy size={14} />}
                    {copiedKey === 'reels' ? '복사됨' : '캡션·태그 복사'}
                  </button>
                </div>
                <pre className="shorts-script-box compact">{reelsCaptionText}</pre>
              </div>
            </div>
          )}

          {tab === 'card' && (
            <div className="shorts-kit-section">
              <div className="shorts-format-switch">
                <button
                  type="button"
                  className={`shorts-pill-btn ${cardTemplate === 'cover' ? 'is-active' : ''}`}
                  onClick={() => setCardTemplate('cover')}
                >
                  <Sparkles size={13} /> 커버 썸네일 (훅 카드)
                </button>
                <button
                  type="button"
                  className={`shorts-pill-btn ${cardTemplate === 'summary' ? 'is-active' : ''}`}
                  onClick={() => setCardTemplate('summary')}
                >
                  <FileText size={13} /> 요약 레시피 카드
                </button>
              </div>

              <div className="shorts-canvas-stage">
                <canvas ref={canvasRef} className="shorts-canvas-preview" />
              </div>

              <div className="shorts-kit-actions">
                <button type="button" className="btn btn-primary" onClick={handleDownloadPng}>
                  <Download size={16} />
                  1080×1920 세로 PNG 저장
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
