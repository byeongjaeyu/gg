import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Coins,
  CreditCard,
  ExternalLink,
  Loader2,
  Lock,
  Receipt,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { CreditPackage, PaymentConfig, UserWallet } from '../types';

interface TossWidgetsInstance {
  setAmount: (amount: { currency: string; value: number }) => Promise<void>;
  renderPaymentMethods: (options: {
    selector: string;
    variantKey?: string;
  }) => Promise<{ destroy?: () => Promise<void> }>;
  renderAgreement: (options: {
    selector: string;
    variantKey?: string;
  }) => Promise<{ destroy?: () => Promise<void> }>;
  requestPayment: (params: {
    orderId: string;
    orderName: string;
    successUrl: string;
    failUrl: string;
    customerEmail?: string;
    customerName?: string;
  }) => Promise<void>;
}

interface TossPaymentsFn {
  (clientKey: string): {
    widgets: (options: { customerKey: string }) => TossWidgetsInstance;
  };
  ANONYMOUS: string;
}

declare global {
  interface Window {
    TossPayments?: TossPaymentsFn;
  }
}

let tossSdkPromise: Promise<TossPaymentsFn> | null = null;

function loadTossPaymentsSdk(): Promise<TossPaymentsFn> {
  if (typeof window !== 'undefined' && typeof window.TossPayments === 'function') {
    return Promise.resolve(window.TossPayments);
  }
  if (!tossSdkPromise) {
    tossSdkPromise = new Promise<TossPaymentsFn>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src="https://js.tosspayments.com/v2/standard"]'
      );
      if (existing) {
        existing.addEventListener('load', () => {
          if (window.TossPayments) resolve(window.TossPayments);
          else reject(new Error('TossPayments SDK 초기화에 실패했습니다.'));
        });
        existing.addEventListener('error', () =>
          reject(new Error('토스페이먼츠 결제 SDK를 불러오지 못했습니다.'))
        );
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://js.tosspayments.com/v2/standard';
      script.async = true;
      script.onload = () => {
        if (window.TossPayments) resolve(window.TossPayments);
        else reject(new Error('TossPayments SDK를 찾을 수 없습니다.'));
      };
      script.onerror = () => {
        tossSdkPromise = null;
        reject(new Error('토스페이먼츠 결제 SDK를 불러오지 못했습니다.'));
      };
      document.head.appendChild(script);
    });
  }
  return tossSdkPromise;
}

interface CreditShopModalProps {
  isOpen: boolean;
  user: User | null;
  paymentConfig: PaymentConfig | null;
  wallet: UserWallet | null;
  onRequestSignIn: () => Promise<unknown>;
  onClose: () => void;
}

export function CreditShopModal({
  isOpen,
  user,
  paymentConfig,
  wallet,
  onRequestSignIn,
  onClose,
}: CreditShopModalProps) {
  const packages: CreditPackage[] = paymentConfig?.packages || [];
  const [selectedPackageId, setSelectedPackageId] = useState<string>('credits_30');
  const [widgetReady, setWidgetReady] = useState<boolean>(false);
  const [widgetLoading, setWidgetLoading] = useState<boolean>(false);
  const [widgetError, setWidgetError] = useState<string | null>(null);
  const [isPaying, setIsPaying] = useState<boolean>(false);
  const [showHistory, setShowHistory] = useState<boolean>(false);

  const widgetsRef = useRef<TossWidgetsInstance | null>(null);

  const selectedPkg =
    packages.find((p) => p.id === selectedPackageId) || packages[1] || packages[0] || null;

  // Keep body scroll locked while modal is open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  // Mount official Toss Payments v2 Payment Widget inside modal
  useEffect(() => {
    if (!isOpen || !paymentConfig?.clientKey || !selectedPkg) {
      widgetsRef.current = null;
      setWidgetReady(false);
      return;
    }

    let cancelled = false;
    setWidgetLoading(true);
    setWidgetReady(false);
    setWidgetError(null);

    const methodEl = document.getElementById('toss-payment-method');
    const agreeEl = document.getElementById('toss-agreement');
    if (methodEl) methodEl.innerHTML = '';
    if (agreeEl) agreeEl.innerHTML = '';

    (async () => {
      try {
        const TossPayments = await loadTossPaymentsSdk();
        if (cancelled) return;

        const customerKey = user
          ? `uid_${user.uid.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40)}`
          : TossPayments.ANONYMOUS;

        const tossPayments = TossPayments(paymentConfig.clientKey);
        const widgets = tossPayments.widgets({ customerKey });
        widgetsRef.current = widgets;

        await widgets.setAmount({
          currency: 'KRW',
          value: selectedPkg.priceKrw,
        });
        if (cancelled) return;

        await Promise.all([
          widgets.renderPaymentMethods({
            selector: '#toss-payment-method',
            variantKey: 'DEFAULT',
          }),
          widgets.renderAgreement({
            selector: '#toss-agreement',
            variantKey: 'AGREEMENT',
          }),
        ]);

        if (!cancelled) {
          setWidgetReady(true);
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : '결제 위젯을 불러오지 못했습니다.';
          setWidgetError(msg);
        }
      } finally {
        if (!cancelled) {
          setWidgetLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      widgetsRef.current = null;
    };
    // Re-init only when modal opens, clientKey changes, or user auth identity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, paymentConfig?.clientKey, user?.uid]);

  // Dynamically update amount when user clicks another credit package
  useEffect(() => {
    if (!isOpen || !widgetReady || !widgetsRef.current || !selectedPkg) return;
    widgetsRef.current
      .setAmount({
        currency: 'KRW',
        value: selectedPkg.priceKrw,
      })
      .catch(() => {});
  }, [isOpen, widgetReady, selectedPkg?.id, selectedPkg?.priceKrw]);

  if (!isOpen) return null;

  const handleCheckout = async () => {
    if (!selectedPkg) return;
    setWidgetError(null);

    if (!user) {
      await onRequestSignIn();
      return;
    }

    if (!widgetsRef.current || !widgetReady) {
      setWidgetError('결제 위젯이 아직 준비 중입니다. 잠시 후 다시 눌러주세요.');
      return;
    }

    setIsPaying(true);
    try {
      const idToken = await user.getIdToken();
      const orderRes = await fetch('/api/payments/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ packageId: selectedPkg.id }),
      });

      const orderData = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok || !orderData.orderId) {
        setWidgetError(orderData.message || '결제 주문 생성에 실패했습니다.');
        return;
      }

      await widgetsRef.current.setAmount({
        currency: 'KRW',
        value: Number(orderData.amount),
      });

      await widgetsRef.current.requestPayment({
        orderId: orderData.orderId,
        orderName: orderData.orderName,
        successUrl: `${window.location.origin}/payment/success`,
        failUrl: `${window.location.origin}/payment/fail`,
        customerEmail: orderData.customerEmail,
        customerName: orderData.customerName,
      });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'USER_CANCEL') {
        // User closed Toss payment window voluntarily — no error alert needed
        return;
      }
      const msg =
        (err as { message?: string })?.message || '결제 요청 중 오류가 발생했습니다.';
      setWidgetError(msg);
    } finally {
      setIsPaying(false);
    }
  };

  return (
    <div
      className="modal-backdrop credit-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="크레딧 충전"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPaying) onClose();
      }}
    >
      <div className="modal-card credit-modal-card">
        <div className="modal-header credit-modal-header">
          <div className="modal-title-group">
            <span className="credit-modal-icon">
              <Coins size={20} />
            </span>
            <div>
              <h2>AI 분석 크레딧 충전</h2>
              <p className="credit-modal-sub">
                매일 무료 3편 + 크레딧으로 신규 유튜브 요리를 무제한 분석하세요
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={isPaying}
            aria-label="닫기"
          >
            <X size={18} />
          </button>
        </div>

        <div className="credit-modal-body">
          {/* Mode + Current Wallet Status Strip */}
          <div className="wallet-status-bar">
            <div className="wallet-stat-item">
              <span className="wallet-stat-label">내 보유 크레딧</span>
              <strong className="wallet-stat-val">
                {user ? `${wallet?.credits ?? 0}회` : '로그인 필요'}
              </strong>
            </div>
            <div className="wallet-stat-divider" />
            <div className="wallet-stat-item">
              <span className="wallet-stat-label">오늘 무료 분석</span>
              <strong className="wallet-stat-val">
                {user && wallet
                  ? `${wallet.freeRemainingToday}/${wallet.freeLimitToday}회 남음`
                  : '하루 3회 무료'}
              </strong>
            </div>
            {paymentConfig && !paymentConfig.isLive && (
              <span className="toss-test-pill" title="토스페이먼츠 공식 테스트 결제 환경입니다">
                테스트 결제 모드 · 실제 출금 없음
              </span>
            )}
          </div>

          {/* Credit Package Cards */}
          <div className="credit-pkg-grid" role="radiogroup" aria-label="크레딧 상품 선택">
            {packages.map((pkg) => {
              const isSelected = selectedPkg?.id === pkg.id;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  className={`credit-pkg-card ${isSelected ? 'is-selected' : ''} ${pkg.popular ? 'is-popular' : ''}`}
                  onClick={() => setSelectedPackageId(pkg.id)}
                >
                  <div className="credit-pkg-top">
                    <span className={`credit-pkg-badge ${pkg.popular ? 'popular' : ''}`}>
                      {pkg.popular && <Sparkles size={11} />}
                      {pkg.badge}
                    </span>
                    <span className={`credit-pkg-radio ${isSelected ? 'checked' : ''}`}>
                      {isSelected && <Check size={12} strokeWidth={3} />}
                    </span>
                  </div>
                  <div className="credit-pkg-credits">
                    <strong>{pkg.credits}회</strong>
                    <span>분석권</span>
                  </div>
                  <div className="credit-pkg-price">
                    <strong>₩{pkg.priceKrw.toLocaleString('ko-KR')}</strong>
                    <span>편당 ₩{pkg.pricePerUse}</span>
                  </div>
                  <p className="credit-pkg-desc">{pkg.description}</p>
                </button>
              );
            })}
          </div>

          {/* Official Toss Payments v2 Payment Widget Area */}
          <div className="toss-widget-shell">
            <div className="toss-widget-header">
              <span>
                <CreditCard size={15} /> 토스페이먼츠 결제 수단
              </span>
              <span className="toss-secure-note">
                <ShieldCheck size={14} /> 카드 · 토스페이 · 카카오페이 · 네이버페이
              </span>
            </div>

            {widgetLoading && (
              <div className="toss-widget-loading">
                <Loader2 size={20} className="spin" />
                <span>토스페이먼츠 결제 위젯을 불러오는 중...</span>
              </div>
            )}

            <div id="toss-payment-method" className="toss-mount-box" />
            <div id="toss-agreement" className="toss-mount-box" />

            {widgetError && (
              <div className="toss-error-box" role="alert">
                {widgetError}
              </div>
            )}
          </div>

          {/* Recent Orders Accordion */}
          {user && wallet && wallet.orders.length > 0 && (
            <div className="credit-history-section">
              <button
                type="button"
                className="credit-history-toggle"
                onClick={() => setShowHistory((v) => !v)}
              >
                <Receipt size={14} />
                <span>최근 충전 내역 ({wallet.orders.length}건)</span>
              </button>
              {showHistory && (
                <ul className="credit-history-list">
                  {wallet.orders.map((ord) => (
                    <li key={ord.orderId} className="credit-history-row">
                      <div>
                        <strong>{ord.orderName}</strong>
                        <span>
                          {ord.method} ·{' '}
                          {ord.approvedAt
                            ? new Date(ord.approvedAt).toLocaleDateString('ko-KR')
                            : ''}
                          {!ord.isLive && ' (테스트)'}
                        </span>
                      </div>
                      <div className="credit-history-right">
                        <strong>₩{ord.amount.toLocaleString('ko-KR')}</strong>
                        {ord.receiptUrl && (
                          <a
                            href={ord.receiptUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="receipt-link"
                          >
                            영수증 <ExternalLink size={11} />
                          </a>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Sticky Checkout Footer */}
        <div className="credit-modal-footer">
          <div className="credit-footer-summary">
            <span className="credit-footer-label">
              {selectedPkg ? `${selectedPkg.name} (유효기간 없음)` : '상품 선택'}
            </span>
            <strong className="credit-footer-amount">
              ₩{(selectedPkg?.priceKrw ?? 0).toLocaleString('ko-KR')}
            </strong>
          </div>
          <button
            type="button"
            className="btn btn-primary credit-pay-btn"
            onClick={handleCheckout}
            disabled={isPaying || (!user ? false : !widgetReady)}
          >
            {isPaying ? (
              <>
                <Loader2 size={17} className="spin" />
                결제창 여는 중...
              </>
            ) : !user ? (
              <>
                <Lock size={16} />
                Google 로그인하고 결제하기
              </>
            ) : (
              <>
                <CreditCard size={17} />
                ₩{(selectedPkg?.priceKrw ?? 0).toLocaleString('ko-KR')} 결제하기
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
