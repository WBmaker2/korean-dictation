// 학습 도우미 계산. DOM에 의존하지 않는 순수 함수만 둔다.

/**
 * 범주별 정확도에서 가장 약한 범주를 고른다.
 * 시도 횟수가 적은 범주는 우연에 흔들리므로 minAttempts 미만이면 제외한다.
 * 정확도가 같으면 시도가 많은(근거가 많은) 범주를 고른다.
 */
export function pickWeakCategory(byCategory, { minAttempts = 3 } = {}) {
  let best = null;

  for (const [category, value] of Object.entries(byCategory ?? {})) {
    const attempts = Number(value?.attempts);
    const correct = Number(value?.correct);
    if (!Number.isFinite(attempts) || !Number.isFinite(correct) || attempts < minAttempts) continue;

    const accuracy = correct / attempts;
    if (
      !best
      || accuracy < best.accuracy
      || (accuracy === best.accuracy && attempts > best.attempts)
    ) {
      best = { category, accuracy, attempts, correct };
    }
  }

  return best;
}
