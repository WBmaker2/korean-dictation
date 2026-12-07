// localStorage 래퍼. 저장이 막힌 브라우저에서도 앱이 계속 동작하도록 메모리 폴백을 둔다.

export const STORAGE_KEY = 'korean-dictation:v1';

/** 로컬 시간 기준 YYYY-MM-DD. UTC를 쓰면 자정 근처에서 하루가 어긋난다. */
export function toDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(key, delta) {
  const [year, month, day] = key.split('-').map(Number);
  return toDateKey(new Date(year, month - 1, day + delta));
}

export function defaultState() {
  return {
    version: 1,
    settings: { rate: 0.9, repeat: 2, punctuation: false, dailyGoal: 10 },
    wrongNotes: [],
    customSentences: [],
    stats: { attempts: 0, correct: 0, totalStars: 0, byCategory: {} },
    streak: { lastStudyDate: '', days: 0 },
    daily: { date: '', attempts: 0 },
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function toCount(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

function sanitizeSettings(raw, base) {
  const settings = { ...base };
  if (!raw || typeof raw !== 'object') return settings;

  const rate = Number(raw.rate);
  if (Number.isFinite(rate)) settings.rate = Math.min(1.5, Math.max(0.5, rate));

  const repeat = Number(raw.repeat);
  if (Number.isFinite(repeat)) settings.repeat = Math.min(3, Math.max(0, Math.round(repeat)));

  if (typeof raw.punctuation === 'boolean') settings.punctuation = raw.punctuation;

  if (raw.dailyGoal !== undefined) {
    const goal = Math.round(Number(raw.dailyGoal));
    settings.dailyGoal = Number.isFinite(goal) ? Math.min(100, Math.max(0, goal)) : 10;
  }

  return settings;
}

/** 저장된 값이 오래되었거나 일부만 있어도 기본 상태와 합쳐 안전하게 만든다. */
function mergeState(base, incoming) {
  if (!incoming || typeof incoming !== 'object') return base;

  if (incoming.settings) base.settings = sanitizeSettings(incoming.settings, base.settings);

  if (Array.isArray(incoming.wrongNotes)) {
    base.wrongNotes = incoming.wrongNotes
      .filter((note) => note && typeof note.sentenceId === 'string' && typeof note.correct === 'string')
      .map((note) => ({
        sentenceId: note.sentenceId,
        correct: note.correct,
        wrong: typeof note.wrong === 'string' ? note.wrong : '',
        kind: note.kind === 'word' ? 'word' : 'sentence',
        count: Math.max(1, toCount(note.count) || 1),
        lastAt: typeof note.lastAt === 'string' ? note.lastAt : '',
      }));
  }

  // 문장 팩으로 가져온 문장. 기본 데이터와 합쳐서 앱에서 사용한다.
  if (Array.isArray(incoming.customSentences)) {
    base.customSentences = incoming.customSentences
      .filter((item) => item && typeof item.id === 'string' && item.id
        && typeof item.text === 'string' && item.text.trim()
        && typeof item.category === 'string')
      .map((item) => ({
        id: item.id,
        text: item.text,
        category: item.category,
        difficulty: Number.isInteger(item.difficulty) ? item.difficulty : 1,
        grade: Number.isInteger(item.grade) ? item.grade : 1,
        kind: 'sentence',
        rule: typeof item.rule === 'string' ? item.rule : '',
        hint: typeof item.hint === 'string' ? item.hint : '',
        note: typeof item.note === 'string' ? item.note : '',
      }));
  }

  if (incoming.stats && typeof incoming.stats === 'object') {
    base.stats.attempts = toCount(incoming.stats.attempts);
    base.stats.correct = Math.min(base.stats.attempts, toCount(incoming.stats.correct));
    base.stats.totalStars = toCount(incoming.stats.totalStars);
    if (incoming.stats.byCategory && typeof incoming.stats.byCategory === 'object') {
      for (const [category, value] of Object.entries(incoming.stats.byCategory)) {
        if (!value || typeof value !== 'object') continue;
        base.stats.byCategory[category] = {
          attempts: toCount(value.attempts),
          correct: Math.min(toCount(value.attempts), toCount(value.correct)),
        };
      }
    }
  }

  if (incoming.streak && typeof incoming.streak === 'object') {
    const last = typeof incoming.streak.lastStudyDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(incoming.streak.lastStudyDate)
      ? incoming.streak.lastStudyDate
      : '';
    base.streak = { lastStudyDate: last, days: last ? toCount(incoming.streak.days) : 0 };
  }

  if (incoming.daily && typeof incoming.daily === 'object') {
    const date = typeof incoming.daily.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(incoming.daily.date)
      ? incoming.daily.date
      : '';
    base.daily = { date, attempts: date ? toCount(incoming.daily.attempts) : 0 };
  }

  return base;
}

/**
 * 저장소를 만든다. 테스트에서는 memoryStorage 같은 가짜 객체를 넘길 수 있다.
 * storage를 넘기지 않으면 window.localStorage를 쓰고, 없거나 막혀 있으면 메모리로 동작한다.
 */
export function createStore(storage) {
  let backing = storage;
  let memoryOnly = false;

  if (backing === undefined) {
    try {
      backing = globalThis.localStorage ?? null;
    } catch {
      backing = null;
    }
  }
  if (!backing) memoryOnly = true;

  let errorHandler = null;
  let errorNotified = false;

  function load() {
    if (!backing) return defaultState();
    let raw;
    try {
      raw = backing.getItem(STORAGE_KEY);
    } catch {
      // 저장소 접근 자체가 막힌 경우(프라이빗 모드 등)에는 메모리로 동작한다.
      memoryOnly = true;
      return defaultState();
    }
    if (!raw) return defaultState();
    try {
      return mergeState(defaultState(), JSON.parse(raw));
    } catch {
      // 손상된 JSON: 기본 상태로 시작하고 원본 키는 다음 저장 때 교체된다.
      return defaultState();
    }
  }

  let state = load();

  function persist() {
    if (!backing || memoryOnly) return false;
    try {
      backing.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (error) {
      memoryOnly = true;
      if (!errorNotified) {
        errorNotified = true;
        errorHandler?.(error);
      }
      return false;
    }
  }

  function getState() {
    return clone(state);
  }

  function getSettings() {
    return clone(state.settings);
  }

  function getCustomSentences() {
    return clone(state.customSentences);
  }

  function addCustomSentences(items) {
    if (!Array.isArray(items)) return getCustomSentences();
    state.customSentences.push(...items);
    persist();
    return getCustomSentences();
  }

  function clearCustomSentences() {
    state.customSentences = [];
    persist();
  }

  function removeCustomSentence(id) {
    state.customSentences = state.customSentences.filter((item) => item.id !== id);
    persist();
  }

  function isMemoryOnly() {
    return memoryOnly;
  }

  function saveSettings(patch) {
    state.settings = sanitizeSettings({ ...state.settings, ...patch }, state.settings);
    persist();
    return getSettings();
  }

  function recordAttempt({ sentence, result }) {
    const ok = result.distance === 0;
    state.stats.attempts += 1;
    if (ok) state.stats.correct += 1;

    const key = sentence.category;
    const bucket = state.stats.byCategory[key] ?? { attempts: 0, correct: 0 };
    bucket.attempts += 1;
    if (ok) bucket.correct += 1;
    state.stats.byCategory[key] = bucket;

    const today = toDateKey();
    if (state.daily.date !== today) state.daily = { date: today, attempts: 0 };
    state.daily.attempts += 1;

    persist();
  }

  function addWrongNote({ sentence, wrongText, at = toDateKey() }) {
    const kind = sentence.kind === 'word' ? 'word' : 'sentence';
    const existing = state.wrongNotes.find((note) => note.sentenceId === sentence.id);
    if (existing) {
      existing.count += 1;
      existing.correct = sentence.text;
      existing.wrong = wrongText;
      existing.kind = kind;
      existing.lastAt = at;
    } else {
      state.wrongNotes.push({
        sentenceId: sentence.id,
        correct: sentence.text,
        wrong: wrongText,
        kind,
        count: 1,
        lastAt: at,
      });
    }
    persist();
  }

  /** 정답을 맞히면 오답 횟수를 하나 줄이고, 0이면 노트에서 지운다. */
  function resolveWrongNote(sentenceId) {
    const index = state.wrongNotes.findIndex((note) => note.sentenceId === sentenceId);
    if (index === -1) return;
    const note = state.wrongNotes[index];
    note.count -= 1;
    if (note.count <= 0) state.wrongNotes.splice(index, 1);
    persist();
  }

  function removeWrongNote(sentenceId) {
    state.wrongNotes = state.wrongNotes.filter((note) => note.sentenceId !== sentenceId);
    persist();
  }

  function touchStreak(todayKey = toDateKey()) {
    const { streak } = state;
    if (streak.lastStudyDate === todayKey) return clone(streak);
    if (streak.lastStudyDate && streak.lastStudyDate === addDays(todayKey, -1)) {
      streak.days += 1;
    } else {
      streak.days = 1;
    }
    streak.lastStudyDate = todayKey;
    persist();
    return clone(streak);
  }

  function addStars(amount) {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return;
    state.stats.totalStars += value;
    persist();
  }

  /** 오늘 푼 문제 수와 목표. 날짜가 다르면 0으로 센다. */
  function getDailyProgress(todayKey = toDateKey()) {
    const attempts = state.daily.date === todayKey ? state.daily.attempts : 0;
    const goal = state.settings.dailyGoal;
    return { date: todayKey, attempts, goal, reached: goal > 0 && attempts >= goal };
  }

  function reset() {
    state = defaultState();
    if (backing) {
      try {
        backing.removeItem(STORAGE_KEY);
      } catch {
        // 저장소를 지울 수 없어도 메모리 상태는 초기화한다.
      }
    }
    return getState();
  }

  /** 백업 파일에서 읽은 상태로 통째로 교체한다(없는 필드는 기본값으로 채움). */
  function importState(raw) {
    state = mergeState(defaultState(), raw);
    persist();
    return getState();
  }

  function onSaveError(handler) {
    errorHandler = handler;
  }

  return {
    getState,
    getSettings,
    getCustomSentences,
    addCustomSentences,
    clearCustomSentences,
    removeCustomSentence,
    isMemoryOnly,
    saveSettings,
    recordAttempt,
    addWrongNote,
    resolveWrongNote,
    removeWrongNote,
    touchStreak,
    addStars,
    getDailyProgress,
    importState,
    reset,
    onSaveError,
  };
}
