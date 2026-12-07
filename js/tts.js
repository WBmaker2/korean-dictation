// speechSynthesis 래퍼. 한국어 음성 감지와 안전한 재생만 담당한다.

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// iOS Safari는 발화 객체가 GC되면 소리가 끊긴다. 모듈 변수로 붙잡아 둔다.
let currentUtterance = null;

export function isSupported() {
  return typeof window !== 'undefined'
    && 'speechSynthesis' in window
    && typeof window.SpeechSynthesisUtterance === 'function';
}

/** 음성 목록은 비동기로 채워지는 브라우저가 있어 voiceschanged를 기다린다. */
export async function loadVoices(timeoutMs = 1500) {
  if (!isSupported()) return [];
  const synth = window.speechSynthesis;
  const existing = synth.getVoices();
  if (existing.length) return existing;

  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', finish);
      } else {
        synth.onvoiceschanged = null;
      }
      resolve(synth.getVoices());
    };

    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', finish);
    } else {
      synth.onvoiceschanged = finish;
    }
    window.setTimeout(finish, timeoutMs);
  });
}

export function hasKoreanVoice(voices) {
  return Array.from(voices ?? []).some((voice) => String(voice.lang ?? '').toLowerCase().startsWith('ko'));
}

export function speak(text, { rate = 1, onEnd, onError } = {}) {
  if (!isSupported()) {
    onError?.(new Error('speechSynthesis를 지원하지 않습니다.'));
    return;
  }
  const synth = window.speechSynthesis;
  synth.cancel(); // 연타해도 이전 문장과 겹치지 않게 한다.

  const utterance = new window.SpeechSynthesisUtterance(text);
  utterance.lang = 'ko-KR';
  utterance.rate = clamp(Number(rate) || 1, 0.5, 1.5);

  const koreanVoice = synth.getVoices().find((voice) => String(voice.lang ?? '').toLowerCase().startsWith('ko'));
  if (koreanVoice) utterance.voice = koreanVoice;

  utterance.onend = () => {
    if (currentUtterance === utterance) currentUtterance = null;
    onEnd?.();
  };
  utterance.onerror = (event) => {
    if (currentUtterance === utterance) currentUtterance = null;
    onError?.(event);
  };

  currentUtterance = utterance;
  synth.speak(utterance);
}

export function cancel() {
  currentUtterance = null;
  if (isSupported()) window.speechSynthesis.cancel();
}
