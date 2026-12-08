import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STRINGS,
  categoryLabel,
  gradeLabel,
  summaryText,
  translate,
  weekdayLabels,
} from '../js/i18n.js';

test('translate: 언어별 문구와 {param} 치환', () => {
  assert.equal(translate('ko', 'home.practice'), '✏️ 연습 시작');
  assert.equal(translate('en', 'home.practice'), '✏️ Start practice');
  assert.equal(translate('ko', 'goal.remaining', { count: 3 }), '3문제만 더 하면 오늘 목표를 채워요.');
  assert.equal(translate('en', 'goal.remaining', { count: 3 }), "3 more to reach today's goal.");
});

test('translate: 없는 키는 키 이름을 그대로 돌려준다', () => {
  assert.equal(translate('en', 'not.a.key'), 'not.a.key');
});

test('translate: 모르는 언어는 한국어로 대체', () => {
  assert.equal(translate('xx', 'home.practice'), '✏️ 연습 시작');
});

test('번역 사전: 한국어와 영어의 키 집합이 같다', () => {
  assert.deepEqual(Object.keys(STRINGS.en).sort(), Object.keys(STRINGS.ko).sort());
});

test('범주·급수 라벨', () => {
  assert.equal(categoryLabel('받침', 'en'), 'Batchim');
  assert.equal(categoryLabel('받침', 'ko'), '받침');
  assert.equal(categoryLabel('모르는범주', 'en'), '모르는범주');
  assert.equal(gradeLabel(3, 'en'), 'Grade 3');
  assert.equal(gradeLabel(3, 'ko'), '초3');
});

test('summaryText: 언어별 채점 요약', () => {
  assert.equal(summaryText({ substitute: 2, delete: 1, insert: 0 }, 'ko'), '2글자 틀림, 1글자 빠짐');
  assert.equal(summaryText({ substitute: 2, delete: 1, insert: 0 }, 'en'), '2 wrong, 1 missing');
  assert.equal(summaryText({}, 'en'), 'Perfect');
});

test('weekdayLabels: 요일 이름', () => {
  assert.deepEqual(weekdayLabels('ko'), ['일', '월', '화', '수', '목', '금', '토']);
  assert.deepEqual(weekdayLabels('en'), ['S', 'M', 'T', 'W', 'T', 'F', 'S']);
});
