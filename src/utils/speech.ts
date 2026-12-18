import { synthesizeSpeech, type TtsPreferences } from '../api';

export const DEFAULT_TTS_PREFS: TtsPreferences = {
  engine: 'auto',
  voice: 'zh-CN-XiaoxiaoNeural',
  rate: 1.0,
};

export const RECOMMENDED_BACKEND_VOICES: Array<{ id: string; label: string }> = [
  { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓 · 温暖女声 (Edge)' },
  { id: 'zh-CN-YunxiNeural', label: '云希 · 阳光男声 (Edge)' },
  { id: 'zh-CN-XiaoyiNeural', label: '晓伊 · 活泼女声 (Edge)' },
  { id: 'zh-CN-YunjianNeural', label: '云健 · 沉稳男声 (Edge)' },
  { id: 'zh-CN-YunyangNeural', label: '云扬 · 播音男声 (Edge)' },
  { id: 'nova', label: 'Nova (OpenAI)' },
  { id: 'alloy', label: 'Alloy (OpenAI)' },
  { id: 'shimmer', label: 'Shimmer (OpenAI)' },
];

const HD_VOICE_RE = /Natural|Online|Xiaoxiao|Yunxi|Xiaoyi|Yunjian|Yunyang|Xiaochen|Xiaohan/i;

/**
 * Cleans Markdown, code blocks, and LaTeX symbols before passing text to TTS
 * so it reads natural prose instead of speaking raw punctuation.
 */
export function cleanMarkdownForSpeech(markdown: string): string {
  if (!markdown) return '';
  return markdown
    .replace(/```[\s\S]*?```/g, '。此处省略一段代码。')
    .replace(/\$\$[\s\S]*?\$\$/g, '。此处为数学公式。')
    .replace(/\\\[[\s\S]*?\\\]/g, '。此处为数学公式。')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/\\\(([^\n]+?)\\\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^[-*_]{3,}\s*$/gm, '')
    .replace(/^[\s]*[-*+]\s+/gm, '')
    .replace(/^[\s]*\d+\.\s+/gm, '')
    .replace(/(\*\*|__|\*|~~)/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\|/g, '，')
    .replace(/\n{2,}/g, '。')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isWebSpeechSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function isTtsSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function listBrowserChineseVoices(): SpeechSynthesisVoice[] {
  if (!isTtsSupported()) return [];
  const all = window.speechSynthesis.getVoices() || [];
  const zh = all.filter((v) => v.lang.toLowerCase().startsWith('zh') || HD_VOICE_RE.test(v.name));
  const pool = zh.length > 0 ? zh : all;
  return [...pool].sort((a, b) => {
    const aHd = HD_VOICE_RE.test(a.name) ? 1 : 0;
    const bHd = HD_VOICE_RE.test(b.name) ? 1 : 0;
    if (aHd !== bHd) return bHd - aHd;
    const aCn = a.lang.toLowerCase() === 'zh-cn' ? 1 : 0;
    const bCn = b.lang.toLowerCase() === 'zh-cn' ? 1 : 0;
    if (aCn !== bCn) return bCn - aCn;
    return a.name.localeCompare(b.name);
  });
}

export function pickBestBrowserVoice(preferredName?: string): SpeechSynthesisVoice | null {
  const voices = listBrowserChineseVoices();
  if (voices.length === 0) return null;
  if (preferredName) {
    const exact = voices.find((v) => v.name === preferredName);
    if (exact) return exact;
    const shortMatch = preferredName.replace(/^zh-CN-|Neural$/gi, '');
    if (shortMatch) {
      const partial = voices.find((v) => v.name.toLowerCase().includes(shortMatch.toLowerCase()));
      if (partial) return partial;
    }
  }
  const hdZh = voices.find((v) => v.lang.toLowerCase().startsWith('zh') && HD_VOICE_RE.test(v.name));
  return hdZh || voices[0];
}

// Global singleton stop handler so overlapping playback is impossible
let activeStopFn: (() => void) | null = null;

export function stopAllSpeech(): void {
  if (activeStopFn) {
    const fn = activeStopFn;
    activeStopFn = null;
    fn();
  }
  if (isTtsSupported()) {
    window.speechSynthesis.cancel();
  }
}

export interface SpeakOptions {
  text: string;
  prefs: TtsPreferences;
  baseUrl: string;
  token: string;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (msg: string) => void;
}

/**
 * Dual-engine TTS playback:
 * - 'auto' / 'backend': calls Open WebUI POST /api/v1/audio/speech (Edge/OpenAI TTS)
 * - Falls back seamlessly to browser speechSynthesis prioritizing Natural/Online/Xiaoxiao/Yunxi HD voices
 */
export async function speakText(options: SpeakOptions): Promise<() => void> {
  const { text, prefs, baseUrl, token, onStart, onEnd, onError } = options;
  stopAllSpeech();

  const cleaned = cleanMarkdownForSpeech(text);
  if (!cleaned) {
    onEnd?.();
    return () => {};
  }

  let cancelled = false;
  let audioEl: HTMLAudioElement | null = null;
  let audioUrl: string | null = null;
  const abortCtrl = new AbortController();

  const stop = () => {
    if (cancelled) return;
    cancelled = true;
    abortCtrl.abort();
    if (audioEl) {
      audioEl.pause();
      audioEl.src = '';
      audioEl = null;
    }
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      audioUrl = null;
    }
    if (isTtsSupported()) {
      window.speechSynthesis.cancel();
    }
    if (activeStopFn === stop) activeStopFn = null;
    onEnd?.();
  };

  activeStopFn = stop;

  const playBrowser = () => {
    if (cancelled) return;
    if (!isTtsSupported()) {
      onError?.('当前浏览器不支持语音朗读');
      stop();
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleaned);
    const best = pickBestBrowserVoice(prefs.voice);
    if (best) {
      utterance.voice = best;
      utterance.lang = best.lang;
    } else {
      utterance.lang = 'zh-CN';
    }
    utterance.rate = Math.min(1.5, Math.max(0.8, prefs.rate || 1.0));
    utterance.onend = () => {
      if (!cancelled) {
        if (activeStopFn === stop) activeStopFn = null;
        onEnd?.();
      }
    };
    utterance.onerror = () => {
      if (!cancelled) {
        if (activeStopFn === stop) activeStopFn = null;
        onEnd?.();
      }
    };
    onStart?.();
    window.speechSynthesis.speak(utterance);
  };

  if (prefs.engine === 'backend' || prefs.engine === 'auto') {
    try {
      const snippet = cleaned.slice(0, 4000);
      const blob = await synthesizeSpeech(baseUrl, token, snippet, {
        voice: prefs.voice || 'zh-CN-XiaoxiaoNeural',
        speed: prefs.rate,
        signal: abortCtrl.signal,
      });
      if (cancelled) return stop;
      audioUrl = URL.createObjectURL(blob);
      audioEl = new Audio(audioUrl);
      audioEl.playbackRate = Math.min(1.5, Math.max(0.8, prefs.rate || 1.0));
      audioEl.onended = () => {
        if (!cancelled) {
          if (audioUrl) URL.revokeObjectURL(audioUrl);
          audioUrl = null;
          if (activeStopFn === stop) activeStopFn = null;
          onEnd?.();
        }
      };
      audioEl.onerror = () => {
        if (!cancelled && prefs.engine === 'auto') {
          playBrowser();
        } else {
          onError?.('后端语音播放失败');
          stop();
        }
      };
      onStart?.();
      await audioEl.play();
      return stop;
    } catch (err) {
      if (cancelled) return stop;
      if (prefs.engine === 'backend') {
        onError?.(
          err instanceof Error
            ? `后端语音合成失败（可在「画图与联网」启用 Edge TTS）：${err.message}`
            : '后端语音合成失败',
        );
        stop();
        return stop;
      }
      // Seamless fallback to HD browser voice when engine === 'auto'
    }
  }

  playBrowser();
  return stop;
}
