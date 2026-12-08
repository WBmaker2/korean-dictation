// 문장 데이터 검증, 문장 팩/백업 JSON 변환. DOM에 의존하지 않는 순수 함수 모음.

import { normalize } from './diff.js';

export const CATEGORIES = ['받침', '띄어쓰기', '소리나는대로', '자주틀리는말', '외래어'];
export const GRADES = [1, 2, 3, 4, 5, 6];
export const GRADE_LABELS = {
  1: '초1',
  2: '초2',
  3: '초3',
  4: '초4',
  5: '초5',
  6: '초6',
};

/** 외국인 학습자를 위한 범주별 영어 설명. 해설 카드의 접이식 툴팁에 쓴다. */
export const CATEGORY_TIPS_EN = {
  받침: 'Batchim is the final consonant of a syllable. Keep it in the spelling even when it sounds different.',
  띄어쓰기: 'Korean separates words with spaces. Dependent nouns such as 수, 만큼, 때 and 지 follow a space.',
  소리나는대로: 'Some words sound the same but are spelled differently. Choose the spelling that matches the meaning.',
  자주틀리는말: 'These words are commonly misspelled. Compare your answer with the correct spelling.',
  외래어: 'Loanwords follow the standard Korean spelling, which can differ from the English pronunciation.',
};

export const PACK_TYPE = 'korean-dictation-pack';
export const BACKUP_TYPE = 'korean-dictation-backup';

const MAX_TEXT = 120;

function cleanText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function toDifficulty(value) {
  const number = Math.round(Number(value));
  return number >= 1 && number <= 3 ? number : 1;
}

function toGrade(value) {
  const number = Math.round(Number(value));
  return number >= 1 && number <= 6 ? number : 1;
}

/**
 * 가져온 항목 하나를 안전한 형태로 바꾼다. 쓸 수 없으면 null.
 * kind는 'sentence' | 'word'.
 */
export function sanitizeItem(raw, { kind = 'sentence' } = {}) {
  if (!raw || typeof raw !== 'object') return null;

  const text = cleanText(raw.text, MAX_TEXT);
  if (!text) return null;
  if (!CATEGORIES.includes(raw.category)) return null;

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : null,
    text,
    category: raw.category,
    difficulty: toDifficulty(raw.difficulty),
    grade: toGrade(raw.grade),
    kind,
    rule: cleanText(raw.rule, 60),
    hint: cleanText(raw.hint, 120),
    note: cleanText(raw.note, 240),
  };
}

function hashText(text) {
  let hash = 0x811c9dc5;
  for (const char of text) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * 기존 목록에 없는 항목만 추가한다. 같은 문장(공백·문장부호 정리 기준)은 건너뛴다.
 * 추가되는 항목에는 충돌하지 않는 새 id를 붙인다.
 */
export function mergeItems(base, incoming) {
  const seen = new Set(base.map((item) => normalize(item.text)));
  const ids = new Set(base.map((item) => item.id));
  const added = [];
  let skipped = 0;

  for (const item of incoming) {
    const key = normalize(item.text);
    if (!key || seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);

    let id = `c-${hashText(key)}`;
    let suffix = 2;
    while (ids.has(id)) {
      id = `c-${hashText(key)}-${suffix}`;
      suffix += 1;
    }
    ids.add(id);
    added.push({ ...item, id });
  }

  return { added, skipped };
}

/** 현재 문장 전체를 공유용 팩으로 만든다. id는 기기마다 새로 붙이므로 뺀다. */
export function buildPack(sentences, exportedAt = new Date().toISOString()) {
  return {
    type: PACK_TYPE,
    version: 1,
    exportedAt,
    sentences: sentences.map((sentence) => ({
      text: sentence.text,
      category: sentence.category,
      difficulty: sentence.difficulty,
      grade: sentence.grade,
      rule: sentence.rule ?? '',
      hint: sentence.hint ?? '',
      note: sentence.note ?? '',
    })),
  };
}

function fileError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

/** 문장 팩 JSON 문자열을 읽는다. 배열만 있는 파일도 허용한다. */
export function parsePack(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw fileError('packJson', 'JSON 파일을 읽지 못했어요. 파일 형식을 확인해 주세요.');
  }

  const rawItems = Array.isArray(parsed)
    ? parsed
    : parsed && parsed.type === PACK_TYPE && Array.isArray(parsed.sentences)
      ? parsed.sentences
      : null;

  if (!rawItems) throw fileError('packType', '문장 팩 파일이 아니에요.');

  const items = rawItems.map((raw) => sanitizeItem(raw)).filter(Boolean);
  if (!items.length) throw fileError('packEmpty', '가져올 수 있는 문장이 없어요.');

  return { items, skipped: rawItems.length - items.length };
}

/** 설정·오답 노트·통계를 담은 백업을 만든다. */
export function buildBackup(state, exportedAt = new Date().toISOString()) {
  return { type: BACKUP_TYPE, version: 1, exportedAt, state };
}

/** 백업 JSON 문자열에서 저장 상태를 꺼낸다. */
export function parseBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw fileError('backupJson', 'JSON 파일을 읽지 못했어요. 파일 형식을 확인해 주세요.');
  }
  if (!parsed || parsed.type !== BACKUP_TYPE || !parsed.state || typeof parsed.state !== 'object') {
    throw fileError('backupType', '학습 기록 백업 파일이 아니에요.');
  }
  return parsed.state;
}
