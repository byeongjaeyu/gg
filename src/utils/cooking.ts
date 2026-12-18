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

export function scaleAmount(
  amount: number | null,
  baseServings: number,
  targetServings: number
): string {
  if (amount === null || !Number.isFinite(amount)) return '';
  const safeBase = baseServings > 0 ? baseServings : 1;
  const scaled = (amount * targetServings) / safeBase;

  const rounded = Math.round(scaled * 100) / 100;
  if (rounded === 0) return '약간';

  const whole = Math.floor(rounded);
  const frac = Math.round((rounded - whole) * 100) / 100;

  if (Math.abs(frac - 0.5) < 0.04) {
    return whole > 0 ? `${whole}과 1/2` : '1/2';
  }
  if (Math.abs(frac - 0.25) < 0.04) {
    return whole > 0 ? `${whole}과 1/4` : '1/4';
  }
  if (Math.abs(frac - 0.75) < 0.04) {
    return whole > 0 ? `${whole}과 3/4` : '3/4';
  }
  if (Math.abs(frac - 0.33) < 0.05) {
    return whole > 0 ? `${whole}과 1/3` : '1/3';
  }
  if (Math.abs(frac - 0.67) < 0.05) {
    return whole > 0 ? `${whole}과 2/3` : '2/3';
  }

  if (rounded >= 10) {
    return String(Math.round(rounded));
  }
  return String(Math.round(rounded * 10) / 10);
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

export function buildCoupangSearchUrl(query: string): string {
  const encoded = encodeURIComponent(query.trim());
  const baseUrl = `https://www.coupang.com/np/search?q=${encoded}`;
  const partnerPrefix = import.meta.env.VITE_COUPANG_PARTNER_PREFIX as string | undefined;
  if (partnerPrefix && partnerPrefix.trim().length > 0) {
    return `${partnerPrefix.trim()}${encodeURIComponent(baseUrl)}`;
  }
  return baseUrl;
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
