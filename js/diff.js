// 정규화 + 글자 단위 비교(Levenshtein) + 점수 계산.
// 모든 함수는 DOM에 의존하지 않는 순수 함수라서 node:test로 바로 검증할 수 있다.

const PUNCTUATION = /[.,!?~"'“”‘’…·]/g;

const INITIALS = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const MEDIALS = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ', 'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ'];
const FINALS = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

function chars(text) {
  return Array.from(text);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** 완성형 한글 음절을 초성·중성·종성으로 나눈다. 한글이 아니면 null. */
export function decomposeHangul(char) {
  const code = String(char ?? '').codePointAt(0);
  if (code === undefined || code < 0xac00 || code > 0xd7a3) return null;
  const index = code - 0xac00;
  return {
    initial: INITIALS[Math.floor(index / 588)],
    medial: MEDIALS[Math.floor((index % 588) / 28)],
    final: FINALS[index % 28],
  };
}

/** 두 음절의 차이를 '받침 ㅊ 빠짐'처럼 사람이 읽는 문장으로 만든다. */
export function describeJamoDiff(correct, input) {
  const a = decomposeHangul(correct);
  const b = decomposeHangul(input);
  if (!a || !b) return null;

  const parts = [];
  if (a.initial !== b.initial) parts.push(`첫소리 ${a.initial}→${b.initial}`);
  if (a.medial !== b.medial) parts.push(`가운뎃소리 ${a.medial}→${b.medial}`);
  if (a.final !== b.final) {
    if (!a.final) parts.push(`받침 ${b.final} 더 씀`);
    else if (!b.final) parts.push(`받침 ${a.final} 빠짐`);
    else parts.push(`받침 ${a.final}→${b.final}`);
  }
  return parts.length ? parts.join(', ') : null;
}

/** 비교용 문자열로 정리한다. 띄어쓰기는 항상 남기고, 문장부호는 옵션에 따라 지운다. */
export function normalize(text, { punctuation = false } = {}) {
  let value = String(text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!punctuation) {
    value = value.replace(PUNCTUATION, '').trim().replace(/\s+/g, ' ');
  }
  return value;
}

/**
 * 정답과 입력을 글자 단위로 비교한다.
 * Levenshtein DP를 채운 뒤 역추적하며 equal/substitute/delete/insert 연산을 만든다.
 * 같은 비용이면 치환을 먼저 고른다(설계 예시처럼 "꽃이→꼬치"가 치환 2회로 보이도록).
 */
export function diffChars(correct, input) {
  const a = chars(correct);
  const b = chars(input);
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));

  for (let i = 0; i <= n; i += 1) dp[i][0] = i;
  for (let j = 0; j <= m; j += 1) dp[0][j] = j;

  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j - 1] + cost, // 같음 또는 치환
        dp[i - 1][j] + 1, // 정답 글자가 입력에 없음(빠짐)
        dp[i][j - 1] + 1, // 입력에만 있는 글자(더 씀)
      );
    }
  }

  const ops = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      ops.push({ type: 'equal', correct: a[i - 1], input: b[j - 1] });
      i -= 1;
      j -= 1;
      continue;
    }
    if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      ops.push({
        type: 'substitute',
        correct: a[i - 1],
        input: b[j - 1],
        jamo: describeJamoDiff(a[i - 1], b[j - 1]),
      });
      i -= 1;
      j -= 1;
      continue;
    }
    if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      ops.push({ type: 'delete', correct: a[i - 1], input: null });
      i -= 1;
      continue;
    }
    ops.push({ type: 'insert', correct: null, input: b[j - 1] });
    j -= 1;
  }
  return ops.reverse();
}

function fmt(text) {
  return String(text ?? '').replace(/ /g, '␣');
}

/**
 * 연속된 같은 종류의 연산을 묶어 화면에 그리기 좋은 토큰으로 만든다.
 * kind: ok | change | missing | extra
 */
export function toDisplayTokens(ops) {
  const tokens = [];
  let run = null;

  const flush = () => {
    if (!run) return;
    const label = run.kind === 'ok'
      ? run.correct
      : run.kind === 'change'
        ? `${fmt(run.correct)}→${fmt(run.input)}`
        : run.kind === 'missing'
          ? `${fmt(run.correct)} 빠짐`
          : `${fmt(run.input)} 더 씀`;
    tokens.push({ ...run, label });
    run = null;
  };

  for (const op of ops) {
    const kind = op.type === 'equal'
      ? 'ok'
      : op.type === 'substitute'
        ? 'change'
        : op.type === 'delete'
          ? 'missing'
          : 'extra';

    if (!run || run.kind !== kind) {
      flush();
      run = { kind, correct: '', input: '' };
    }
    run.correct += op.correct ?? '';
    run.input += op.input ?? '';
  }
  flush();
  return tokens;
}

/** 한 문장을 채점해 거리, 정확도, 별점, 오류 개수를 돌려준다. */
export function scoreSentence(correct, input, options = {}) {
  const correctText = normalize(correct, options);
  const inputText = normalize(input, options);
  const ops = diffChars(correctText, inputText);

  const counts = { substitute: 0, delete: 0, insert: 0 };
  for (const op of ops) {
    if (op.type === 'substitute') counts.substitute += 1;
    else if (op.type === 'delete') counts.delete += 1;
    else if (op.type === 'insert') counts.insert += 1;
  }
  const distance = counts.substitute + counts.delete + counts.insert;
  const length = chars(correctText).length;
  const accuracy = length === 0
    ? (distance === 0 ? 1 : 0)
    : clamp(1 - distance / length, 0, 1);

  // 빈 제출은 앱에서 막지만, 방어적으로 0별 처리한다.
  const stars = distance === 0 ? 3 : accuracy >= 0.8 ? 2 : accuracy > 0 ? 1 : 0;

  return { correctText, inputText, ops, counts, distance, accuracy, stars };
}

/** counts를 스크린리더용 한 줄 요약으로 바꾼다. */
export function summarize(counts = {}) {
  const parts = [];
  const { substitute = 0, delete: missing = 0, insert: extra = 0 } = counts;
  if (substitute) parts.push(`${substitute}글자 틀림`);
  if (missing) parts.push(`${missing}글자 빠짐`);
  if (extra) parts.push(`${extra}글자 더 씀`);
  return parts.length ? parts.join(', ') : '완벽해요';
}
