import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSentence } from '../js/diff.js';

// CI 여유값. 로컬 실측은 100문장 합계 약 5ms 수준이다.
test('채점 속도: 100문장을 50ms 이내에 처리한다', () => {
  const base = '가나다라마바사아자차카타파하거너더러머버서어저처커터퍼허';
  const correct = base.repeat(2);

  const start = performance.now();
  for (let i = 0; i < 100; i += 1) {
    scoreSentence(correct, `${correct.slice(0, 40)}다른 글자${i}`);
  }
  const elapsed = performance.now() - start;

  assert.ok(elapsed < 50, `100문장 채점에 ${elapsed.toFixed(2)}ms 걸렸습니다.`);
});
