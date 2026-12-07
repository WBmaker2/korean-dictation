import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { updates } from '../data/updatelog.js';
import { normalize } from '../js/diff.js';

const sentences = JSON.parse(
  readFileSync(new URL('../data/sentences.json', import.meta.url), 'utf8'),
);

const CATEGORIES = ['받침', '띄어쓰기', '소리나는대로', '자주틀리는말', '외래어'];

test('문장 데이터: 30개', () => {
  assert.equal(sentences.length, 30);
});

test('문장 데이터: 필수 필드와 형식', () => {
  const ids = new Set();
  const texts = new Set();

  for (const sentence of sentences) {
    assert.match(sentence.id, /^s\d{3}$/, `잘못된 id: ${sentence.id}`);
    assert.ok(!ids.has(sentence.id), `중복 id: ${sentence.id}`);
    ids.add(sentence.id);

    assert.equal(typeof sentence.text, 'string');

    const key = normalize(sentence.text);
    assert.ok(!texts.has(key), `중복 문장: ${sentence.text}`);
    texts.add(key);

    assert.ok(CATEGORIES.includes(sentence.category), `잘못된 범주: ${sentence.category}`);
    assert.ok(Number.isInteger(sentence.difficulty) && sentence.difficulty >= 1 && sentence.difficulty <= 3, `난이도 오류: ${sentence.text}`);

    const length = Array.from(sentence.text).length;
    assert.ok(length >= 5 && length <= 30, `길이 범위 밖(${length}): ${sentence.text}`);

    if (sentence.hint !== undefined) assert.equal(typeof sentence.hint, 'string');
    if (sentence.note !== undefined) assert.equal(typeof sentence.note, 'string');
  }
});

test('문장 데이터: 범주마다 6문장', () => {
  for (const category of CATEGORIES) {
    assert.equal(sentences.filter((sentence) => sentence.category === category).length, 6, category);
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
