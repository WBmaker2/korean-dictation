import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decomposeHangul,
  describeJamoDiff,
  diffChars,
  normalize,
  scoreSentence,
  summarize,
  toDisplayTokens,
} from '../js/diff.js';

// ---------------------------------------------------------------- normalize

test('normalize: 앞뒤·연속 공백을 정리한다', () => {
  assert.equal(normalize('  꽃이   피었다 '), '꽃이 피었다');
});

test('normalize: 기본값은 문장부호를 지운다', () => {
  assert.equal(normalize('꽃이 피었다.'), '꽃이 피었다');
  assert.equal(normalize('정말?! 좋아요~'), '정말 좋아요');
});

test('normalize: punctuation 옵션을 켜면 문장부호를 유지한다', () => {
  assert.equal(normalize('꽃이 피었다.', { punctuation: true }), '꽃이 피었다.');
});

test('normalize: 자모 분리형(NFD)을 NFC로 합친다', () => {
  const nfd = '꽃'.normalize('NFD');
  assert.notEqual(nfd, '꽃');
  assert.equal(normalize(nfd), '꽃');
});

test('normalize: 빈 값과 공백만 있는 값', () => {
  assert.equal(normalize('   '), '');
  assert.equal(normalize(undefined), '');
  assert.equal(normalize(null), '');
});

// ---------------------------------------------------------------- diffChars

test('diff: 완전히 같으면 전부 equal', () => {
  const ops = diffChars('꽃이 피었다', '꽃이 피었다');
  assert.ok(ops.every((op) => op.type === 'equal'));
});

test('diff: 한 글자 교체는 substitute 하나', () => {
  assert.deepEqual(diffChars('꽃', '꼬'), [
    { type: 'substitute', correct: '꽃', input: '꼬', jamo: '받침 ㅊ 빠짐' },
  ]);
});

test('diff: 설계 예시(꽃이→꼬치)는 치환 2회', () => {
  const ops = diffChars('꽃이', '꼬치');
  assert.equal(ops.filter((op) => op.type === 'substitute').length, 2);
  assert.equal(ops.filter((op) => op.type !== 'equal').length, 2);
});

test('diff: 글자가 빠지면 delete', () => {
  const ops = diffChars('꽃이', '꽃');
  assert.equal(ops.filter((op) => op.type === 'delete').length, 1);
});

test('diff: 글자가 더 있으면 insert', () => {
  const ops = diffChars('꽃', '꽃이');
  assert.equal(ops.filter((op) => op.type === 'insert').length, 1);
});

test('diff: 띄어쓰기만 다르면 공백 하나가 빠진 것으로 본다', () => {
  const ops = diffChars('할 수 있다', '할수 있다');
  const wrong = ops.filter((op) => op.type !== 'equal');
  assert.equal(wrong.length, 1);
  assert.equal(wrong[0].type, 'delete');
  assert.equal(wrong[0].correct, ' ');
});

test('diff: 빈 입력은 전부 빠짐', () => {
  const ops = diffChars('꽃이', '');
  assert.equal(ops.length, 2);
  assert.ok(ops.every((op) => op.type === 'delete'));
});

test('diff: 빈 정답은 전부 더 씀', () => {
  const ops = diffChars('', '꽃이');
  assert.ok(ops.every((op) => op.type === 'insert'));
});

// ---------------------------------------------------------------- tokens

test('tokens: 연속된 변경을 한 토큰으로 묶는다', () => {
  const tokens = toDisplayTokens(diffChars('꽃이 피었다', '꼬치 피었다'));
  assert.deepEqual(tokens.map((token) => token.kind), ['change', 'ok']);
  assert.equal(tokens[0].label, '꽃이→꼬치');
});

test('tokens: 빠진 공백을 눈에 보이게 표시한다', () => {
  const tokens = toDisplayTokens(diffChars('할 수', '할수'));
  const missing = tokens.find((token) => token.kind === 'missing');
  assert.ok(missing);
  assert.equal(missing.label, '␣ 빠짐');
});

// ---------------------------------------------------------------- 점수

test('score: 만점은 3별', () => {
  const result = scoreSentence('꽃이 피었다', '꽃이 피었다.');
  assert.equal(result.distance, 0);
  assert.equal(result.accuracy, 1);
  assert.equal(result.stars, 3);
});

test('score: 정확도 0.8 경계는 2별', () => {
  const result = scoreSentence('가나다라마바사아자차', '가나다라마바사아');
  assert.equal(result.distance, 2);
  assert.equal(result.accuracy, 0.8);
  assert.equal(result.stars, 2);
});

test('score: 절반이면 1별', () => {
  const result = scoreSentence('가나다라', '가나');
  assert.equal(result.accuracy, 0.5);
  assert.equal(result.stars, 1);
});

test('score: 빈 입력은 0별', () => {
  const result = scoreSentence('가나다', '');
  assert.equal(result.accuracy, 0);
  assert.equal(result.stars, 0);
});

test('score: 정답 길이 0 방어', () => {
  assert.equal(scoreSentence('', '').stars, 3);
  assert.equal(scoreSentence('', '가').accuracy, 0);
});

test('score: 문장부호 옵션에 따라 결과가 달라진다', () => {
  assert.equal(scoreSentence('꽃이 피었다.', '꽃이 피었다').distance, 0);
  const strict = scoreSentence('꽃이 피었다.', '꽃이 피었다', { punctuation: true });
  assert.equal(strict.distance, 1);
  assert.equal(strict.stars, 2);
});

test('score: counts에 오류 종류가 담긴다', () => {
  const result = scoreSentence('꽃이', '꽃');
  assert.deepEqual(result.counts, { substitute: 0, delete: 1, insert: 0 });
});

// ---------------------------------------------------------------- 요약

test('summarize: 0이 아닌 항목만 이어 붙인다', () => {
  assert.equal(summarize({ substitute: 2, delete: 1, insert: 0 }), '2글자 틀림, 1글자 빠짐');
  assert.equal(summarize({ substitute: 0, delete: 0, insert: 1 }), '1글자 더 씀');
  assert.equal(summarize({}), '완벽해요');
});

// ---------------------------------------------------------------- 자모 비교

test('jamo: 음절을 초성·중성·종성으로 나눈다', () => {
  assert.deepEqual(decomposeHangul('꽃'), { initial: 'ㄲ', medial: 'ㅗ', final: 'ㅊ' });
  assert.equal(decomposeHangul('A'), null);
});

test('jamo: 받침 빠짐을 설명한다', () => {
  assert.equal(describeJamoDiff('꽃', '꼬'), '받침 ㅊ 빠짐');
});

test('jamo: 가운뎃소리와 첫소리 차이', () => {
  assert.equal(describeJamoDiff('가', '고'), '가운뎃소리 ㅏ→ㅗ');
  assert.equal(describeJamoDiff('나', '다'), '첫소리 ㄴ→ㄷ');
});

test('jamo: 복합 받침 차이', () => {
  assert.equal(describeJamoDiff('안', '않'), '받침 ㄴ→ㄶ');
});

test('jamo: 차이가 없거나 한글이 아니면 null', () => {
  assert.equal(describeJamoDiff('꽃', '꽃'), null);
  assert.equal(describeJamoDiff('a', 'b'), null);
});

test('diff: 치환 연산에 자모 설명이 붙는다', () => {
  const ops = diffChars('꽃', '꼬');
  assert.equal(ops[0].jamo, '받침 ㅊ 빠짐');
});
