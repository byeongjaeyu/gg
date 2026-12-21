export interface Ingredient {
  name: string;
  amount: number | null;
  unit: string;
  note: string;
  essential: boolean;
  coupangQuery: string;
}

export interface CookingStep {
  order: number;
  title: string;
  instruction: string;
  timerSeconds: number | null;
  timestampSeconds: number | null;
  tip: string;
}

export interface Recipe {
  videoId: string;
  youtubeUrl: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
  summary: string;
  baseServings: number;
  prepMinutes: number;
  difficulty: '쉬움' | '보통' | '도전';
  category: string;
  ingredients: Ingredient[];
  steps: CookingStep[];
  sourceType: 'gemini_video' | 'gemini_text' | 'curated' | 'community';
  isPublic: boolean;
  createdAt: string;
}

export interface SavedRecipe {
  id: string;
  ownerId: string;
  videoId: string;
  recipeTitle: string;
  thumbnailUrl: string;
  channelName: string;
  category: string;
  prepMinutes: number;
  customServings: number;
  checkedIngredients: string[];
  completedSteps: number[];
  personalMemo: string;
  cookCount: number;
  recipeSnapshot: Recipe;
  createdAt: string;
  updatedAt: string;
}

export interface ActiveTimer {
  id: string;
  label: string;
  totalSeconds: number;
  remainingSeconds: number;
  running: boolean;
  finished: boolean;
}

export interface AnalyzeUsage {
  model: string;
  promptTokens: number;
  outputTokens: number;
  estimatedCostKrw: number;
}

export interface YouTubeSearchItem {
  videoId: string;
  youtubeUrl: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
  durationText: string;
  viewCountText: string;
  isCached: boolean;
}

export interface CreditPackage {
  id: string;
  name: string;
  credits: number;
  priceKrw: number;
  pricePerUse: number;
  badge: string;
  popular?: boolean;
  description: string;
}

export interface PaymentOrderSummary {
  orderId: string;
  orderName: string;
  credits: number;
  amount: number;
  method: string;
  approvedAt: string;
  receiptUrl: string;
  isLive: boolean;
}

export interface UserWallet {
  credits: number;
  totalPurchased: number;
  totalUsed: number;
  freeUsedToday: number;
  freeLimitToday: number;
  freeRemainingToday: number;
  globalFreeRemaining: number;
  orders: PaymentOrderSummary[];
}

export interface PaymentConfig {
  provider: string;
  clientKey: string;
  isLive: boolean;
  packages: CreditPackage[];
}

export interface ChefProfile {
  uid: string;
  displayName: string;
  photoURL: string;
  bio: string;
  followerCount: number;
  followingCount: number;
  postCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityPost {
  id: string;
  authorId: string;
  authorName: string;
  authorPhotoURL: string;
  title: string;
  summary: string;
  category: string;
  difficulty: '쉬움' | '보통' | '도전';
  baseServings: number;
  prepMinutes: number;
  coverImage: string;
  youtubeUrl: string;
  ingredients: Ingredient[];
  steps: CookingStep[];
  likeCount: number;
  commentCount: number;
  viewerLiked?: boolean;
  viewerFollowingAuthor?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorPhotoURL: string;
  content: string;
  likeCount: number;
  viewerLiked?: boolean;
  createdAt: string;
}


