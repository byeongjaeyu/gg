import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChefHat,
  Clock,
  Copy,
  Flame,
  Loader2,
  Play,
  Search,
  Share2,
  Sparkles,
  Users,
  Video,
} from 'lucide-react';
import type { CommunityPost, Recipe } from '../types';
import { communityPostToRecipe } from '../utils/community';

export interface ShortsFeedItem {
  kind: 'community' | 'youtube';
  id: string;
  title: string;
  summary: string;
  category: string;
  authorName: string;
  prepMinutes: number;
  baseServings: number;
  difficulty: string;
  thumbnailUrl: string;
  stepCount: number;
  ingredientCount: number;
  likeCount: number;
  commentCount: number;
  sharePath: string;
  createdAt: string;
  post?: CommunityPost;
  recipe?: Recipe;
}

interface ShortsLinkHubProps {
  onGoHome: () => void;
  onPlayRecipe: (recipe: Recipe, communityPost?: CommunityPost) => void;
  onOpenShortsKit?: (recipe: Recipe, shareUrl: string) => void;
}

type ShortsFilter = 'all' | 'fast' | 'community' | 'youtube';

export function ShortsLinkHub({
  onGoHome,
  onPlayRecipe,
  onOpenShortsKit,
}: ShortsLinkHubProps) {
  const [items, setItems] = useState<ShortsFeedItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [query, setQuery] = useState<string>('');
  const [filter, setFilter] = useState<ShortsFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/shorts/feed');
      const data = await res.json().catch(() => ({}));
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === 'fast' && item.prepMinutes > 12) return false;
      if (filter === 'community' && item.kind !== 'community') return false;
      if (filter === 'youtube' && item.kind !== 'youtube') return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.authorName.toLowerCase().includes(q)
      );
    });
  }, [items, filter, query]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const toPlayableRecipe = (item: ShortsFeedItem): Recipe | null => {
    if (item.kind === 'community' && item.post) {
      return communityPostToRecipe(item.post);
    }
    if (item.kind === 'youtube' && item.recipe) {
      return item.recipe;
    }
    return null;
  };

  const origin =
    typeof window !== 'undefined' && window.location.hostname === 'cook.heesoo.online'
      ? 'https://cook.heesoo.online'
      : 'https://cook.heesoo.online';

  return (
    <div className="shorts-hub-shell">
      <div className="shorts-hub-container">
        {/* Top Profile / Link-in-Bio Hero */}
        <header className="shorts-hub-hero">
          <div className="shorts-hub-avatar-wrap">
            <img
              src="/pixel-art/heesu/win_0.png"
              alt="셰프 희수"
              className="shorts-hub-avatar"
            />
            <span className="shorts-hub-live-badge">SHORTS HUB</span>
          </div>

          <h1 className="shorts-hub-title">쿡컷 CookCut 레시피 모음</h1>
          <p className="shorts-hub-subtitle">
            쇼츠·릴스에서 본 그 요리! <strong>인분 자동 계량 · 원터치 타이머 · 재료 바로 담기</strong>로
            지금 바로 따라 만들어 보세요.
          </p>

          <div className="shorts-hub-hero-actions">
            <button type="button" className="btn btn-primary" onClick={onGoHome}>
              <Sparkles size={16} />
              내 유튜브 요리 영상 변환하기
              <ArrowRight size={15} />
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => void copyText('bio', `${origin}/shorts`)}
            >
              {copiedId === 'bio' ? <Check size={15} /> : <Share2 size={15} />}
              {copiedId === 'bio' ? '프로필 링크 복사됨!' : '허브 링크 복사'}
            </button>
          </div>
        </header>

        {/* Search & Quick Filter Bar */}
        <section className="shorts-hub-controls" aria-label="레시피 필터">
          <div className="shorts-hub-search">
            <Search size={16} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="쇼츠에서 본 요리 이름 검색 (예: 계란밥, 우동, 볶음밥)"
            />
          </div>

          <div className="shorts-hub-pills">
            {(
              [
                { id: 'all', label: `전체 (${items.length})` },
                { id: 'fast', label: '10분 초간단' },
                { id: 'community', label: '커뮤니티 레시피' },
                { id: 'youtube', label: '유튜브 AI 정리' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                className={`shorts-pill-btn ${filter === f.id ? 'is-active' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </section>

        {/* Recipe Link-in-Bio Cards */}
        {loading ? (
          <div className="community-empty-box">
            <Loader2 size={26} className="spin" />
            <p>쇼츠 레시피 목록을 불러오는 중...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="community-empty-box">
            <ChefHat size={30} />
            <h3>일치하는 레시피가 없습니다</h3>
            <p>검색어를 지우거나 홈에서 원하는 유튜브 요리 영상을 바로 변환해 보세요!</p>
            <button type="button" className="btn btn-primary compact" onClick={onGoHome}>
              유튜브 요리 변환하러 가기
            </button>
          </div>
        ) : (
          <div className="shorts-hub-list">
            {filtered.map((item) => {
              const playable = toPlayableRecipe(item);
              const fullShareUrl = `${origin}${item.sharePath}`;
              return (
                <article key={`${item.kind}-${item.id}`} className="shorts-hub-card">
                  <div
                    className="shorts-hub-card-top"
                    onClick={() => {
                      if (playable) onPlayRecipe(playable, item.post);
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && playable) {
                        onPlayRecipe(playable, item.post);
                      }
                    }}
                  >
                    {item.thumbnailUrl ? (
                      <img
                        src={item.thumbnailUrl}
                        alt={item.title}
                        className="shorts-hub-thumb"
                        loading="lazy"
                      />
                    ) : (
                      <div className="shorts-hub-thumb-fallback">
                        <ChefHat size={26} />
                        <span>{item.category}</span>
                      </div>
                    )}

                    <div className="shorts-hub-card-info">
                      <div className="shorts-hub-meta-row">
                        <span className="meta-badge category">{item.category}</span>
                        <span className="shorts-hub-kind-tag">
                          {item.kind === 'community' ? '셰프 레시피' : 'YouTube AI'}
                        </span>
                      </div>
                      <h2 className="shorts-hub-card-title">{item.title}</h2>
                      <p className="shorts-hub-card-summary">{item.summary}</p>
                      <div className="shorts-hub-stats">
                        <span>
                          <Users size={12} /> {item.baseServings}인분
                        </span>
                        <span>
                          <Clock size={12} /> 약 {item.prepMinutes}분
                        </span>
                        <span>
                          <Flame size={12} /> {item.stepCount}단계 · 재료 {item.ingredientCount}개
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="shorts-hub-card-actions">
                    <button
                      type="button"
                      className="btn btn-primary compact shorts-play-btn"
                      onClick={() => {
                        if (playable) onPlayRecipe(playable, item.post);
                      }}
                      disabled={!playable}
                    >
                      <Play size={14} />
                      원터치 요리 시작
                    </button>
                    {onOpenShortsKit && (
                      <button
                        type="button"
                        className="btn btn-secondary compact"
                        onClick={() => {
                          if (playable) onOpenShortsKit(playable, fullShareUrl);
                        }}
                        disabled={!playable}
                      >
                        <Video size={14} />
                        쇼츠 키트
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost compact"
                      onClick={() => void copyText(item.id, fullShareUrl)}
                      aria-label="레시피 링크 복사"
                    >
                      {copiedId === item.id ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedId === item.id ? '복사됨' : '링크 공유'}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <footer className="shorts-hub-footer">
          <p>
            {onOpenShortsKit ? (
              <>
                관리자 모드 · 프로필 링크: <code>cook.heesoo.online/shorts</code>
              </>
            ) : (
              '쿡컷 CookCut · 유튜브 잡담 컷! 실전 요리 모드'
            )}
          </p>
          <button type="button" className="text-link-btn" onClick={onGoHome}>
            쿡컷 전체 서비스 열기 →
          </button>
        </footer>
      </div>
    </div>
  );
}
