import { Pause, Play, Plus, RotateCcw, Timer, X } from 'lucide-react';
import type { ActiveTimer } from '../types';
import { formatSeconds } from '../utils/cooking';

interface TimerDockProps {
  timers: ActiveTimer[];
  onToggle: (id: string) => void;
  onAddMinute: (id: string) => void;
  onReset: (id: string) => void;
  onRemove: (id: string) => void;
}

export function TimerDock({
  timers,
  onToggle,
  onAddMinute,
  onReset,
  onRemove,
}: TimerDockProps) {
  if (timers.length === 0) return null;

  return (
    <aside className="timer-dock" aria-label="실행 중인 쿠킹 타이머">
      <div className="timer-dock-inner">
        {timers.map((timer) => {
          const progress =
            timer.totalSeconds > 0
              ? ((timer.totalSeconds - timer.remainingSeconds) / timer.totalSeconds) * 100
              : 100;
          return (
            <div
              key={timer.id}
              className={`timer-chip ${timer.finished ? 'is-finished' : ''} ${timer.running ? 'is-running' : ''}`}
            >
              <div className="timer-chip-top">
                <span className="timer-chip-label">
                  <Timer size={15} />
                  {timer.label}
                </span>
                <button
                  type="button"
                  className="icon-btn-subtle"
                  onClick={() => onRemove(timer.id)}
                  aria-label={`${timer.label} 타이머 닫기`}
                >
                  <X size={15} />
                </button>
              </div>
              <div className="timer-chip-main">
                <span className="timer-readout">
                  {timer.finished ? '완료!' : formatSeconds(timer.remainingSeconds)}
                </span>
                <div className="timer-chip-actions">
                  {!timer.finished && (
                    <button
                      type="button"
                      className="timer-action-btn primary"
                      onClick={() => onToggle(timer.id)}
                      aria-label={timer.running ? '일시정지' : '재개'}
                    >
                      {timer.running ? <Pause size={14} /> : <Play size={14} />}
                    </button>
                  )}
                  <button
                    type="button"
                    className="timer-action-btn"
                    onClick={() => onAddMinute(timer.id)}
                    title="+1분 추가"
                  >
                    <Plus size={13} />
                    1분
                  </button>
                  <button
                    type="button"
                    className="timer-action-btn"
                    onClick={() => onReset(timer.id)}
                    aria-label="타이머 초기화"
                  >
                    <RotateCcw size={13} />
                  </button>
                </div>
              </div>
              <div className="timer-progress-track">
                <div
                  className="timer-progress-bar"
                  style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
