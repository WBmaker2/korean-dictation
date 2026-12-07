import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBackup,
  buildPack,
  CATEGORY_TIPS_EN,
  CATEGORIES,
  mergeItems,
  parseBackup,
  parsePack,
  sanitizeItem,
} from '../js/data.js';

const valid = {
  text: '꽃이 피었다',
  category: '받침',
  difficulty: 2,
  grade: 3,
  rule: '받침 ㅊ',
  hint: '꽃 + 이',
  note: '받침을 살려요.',
};

test('sanitizeItem: 유효한 항목을 정리한다', () => {
  const item = sanitizeItem(valid);
  assert.equal(item.text, '꽃이 피었다');
  assert.equal(item.kind, 'sentence');
  assert.equal(item.grade, 3);
  assert.equal(item.id, null);
});

test('sanitizeItem: 쓸 수 없는 항목은 null', () => {
  assert.equal(sanitizeItem(null), null);
  assert.equal(sanitizeItem({}), null);
  assert.equal(sanitizeItem({ ...valid, text: '   ' }), null);
  assert.equal(sanitizeItem({ ...valid, category: '없는범주' }), null);
});

test('sanitizeItem: 범위를 벗어난 값은 기본값으로 보정', () => {
  const item = sanitizeItem({ ...valid, difficulty: 9, grade: 0 });
  assert.equal(item.difficulty, 1);
  assert.equal(item.grade, 1);
});

test('mergeItems: 중복은 건너뛰고 새 항목만 id를 붙여 추가', () => {
  const base = [{ id: 's001', text: '할 수 있다', category: '띄어쓰기' }];
  const incoming = [
    { text: '할 수 있다', category: '띄어쓰기' },
    { text: '  할   수 있다 ', category: '띄어쓰기' },
    { text: '먹을 만큼', category: '띄어쓰기' },
  ];

  const { added, skipped } = mergeItems(base, incoming);
  assert.equal(added.length, 1);
  assert.equal(skipped, 2);
  assert.equal(added[0].text, '먹을 만큼');
  assert.match(added[0].id, /^c-/);
});

test('팩: 내보낸 뒤 다시 가져올 수 있다', () => {
  const source = [{ ...valid, id: 's001' }];
  const pack = buildPack(source, '2026-12-07T00:00:00.000Z');

  assert.equal(pack.type, 'korean-dictation-pack');
  assert.equal(pack.sentences[0].id, undefined);

  const { items, skipped } = parsePack(JSON.stringify(pack));
  assert.equal(items.length, 1);
  assert.equal(skipped, 0);
  assert.equal(items[0].text, '꽃이 피었다');
  assert.equal(items[0].grade, 3);
});

test('팩: 배열만 있는 파일도 허용한다', () => {
  const { items } = parsePack(JSON.stringify([valid]));
  assert.equal(items.length, 1);
});

test('팩: 잘못된 파일은 이해하기 쉬운 오류', () => {
  assert.throws(() => parsePack('{oops'), /JSON/);
  assert.throws(() => parsePack(JSON.stringify({ type: 'other' })), /문장 팩/);
  assert.throws(
    () => parsePack(JSON.stringify({ type: 'korean-dictation-pack', sentences: [] })),
    /가져올 수 있는/,
  );
});

test('백업: 상태를 담아 왕복한다', () => {
  const state = { settings: { rate: 1 }, wrongNotes: [], stats: { attempts: 2 } };
  const backup = buildBackup(state, '2026-12-07T00:00:00.000Z');
  assert.equal(backup.type, 'korean-dictation-backup');
  assert.deepEqual(parseBackup(JSON.stringify(backup)), state);
});

test('백업: 잘못된 파일은 오류', () => {
  assert.throws(() => parseBackup('{oops'), /JSON/);
  assert.throws(() => parseBackup('[]'), /백업/);
  assert.throws(() => parseBackup(JSON.stringify({ type: 'other', state: {} })), /백업/);
});

test('영어 설명: 모든 범주에 안내 문구가 있다', () => {
  for (const category of CATEGORIES) {
    assert.equal(typeof CATEGORY_TIPS_EN[category], 'string');
    assert.ok(CATEGORY_TIPS_EN[category].length > 20, category);
  }
});
