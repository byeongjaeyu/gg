import type { User } from 'firebase/auth';
import { Video, X } from 'lucide-react';
import type { Recipe } from '../types';
import { ShortsStudioWorkbench } from './ShortsStudioWorkbench';

interface ShortsKitModalProps {
  recipe: Recipe;
  shareUrl: string;
  user: User | null;
  onClose: () => void;
}

export function ShortsKitModal({ recipe, shareUrl, user, onClose }: ShortsKitModalProps) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card credit-modal-card shorts-kit-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="쇼츠 원클릭 제작 스튜디오"
      >
        <div className="credit-modal-header">
          <div className="credit-modal-title-group">
            <span className="credit-modal-icon">
              <Video size={20} />
            </span>
            <div>
              <h2>쇼츠 원클릭 제작 스튜디오</h2>
              <p>{recipe.title}</p>
            </div>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        <div className="credit-modal-body shorts-kit-body">
          <ShortsStudioWorkbench recipe={recipe} shareUrl={shareUrl} user={user} />
        </div>
      </div>
    </div>
  );
}
