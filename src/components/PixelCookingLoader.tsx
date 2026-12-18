import { useEffect, useRef, useState } from 'react';

interface PixelCookingLoaderProps {
  visible: boolean;
  dishHint?: string;
}

const COOKING_MESSAGES = [
  '보리 셰프가 유튜브 잡담을 싹둑 자르는 중...',
  '재료 계량표랑 숨은 꿀팁을 꼼꼼히 적는 중...',
  '단계별 불 세기와 원터치 타이머를 맞추는 중...',
  '전체화면 실전 요리 모드를 차리는 중...',
];

const BORI_FRAMES = [
  '/pixel-art/bori/run_0.png',
  '/pixel-art/bori/run_1.png',
  '/pixel-art/bori/run_2.png',
  '/pixel-art/bori/bark_0.png',
];

// Preload Bori sprites immediately so the loader renders on frame 1 with zero delay
const PRELOADED_BORI: HTMLImageElement[] =
  typeof window !== 'undefined'
    ? BORI_FRAMES.map((src) => {
        const img = new Image();
        img.src = src;
        return img;
      })
    : [];

const OUTLINE = '#4A2338';

function drawPixelRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function drawChefHat(ctx: CanvasRenderingContext2D, cx: number, topY: number) {
  const x = Math.round(cx);
  const y = Math.round(topY);
  // Puff outline
  drawPixelRect(ctx, x - 9, y - 10, 18, 8, OUTLINE);
  drawPixelRect(ctx, x - 11, y - 8, 22, 6, OUTLINE);
  drawPixelRect(ctx, x - 7, y - 12, 14, 3, OUTLINE);
  // Puff white fill
  drawPixelRect(ctx, x - 9, y - 8, 18, 6, '#FFFFFF');
  drawPixelRect(ctx, x - 7, y - 10, 14, 8, '#FFFFFF');
  drawPixelRect(ctx, x - 5, y - 11, 10, 2, '#FFF8EE');
  // Soft shading on puff
  drawPixelRect(ctx, x - 8, y - 4, 16, 2, '#E9DFD3');
  // Hat band
  drawPixelRect(ctx, x - 8, y - 2, 16, 5, OUTLINE);
  drawPixelRect(ctx, x - 7, y - 1, 14, 3, '#FFFDF9');
  drawPixelRect(ctx, x - 7, y + 1, 14, 1, '#D9532F');
}

function drawSparkle(ctx: CanvasRenderingContext2D, x: number, y: number, phase: number, color: string) {
  const s = phase % 2 === 0 ? 3 : 2;
  drawPixelRect(ctx, x - s, y, s * 2 + 1, 1, color);
  drawPixelRect(ctx, x, y - s, 1, s * 2 + 1, color);
  drawPixelRect(ctx, x, y, 1, 1, '#FFFFFF');
}

function drawIngredientPixel(ctx: CanvasRenderingContext2D, x: number, y: number, kind: number) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  if (kind === 0) {
    // Scallion ring (대파)
    drawPixelRect(ctx, rx - 3, ry - 3, 7, 7, OUTLINE);
    drawPixelRect(ctx, rx - 2, ry - 2, 5, 5, '#46A758');
    drawPixelRect(ctx, rx - 1, ry - 1, 3, 3, '#E8F7D4');
  } else if (kind === 1) {
    // Carrot cube (당근)
    drawPixelRect(ctx, rx - 3, ry - 3, 7, 7, OUTLINE);
    drawPixelRect(ctx, rx - 2, ry - 2, 5, 5, '#F27D2C');
    drawPixelRect(ctx, rx - 2, ry - 2, 2, 2, '#FFB26B');
  } else if (kind === 2) {
    // Red chili / tomato (고추/토마토)
    drawPixelRect(ctx, rx - 3, ry - 3, 7, 7, OUTLINE);
    drawPixelRect(ctx, rx - 2, ry - 2, 5, 5, '#E5484D');
    drawPixelRect(ctx, rx - 1, ry - 2, 2, 1, '#FF9A9E');
    drawPixelRect(ctx, rx, ry - 4, 2, 2, '#3B8A4E');
  } else {
    // Garlic clove (마늘)
    drawPixelRect(ctx, rx - 3, ry - 2, 6, 6, OUTLINE);
    drawPixelRect(ctx, rx - 2, ry - 1, 4, 4, '#FFF6DC');
    drawPixelRect(ctx, rx - 1, ry - 3, 2, 2, '#E8D5B0');
  }
}

export function PixelCookingLoader({ visible, dishHint }: PixelCookingLoaderProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [msgIndex, setMsgIndex] = useState(0);
  const [progress, setProgress] = useState(14);

  useEffect(() => {
    if (!visible) {
      setMsgIndex(0);
      setProgress(14);
      return;
    }

    const msgTimer = window.setInterval(() => {
      setMsgIndex((prev) => (prev + 1) % COOKING_MESSAGES.length);
    }, 2600);

    const progTimer = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 92) return 92;
        const step = prev < 50 ? 5 : prev < 78 ? 3 : 1;
        return Math.min(92, prev + step);
      });
    }, 450);

    return () => {
      window.clearInterval(msgTimer);
      window.clearInterval(progTimer);
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const images = PRELOADED_BORI;

    let rafId = 0;
    let startMs: number | null = null;

    const render = (now: number) => {
      if (startMs === null) startMs = now;
      const elapsed = Math.max(0, (now - startMs) / 1000);
      const tick = Math.max(0, Math.floor(elapsed * 6)); // crisp 6 FPS pixel animation step
      const W = canvas.width; // 240
      const H = canvas.height; // 132

      ctx.imageSmoothingEnabled = false;

      // 1. Warm cozy pixel kitchen tiled wall
      drawPixelRect(ctx, 0, 0, W, H, '#FFF7EA');
      for (let ty = 0; ty < 92; ty += 16) {
        drawPixelRect(ctx, 0, ty, W, 1, '#F2E4CE');
        for (let tx = (ty % 32 === 0 ? 0 : 8); tx < W; tx += 16) {
          drawPixelRect(ctx, tx, ty, 1, 16, '#F2E4CE');
        }
      }

      // 2. Kitchen shelf + cute pixel jars high on upper-left wall (clear of Bori's chef hat)
      drawPixelRect(ctx, 10, 20, 44, 4, OUTLINE);
      drawPixelRect(ctx, 11, 21, 42, 2, '#C98C53');
      // Spice jar 1 (red)
      drawPixelRect(ctx, 16, 8, 10, 12, OUTLINE);
      drawPixelRect(ctx, 17, 9, 8, 10, '#FFFFFF');
      drawPixelRect(ctx, 17, 13, 8, 6, '#E5533D');
      drawPixelRect(ctx, 17, 7, 8, 2, '#D9A05B');
      // Spice jar 2 (herb green)
      drawPixelRect(ctx, 30, 10, 10, 10, OUTLINE);
      drawPixelRect(ctx, 31, 11, 8, 8, '#FFFFFF');
      drawPixelRect(ctx, 31, 14, 8, 5, '#46A758');
      drawPixelRect(ctx, 31, 9, 8, 2, '#D9A05B');

      // Hanging ladle on right wall rack
      drawPixelRect(ctx, 204, 18, 24, 3, OUTLINE);
      drawPixelRect(ctx, 205, 19, 22, 1, '#C98C53');
      drawPixelRect(ctx, 215, 21, 2, 16, OUTLINE);
      drawPixelRect(ctx, 212, 35, 8, 6, OUTLINE);
      drawPixelRect(ctx, 213, 36, 6, 4, '#B5B8C2');

      // 3. Wooden kitchen counter
      drawPixelRect(ctx, 0, 92, W, 2, OUTLINE);
      drawPixelRect(ctx, 0, 94, W, 10, '#E3B078');
      drawPixelRect(ctx, 0, 104, W, 2, OUTLINE);
      drawPixelRect(ctx, 0, 106, W, 26, '#C4844A');
      // Counter cabinet panel lines
      drawPixelRect(ctx, 14, 111, 66, 16, '#B0703B');
      drawPixelRect(ctx, 92, 111, 134, 16, '#B0703B');
      drawPixelRect(ctx, 44, 117, 6, 2, '#FFF2D6');
      drawPixelRect(ctx, 154, 117, 10, 2, '#FFF2D6');

      // 4. Stove burner + flickering pixel flame (right side)
      const potX = 166;
      const stoveY = 90;
      drawPixelRect(ctx, potX - 28, stoveY, 56, 4, OUTLINE);
      drawPixelRect(ctx, potX - 27, stoveY + 1, 54, 2, '#695C54');

      // Animated pixel flames under pot
      const flamePhase = tick % 3;
      const flameHeights = [
        [5, 8, 6, 9, 5],
        [7, 6, 9, 6, 7],
        [6, 9, 5, 8, 6],
      ][flamePhase];
      flameHeights.forEach((fh, idx) => {
        const fx = potX - 18 + idx * 8;
        drawPixelRect(ctx, fx, stoveY - fh, 5, fh, '#FF6B2B');
        drawPixelRect(ctx, fx + 1, stoveY - Math.max(2, fh - 2), 3, Math.max(2, fh - 2), '#FFD166');
        drawPixelRect(ctx, fx + 2, stoveY - 2, 1, 2, '#FFF9D6');
      });

      // 5. Cast-iron terracotta pixel cooking pot
      const potY = 60;
      // Pot handles
      drawPixelRect(ctx, potX - 31, potY + 6, 7, 5, OUTLINE);
      drawPixelRect(ctx, potX + 24, potY + 6, 7, 5, OUTLINE);
      drawPixelRect(ctx, potX - 30, potY + 7, 5, 3, '#B53D1E');
      drawPixelRect(ctx, potX + 25, potY + 7, 5, 3, '#B53D1E');
      // Pot body
      drawPixelRect(ctx, potX - 25, potY + 2, 50, 24, OUTLINE);
      drawPixelRect(ctx, potX - 24, potY + 3, 48, 22, '#D9532F');
      drawPixelRect(ctx, potX - 24, potY + 19, 48, 6, '#B83D1D');
      // Glossy pixel highlight on pot
      drawPixelRect(ctx, potX - 19, potY + 6, 4, 11, '#F18162');
      drawPixelRect(ctx, potX - 19, potY + 19, 4, 2, '#F18162');
      // Rim
      drawPixelRect(ctx, potX - 27, potY, 54, 5, OUTLINE);
      drawPixelRect(ctx, potX - 26, potY + 1, 52, 3, '#E86A47');

      // Rattling pot lid (bounces slightly on odd ticks)
      const lidLift = tick % 4 === 1 ? -3 : tick % 4 === 3 ? -1 : 0;
      const lidTilt = tick % 4 === 1 ? 1 : 0;
      drawPixelRect(ctx, potX - 23 + lidTilt, potY - 4 + lidLift, 46, 5, OUTLINE);
      drawPixelRect(ctx, potX - 22 + lidTilt, potY - 3 + lidLift, 44, 3, '#D9532F');
      drawPixelRect(ctx, potX - 18 + lidTilt, potY - 3 + lidLift, 12, 1, '#F59B82');
      // Lid knob
      drawPixelRect(ctx, potX - 4 + lidTilt, potY - 8 + lidLift, 8, 5, OUTLINE);
      drawPixelRect(ctx, potX - 3 + lidTilt, potY - 7 + lidLift, 6, 3, '#F6C453');

      // 6. Rising pixel steam puffs from pot
      for (let i = 0; i < 4; i++) {
        const p = (elapsed * 0.65 + i * 0.25) % 1;
        const sx = potX - 12 + i * 8 + Math.sin(elapsed * 3 + i * 2) * 3;
        const sy = potY - 10 - p * 34;
        const size = p < 0.3 ? 4 : p < 0.7 ? 6 : 4;
        ctx.globalAlpha = Math.max(0, 1 - p * 1.05);
        drawPixelRect(ctx, sx, sy, size, size, '#FFFFFF');
        drawPixelRect(ctx, sx + 1, sy + 1, size - 2, size - 2, '#FFF2DF');
        ctx.globalAlpha = 1;
      }

      // 7. Arcing pixel ingredients flying into the pot
      for (let i = 0; i < 3; i++) {
        const t = (elapsed * 0.72 + i * 0.33) % 1;
        const ix = 95 + t * (potX - 95);
        const arcHeight = Math.sin(t * Math.PI) * 38;
        const iy = 62 - arcHeight;
        if (t < 0.92) {
          drawIngredientPixel(ctx, ix, iy, (i + Math.floor(elapsed * 0.72)) % 4);
        }
      }

      // 8. Chef Bori (using high-res pixel sprites from heesoo_bori!)
      const seq = [0, 1, 2, 1, 0, 1, 2, 3];
      const spriteIdx = seq[tick % seq.length];
      const boriImg = images[spriteIdx];
      const boriHop = spriteIdx === 3 ? -4 : tick % 2 === 0 ? -2 : 0;
      const boriX = 52;
      const boriBaseY = 93;

      // Ground shadow under Bori
      drawPixelRect(ctx, boriX - 18, boriBaseY - 2, 38, 4, 'rgba(74, 35, 56, 0.22)');

      if (boriImg && boriImg.complete && boriImg.naturalWidth > 0) {
        const drawH = 54;
        const drawW = Math.round((boriImg.naturalWidth / boriImg.naturalHeight) * drawH);
        const dx = Math.round(boriX - drawW / 2);
        const dy = Math.round(boriBaseY - drawH + boriHop);
        ctx.drawImage(boriImg, dx, dy, drawW, drawH);

        // Chef hat perched squarely right between Bori's ears
        const hatOffsetX = spriteIdx === 1 ? 16 : 14;
        drawChefHat(ctx, boriX + hatOffsetX, dy + 2);
      }

      // Cute happy pixel sparkles & heart when Bori cheers
      drawSparkle(ctx, 114, 24, tick, '#F4A236');
      drawSparkle(ctx, 198, 42, tick + 1, '#D9532F');
      drawSparkle(ctx, 16, 48, tick, '#46A758');
      if (spriteIdx === 3) {
        // Tiny pixel heart above Bori
        const hx = boriX + 30;
        const hy = 30 + boriHop;
        drawPixelRect(ctx, hx, hy, 2, 2, '#E5484D');
        drawPixelRect(ctx, hx + 3, hy, 2, 2, '#E5484D');
        drawPixelRect(ctx, hx, hy + 1, 5, 2, '#E5484D');
        drawPixelRect(ctx, hx + 1, hy + 3, 3, 1, '#E5484D');
        drawPixelRect(ctx, hx + 2, hy + 4, 1, 1, '#E5484D');
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [visible]);

  if (!visible) return null;

  const totalBlocks = 16;
  const filledBlocks = Math.max(2, Math.round((progress / 100) * totalBlocks));

  return (
    <div
      className="pixel-loader-backdrop"
      role="status"
      aria-live="polite"
      aria-label="보리 셰프가 요리 레시피를 분석 중입니다"
    >
      <div className="pixel-loader-card">
        <div className="pixel-loader-top">
          <span className="pixel-badge">CHEF BORI · AI COOKING</span>
          <span className="pixel-percent">{progress}%</span>
        </div>

        <div className="pixel-stage-frame">
          <canvas
            ref={canvasRef}
            width={240}
            height={132}
            className="pixel-canvas"
          />
        </div>

        <div className="pixel-dialog-box">
          <p className="pixel-dialog-text">{COOKING_MESSAGES[msgIndex]}</p>
          {dishHint && <p className="pixel-dish-hint">요리: {dishHint}</p>}
        </div>

        <div className="pixel-progress-bar" aria-hidden="true">
          {Array.from({ length: totalBlocks }).map((_, i) => (
            <span
              key={i}
              className={`pixel-progress-cell ${i < filledBlocks ? 'is-filled' : ''}`}
            />
          ))}
        </div>

        <p className="pixel-loader-sub">
          보통 5~15초 정도 걸려요 · 한 번 분석한 영상은 다음부터 0.1초 만에 열립니다
        </p>
      </div>
    </div>
  );
}
