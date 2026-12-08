import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, defaultState, STORAGE_KEY, toDateKey } from '../js/storage.js';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
}

const sentence = { id: 's001', text: '꽃이 피었다', category: '받침' };
const okResult = { distance: 0, stars: 3 };
const badResult = { distance: 2, stars: 1 };

test('기본 상태와 설정', () => {
  const store = createStore(memoryStorage());
  assert.deepEqual(store.getState(), defaultState());
  store.saveSettings({ rate: 1.1 });
  assert.equal(store.getSettings().rate, 1.1);
});

test('저장한 값은 새 인스턴스에서도 유지된다', () => {
  const storage = memoryStorage();
  createStore(storage).saveSettings({ repeat: 1 });
  const reopened = createStore(storage);
  assert.equal(reopened.getSettings().repeat, 1);
});

test('손상된 JSON은 기본 상태로 읽고, 다음 저장 때 교체한다', () => {
  const storage = memoryStorage({ [STORAGE_KEY]: '{oops' });
  const store = createStore(storage);
  assert.deepEqual(store.getState(), defaultState());

  store.saveSettings({ rate: 1 });
  const reopened = createStore(storage);
  assert.equal(reopened.getSettings().rate, 1);
});

test('저장 예외가 나면 메모리로 계속 동작하고 한 번만 알린다', () => {
  const storage = memoryStorage();
  storage.setItem = () => { throw new Error('QuotaExceededError'); };

  const store = createStore(storage);
  let notified = 0;
  store.onSaveError(() => { notified += 1; });

  store.saveSettings({ rate: 1.2 });
  assert.equal(store.getSettings().rate, 1.2);
  assert.equal(store.isMemoryOnly(), true);
  assert.equal(notified, 1);

  store.saveSettings({ rate: 1.1 });
  assert.equal(store.getSettings().rate, 1.1);
  assert.equal(notified, 1);
});

test('오답 노트: 추가·합산하고 틀리면 복습 단계가 초기화된다', () => {
  const store = createStore(memoryStorage());

  store.addWrongNote({ sentence, wrongText: '꼬치 피었다', at: '2026-12-07' });
  store.addWrongNote({ sentence, wrongText: '꽃이 피엇다', at: '2026-12-08' });

  const note = store.getState().wrongNotes[0];
  assert.equal(store.getState().wrongNotes.length, 1);
  assert.equal(note.count, 2);
  assert.equal(note.wrong, '꽃이 피엇다');
  assert.equal(note.lastAt, '2026-12-08');
  assert.equal(note.stage, 0);
  assert.equal(note.dueDate, '2026-12-08');
});

test('SRS: 맞힐수록 간격이 늘고 마지막에는 노트에서 지워진다', () => {
  const store = createStore(memoryStorage());
  store.addWrongNote({ sentence, wrongText: '꼬치', at: '2026-12-08' });
  assert.equal(store.getWrongSummary('2026-12-08').due, 1);

  store.resolveWrongNote('s001', '2026-12-08'); // 1단계 → +1일
  assert.equal(store.getState().wrongNotes[0].dueDate, '2026-12-09');

  store.resolveWrongNote('s001', '2026-12-09'); // 2단계 → +3일
  assert.equal(store.getState().wrongNotes[0].dueDate, '2026-12-12');

  store.resolveWrongNote('s001', '2026-12-12'); // 3단계 → +7일
  assert.equal(store.getState().wrongNotes[0].dueDate, '2026-12-19');

  store.resolveWrongNote('s001', '2026-12-19'); // 4단계 → +14일
  assert.equal(store.getState().wrongNotes[0].dueDate, '2027-01-02');

  store.resolveWrongNote('s001', '2027-01-02'); // 5단계 → +30일
  assert.equal(store.getState().wrongNotes[0].dueDate, '2027-02-01');

  store.resolveWrongNote('s001', '2027-02-01'); // 6단계 → 완료, 삭제
  assert.equal(store.getState().wrongNotes.length, 0);
});

test('SRS: 복습 예정일 전에는 오늘 복습 목록에 없는다', () => {
  const store = createStore(memoryStorage());
  store.addWrongNote({ sentence, wrongText: '꼬치', at: '2026-12-08' });
  store.resolveWrongNote('s001', '2026-12-08');
  assert.equal(store.getWrongSummary('2026-12-08').due, 0);
  assert.equal(store.getWrongSummary('2026-12-09').due, 1);
  assert.equal(store.getDueWrongNotes('2026-12-09').length, 1);
});

test('오답 노트: 항목 직접 삭제', () => {
  const store = createStore(memoryStorage());
  store.addWrongNote({ sentence, wrongText: '꼬치 피었다' });
  store.removeWrongNote('s001');
  assert.equal(store.getState().wrongNotes.length, 0);
});

test('연속 학습일: 오늘/어제/끊김', () => {
  const store = createStore(memoryStorage());

  store.touchStreak('2026-12-07');
  assert.deepEqual(store.getState().streak, { lastStudyDate: '2026-12-07', days: 1 });

  store.touchStreak('2026-12-07');
  assert.equal(store.getState().streak.days, 1);

  store.touchStreak('2026-12-08');
  assert.equal(store.getState().streak.days, 2);

  store.touchStreak('2026-12-11');
  assert.equal(store.getState().streak.days, 1);
});

test('연속 학습일: 달 경계를 넘어도 이어진다', () => {
  const store = createStore(memoryStorage());
  store.touchStreak('2026-12-31');
  store.touchStreak('2027-01-01');
  assert.equal(store.getState().streak.days, 2);
});

test('시도 기록과 범주별 집계', () => {
  const store = createStore(memoryStorage());
  store.recordAttempt({ sentence, result: okResult });
  store.recordAttempt({ sentence, result: badResult });

  const stats = store.getState().stats;
  assert.equal(stats.attempts, 2);
  assert.equal(stats.correct, 1);
  assert.deepEqual(stats.byCategory['받침'], { attempts: 2, correct: 1 });
});

test('누적 별은 양수만 더한다', () => {
  const store = createStore(memoryStorage());
  store.addStars(30);
  store.addStars(0);
  store.addStars(-5);
  assert.equal(store.getState().stats.totalStars, 30);
});

test('reset은 저장 키를 지우고 기본 상태로 돌아간다', () => {
  const storage = memoryStorage();
  const store = createStore(storage);
  store.saveSettings({ rate: 1.2 });
  assert.ok(storage.getItem(STORAGE_KEY));

  store.reset();
  assert.equal(storage.getItem(STORAGE_KEY), null);
  assert.deepEqual(store.getState(), defaultState());
});

test('toDateKey는 로컬 시간 기준이다', () => {
  assert.equal(toDateKey(new Date(2026, 11, 7, 23, 30)), '2026-12-07');
  assert.equal(toDateKey(new Date(2026, 0, 1, 0, 5)), '2026-01-01');
});

test('일일 목표: 오늘 푼 문제 수를 센다', () => {
  const store = createStore(memoryStorage());
  assert.equal(store.getDailyProgress('2026-12-07').attempts, 0);

  store.recordAttempt({ sentence, result: okResult });
  store.recordAttempt({ sentence, result: badResult });

  const progress = store.getDailyProgress(toDateKey());
  assert.equal(progress.attempts, 2);
  assert.equal(progress.goal, 10);
  assert.equal(progress.reached, false);

  // 날짜가 다르면 0으로 센다.
  assert.equal(store.getDailyProgress('2000-01-01').attempts, 0);
});

test('일일 목표: 설정을 바꾸면 진행률에 반영된다', () => {
  const store = createStore(memoryStorage());
  store.saveSettings({ dailyGoal: 0 });
  assert.equal(store.getDailyProgress().goal, 0);
  assert.equal(store.getDailyProgress().reached, false);

  store.saveSettings({ dailyGoal: 5 });
  assert.equal(store.getDailyProgress().goal, 5);

  store.recordAttempt({ sentence, result: okResult });
  assert.equal(store.getDailyProgress().attempts, 1);
});

test('주간 기록: 오늘까지 7일을 오래된 순서로 돌려준다', () => {
  const store = createStore(memoryStorage());
  store.recordAttempt({ sentence, result: okResult });

  const today = toDateKey();
  const week = store.getWeekHistory(today);
  assert.equal(week.length, 7);
  assert.deepEqual(week[6], { date: today, attempts: 1 });
  assert.equal(week[5].attempts, 0);
});

test('주간 기록: 백업에서 30일까지만 보관한다', () => {
  const store = createStore(memoryStorage());
  const history = {};
  const base = new Date(2026, 0, 1);
  for (let i = 0; i < 40; i += 1) {
    const date = new Date(base);
    date.setDate(base.getDate() + i);
    history[toDateKey(date)] = i + 1;
  }

  store.importState({ history });
  assert.equal(Object.keys(store.getState().history).length, 30);
  assert.equal(store.getState().history['2026-02-09'], 40);
});

test('언어 설정: ko/en만 저장한다', () => {
  const store = createStore(memoryStorage());
  assert.equal(store.getSettings().language, 'ko');

  store.saveSettings({ language: 'en' });
  assert.equal(store.getSettings().language, 'en');

  store.saveSettings({ language: 'fr' });
  assert.equal(store.getSettings().language, 'en');
});

test('가져온 문장: 추가·조회·개별 삭제·전체 삭제', () => {
  const store = createStore(memoryStorage());
  store.addCustomSentences([
    { id: 'c-1', text: '내 문장', category: '받침', difficulty: 1, grade: 1 },
    { id: 'c-2', text: '두 번째 문장', category: '받침', difficulty: 1, grade: 2 },
  ]);
  assert.equal(store.getCustomSentences().length, 2);

  store.removeCustomSentence('c-1');
  assert.deepEqual(store.getCustomSentences().map((item) => item.id), ['c-2']);

  store.clearCustomSentences();
  assert.equal(store.getCustomSentences().length, 0);
});

test('오답 노트: 단어 항목은 kind가 word로 저장된다', () => {
  const store = createStore(memoryStorage());
  store.addWrongNote({
    sentence: { id: 'w001', text: '꽃', category: '받침', kind: 'word' },
    wrongText: '꼬',
  });
  assert.equal(store.getState().wrongNotes[0].kind, 'word');
});

test('importState: 백업 상태로 교체한다', () => {
  const store = createStore(memoryStorage());
  store.saveSettings({ rate: 1.2 });

  store.importState({
    settings: { rate: 0.7, repeat: 1, punctuation: true },
    stats: {
      attempts: 3,
      correct: 2,
      totalStars: 7,
      byCategory: { 받침: { attempts: 3, correct: 2 } },
    },
    wrongNotes: [{ sentenceId: 's001', correct: '꽃이 피었다', wrong: '꼬치', count: 2, lastAt: '2026-12-07', kind: 'word' }],
    customSentences: [{ id: 'c-1', text: '내 문장', category: '받침' }],
  });

  const snapshot = store.getState();
  assert.equal(snapshot.settings.rate, 0.7);
  assert.equal(snapshot.settings.punctuation, true);
  assert.equal(snapshot.stats.attempts, 3);
  assert.equal(snapshot.wrongNotes[0].kind, 'word');
  assert.equal(snapshot.wrongNotes[0].stage, 0);
  assert.equal(snapshot.wrongNotes[0].dueDate, '2026-12-07');
  assert.equal(snapshot.customSentences.length, 1);
  assert.equal(snapshot.streak.days, 0);
});
