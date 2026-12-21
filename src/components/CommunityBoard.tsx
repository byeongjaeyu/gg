import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ChefHat,
  Clock,
  Flame,
  Loader2,
  MessageCircle,
  PenSquare,
  Play,
  ThumbsUp,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import type { CommunityPost } from '../types';
import { COMMUNITY_CATEGORIES, formatRelativeKo } from '../utils/community';

interface CommunityBoardProps {
  user: User | null;
  refreshNonce: number;
  onRequestSignIn: () => Promise<unknown>;
  onOpenComposer: () => void;
  onOpenPostDetail: (post: CommunityPost) => void;
  onPlayCookingMode: (post: CommunityPost) => void;
  onOpenChefProfile: (uid: string) => void;
  onExternalPostsSync?: (posts: CommunityPost[]) => void;
}

export function CommunityBoard({
  user,
  refreshNonce,
  onRequestSignIn,
  onOpenComposer,
  onOpenPostDetail,
  onPlayCookingMode,
  onOpenChefProfile,
  onExternalPostsSync,
}: CommunityBoardProps) {
  const [feed, setFeed] = useState<'all' | 'following' | 'mine'>('all');
  const [sort, setSort] = useState<'latest' | 'popular'>('latest');
  const [category, setCategory] = useState<string>('전체');
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [busyLikeId, setBusyLikeId] = useState<string | null>(null);
  const [busyFollowUid, setBusyFollowUid] = useState<string | null>(null);

  const fetchPosts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers: Record<string, string> = {};
      if (user) {
        const token = await user.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      }
      const params = new URLSearchParams({ feed, sort, category });
      const res = await fetch(`/api/community/posts?${params.toString()}`, { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || '게시글을 불러오지 못했습니다.');
        return;
      }
      const list = Array.isArray(data.posts) ? (data.posts as CommunityPost[]) : [];
      setPosts(list);
      onExternalPostsSync?.(list);
    } catch {
      setError('네트워크 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  }, [user, feed, sort, category, onExternalPostsSync]);

  useEffect(() => {
    void fetchPosts();
  }, [fetchPosts, refreshNonce]);

  const handleToggleLike = async (post: CommunityPost) => {
    if (!user) {
      await onRequestSignIn();
      return;
    }
    if (busyLikeId) return;
    setBusyLikeId(post.id);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/community/posts/${post.id}/like`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data.liked === 'boolean') {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === post.id
              ? { ...p, viewerLiked: data.liked, likeCount: Number(data.likeCount ?? p.likeCount) }
              : p
          )
        );
      }
    } finally {
      setBusyLikeId(null);
    }
  };

  const handleToggleFollow = async (authorId: string) => {
    if (!user) {
      await onRequestSignIn();
      return;
    }
    if (user.uid === authorId || busyFollowUid) return;
    setBusyFollowUid(authorId);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/users/${encodeURIComponent(authorId)}/follow`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data.following === 'boolean') {
        setPosts((prev) =>
          prev.map((p) =>
            p.authorId === authorId ? { ...p, viewerFollowingAuthor: data.following } : p
          )
        );
      }
    } finally {
      setBusyFollowUid(null);
    }
  };

  return (
    <section className="community-section" aria-label="레시피 커뮤니티 게시판">
      {/* Editorial Community Hero */}
      <div className="community-hero">
        <div className="community-hero-copy">
          <span className="community-kicker">COMMUNITY · 원터치 레시피 공유</span>
          <h1>나만의 레시피를 원터치 스텝으로 공유하세요</h1>
          <p>
            단계별 계량과 타이머를 직접 정리해 올리고, 좋아하는 셰프를 팔로우하며 댓글과 추천을
            나눠보세요.
          </p>
        </div>
        <div className="community-hero-actions">
          <button
            type="button"
            className="btn btn-primary community-write-btn"
            onClick={async () => {
              if (!user) {
                await onRequestSignIn();
                return;
              }
              onOpenComposer();
            }}
          >
            <PenSquare size={17} />
            <span>내 레시피 올리기</span>
          </button>
          {user && (
            <button
              type="button"
              className="btn btn-ghost compact"
              onClick={() => onOpenChefProfile(user.uid)}
            >
              <ChefHat size={15} />
              <span>내 셰프 프로필</span>
            </button>
          )}
        </div>
      </div>

      {/* Feed + Sort Controls */}
      <div className="community-toolbar">
        <div className="community-feed-tabs" role="tablist" aria-label="피드 선택">
          <button
            type="button"
            role="tab"
            aria-selected={feed === 'all'}
            className={`comm-tab-pill ${feed === 'all' ? 'is-active' : ''}`}
            onClick={() => setFeed('all')}
          >
            전체 레시피
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={feed === 'following'}
            className={`comm-tab-pill ${feed === 'following' ? 'is-active' : ''}`}
            onClick={() => setFeed('following')}
          >
            <Users size={14} /> 팔로잉
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={feed === 'mine'}
            className={`comm-tab-pill ${feed === 'mine' ? 'is-active' : ''}`}
            onClick={() => setFeed('mine')}
          >
            내 글
          </button>
        </div>

        <div className="community-sort-group" aria-label="정렬">
          <button
            type="button"
            className={`comm-sort-btn ${sort === 'latest' ? 'is-active' : ''}`}
            onClick={() => setSort('latest')}
          >
            최신순
          </button>
          <button
            type="button"
            className={`comm-sort-btn ${sort === 'popular' ? 'is-active' : ''}`}
            onClick={() => setSort('popular')}
          >
            <Flame size={13} /> 추천순
          </button>
        </div>
      </div>

      {/* Category Filter Strip */}
      <div className="category-pills community-cats">
        {COMMUNITY_CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`cat-pill ${category === cat ? 'is-active' : ''}`}
            onClick={() => setCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {error && (
        <div className="inline-error" role="alert" style={{ marginBottom: 16 }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="community-empty-box">
          <Loader2 size={24} className="spin" />
          <p>레시피 게시판을 불러오는 중...</p>
        </div>
      ) : (feed === 'following' || feed === 'mine') && !user ? (
        <div className="community-empty-box">
          <Users size={30} />
          <h3>로그인이 필요해요</h3>
          <p>
            {feed === 'following'
              ? '팔로우한 셰프들의 새 레시피를 모아보려면 Google 로그인을 해주세요.'
              : '내가 올린 레시피를 관리하려면 Google 로그인을 해주세요.'}
          </p>
          <button type="button" className="btn btn-primary" onClick={() => void onRequestSignIn()}>
            Google로 로그인
          </button>
        </div>
      ) : posts.length === 0 ? (
        <div className="community-empty-box">
          <ChefHat size={32} />
          <h3>
            {feed === 'following'
              ? '아직 팔로우한 셰프의 레시피가 없어요'
              : feed === 'mine'
                ? '아직 올린 레시피가 없어요'
                : '해당 카테고리의 레시피가 아직 없어요'}
          </h3>
          <p>
            {feed === 'following'
              ? '전체 레시피에서 마음에 드는 셰프를 팔로우해 보세요!'
              : '첫 번째 원터치 레시피를 직접 올려 공유해 보세요.'}
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (feed === 'following') setFeed('all');
              else onOpenComposer();
            }}
          >
            {feed === 'following' ? '전체 레시피 구경하기' : '첫 레시피 올리기'}
          </button>
        </div>
      ) : (
        <div className="community-grid">
          {posts.map((post) => {
            const isOwn = user?.uid === post.authorId;
            return (
              <article key={post.id} className="comm-card">
                {/* Author Header + Follow */}
                <div className="comm-card-author-bar">
                  <button
                    type="button"
                    className="comm-author-btn"
                    onClick={() => onOpenChefProfile(post.authorId)}
                  >
                    {post.authorPhotoURL ? (
                      <img src={post.authorPhotoURL} alt="" className="comm-avatar" />
                    ) : (
                      <span className="comm-avatar-fallback">
                        {(post.authorName || '셰').slice(0, 1)}
                      </span>
                    )}
                    <div className="comm-author-meta">
                      <strong>{post.authorName}</strong>
                      <span>{formatRelativeKo(post.createdAt)}</span>
                    </div>
                  </button>

                  {!isOwn && (
                    <button
                      type="button"
                      className={`comm-follow-btn ${post.viewerFollowingAuthor ? 'is-following' : ''}`}
                      onClick={() => void handleToggleFollow(post.authorId)}
                      disabled={busyFollowUid === post.authorId}
                    >
                      {post.viewerFollowingAuthor ? (
                        <>
                          <UserCheck size={13} /> 팔로잉
                        </>
                      ) : (
                        <>
                          <UserPlus size={13} /> 팔로우
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Cover Visual (clickable -> Post Detail) */}
                <div
                  className="comm-card-cover"
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpenPostDetail(post)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenPostDetail(post);
                    }
                  }}
                >
                  {post.coverImage ? (
                    <img src={post.coverImage} alt={post.title} loading="lazy" />
                  ) : (
                    <div className={`comm-cover-fallback cat-${post.category}`}>
                      <ChefHat size={34} />
                      <span>{post.steps.length}단계 원터치 레시피</span>
                    </div>
                  )}
                  <span className="thumb-badge">{post.category}</span>
                  <span className="thumb-servings-badge">{post.baseServings}인분 기준</span>
                </div>

                {/* Body */}
                <div className="comm-card-body" onClick={() => onOpenPostDetail(post)}>
                  <h3 className="comm-card-title">{post.title}</h3>
                  <p className="comm-card-summary">{post.summary}</p>
                  <div className="comm-card-meta">
                    <span>
                      <Clock size={13} /> {post.prepMinutes}분
                    </span>
                    <span>난이도 {post.difficulty}</span>
                    <span>재료 {post.ingredients.length} · {post.steps.length}단계</span>
                  </div>
                </div>

                {/* Social + One-Touch Launch Footer */}
                <div className="comm-card-footer">
                  <div className="comm-social-actions">
                    <button
                      type="button"
                      className={`comm-action-btn ${post.viewerLiked ? 'is-liked' : ''}`}
                      onClick={() => void handleToggleLike(post)}
                      disabled={busyLikeId === post.id}
                      aria-pressed={Boolean(post.viewerLiked)}
                    >
                      <ThumbsUp size={14} />
                      <span>추천 {post.likeCount}</span>
                    </button>
                    <button
                      type="button"
                      className="comm-action-btn"
                      onClick={() => onOpenPostDetail(post)}
                    >
                      <MessageCircle size={14} />
                      <span>댓글 {post.commentCount}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    className="btn btn-primary compact comm-cook-btn"
                    onClick={() => onPlayCookingMode(post)}
                  >
                    <Play size={13} />
                    <span>원터치 요리</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
