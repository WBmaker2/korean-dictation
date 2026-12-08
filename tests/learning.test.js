import test from 'node:test';
import assert from 'node:assert/strict';
import { pickWeakCategory } from '../js/learning.js';

test('약점 범주: 기록이 없으면 null', () => {
  assert.equal(pickWeakCategory({}), null);
  assert.equal(pickWeakCategory(undefined), null);
});

test('약점 범주: 시도가 적은 범주는 건너뛴다', () => {
  assert.equal(pickWeakCategory({ 받침: { attempts: 2, correct: 0 } }), null);
});

test('약점 범주: 정확도가 가장 낮은 범주', () => {
  const weak = pickWeakCategory({
    받침: { attempts: 10, correct: 9 },
    띄어쓰기: { attempts: 5, correct: 2 },
    외래어: { attempts: 4, correct: 3 },
  });
  assert.equal(weak.category, '띄어쓰기');
  assert.equal(weak.accuracy, 0.4);
  assert.equal(weak.attempts, 5);
});

test('약점 범주: 정확도가 같으면 시도가 많은 쪽', () => {
  const weak = pickWeakCategory({
    받침: { attempts: 3, correct: 1 },
    외래어: { attempts: 6, correct: 2 },
  });
  assert.equal(weak.category, '외래어');
});

test('약점 범주: 정확도 100%여도 기록이 있으면 가장 약한 범주를 돌려준다', () => {
  const weak = pickWeakCategory({
    받침: { attempts: 4, correct: 4 },
    외래어: { attempts: 4, correct: 4 },
  });
  assert.ok(weak);
  assert.equal(weak.accuracy, 1);
});
