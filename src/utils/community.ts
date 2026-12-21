import type { CommunityPost, Recipe } from '../types';
import { extractYouTubeVideoId } from './cooking';

export const COMMUNITY_CATEGORIES = [
  '전체',
  '한식',
  '양식',
  '중식',
  '일식',
  '분식',
  '다이어트',
  '디저트',
  '기타',
];

export const COMPOSER_CATEGORIES = COMMUNITY_CATEGORIES.filter((c) => c !== '전체');

export function communityPostToRecipe(post: CommunityPost): Recipe {
  const ytId = post.youtubeUrl ? extractYouTubeVideoId(post.youtubeUrl) : null;
  return {
    videoId: ytId || `post_${post.id}`,
    youtubeUrl: post.youtubeUrl || '',
    title: post.title,
    channelName: `${post.authorName} (커뮤니티)`,
    thumbnailUrl: post.coverImage || (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : ''),
    summary: post.summary,
    baseServings: post.baseServings,
    prepMinutes: post.prepMinutes,
    difficulty: post.difficulty,
    category: post.category,
    ingredients: post.ingredients,
    steps: post.steps,
    sourceType: 'community',
    isPublic: true,
    createdAt: post.createdAt,
  };
}

export function formatRelativeKo(iso: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '방금 전';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}분 전`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}시간 전`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}일 전`;
  return new Date(ts).toLocaleDateString('ko-KR');
}

/**
 * Compresses an uploaded dish photo client-side into a compact JPEG/WebP data URL (<= ~200KB)
 * so it uploads swiftly and fits cleanly inside Firestore document limits.
 */
export function compressCoverImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('이미지 파일(JPG, PNG, WebP)만 업로드할 수 있습니다.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('이미지를 읽지 못했습니다.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('올바른 이미지 파일이 아닙니다.'));
      img.onload = () => {
        const maxW = 900;
        const maxH = 600;
        const ratio = Math.min(1, maxW / img.width, maxH / img.height);
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('이미지 변환에 실패했습니다.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        if (dataUrl.length > 440000) {
          resolve(canvas.toDataURL('image/jpeg', 0.62));
        } else {
          resolve(dataUrl);
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
