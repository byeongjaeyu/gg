export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = u.hostname.replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split('/').filter(Boolean);
      if (['shorts', 'embed', 'live'].includes(parts[0]) && parts[1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[1])) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

const METRIC_INT_UNIT_RE = /^(?:ml|cc|g|그램|밀리리터|밀리)$/i;
const METRIC_DEC_UNIT_RE = /^(?:kg|l|리터|oz|lb)$/i;

export function scaleAmount(
  amount: number | null,
  baseServings: number,
  targetServings: number,
  unit = ''
): string {
  if (amount === null || !Number.isFinite(amount)) return '';
  const safeBase = baseServings > 0 ? baseServings : 1;
  const isUnscaled = Math.abs(targetServings - safeBase) < 0.001;
  const scaled = isUnscaled ? amount : (amount * targetServings) / safeBase;

  if (scaled <= 0) return '약간';

  const cleanUnit = unit.trim();
  const isMetricInt = METRIC_INT_UNIT_RE.test(cleanUnit);
  const isMetricDec = METRIC_DEC_UNIT_RE.test(cleanUnit);

  // 1) Exact unscaled number: preserve cleanly without awkward fractions
  if (isUnscaled) {
    if (Number.isInteger(scaled)) return String(scaled);
    if (!isMetricInt && !isMetricDec && scaled < 1) {
      if (Math.abs(scaled - 0.5) < 0.04) return '1/2';
      if (Math.abs(scaled - 0.25) < 0.04) return '1/4';
      if (Math.abs(scaled - 0.75) < 0.04) return '3/4';
      if (Math.abs(scaled - 1 / 3) < 0.04) return '1/3';
      if (Math.abs(scaled - 2 / 3) < 0.04) return '2/3';
    }
    return String(Math.round(scaled * 100) / 100);
  }

  // 2) Metric weight/volume (ml, cc, g): NEVER show mixed fractions like "233과 1/3ml"
  if (isMetricInt) {
    const nearestInt = Math.round(scaled);
    if (Math.abs(scaled - nearestInt) < 0.02 && nearestInt > 0) {
      return String(nearestInt);
    }
    if (scaled >= 100) {
      return String(Math.round(scaled / 10) * 10);
    }
    if (scaled >= 20) {
      return String(Math.round(scaled / 5) * 5);
    }
    if (scaled >= 5) {
      return String(Math.round(scaled));
    }
    const oneDec = Math.round(scaled * 10) / 10;
    return oneDec > 0 ? String(oneDec) : '약간';
  }

  // 3) Large metric units (L, kg, oz, lb): clean decimals, never mixed fractions
  if (isMetricDec) {
    if (scaled < 0.5) {
      const twoDec = Math.round(scaled * 100) / 100;
      return twoDec > 0 ? String(twoDec) : '약간';
    }
    const oneDec = Math.round(scaled * 10) / 10;
    return oneDec > 0 ? String(oneDec) : '약간';
  }

  // 4) Culinary spoon / cup / piece units (큰술, 컵, 개, 쪽, etc.)
  const rounded = Math.round(scaled * 100) / 100;
  if (rounded < 0.05) return '약간';

  // Never use fractions for numbers >= 10
  if (rounded >= 10) {
    return String(Math.round(rounded));
  }

  // Friendly fractions ONLY for amounts < 1 (e.g. 1/2개, 1/3큰술, 2/3컵)
  if (rounded < 1) {
    if (Math.abs(rounded - 0.5) < 0.06) return '1/2';
    if (Math.abs(rounded - 0.25) < 0.05) return '1/4';
    if (Math.abs(rounded - 0.75) < 0.05) return '3/4';
    if (Math.abs(rounded - 1 / 3) < 0.06) return '1/3';
    if (Math.abs(rounded - 2 / 3) < 0.06) return '2/3';
    const oneDec = Math.round(rounded * 10) / 10;
    return oneDec > 0 ? String(oneDec) : '약간';
  }

  // For 1 <= amount < 10: round cleanly to nearest 0.5 (e.g. 1, 1.5, 2, 2.5)
  const halfStep = Math.round(rounded * 2) / 2;
  return String(halfStep);
}

export interface ScaledTextSegment {
  text: string;
  scaled: boolean;
}

const UNICODE_FRACTIONS: Record<string, number> = {
  '½': 0.5,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '¼': 0.25,
  '¾': 0.75,
  '⅕': 0.2,
};

function parseCulinaryNumber(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (s in UNICODE_FRACTIONS) return UNICODE_FRACTIONS[s];

  // Mixed fraction e.g. "1과 1/2" or "1 1/2"
  const mixedMatch = s.match(/^(\d+)\s*(?:과|와)?\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixedMatch) {
    const whole = Number(mixedMatch[1]);
    const num = Number(mixedMatch[2]);
    const den = Number(mixedMatch[3]);
    if (den > 0) return whole + num / den;
  }

  // Simple fraction e.g. "1/3"
  const fracMatch = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (den > 0) return num / den;
  }

  const num = Number(s);
  return Number.isFinite(num) && num > 0 ? num : null;
}

// Matches culinary quantities like "600ml", "1/3큰술", "2~3큰술", "1.5개", "3컵", "210g"
// while explicitly excluding time (분/초/시간), temperature (도/℃), %, cm/mm, and step labels (1단계).
const CULINARY_QTY_REGEX =
  /(?<![0-9a-zA-Z.:/])(\d+\s*(?:과|와)\s*\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?|[½⅓⅔¼¾⅕])(?:\s*([~-])\s*(\d+\/\d+|\d+(?:\.\d+)?|[½⅓⅔¼¾⅕]))?\s*(kg|mL|ml|cc|oz|lb|g|L|l|테이블스푼|티스푼|큰술|작은술|스푼|숟가락|수저|종이컵|국자|주걱|공기|봉지|조각|줄기|송이|뿌리|마리|덩이|토막|바퀴|방울|포기|접시|그릇|꼬집|리터|컵|개|모|대|쪽|알|장|봉|팩|캔|통|줌|근|병|단|Ts|ts|T|t)(?![a-zA-Z0-9월일년주분초단계차회배%℃])/g;

/**
 * Splits recipe instruction/tip/note text into normal and scaled segments so quantities
 * mentioned inside prose automatically adjust when the user changes servings.
 */
export function scaleRecipeTextSegments(
  text: string,
  baseServings: number,
  targetServings: number
): ScaledTextSegment[] {
  if (!text) return [];
  const safeBase = baseServings > 0 ? baseServings : 1;
  if (Math.abs(targetServings - safeBase) < 0.001) {
    return [{ text, scaled: false }];
  }

  const segments: ScaledTextSegment[] = [];
  let lastIdx = 0;

  for (const match of text.matchAll(CULINARY_QTY_REGEX)) {
    const matchIndex = match.index ?? 0;
    const fullMatch = match[0];
    const firstRaw = match[1];
    const rangeSep = match[2];
    const secondRaw = match[3];
    const unit = match[4];

    // Guard against ambiguous single-letter units when immediately preceded by Korean non-food words
    if (matchIndex > lastIdx) {
      segments.push({ text: text.slice(lastIdx, matchIndex), scaled: false });
    }

    const firstVal = parseCulinaryNumber(firstRaw);
    const secondVal = secondRaw ? parseCulinaryNumber(secondRaw) : null;

    if (firstVal === null) {
      segments.push({ text: fullMatch, scaled: false });
    } else if (rangeSep && secondVal !== null) {
      const s1 = scaleAmount(firstVal, safeBase, targetServings, unit);
      const s2 = scaleAmount(secondVal, safeBase, targetServings, unit);
      segments.push({ text: `${s1}${rangeSep}${s2}${unit}`, scaled: true });
    } else {
      const s1 = scaleAmount(firstVal, safeBase, targetServings, unit);
      segments.push({ text: `${s1}${unit}`, scaled: true });
    }

    lastIdx = matchIndex + fullMatch.length;
  }

  if (lastIdx < text.length) {
    segments.push({ text: text.slice(lastIdx), scaled: false });
  }

  return segments.length > 0 ? segments : [{ text, scaled: false }];
}

export function scaleRecipeText(
  text: string,
  baseServings: number,
  targetServings: number
): string {
  return scaleRecipeTextSegments(text, baseServings, targetServings)
    .map((s) => s.text)
    .join('');
}

export function formatSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${mins}:${pad(secs)}`;
}

export function formatTimerLabel(seconds: number): string {
  if (seconds < 60) return `${seconds}초`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `${mins}분 ${rem}초` : `${mins}분`;
}

export function buildCoupangSearchUrl(query: string, recipeTitle?: string): string {
  const cleanQuery = query.trim();
  if (!cleanQuery) return 'https://www.coupang.com';
  const params = new URLSearchParams({ q: cleanQuery });
  if (recipeTitle && recipeTitle.trim()) {
    params.set('recipe', recipeTitle.trim().slice(0, 80));
  }
  return `/api/go/coupang?${params.toString()}`;
}

export function playTimerDoneChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [880, 1174.66, 1318.51];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.14;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.2, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  } catch {
    // Ignore audio autoplay restrictions
  }
}
