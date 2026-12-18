import { useState } from 'react';
import { ExternalLink, KeyRound, ShieldCheck, Trash2, X } from 'lucide-react';

interface ApiKeyModalProps {
  isOpen: boolean;
  currentKey: string;
  hasServerKey: boolean;
  onSave: (key: string) => void;
  onClear: () => void;
  onClose: () => void;
}

export function ApiKeyModal({
  isOpen,
  currentKey,
  hasServerKey,
  onSave,
  onClear,
  onClose,
}: ApiKeyModalProps) {
  const [draft, setDraft] = useState(currentKey);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft.trim());
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="apikey-title">
      <div className="modal-card">
        <div className="modal-header">
          <div className="modal-title-row">
            <KeyRound size={20} className="accent-icon" />
            <h2 id="apikey-title">Gemini API 키 설정</h2>
          </div>
          <button type="button" className="icon-btn-subtle" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        <p className="modal-desc">
          이미 캐시된 레시피는 키 없이 무료로 열 수 있습니다. 새로운 유튜브 요리 영상을 분석할 때
          본인의 Google AI Studio 키를 사용합니다.
        </p>

        {hasServerKey && !currentKey && (
          <div className="notice-pill success">
            <ShieldCheck size={16} />
            <span>기본 분석 키가 연결되어 있습니다. 개인 키를 입력하면 우선 사용됩니다.</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="modal-form">
          <label htmlFor="gemini-api-key-input" className="field-label">
            Google AI Studio API 키
          </label>
          <input
            id="gemini-api-key-input"
            type="password"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="AIza..."
            autoComplete="off"
            className="text-input"
          />
          <p className="field-hint">
            키는 현재 브라우저에만 보관되며 저장소에 기록되지 않습니다. (10분 영상 기준 2.5 Flash-Lite 약 9원)
          </p>

          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="external-helper-link"
          >
            Google AI Studio에서 API 키 발급받기
            <ExternalLink size={14} />
          </a>

          <div className="modal-footer">
            {currentKey && (
              <button
                type="button"
                className="btn btn-ghost danger"
                onClick={() => {
                  setDraft('');
                  onClear();
                  onClose();
                }}
              >
                <Trash2 size={15} />
                키 삭제
              </button>
            )}
            <div className="modal-footer-right">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                취소
              </button>
              <button type="submit" className="btn btn-primary">
                저장하기
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
