import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';

interface PixelCookingLoaderProps {
  visible: boolean;
  dishHint?: string;
}

const COOKING_STAGES = [
  {
    threshold: 0,
    label: '잡담 컷 · 핵심 추출',
    headline: '영상 속 잡담을 걷어내고 있어요',
  },
  {
    threshold: 30,
    label: '재료 · 인분 계량',
    headline: '인분별 재료 계량표를 맞추는 중이에요',
  },
  {
    threshold: 58,
    label: '1줄 순서 · 불 세기',
    headline: '1줄 조리 순서와 불 세기를 정리하고 있어요',
  },
  {
    threshold: 80,
    label: '원터치 타이머 세팅',
    headline: '실전 요리 모드와 타이머를 차리는 중이에요',
  },
];

export function PixelCookingLoader({ visible, dishHint }: PixelCookingLoaderProps) {
  const [progress, setProgress] = useState(12);

  useEffect(() => {
    if (!visible) {
      setProgress(12);
      return;
    }

    const progTimer = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 93) return 93;
        const step = prev < 44 ? 5 : prev < 74 ? 3 : 1;
        return Math.min(93, prev + step);
      });
    }, 420);

    return () => {
      window.clearInterval(progTimer);
    };
  }, [visible]);

  if (!visible) return null;

  let activeStageIdx = 0;
  for (let i = 0; i < COOKING_STAGES.length; i++) {
    if (progress >= COOKING_STAGES[i].threshold) {
      activeStageIdx = i;
    }
  }
  const activeStage = COOKING_STAGES[activeStageIdx];

  return (
    <div
      className="cook-loader-backdrop"
      role="status"
      aria-live="polite"
      aria-label="요리 레시피를 분석하고 정리하는 중입니다"
    >
      <div className="cook-loader-card">
        <div className="cook-loader-head">
          <span className="cook-loader-pill">
            <span className="cook-loader-live-dot" aria-hidden="true" />
            쿡컷 AI 레시피 정리 중
          </span>
          <span className="cook-loader-percent">{progress}%</span>
        </div>

        {/* Warm Editorial Simmering Dutch Oven Illustration (60fps SVG + CSS) */}
        <div className="cook-loader-stage" aria-hidden="true">
          <svg
            viewBox="0 0 280 154"
            className="cook-loader-svg"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <radialGradient id="cookHearthGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#F27E3E" stopOpacity="0.34" />
                <stop offset="62%" stopColor="#E6642D" stopOpacity="0.10" />
                <stop offset="100%" stopColor="#E6642D" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="cookPotBody" x1="88" y1="78" x2="192" y2="128" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#E35D2B" />
                <stop offset="55%" stopColor="#D1491B" />
                <stop offset="100%" stopColor="#B13810" />
              </linearGradient>
              <linearGradient id="cookPotLid" x1="94" y1="62" x2="186" y2="82" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#EC6E3D" />
                <stop offset="100%" stopColor="#C94418" />
              </linearGradient>
              <linearGradient id="cookBrassKnob" x1="132" y1="53" x2="148" y2="65" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#F4CF82" />
                <stop offset="100%" stopColor="#C78F37" />
              </linearGradient>
              <linearGradient id="cookSteamFade" x1="0" y1="1" x2="0" y2="0">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#FFF5EA" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Soft warm kitchen ambient halo */}
            <ellipse cx="140" cy="116" rx="92" ry="30" fill="url(#cookHearthGlow)" className="cook-hearth-pulse" />

            {/* Subtle kitchen counter hairline */}
            <line x1="34" y1="128" x2="246" y2="128" stroke="#E5D7C8" strokeWidth="1.5" strokeLinecap="round" />

            {/* Minimal induction stove base */}
            <rect x="92" y="123" width="96" height="5" rx="2.5" fill="#3C2D24" opacity="0.86" />
            <ellipse cx="140" cy="123" rx="38" ry="4" fill="#F27E3E" className="cook-burner-glow" />

            {/* Grounded soft cast shadow under Dutch oven */}
            <ellipse cx="140" cy="123" rx="50" ry="6.5" fill="#2A1D15" opacity="0.14" />

            {/* Rising organic steam wisps */}
            <g className="cook-steam-wisp cook-steam-1">
              <path
                d="M122 66 C117 55, 127 45, 121 33 C117 25, 123 19, 126 14"
                stroke="#D9C3AE"
                strokeWidth="3.2"
                strokeLinecap="round"
                opacity="0.72"
              />
            </g>
            <g className="cook-steam-wisp cook-steam-2">
              <path
                d="M140 62 C145 50, 134 39, 141 26 C145 19, 139 13, 137 9"
                stroke="#CFAF93"
                strokeWidth="3.6"
                strokeLinecap="round"
                opacity="0.78"
              />
            </g>
            <g className="cook-steam-wisp cook-steam-3">
              <path
                d="M158 66 C163 55, 154 45, 160 33 C163 26, 158 20, 155 15"
                stroke="#D9C3AE"
                strokeWidth="3"
                strokeLinecap="round"
                opacity="0.68"
              />
            </g>

            {/* Subtle floating aroma motes */}
            <circle cx="110" cy="54" r="2.2" fill="#E8A25B" className="cook-mote cook-mote-1" />
            <circle cx="171" cy="50" r="2" fill="#D94F1E" className="cook-mote cook-mote-2" />
            <circle cx="148" cy="40" r="1.8" fill="#E8B866" className="cook-mote cook-mote-3" />

            {/* Dutch Oven Handles */}
            <path
              d="M90 87 C80 87, 79 97, 90 98"
              stroke="#B83D14"
              strokeWidth="4.5"
              strokeLinecap="round"
            />
            <path
              d="M190 87 C200 87, 201 97, 190 98"
              stroke="#B83D14"
              strokeWidth="4.5"
              strokeLinecap="round"
            />

            {/* Dutch Oven Pot Body */}
            <path
              d="M90 81 H190 V106 C190 116.5 181.5 123 171 123 H109 C98.5 123 90 116.5 90 106 V81 Z"
              fill="url(#cookPotBody)"
            />
            {/* Ceramic glaze highlight */}
            <rect x="99" y="88" width="6.5" height="24" rx="3.25" fill="#FFFFFF" opacity="0.22" />
            <circle cx="102.25" cy="116" r="2.2" fill="#FFFFFF" opacity="0.18" />
            {/* Rim Lip */}
            <rect x="86" y="77" width="108" height="6.5" rx="3.25" fill="#B53B12" />
            <rect x="87" y="77.5" width="106" height="2.4" rx="1.2" fill="#F28B63" opacity="0.55" />

            {/* Gently Simmering Lid Group */}
            <g className="cook-pot-lid">
              {/* Lid Dome */}
              <path
                d="M91 77 C93 66, 111 62, 140 62 C169 62, 187 66, 189 77 Z"
                fill="url(#cookPotLid)"
              />
              {/* Soft specular arc on lid */}
              <path
                d="M104 71 C111 67, 123 65.5, 134 65.5"
                stroke="#FFFFFF"
                strokeWidth="2.4"
                strokeLinecap="round"
                opacity="0.32"
              />
              {/* Lid Rim */}
              <rect x="88" y="74.5" width="104" height="3.8" rx="1.9" fill="#C44116" />
              {/* Brushed Brass Knob */}
              <rect x="136.5" y="58" width="7" height="5" rx="1.5" fill="#B57E2E" />
              <ellipse cx="140" cy="56.5" rx="9" ry="4" fill="url(#cookBrassKnob)" />
              <ellipse cx="137.5" cy="55.4" rx="3.5" ry="1.1" fill="#FFF4D4" opacity="0.7" />
            </g>
          </svg>
        </div>

        <div className="cook-loader-copy">
          <p className="cook-loader-headline" key={activeStage.headline}>
            {activeStage.headline}
          </p>
          {dishHint && (
            <p className="cook-loader-dish" title={dishHint}>
              {dishHint}
            </p>
          )}
        </div>

        {/* Fluid progress bar */}
        <div className="cook-loader-track" aria-hidden="true">
          <div className="cook-loader-fill" style={{ width: `${progress}%` }} />
        </div>

        {/* 4-Stage Pipeline Pills */}
        <div className="cook-loader-steps" aria-hidden="true">
          {COOKING_STAGES.map((stage, idx) => {
            const isDone = idx < activeStageIdx;
            const isCurrent = idx === activeStageIdx;
            return (
              <div
                key={stage.label}
                className={`cook-loader-step ${isDone ? 'is-done' : ''} ${isCurrent ? 'is-current' : ''}`}
              >
                <span className="cook-loader-step-icon">
                  {isDone ? <Check size={11} strokeWidth={3} /> : idx + 1}
                </span>
                <span>{stage.label}</span>
              </div>
            );
          })}
        </div>

        <p className="cook-loader-footnote">
          보통 5~15초 걸려요 · 한 번 정리한 영상은 다음부터 즉시 열립니다
        </p>
      </div>
    </div>
  );
}
