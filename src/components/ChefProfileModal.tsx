import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ChefHat,
  Clock,
  Loader2,
  MessageCircle,
  Pencil,
  ThumbsUp,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type { ChefProfile, CommunityPost } from '../types';

interface ChefProfileModalProps {
  uid: string | null;
  user: User | null;
  onRequestSignIn: () => Promise<unknown>;
  onClose: () => void;
  onSelectPost: (post: CommunityPost) => void;
  onFollowChanged: () => void;
}

export function ChefProfileModal({
  uid,
  user,
  onRequestSignIn,
  onClose,
  onSelectPost,
  onFollowChanged,
}: ChefProfileModalProps) {
  const [profile, setProfile] = useState<ChefProfile | null>(null);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [following, setFollowing] = useState<boolean>(false);
  const [isSelf, setIsSelf] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [busyFollow, setBusyFollow] = useState<boolean>(false);

  const [editingBio, setEditingBio] = useState<boolean>(false);
  const [draftName, setDraftName] = useState<string>('');
  const [draftBio, setDraftBio] = useState<string>('');
  const [savingProfile, setSavingProfile] = useState<boolean>(false);

  const loadProfile = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    try {
      const headers: Record<string, string> = {};
      if (user) {
        const token = await user.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(`/api/users/${encodeURIComponent(uid)}/profile`, { headers });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.profile) {
        const p = data.profile as ChefProfile;
        setProfile(p);
        setPosts(Array.isArray(data.posts) ? (data.posts as CommunityPost[]) : []);
        setFollowing(Boolean(data.viewerFollowing));
        setIsSelf(Boolean(data.isSelf));
        setDraftName(p.displayName || '');
        setDraftBio(p.bio || '');
      }
    } finally {
      setLoading(false);
    }
  }, [uid, user]);

  useEffect(() => {
    if (!uid) {
      setProfile(null);
      setPosts([]);
      setEditingBio(false);
      return;
    }
    void loadProfile();
  }, [uid, loadProfile]);

  useEffect(() => {
    if (!uid) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [uid]);

  if (!uid) return null;

  const handleToggleFollow = async () => {
    if (!user) {
      await onRequestSignIn();
      return;
    }
    if (isSelf || busyFollow) return;
    setBusyFollow(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/users/${encodeURIComponent(uid)}/follow`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data.following === 'boolean') {
        setFollowing(data.following);
        setProfile((prev) =>
          prev ? { ...prev, followerCount: Number(data.followerCount ?? prev.followerCount) } : prev
        );
        onFollowChanged();
      }
    } finally {
      setBusyFollow(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isSelf || savingProfile) return;
    setSavingProfile(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/users/me/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          displayName: draftName.trim(),
          bio: draftBio.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.profile) {
        setProfile(data.profile as ChefProfile);
        setEditingBio(false);
        onFollowChanged();
      }
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div
      className="modal-backdrop credit-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="셰프 프로필"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card chef-profile-modal">
        <div className="modal-header credit-modal-header">
          <div className="modal-title-group">
            <ChefHat size={20} style={{ color: 'var(--accent)' }} />
            <h2 style={{ margin: 0, fontSize: '1.08rem' }}>셰프 프로필</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        <div className="chef-profile-body">
          {loading && !profile ? (
            <div className="community-empty-box">
              <Loader2 size={24} className="spin" />
              <p>프로필을 불러오는 중...</p>
            </div>
          ) : profile ? (
            <>
              <div className="chef-profile-hero">
                {profile.photoURL ? (
                  <img src={profile.photoURL} alt="" className="chef-profile-avatar" />
                ) : (
                  <span className="chef-profile-avatar-fallback">
                    {(profile.displayName || '셰').slice(0, 1)}
                  </span>
                )}
                <div className="chef-profile-info">
                  <h3>{profile.displayName}</h3>
                  <p>{profile.bio || '아직 소개글이 없습니다.'}</p>
                </div>
                {isSelf ? (
                  <button
                    type="button"
                    className="btn btn-ghost compact"
                    onClick={() => setEditingBio((v) => !v)}
                  >
                    <Pencil size={13} /> {editingBio ? '취소' : '프로필 편집'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`comm-follow-btn lg ${following ? 'is-following' : ''}`}
                    onClick={() => void handleToggleFollow()}
                    disabled={busyFollow}
                  >
                    {following ? (
                      <>
                        <UserCheck size={14} /> 팔로잉
                      </>
                    ) : (
                      <>
                        <UserPlus size={14} /> 팔로우
                      </>
                    )}
                  </button>
                )}
              </div>

              {isSelf && editingBio && (
                <form className="chef-edit-form" onSubmit={handleSaveProfile}>
                  <input
                    type="text"
                    className="composer-input"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="닉네임 (최대 30자)"
                    maxLength={30}
                  />
                  <input
                    type="text"
                    className="composer-input"
                    value={draftBio}
                    onChange={(e) => setDraftBio(e.target.value)}
                    placeholder="한 줄 소개 (예: 자취 5년차 초간단 집밥 레시피 공유해요)"
                    maxLength={140}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary compact"
                    disabled={savingProfile}
                  >
                    {savingProfile ? '저장 중...' : '저장하기'}
                  </button>
                </form>
              )}

              <div className="chef-stats-strip">
                <div>
                  <strong>{profile.followerCount}</strong>
                  <span>팔로워</span>
                </div>
                <div>
                  <strong>{profile.followingCount}</strong>
                  <span>팔로잉</span>
                </div>
                <div>
                  <strong>{posts.length}</strong>
                  <span>공유 레시피</span>
                </div>
              </div>

              <div className="chef-posts-list-wrap">
                <h4>작성한 원터치 레시피</h4>
                {posts.length === 0 ? (
                  <p className="comments-empty">아직 작성한 레시피가 없습니다.</p>
                ) : (
                  <div className="chef-posts-list">
                    {posts.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="chef-post-row"
                        onClick={() => {
                          onClose();
                          onSelectPost(p);
                        }}
                      >
                        <div className="chef-post-row-main">
                          <span className="meta-badge category">{p.category}</span>
                          <strong>{p.title}</strong>
                        </div>
                        <div className="chef-post-row-meta">
                          <span>
                            <Clock size={12} /> {p.prepMinutes}분
                          </span>
                          <span>
                            <ThumbsUp size={12} /> {p.likeCount}
                          </span>
                          <span>
                            <MessageCircle size={12} /> {p.commentCount}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="community-empty-box">
              <p>셰프 프로필을 찾을 수 없습니다.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
