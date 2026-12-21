import { useEffect, useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'cookcut_pwa_dismissed_at';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    nav.standalone === true
  );
}

function detectIosDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const isClassicIos = /iPhone|iPad|iPod/i.test(ua);
  const isIpadOs =
    window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1;
  return isClassicIos || isIpadOs;
}

function wasRecentlyDismissed(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

interface PwaInstallPromptProps {
  hidden?: boolean;
}

export function PwaInstallPrompt({ hidden = false }: PwaInstallPromptProps) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(() => isRunningStandalone());
  const [isIos, setIsIos] = useState<boolean>(() => detectIosDevice());
  const [dismissed, setDismissed] = useState<boolean>(() => wasRecentlyDismissed());
  const [showIosGuide, setShowIosGuide] = useState<boolean>(false);
  const [installing, setInstalling] = useState<boolean>(false);

  const previewParam =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('previewPwa')
      : null;
  const isPreview = previewParam === '1' || previewParam === 'ios';

  useEffect(() => {
    setIsStandalone(isRunningStandalone());
    setIsIos(detectIosDevice());

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      setShowIosGuide(false);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (hidden) return null;
  if (!isPreview && (isStandalone || dismissed)) return null;

  const canShowNativeInstall = Boolean(deferredPrompt) || previewParam === '1';
  const canShowIosPrompt = (!canShowNativeInstall && isIos) || previewParam === 'ios';

  if (!canShowNativeInstall && !canShowIosPrompt) return null;

  const handleDismiss = () => {
    setDismissed(true);
    setShowIosGuide(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
  };

  const handleInstallClick = async () => {
    if (canShowIosPrompt) {
      setShowIosGuide(true);
      return;
    }
    if (!deferredPrompt) {
      setShowIosGuide(true);
      return;
    }
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
        setIsStandalone(true);
      } else {
        handleDismiss();
      }
    } catch {
      // Ignore prompt errors
    } finally {
      setInstalling(false);
    }
  };

  return (
    <>
      <aside className="pwa-install-banner" aria-label="쿡컷 앱 설치 안내">
        <img
          src="/icon-192.png"
          alt="쿡컷 앱 아이콘"
          width={40}
          height={40}
          className="pwa-banner-icon"
        />
        <div className="pwa-banner-copy">
          <strong>쿡컷 앱으로 바로 켜기</strong>
          <span>
            {canShowIosPrompt
              ? '홈 화면에 추가하면 주방에서 전체화면 앱처럼 열려요'
              : '설치하면 유튜브 공유 버튼으로 바로 요리 모드 실행!'}
          </span>
        </div>
        <div className="pwa-banner-actions">
          <button
            type="button"
            className="btn btn-primary compact pwa-install-cta"
            onClick={handleInstallClick}
            disabled={installing}
          >
            {canShowIosPrompt ? <Smartphone size={14} /> : <Download size={14} />}
            <span>{canShowIosPrompt ? '설치 방법' : installing ? '설치 중...' : '앱 설치'}</span>
          </button>
          <button
            type="button"
            className="pwa-dismiss-btn"
            onClick={handleDismiss}
            aria-label="설치 안내 닫기"
          >
            <X size={16} />
          </button>
        </div>
      </aside>

      {showIosGuide && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="아이폰 홈 화면에 쿡컷 추가 방법"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowIosGuide(false);
          }}
        >
          <div className="modal-card pwa-ios-modal">
            <div className="modal-header">
              <div className="modal-title-group">
                <img
                  src="/icon-192.png"
                  alt=""
                  width={36}
                  height={36}
                  className="pwa-banner-icon"
                />
                <div>
                  <h2>아이폰 홈 화면에 쿡컷 추가</h2>
                  <p className="credit-modal-sub">Safari에서 5초 만에 앱처럼 설치할 수 있어요</p>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowIosGuide(false)}
                aria-label="닫기"
              >
                <X size={18} />
              </button>
            </div>

            <ol className="pwa-ios-steps">
              <li>
                <span className="pwa-ios-step-num">1</span>
                <div>
                  <strong>하단 [공유] 버튼 탭</strong>
                  <p>
                    Safari 화면 아래쪽 가운데의 <Share size={13} className="inline-icon" /> 공유
                    아이콘을 눌러주세요.
                  </p>
                </div>
              </li>
              <li>
                <span className="pwa-ios-step-num">2</span>
                <div>
                  <strong>‘홈 화면에 추가’ 선택</strong>
                  <p>
                    메뉴를 살짝 올려 <PlusSquare size={13} className="inline-icon" />{' '}
                    <strong>홈 화면에 추가</strong>를 눌러주세요.
                  </p>
                </div>
              </li>
              <li>
                <span className="pwa-ios-step-num">3</span>
                <div>
                  <strong>오른쪽 상단 [추가] 탭</strong>
                  <p>홈 화면에 쿡컷 아이콘이 생기고, 주소창 없이 전체화면 앱으로 실행됩니다!</p>
                </div>
              </li>
            </ol>

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => setShowIosGuide(false)}
            >
              확인했어요
            </button>
          </div>
        </div>
      )}
    </>
  );
}
