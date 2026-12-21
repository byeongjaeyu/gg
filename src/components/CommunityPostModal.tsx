import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ChefHat,
  Clock,
  Flag,
  Loader2,
  MessageCircle,
  Pencil,
  Play,
  Send,
  Share2,
  ThumbsUp,
  Timer,
  Trash2,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import type { ChefProfile, CommunityComment, CommunityPost } from '../types';
import { formatTimerLabel } from '../utils/cooking';
import { formatRelativeKo } from '../utils/community';

const REPORT_REASONS = [
  '스팸 / 광고성 게시물',
  '욕설 / 비하 / 혐오 표현',
  '요리와 무관한 콘텐츠',
  '저작권 / 도용 의심',
  '기타',
];

interface CommunityPostModalProps {
  postId: string | null;
  initialPost?: CommunityPost | null;
  user: User | null;
  onRequestSignIn: () => Promise<unknown>;
  onClose: () => void;
  onPlayCookingMode: (post: CommunityPost) => void;
  onOpenChefProfile: (uid: string) => void;
  onEditPost: (post: CommunityPost) => void;
  onMutated: () => void;
  onOpenShortsKit?: (post: CommunityPost) => void;
}

export function CommunityPostModal({
  postId,
  initialPost,
  user,
  onRequestSignIn,
  onClose,
  onPlayCookingMode,
  onOpenChefProfile,
  onEditPost,
  onMutated,
  onOpenShortsKit,
}: CommunityPostModalProps) {
  const [post, setPost] = useState<CommunityPost | null>(initialPost || null);
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [authorProfile, setAuthorProfile] = useState<ChefProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [commentText, setCommentText] = useState<string>('');
  const [submittingComment, setSubmittingComment] = useState<boolean>(false);
  const [busyLike, setBusyLike] = useState<boolean>(false);
  const [busyFollow, setBusyFollow] = useState<boolean>(false);
  const [busyDelete, setBusyDelete] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    targetType: 'post' | 'comment';
    targetId: string;
    label: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState<string>(REPORT_REASONS[0]);
  const [reportDetail, setReportDetail] = useState<string>('');
  const [submittingReport, setSubmittingReport] = useState<boolean>(false);

  const loadDetail = useCallback(async () => {
    if (!postId) return;
    setLoading(true);
    try {
      const headers: Record<string, string> = {};
      if (user) {
        const token = await user.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(`/api/community/posts/${encodeURIComponent(postId)}`, { headers });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.post) {
        setPost(data.post as CommunityPost);
        setComments(Array.isArray(data.comments) ? (data.comments as CommunityComment[]) : []);
        setAuthorProfile(data.authorProfile || null);
      }
    } finally {
      setLoading(false);
    }
  }, [postId, user]);

  useEffect(() => {
    if (!postId) {
      setPost(null);
      setComments([]);
      setAuthorProfile(null);
      return;
    }
    if (initialPost && initialPost.id === postId) {
      setPost(initialPost);
    }
    void loadDetail();
  }, [postId, initialPost, loadDetail]);

  useEffect(() => {
    if (!postId) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [postId]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(t);
  }, [toast]);

  if (!postId) return null;

  const isOwnPost = Boolean(user && post && user.uid === post.authorId);

  const handleToggleLike = async () => {
    if (!post) return;
    if (!user) {
      await onRequestSignIn();
      return;
    }
    if (busyLike) return;
    setBusyLike(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/community/posts/${post.id}/like`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data.liked === 'boolean') {
        setPost((prev) =>
          prev
            ? { ...prev, viewerLiked: data.liked, likeCount: Number(data.likeCount ?? prev.likeCount) }
            : prev
        );
        onMutated();
      }
    } finally {
      setBusyLike(false);
    }
  };

  const handleToggleFollow = async () => {
    if (!post) return;
    if (!user) {
      await onRequestSignIn();
      return;
    }
    if (user.uid === post.authorId || busyFollow) return;
    setBusyFollow(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/users/${encodeURIComponent(post.authorId)}/follow`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data.following === 'boolean') {
        setPost((prev) => (prev ? { ...prev, viewerFollowingAuthor: data.following } : prev));
        setAuthorProfile((prev) =>
          prev ? { ...prev, followerCount: Number(data.followerCount ?? prev.followerCount) } : prev
        );
        onMutated();
      }
    } finally {
      setBusyFollow(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!post) return;
    if (!user) {
      await onRequestSignIn();
      return;
    }
    const trimmed = commentText.trim();
    if (!trimmed || submittingComment) return;
    setSubmittingComment(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/community/posts/${post.id}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ content: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.comment) {
        setComments((prev) => [...prev, data.comment as CommunityComment]);
        setPost((prev) =>
          prev ? { ...prev, commentCount: Number(data.commentCount ?? prev.commentCount + 1) } : prev
        );
        setCommentText('');
        onMutated();
      }
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!post || !user) return;
    const token = await user.getIdToken();
    const res = await fetch(`/api/community/posts/${post.id}/comments/${commentId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setPost((prev) =>
        prev
          ? { ...prev, commentCount: Number(data.commentCount ?? Math.max(0, prev.commentCount - 1)) }
          : prev
      );
      onMutated();
    }
  };

  const handleToggleCommentLike = async (commentId: string) => {
    if (!user) {
      await onRequestSignIn();
      return;
    }
    const token = await user.getIdToken();
    const res = await fetch(`/api/community/comments/${commentId}/like`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && typeof data.liked === 'boolean') {
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId
            ? { ...c, viewerLiked: data.liked, likeCount: Number(data.likeCount ?? c.likeCount) }
            : c
        )
      );
    }
  };

  const handleDeletePost = async () => {
    if (!post || !user || !isOwnPost || busyDelete) return;
    if (!window.confirm('이 레시피 글을 삭제하시겠습니까?')) return;
    setBusyDelete(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/community/posts/${post.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        onMutated();
        onClose();
      }
    } finally {
      setBusyDelete(false);
    }
  };

  const handleCopyShareLink = () => {
    if (!post) return;
    const url = `${window.location.origin}/c/${post.id}`;
    navigator.clipboard
      ?.writeText(url)
      .then(() => setToast('게시글 공유 링크를 복사했습니다!'))
      .catch(() => setToast(url));
  };

  const handleStartReport = async (
    targetType: 'post' | 'comment',
    targetId: string,
    label: string
  ) => {
    if (!user) {
      await onRequestSignIn();
      return;
    }
    setReportReason(REPORT_REASONS[0]);
    setReportDetail('');
    setReportTarget({ targetType, targetId, label });
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !reportTarget || submittingReport) return;
    setSubmittingReport(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/community/reports', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          targetType: reportTarget.targetType,
          targetId: reportTarget.targetId,
          reason: reportReason,
          detail: reportDetail.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      setToast(data.message || (res.ok ? '신고가 접수되었습니다.' : '신고 접수에 실패했습니다.'));
      if (res.ok || res.status === 409) {
        setReportTarget(null);
      }
    } finally {
      setSubmittingReport(false);
    }
  };

  return (
    <div
      className="modal-backdrop credit-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={post?.title || '레시피 상세'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card post-detail-modal">
        <div className="modal-header credit-modal-header">
          <div className="modal-title-group">
            <span className="meta-badge category">{post?.category || '레시피'}</span>
            <h2 style={{ margin: 0, fontSize: '1.08rem' }}>{post?.title || '레시피 불러오는 중'}</h2>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {post && (
              <button
                type="button"
                className="icon-btn"
                onClick={handleCopyShareLink}
                title="공유 링크 복사"
                aria-label="공유 링크 복사"
              >
                <Share2 size={16} />
              </button>
            )}
            <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
              <X size={18} />
            </button>
          </div>
        </div>

        {toast && <div className="post-detail-toast">{toast}</div>}

        <div className="post-detail-body">
          {!post && loading ? (
            <div className="community-empty-box">
              <Loader2 size={24} className="spin" />
              <p>레시피를 불러오는 중...</p>
            </div>
          ) : post ? (
            <>
              {/* Author + Follow Strip */}
              <div className="post-detail-author-row">
                <button
                  type="button"
                  className="comm-author-btn"
                  onClick={() => onOpenChefProfile(post.authorId)}
                >
                  {post.authorPhotoURL ? (
                    <img src={post.authorPhotoURL} alt="" className="comm-avatar lg" />
                  ) : (
                    <span className="comm-avatar-fallback lg">
                      {(post.authorName || '셰').slice(0, 1)}
                    </span>
                  )}
                  <div className="comm-author-meta">
                    <strong>{post.authorName}</strong>
                    <span>
                      팔로워 {authorProfile?.followerCount ?? 0} · {formatRelativeKo(post.createdAt)}
                    </span>
                  </div>
                </button>

                <div className="post-detail-author-actions">
                  {isOwnPost ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-ghost compact"
                        onClick={() => onEditPost(post)}
                      >
                        <Pencil size={13} /> 수정
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost compact danger-text"
                        onClick={() => void handleDeletePost()}
                        disabled={busyDelete}
                      >
                        <Trash2 size={13} /> 삭제
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={`comm-follow-btn ${post.viewerFollowingAuthor ? 'is-following' : ''}`}
                        onClick={() => void handleToggleFollow()}
                        disabled={busyFollow}
                      >
                        {post.viewerFollowingAuthor ? (
                          <>
                            <UserCheck size={14} /> 팔로잉
                          </>
                        ) : (
                          <>
                            <UserPlus size={14} /> 팔로우
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        className="icon-btn-subtle danger"
                        onClick={() => void handleStartReport('post', post.id, `게시글: ${post.title}`)}
                        title="게시글 신고"
                        aria-label="게시글 신고"
                      >
                        <Flag size={14} />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {reportTarget && (
                <form className="report-inline-card" onSubmit={handleSubmitReport}>
                  <div className="report-inline-head">
                    <strong>
                      <Flag size={14} /> 신고하기 ({reportTarget.label})
                    </strong>
                    <button
                      type="button"
                      className="icon-btn-subtle"
                      onClick={() => setReportTarget(null)}
                      aria-label="신고 취소"
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <div className="report-reason-pills">
                    {REPORT_REASONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        className={`report-reason-pill ${reportReason === r ? 'is-active' : ''}`}
                        onClick={() => setReportReason(r)}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    className="composer-input"
                    value={reportDetail}
                    onChange={(e) => setReportDetail(e.target.value)}
                    placeholder="추가 설명이 있다면 적어주세요 (선택, 최대 300자)"
                    maxLength={300}
                  />
                  <div className="report-inline-actions">
                    <button
                      type="button"
                      className="btn btn-ghost compact"
                      onClick={() => setReportTarget(null)}
                    >
                      취소
                    </button>
                    <button
                      type="submit"
                      className="btn btn-primary compact"
                      disabled={submittingReport}
                    >
                      {submittingReport ? '접수 중...' : '신고 접수'}
                    </button>
                  </div>
                </form>
              )}

              {post.coverImage && (
                <div className="post-detail-cover">
                  <img src={post.coverImage} alt={post.title} />
                </div>
              )}

              <p className="post-detail-summary">{post.summary}</p>

              <div className="post-detail-meta-bar">
                <span>{post.baseServings}인분 기준</span>
                <span>
                  <Clock size={13} /> 약 {post.prepMinutes}분
                </span>
                <span>난이도 {post.difficulty}</span>
                <span>총 {post.steps.length}단계</span>
              </div>

              {/* Action Hero Row */}
              <div className="post-detail-cta-row">
                <button
                  type="button"
                  className="btn btn-primary post-detail-play-btn"
                  onClick={() => onPlayCookingMode(post)}
                >
                  <Play size={17} />
                  <span>전체화면 원터치 요리 시작</span>
                </button>
                <button
                  type="button"
                  className={`btn post-detail-like-btn ${post.viewerLiked ? 'is-liked' : 'btn-ghost'}`}
                  onClick={() => void handleToggleLike()}
                  disabled={busyLike}
                  aria-pressed={Boolean(post.viewerLiked)}
                >
                  <ThumbsUp size={16} />
                  <span>추천 {post.likeCount}</span>
                </button>
                {onOpenShortsKit && (
                  <button
                    type="button"
                    className="btn btn-secondary post-detail-shorts-btn"
                    onClick={() => onOpenShortsKit(post)}
                  >
                    <Video size={15} />
                    <span>쇼츠 키트</span>
                  </button>
                )}
              </div>

              {/* Ingredients & Steps Preview */}
              <div className="post-detail-preview-grid">
                <div className="post-detail-box">
                  <h3>
                    <ChefHat size={15} /> 재료 ({post.ingredients.length})
                  </h3>
                  <ul className="post-detail-ing-list">
                    {post.ingredients.map((ing, i) => (
                      <li key={i}>
                        <span>{ing.name}</span>
                        <strong>
                          {ing.amount !== null ? `${ing.amount}${ing.unit}` : ing.unit || '적당량'}
                        </strong>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="post-detail-box">
                  <h3>조리 순서 미리보기</h3>
                  <ol className="post-detail-step-list">
                    {post.steps.map((s) => (
                      <li key={s.order}>
                        <div className="post-detail-step-head">
                          <strong>
                            {s.order}. {s.title}
                          </strong>
                          {s.timerSeconds && s.timerSeconds > 0 && (
                            <span className="mini-timer-chip">
                              <Timer size={11} /> {formatTimerLabel(s.timerSeconds)}
                            </span>
                          )}
                        </div>
                        <p>{s.instruction}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>

              {/* Comments Section */}
              <div className="post-comments-section">
                <h3 className="post-comments-heading">
                  <MessageCircle size={16} /> 댓글 ({post.commentCount})
                </h3>

                <form className="comment-form" onSubmit={handleAddComment}>
                  <input
                    type="text"
                    className="composer-input"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder={
                      user
                        ? '요리 후기나 꿀팁 댓글을 남겨보세요...'
                        : 'Google 로그인 후 댓글을 남길 수 있어요'
                    }
                    maxLength={500}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary compact"
                    disabled={submittingComment || (Boolean(user) && !commentText.trim())}
                  >
                    {submittingComment ? <Loader2 size={14} className="spin" /> : <Send size={14} />}
                    <span>등록</span>
                  </button>
                </form>

                {comments.length === 0 ? (
                  <p className="comments-empty">
                    아직 댓글이 없어요. 첫 번째 요리 후기를 남겨보세요!
                  </p>
                ) : (
                  <ul className="comment-list">
                    {comments.map((c) => {
                      const canDelete = Boolean(
                        user && (user.uid === c.authorId || user.uid === post.authorId)
                      );
                      return (
                        <li key={c.id} className="comment-item">
                          <div className="comment-item-top">
                            <button
                              type="button"
                              className="comm-author-btn sm"
                              onClick={() => onOpenChefProfile(c.authorId)}
                            >
                              {c.authorPhotoURL ? (
                                <img src={c.authorPhotoURL} alt="" className="comm-avatar sm" />
                              ) : (
                                <span className="comm-avatar-fallback sm">
                                  {(c.authorName || '셰').slice(0, 1)}
                                </span>
                              )}
                              <strong>{c.authorName}</strong>
                              <span className="comment-time">{formatRelativeKo(c.createdAt)}</span>
                            </button>

                            <div className="comment-item-actions">
                              <button
                                type="button"
                                className={`comment-like-btn ${c.viewerLiked ? 'is-liked' : ''}`}
                                onClick={() => void handleToggleCommentLike(c.id)}
                                aria-pressed={Boolean(c.viewerLiked)}
                              >
                                <ThumbsUp size={12} />
                                <span>{c.likeCount}</span>
                              </button>
                              {(!user || user.uid !== c.authorId) && (
                                <button
                                  type="button"
                                  className="icon-btn-subtle"
                                  onClick={() =>
                                    void handleStartReport(
                                      'comment',
                                      c.id,
                                      `${c.authorName}님의 댓글`
                                    )
                                  }
                                  title="댓글 신고"
                                  aria-label="댓글 신고"
                                >
                                  <Flag size={12} />
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  className="icon-btn-subtle danger"
                                  onClick={() => void handleDeleteComment(c.id)}
                                  aria-label="댓글 삭제"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="comment-content">{c.content}</p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          ) : (
            <div className="community-empty-box">
              <p>레시피를 찾을 수 없습니다.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
