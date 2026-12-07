import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { updates } from '../data/updatelog.js';
import { normalize } from '../js/diff.js';

const sentences = JSON.parse(
  readFileSync(new URL('../data/sentences.json', import.meta.url), 'utf8'),
);
const words = JSON.parse(
  readFileSync(new URL('../data/words.json', import.meta.url), 'utf8'),
);

const CATEGORIES = ['받침', '띄어쓰기', '소리나는대로', '자주틀리는말', '외래어'];

function checkItems(list, { name, idPrefix, minLength, maxLength }) {
  const ids = new Set();
  const texts = new Set();

  for (const item of list) {
    assert.match(item.id, new RegExp(`^${idPrefix}\\d{3}$`), `${name} 잘못된 id: ${item.id}`);
    assert.ok(!ids.has(item.id), `${name} 중복 id: ${item.id}`);
    ids.add(item.id);

    assert.equal(typeof item.text, 'string');
    const key = normalize(item.text);
    assert.ok(!texts.has(key), `${name} 중복 문장: ${item.text}`);
    texts.add(key);

    assert.ok(CATEGORIES.includes(item.category), `${name} 잘못된 범주: ${item.category}`);
    assert.ok(Number.isInteger(item.difficulty) && item.difficulty >= 1 && item.difficulty <= 3, `${name} 난이도 오류: ${item.text}`);
    assert.ok(Number.isInteger(item.grade) && item.grade >= 1 && item.grade <= 6, `${name} 급수 오류: ${item.text}`);
    assert.equal(typeof item.rule, 'string');
    assert.ok(item.rule.length > 0, `${name} 규칙 이름 없음: ${item.text}`);
    assert.equal(typeof item.note, 'string');
    assert.ok(item.note.length > 0, `${name} 해설 없음: ${item.text}`);

    const length = Array.from(item.text).length;
    assert.ok(length >= minLength && length <= maxLength, `${name} 길이 범위 밖(${length}): ${item.text}`);
  }
}

test('문장 데이터: 70개, 형식과 중복 검사', () => {
  assert.equal(sentences.length, 70);
  checkItems(sentences, { name: '문장', idPrefix: 's', minLength: 5, maxLength: 30 });
});

test('단어 데이터: 50개, 형식과 중복 검사', () => {
  assert.equal(words.length, 50);
  checkItems(words, { name: '단어', idPrefix: 'w', minLength: 1, maxLength: 12 });
});

test('문장 데이터: 범주 분포와 모든 급수에 10문장 이상', () => {
  const expected = { 받침: 14, 띄어쓰기: 14, 소리나는대로: 13, 자주틀리는말: 15, 외래어: 14 };
  for (const [category, count] of Object.entries(expected)) {
    assert.equal(sentences.filter((sentence) => sentence.category === category).length, count, category);
  }
  for (let grade = 1; grade <= 6; grade += 1) {
    assert.ok(sentences.filter((sentence) => sentence.grade === grade).length >= 10, `급수 ${grade}`);
  }
});

test('단어 데이터: 범주 분포와 모든 급수에 3개 이상', () => {
  const expected = { 받침: 12, 소리나는대로: 12, 자주틀리는말: 13, 외래어: 13 };
  for (const [category, count] of Object.entries(expected)) {
    assert.equal(words.filter((word) => word.category === category).length, count, category);
  }
  for (let grade = 1; grade <= 6; grade += 1) {
    assert.ok(words.filter((word) => word.grade === grade).length >= 3, `급수 ${grade}`);
  }
});

test('업데이트 내역 데이터: 형식과 정렬', () => {
  assert.ok(Array.isArray(updates) && updates.length > 0);
  for (const entry of updates) {
    assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(Array.isArray(entry.items) && entry.items.length > 0);
    for (const item of entry.items) assert.equal(typeof item, 'string');
  }
  const dates = updates.map((entry) => entry.date);
  assert.deepEqual(dates, [...dates].sort().reverse());
});
