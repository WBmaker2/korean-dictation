# 한글 받아쓰기 구현 계획

| 항목 | 내용 |
| --- | --- |
| 기준 문서 | [`korean-dictation.md`](../korean-dictation.md) (설계 v0.1, 2026-12-07) |
| 계획 버전 | 1.0 |
| 작성일 | 2026-12-07 |
| 구현 범위 | 설계 Phase 1(MVP) 전체 + 접근성·모바일 요구사항 |
| 기술 스택 | HTML5, CSS3, Vanilla JavaScript(ES Modules), `node:test` |
| 앱 위치 | 저장소 루트가 곧 앱 루트 |
| 배포 형태 | 정적 호스팅, 빌드 단계 없음 |

---

## 1. 목표

10문장 세트를 **듣고 → 쓰고 → 글자 단위로 채점받고 → 오답을 다시 푸는** 흐름을
서버 없이 브라우저에서 완성한다.

### 1.1 이번 계획에 포함

- [ ] 문장 듣기(TTS), 느리게 재생, 다시 듣기 횟수 제한
- [ ] 입력 → 제출 → 글자 단위 diff 채점
- [ ] 문장별 결과, 세트 결과(정확도·별점·틀린 문장)
- [ ] 오답 노트 저장 및 오답만 다시 풀기
- [ ] 설정(재생 속도, 반복 횟수, 문장부호 채점)
- [ ] 학습 기록(누적 시도·정답, 범주별 정확도, 연속 학습일)
- [ ] TTS 미지원 시 "보고 쓰기" 모드
- [ ] 홈의 "업데이트 내역" 버튼과 모달
- [ ] 단위 테스트와 수동 QA 체크리스트

### 1.2 이번 계획에서 제외

- PWA/오프라인, 서비스 워커
- 사용자 문장 추가, 급수(초1~초6) 팩
- 다국어 설명 툴팁
- 서버 API, 계정, 동기화, 분석 도구

---

## 2. 구현 전에 확정한 결정

설계 문서에 명시되지 않았거나 서로 충돌하는 지점은 아래처럼 확정한다.
구현 중 이 결정을 바꾸면 이 문서도 함께 갱신한다.

| # | 쟁점 | 결정 | 이유 |
| --- | --- | --- | --- |
| D1 | 앱 위치 | 저장소 루트에 바로 구현 (`apps/korean-dictation/` 중첩 없음) | 현재 저장소 자체가 이 앱 전용 폴더 |
| D2 | 문장 데이터 로딩 | `data/sentences.json`을 `fetch`로 로드하고, 로컬 실행은 정적 서버 사용 | ES Modules와 `fetch`는 `file://`에서 동작하지 않음. 배포는 정적 호스팅 전제 |
| D3 | 채점 알고리즘 | LCS가 아니라 **Levenshtein 거리 + 역추적(backtrace)** | 설계 4.3의 예시(`꽃이`→`꼬치`)는 치환 2회인데, LCS만 쓰면 삭제·삽입 4회로 잘못 표시됨 |
| D4 | 정확도 집계 | 세트 정확도 = `1 - Σ편집거리 / Σ정답길이` | 문장 길이가 다를 때 단순 평균보다 공정 |
| D5 | 빈 입력 | 제출 버튼 비활성 + Enter 무시, 빈 제출은 채점하지 않음 | 별점 1점이 붙는 것을 방지 |
| D6 | 오답 노트 정답 처리 | 정답이면 `count` 1 감소, 0이면 항목 삭제 | "다시 풀기"의 보상이 눈에 보이게 함 |
| D7 | 다시 듣기 횟수 | 최초 1회 + 설정값(기본 2회) = 최대 3회. 느리게 재생도 1회 차감 | 설계 5.2의 "다시 듣기 2회 남음"과 일치 |
| D8 | 첫 문장 자동 재생 | 하지 않음. 듣기 버튼을 펄스로 안내 | 브라우저 자동 재생 정책과 iOS 제약 회피 |
| D9 | 업데이트 내역 | 홈 버튼 → `<dialog>` 모달, `docs/UPDATELOG.md` 내용을 `data/updatelog.js`로 옮겨 렌더 | 빌드 없이 정적 파일만으로 동작 |
| D10 | 누적 별 | `stats.totalStars`를 추가해 세트 종료 시 합산 | 홈의 "★ 24" 표시에 필요 |

---

## 3. 최종 파일 구조

```
korean-dictation/
├── index.html
├── styles.css
├── README.md                 # 실행 방법, 지원 브라우저
├── package.json              # type: module, test/serve 스크립트 (의존성 0)
├── data/
│   ├── sentences.json        # 문장 30개 (5범주 × 6문장)
│   └── updatelog.js          # 업데이트 내역 데이터 (모달용)
├── js/
│   ├── app.js                # 상태 머신, 세션 관리, 이벤트
│   ├── diff.js               # 정규화 + diff + 점수 (순수 함수)
│   ├── storage.js            # localStorage 래퍼, 메모리 폴백
│   ├── tts.js                # speechSynthesis 래퍼, 음성 감지
│   └── ui.js                 # 렌더링 헬퍼, 토큰 표시, 포커스/안내
├── tests/
│   ├── diff.test.js
│   ├── data.test.js
│   ├── storage.test.js
│   └── perf.test.js          # 선택: 채점 속도 측정
└── docs/
    ├── IMPLEMENTATION_PLAN.md
    └── UPDATELOG.md
```

- `data/updatelog.js`는 `export const updates = [{ date, items: [] }]` 형태로 두고,
  `docs/UPDATELOG.md`와 내용을 수동으로 동기화한다(빌드 도구 없음).
- `package.json`에는 외부 의존성을 추가하지 않는다.

---

## 4. 구현 순서

각 Phase는 앞 Phase의 완료 기준을 통과한 뒤 진행한다.
Phase 2(데이터)는 Phase 1과 병행할 수 있다.

> 이 문서의 **Phase 0~7은 구현 작업 단계**이고, 설계 문서의 **Phase 1~3은 제품 확장 단계**다.
> 이름이 같아 헷갈리지 않도록 구분해서 읽는다.

### Phase 0. 프로젝트 골격

- [ ] `package.json` 생성 (`"type": "module"`, `"test": "node --test tests/"`, `"serve": "python3 -m http.server 8080"`)
- [ ] `index.html` 기본 구조: `#app`, `aria-live` 영역, `<dialog>` 컨테이너
- [ ] `styles.css` 디자인 토큰(색·간격·타이포)과 시스템 폰트 스택
- [ ] `README.md`에 실행 방법과 "로컬 서버 필요" 안내

**완료 기준**: `npm run serve` 후 `http://localhost:8080`에서 빈 앱 셸이 열린다.

---

### Phase 1. 채점 코어 (`js/diff.js`) + 테스트

UI보다 먼저 순수 함수를 완성한다.

- [ ] `normalize(text, { punctuation })`
- [ ] `diffChars(correct, input)` — Levenshtein DP + 역추적
- [ ] `toDisplayTokens(ops)` — 연속 변경 묶음, 공백은 `␣`로 표시
- [ ] `scoreSentence(correct, input, options)` — 거리·정확도·별점·counts
- [ ] `summarize(counts)` — "2글자 틀림, 1글자 빠짐"
- [ ] `tests/diff.test.js` 작성

**완료 기준**:
- `npm test` 통과
- 설계 4.3 예시가 `[꽃→꼬] [이→치]`로 표시된다(치환 2회)
- 100문장 채점이 10ms 이내(로컬 측정)

---

### Phase 2. 문장 데이터 30개 (`data/sentences.json`)

- [ ] 범주별 6문장 × 5범주 = 30문장
- [ ] 난이도 1~3을 범주마다 고르게 배분
- [ ] 각 문장에 `hint`(선택)와 `note`(규칙 설명) 작성
- [ ] `tests/data.test.js`로 스키마 검증

**데이터 작성 규칙**

| 항목 | 규칙 |
| --- | --- |
| 길이 | 5~30자(공백 포함), 한 문장 |
| 중복 | `text` 정규화 기준 중복 금지 |
| 범주 | `받침`, `띄어쓰기`, `소리나는대로`, `자주틀리는말`, `외래어` 중 하나 |
| ID | `s001`~`s030`, 재사용 금지 |
| note | "왜 틀리기 쉬운지"를 한 문장으로 설명 |
| 저작권 | 직접 작성한 문장만 사용 |

**완료 기준**: `npm test`에서 데이터 검증 통과, 범주 필터로 모든 범주 플레이 가능.

---

### Phase 3. 저장소 (`js/storage.js`)

- [ ] `createStore(storageLike)` 팩토리 — 테스트에서 가짜 저장소 주입 가능
- [ ] 기본 상태 생성, 손상된 JSON 방어, 저장 실패 시 메모리 폴백
- [ ] `saveSettings`, `recordAttempt`, `addWrongNote`, `resolveWrongNote`, `touchStreak`, `reset`
- [ ] 날짜 키는 **로컬 시간** 기준 `YYYY-MM-DD`
- [ ] `tests/storage.test.js` 작성

**완료 기준**: 손상 데이터·저장 예외·연속 학습일 경계(오늘/어제/3일 전) 테스트 통과.

---

### Phase 4. 음성 (`js/tts.js`)

- [ ] `isSupported()`, `loadVoices(timeout)`, `hasKoreanVoice(voices)`
- [ ] `speak(text, { rate, onEnd, onError })`, `cancel()`
- [ ] `voiceschanged` 대기 + 타임아웃 처리
- [ ] 한국어 음성 없음 판정 → 보고 쓰기 모드 신호
- [ ] 재생 중 재클릭 시 `cancel()` 후 재생 (겹침 방지)

**완료 기준**: 수동 QA — 재생·느리게·연타·문장 전환 시 이전 음성이 남지 않는다.

---

### Phase 5. 핵심 연습 플로우 UI

화면: 홈 → 세트 설정 → 연습 → 문장 결과 → 세트 결과

- [ ] `app.js` 상태 머신과 단일 `render()` 구조
- [ ] 세트 구성: 범주·난이도 필터, Fisher-Yates 셔플, 최대 10문장
- [ ] 연습 화면: 진행 표시, 듣기/느리게, 남은 횟수, 입력, 힌트, 제출
- [ ] IME 조합 중 Enter 제출 방지(`isComposing`)
- [ ] 문장 결과: 정답/내 답, 토큰 diff, 오류 요약, `aria-live` 안내
- [ ] 세트 결과: 별점, 정확도, 맞은/틀린 문장, 틀린 문장 다시 풀기
- [ ] 제출 시 `stats`·오답 노트·streak 갱신
- [ ] TTS 없음: 상단 배너 + 문장을 보여 주는 "보고 쓰기" 모드
- [ ] 다음 단계 버튼에 `btn-pulse` 적용

**완료 기준**: 10문장 세트를 처음부터 끝까지 완주하고, 새로고침 후 기록이 유지된다.

---

### Phase 6. 보조 화면

- [ ] 오답 노트: 목록(횟수·최근 날짜), 오답만 다시 풀기, 항목 삭제
- [ ] 학습 기록: 누적 시도/정답/정확도, 범주별 표, 연속 학습일, 누적 별
- [ ] 설정: 속도(0.7~1.2), 반복(0~3), 문장부호 채점, 데이터 초기화(확인 대화상자)
- [ ] 업데이트 내역 모달: 홈 버튼 → 날짜 내림차순 타임라인
- [ ] 저장 실패 배너(1회 표시), 데이터 로드 실패 화면

**완료 기준**: 모든 화면을 키보드만으로 오갈 수 있고, 모달은 ESC로 닫힌다.

---

### Phase 7. 접근성·모바일 QA·문서 마감

- [ ] `aria-live` 요약, 아이콘 버튼 `aria-label`, 포커스 링
- [ ] 색 외에 기호·취소선으로 오류 표시, 범례 제공
- [ ] `prefers-reduced-motion`에서 전환 애니메이션 제거
- [ ] 360px 폭, iOS 안전 영역, 입력창 18px 이상
- [ ] 키보드 전용 시나리오 점검
- [ ] `docs/UPDATELOG.md`와 `data/updatelog.js` 갱신
- [ ] README에 지원 브라우저·알려진 제한 정리

**완료 기준**: 9장의 수동 QA 체크리스트 전 항목 통과.

---

## 5. 모듈 명세

### 5.1 `js/diff.js`

```js
export function normalize(text, { punctuation = false } = {}) {}

export function diffChars(correct, input) {}
// 반환: [{ type: 'equal'|'substitute'|'delete'|'insert',
//          correct: string|null, input: string|null }]

export function toDisplayTokens(ops) {}
// 반환: [{ kind: 'ok'|'change'|'missing'|'extra', label: string }]

export function scoreSentence(correct, input, options) {}
// 반환: {
//   correctText, inputText, distance, accuracy, stars,
//   ops, counts: { substitute, delete, insert }
// }

export function summarize(counts) {}
```

**정규화 순서**

1. `NFC` 정규화
2. 앞뒤 공백 제거
3. 연속 공백 → 한 칸
4. 문장부호 옵션이 꺼져 있으면 문장부호 제거 후 다시 앞뒤 공백 제거

문장부호 제거 대상: `.,!?~"'“”‘’…·`
띄어쓰기는 옵션과 무관하게 항상 채점한다.

**DP 규칙**

- 문자 단위는 `Array.from()`으로 코드 포인트 기준 분리
- `d[i][j] = min(d[i-1][j]+1, d[i][j-1]+1, d[i-1][j-1]+cost)`
- 역추적 우선순위: **치환 → 삭제 → 삽입**
  - 같은 비용이면 치환을 먼저 선택해야 설계 예시가 `꽃→꼬`, `이→치`로 보인다.
- 정답·입력 모두 정규화한 뒤 비교하고, 화면에는 정규화된 문자열을 사용한다.

**점수**

```
정확도 = clamp(1 - distance / max(1, 정답 글자 수), 0, 1)
별점   = distance === 0        → 3
         accuracy >= 0.8      → 2
         그 외                → 1
빈 입력은 앱에서 제출 차단(테스트용으로는 0점)
```

**표시 토큰**

| 상황 | 표시 |
| --- | --- |
| 일치 | 일반 글자 |
| 치환 | `꽃→꼬` (빨강 + 취소선) |
| 빠짐 | `␣` 또는 `+` 기호와 함께 "빠짐" 라벨 |
| 더 씀 | `꼬+` 형태로 추가 표시 |
| 공백 빠짐 | `␣빠짐` |

연속된 같은 종류의 변경은 한 토큰으로 묶어 글자마다 색이 튀지 않게 한다.

---

### 5.2 `data/sentences.json`

```json
[
  {
    "id": "s001",
    "text": "꽃이 피었다",
    "category": "받침",
    "difficulty": 1,
    "hint": "꽃 + 이",
    "note": "받침 'ㅊ'을 소리 나는 대로 적지 않도록 주의"
  }
]
```

- 필수 필드: `id`, `text`, `category`, `difficulty`
- 선택 필드: `hint`, `note`
- `difficulty`는 1~3 정수
- 범주 값은 위 5개 문자열만 허용

---

### 5.3 `js/storage.js`

```js
export const STORAGE_KEY = 'korean-dictation:v1';

export function createStore(storage) {
  return {
    getState(), getSettings(), isMemoryOnly(),
    saveSettings(patch),
    recordAttempt({ sentence, result }),
    addWrongNote({ sentence, wrongText, at }),
    resolveWrongNote(sentenceId),
    removeWrongNote(sentenceId),
    touchStreak(todayKey),
    addStars(amount),
    reset(),
    onSaveError(handler),
  };
}
```

**기본 상태**

```json
{
  "version": 1,
  "settings": { "rate": 0.9, "repeat": 2, "punctuation": false },
  "wrongNotes": [],
  "stats": {
    "attempts": 0,
    "correct": 0,
    "totalStars": 0,
    "byCategory": {}
  },
  "streak": { "lastStudyDate": "", "days": 0 }
}
```

**동작 규칙**

| 상황 | 처리 |
| --- | --- |
| 저장 성공 | 즉시 write-through |
| 저장 예외(용량·프라이빗 모드) | 메모리 상태 유지 + 배너 1회 안내 |
| JSON 손상 | 기본 상태로 시작, 원본 키는 덮어쓰지 않고 다음 저장 시 교체 |
| 오답 추가 | 같은 `sentenceId`면 `count++`, `wrong`·`lastAt` 갱신 |
| 오답 정답 | `count--`, 0이면 배열에서 제거 |
| 학습일 | 오늘과 같으면 유지, 어제면 `days+1`, 그 외에는 1 |
| 초기화 | 확인 대화상자 후 저장 키 삭제 + 기본 상태 |

날짜 계산은 UTC가 아니라 로컬 자정 기준으로 한다.

---

### 5.4 `js/tts.js`

```js
export function isSupported() {}
export async function loadVoices(timeoutMs = 1500) {}
export function hasKoreanVoice(voices) {}
export function speak(text, { rate, onEnd, onError } = {}) {}
export function cancel() {}
```

- `speechSynthesis.getVoices()`가 비어 있으면 `voiceschanged`를 기다린다.
- 현재 `SpeechSynthesisUtterance`를 모듈 변수로 붙잡아 둔다(iOS Safari GC 문제 방지).
- 재생 전 `cancel()` 호출로 이전 문장을 끊는다.
- 속도는 0.5~1.5로 클램프, "느리게"는 `max(0.5, rate - 0.2)`.
- 한국어 음성 판정은 `lang.startsWith('ko')`.
- 한국어 음성이 없으면 `app.js`가 보고 쓰기 모드로 전환한다.

---

### 5.5 `js/app.js`

**상태 머신**

```
boot → home → setup → practice → sentenceResult → practice … → setResult → home
                                    ↘ wrongNotes → practice(source='wrong')
```

**세션 객체**

```js
const session = {
  source: 'set' | 'wrong',
  queue: [],        // sentence 객체
  index: 0,
  answers: [],      // { sentenceId, input, result }
  playsLeft: 0,
  hintOpen: false,
};
```

**세트 구성**

1. 범주(전체/5범주), 난이도(전체/1/2/3) 필터
2. Fisher-Yates 셔플
3. 최대 10문장 선택(가용 문장이 적으면 있는 만큼)
4. 오답 모드: 오답 노트의 `sentenceId`를 `count` 내림차순, `lastAt` 오름차순으로 최대 10개

**제출 처리 순서**

1. 빈 입력이면 중단
2. `scoreSentence()`로 채점
3. `session.answers`에 추가
4. `store.recordAttempt()` — stats, 범주별 집계
5. 틀렸으면 `addWrongNote()`, 맞았으면 `resolveWrongNote()`
6. `store.touchStreak(오늘)` — 하루 첫 제출에만 반영
7. 문장 결과 렌더 + `aria-live` 요약

**이벤트**

- `#app`에 이벤트 위임, `data-action` 속성으로 분기
- Enter 제출은 `event.isComposing`이면 무시
- 제출 후 입력 `readOnly`, 결과 화면에서 Enter로 다음 문장
- 새 화면 진입 시 제목에 `tabindex="-1"` 후 포커스

---

### 5.6 `js/ui.js`

- `escape` 없이 `textContent` 기반으로 사용자 입력을 렌더링한다.
- `renderTokens()`, `announce()`, `focusView()`, `openDialog()`, `closeDialog()`
- 토큰에는 색과 함께 기호/취소선, `aria-label`(예: "꽃을 꼬로 씀")을 넣는다.
- 결과 요약 예: "2글자 틀림, 1글자 빠짐. 정확도 67%."

---

## 6. 화면별 요구사항

### 6.1 홈

| 요소 | 동작 |
| --- | --- |
| 연속 학습일, 누적 별 | `streak.days`, `stats.totalStars` 표시, 0이면 숨김 |
| 연습 시작 | 설정 대화상자 → 세트 시작 (펄스) |
| 오답 노트 | 오답 목록 화면, 없으면 빈 상태 안내 |
| 학습 기록 | 통계 화면 |
| 설정 | 설정 화면 |
| 업데이트 내역 | 모달 열기, 날짜 내림차순 |
| TTS 배너 | 한국어 음성 없을 때만 표시 |

### 6.2 세트 설정 대화상자

- 범주: 전체 / 받침 / 띄어쓰기 / 소리나는대로 / 자주틀리는말 / 외래어
- 난이도: 전체 / 1 / 2 / 3
- 시작 버튼, 취소 버튼
- 선택값은 세션에만 적용하고 설정에는 저장하지 않는다.

### 6.3 연습 화면

| 요소 | 요구 |
| --- | --- |
| 진행 | `3 / 10`, 범주 칩 |
| 듣기 | 큰 버튼, 남은 횟수 표시, 0이면 비활성 |
| 느리게 | 듣기와 같은 횟수 차감 |
| 입력 | `input[type=text]`, 18px 이상, `autocomplete=off`, `spellcheck=false` |
| 힌트 | 접었다 펴기, 열어도 채점에는 영향 없음 |
| 제출 | 빈 입력이면 비활성, 펄스 |
| 보고 쓰기 | TTS 없음일 때 문장 텍스트를 입력창 위에 표시 |

### 6.4 문장 결과

- 정답과 내 답을 나란히 표시
- 토큰 diff + 범례(일치/틀림/빠짐/더 씀)
- 오류 요약 문장(`aria-live`)
- `note`가 있으면 규칙 설명 표시
- "다음 문장" 버튼(펄스), 마지막 문장이면 "결과 보기"

### 6.5 세트 결과

- 별점(3/2/1), 세트 정확도, 맞은/틀린 문장 수
- 틀린 문장 목록: 정답 → 내 답
- "틀린 문장 다시 풀기"(펄스), "홈으로"
- 틀린 문장이 없으면 축하 문구와 "한 세트 더" 버튼

### 6.6 오답 노트

- `count` 내림차순, 같으면 최근 날짜 내림차순
- 항목: 정답, 최근 오답, 횟수, 마지막 날짜
- "오답만 다시 풀기"(펄스), 항목별 삭제(확인)
- 정답 처리로 항목이 사라지면 목록 즉시 갱신

### 6.7 학습 기록

- 누적 시도/정답/정확도, 누적 별, 연속 학습일
- 범주별 표: 시도, 정답, 정확도 막대
- 기록이 없으면 빈 상태 안내

### 6.8 설정

- 재생 속도: 0.7 / 0.8 / 0.9 / 1.0 / 1.1 / 1.2
- 반복 횟수: 0 / 1 / 2 / 3
- 문장부호 채점: 켜기/끄기
- TTS 상태: "사용 가능" / "한국어 음성 없음"
- 데이터 초기화: 확인 대화상자, 되돌릴 수 없음 안내

### 6.9 업데이트 내역 모달

- `<dialog>` 사용, ESC·배경 클릭으로 닫기
- 날짜 최신순, 날짜별 항목 목록
- 데이터는 `data/updatelog.js`에서 가져온다.

---

## 7. 점수·상태 규칙 요약

| 항목 | 규칙 |
| --- | --- |
| 문장 정확도 | `clamp(1 - distance / 정답 길이, 0, 1)` |
| 별점 | 100% → 3, 80% 이상 → 2, 그 외 → 1 |
| 세트 정확도 | `clamp(1 - Σ거리 / Σ정답길이, 0, 1)` |
| 세트 점수 | `Σ문장별 별점 × 10` (10문장 만점 300) |
| 누적 별 | 세트 종료 시 `stats.totalStars`에 합산 |
| 연속 학습일 | 하루 첫 제출 기준, 어제와 이어지면 +1 |
| 오답 노트 | 틀리면 추가/증가, 맞히면 감소/삭제 |
| 문장부호 | 설정이 꺼져 있으면 채점 전 제거 |
| 띄어쓰기 | 항상 채점 |

---

## 8. 접근성·모바일 요구사항

- [ ] 모든 버튼 최소 44×44px, 아이콘 버튼에 `aria-label`
- [ ] 키보드만으로 전체 플로우 완주 가능, `:focus-visible` 링
- [ ] 채점 요약은 `aria-live="polite"`, 결과 제목으로 포커스 이동
- [ ] 색만으로 오류를 구분하지 않음(기호·취소선·범례)
- [ ] `prefers-reduced-motion: reduce`에서 펄스·전환 애니메이션 제거
- [ ] 18px 이상 입력 글자, 모바일 키보드가 입력창을 가리지 않는 스크롤
- [ ] iOS 안전 영역(`env(safe-area-inset-bottom)`) 확보
- [ ] 360px 폭에서 가로 스크롤 없음
- [ ] TTS 없이도 모든 기능 사용 가능
- [ ] 대화상자는 네이티브 `<dialog>`로 포커스 트랩 확보
- [ ] `lang="ko"` 설정, 문장 데이터도 한국어로 읽히도록 마크업

---

## 9. 테스트 계획

### 9.1 단위 테스트

`npm test` = `node --test tests/`

| 파일 | 케이스 |
| --- | --- |
| `diff.test.js` | 정규화: 앞뒤 공백, 연속 공백, 문장부호 on/off, NFC 조합, 빈 문자열 |
| | diff: 완전 일치, 치환 1회, 삭제 1회, 삽입 1회, 공백만 다름, `꽃이`→`꼬치`가 치환 2회, 빈 입력, 긴 입력 |
| | 점수: 만점 3별, 정확도 0.8 경계 2별, 0.5 1별, 0 클램프, 정답 길이 0 방어 |
| | 요약: counts → "N글자 틀림, N글자 빠짐" |
| `data.test.js` | 30개, ID 중복 없음, 범주 enum, 난이도 1~3, 텍스트 중복 없음, 길이 5~30자 |
| `storage.test.js` | 기본값, 손상 JSON, 저장 예외 → 메모리 폴백, 오답 upsert/감소/삭제, streak 오늘/어제/3일 전, reset |
| `perf.test.js` (선택) | 40자 문장 100개 채점 합계 50ms 이내(CI 여유값) |

### 9.2 수동 QA 체크리스트

- [ ] Chrome(한국어 음성 있음): 10문장 완주, 듣기·느리게·횟수 차감
- [ ] 한국어 음성 없는 환경(DevTools에서 `getVoices`를 빈 배열로): 배너 + 보고 쓰기
- [ ] 듣기 연타: 이전 음성이 겹치지 않음
- [ ] iOS Safari: 키보드에 입력창이 가리지 않음, TTS 재생
- [ ] Android Chrome: 360px 폭, 가로 스크롤 없음
- [ ] 키보드 전용: Tab/Enter/Space로 시작→제출→다음→결과→홈
- [ ] IME 조합 중 Enter: 제출되지 않음
- [ ] 문장부호 설정 on/off에 따라 채점 결과가 달라짐
- [ ] 오답 노트: 틀리면 증가, 다시 풀어 맞히면 감소, 0이면 삭제
- [ ] 새로고침 후 설정·오답·기록 유지
- [ ] localStorage 차단(프라이빗 모드): 배너 1회, 세션은 계속 동작
- [ ] 데이터 로드 실패(파일명 변경): 안내 화면, 빈 화면 아님
- [ ] 업데이트 내역 모달: ESC·배경 클릭으로 닫힘
- [ ] `prefers-reduced-motion`에서 애니메이션 없음

### 9.3 크기·성능 확인

```bash
du -sk index.html styles.css data js   # 150KB 이하
npm test
```

100문장 채점 시간은 테스트에서 `performance.now()`로 측정해 로그로 남긴다.

---

## 10. 리스크와 대응

| 리스크 | 영향 | 대응 |
| --- | --- | --- |
| `file://`에서 fetch 실패 | 앱이 빈 화면 | 로드 실패 안내 + README에 서버 실행 명시 |
| 한국어 TTS 음성 없음 | 듣기 불가 | 배너 + 보고 쓰기 모드, 설정에 상태 표시 |
| 음성 목록 비동기 로드 | 첫 재생 실패 | `voiceschanged` 대기 + 타임아웃 후 재확인 |
| iOS Safari 발화 객체 GC | 소리 끊김 | utterance를 모듈 변수로 유지 |
| IME 조합 중 Enter | 미완성 글자 제출 | `isComposing` 가드 |
| localStorage 사용 불가 | 저장 실패 | 메모리 폴백 + 1회 배너 |
| LCS 기반 채점 오표시 | 치환이 삭제+삽입으로 보임 | Levenshtein + 치환 우선 역추적(D3) |
| 문장 데이터 품질 | 학습 효과 저하 | 데이터 검증 테스트 + 범주별 검수 |
| 자동 재생 차단 | 첫 문장 무음 | 자동 재생하지 않고 듣기 버튼 안내(D8) |
| 느린 재생과 횟수 제한 충돌 | 접근성 저하 | 느리게도 차감하되, 기본 반복 2회로 완화 |

---

## 11. 마일스톤

| Phase | 산출물 | 완료 기준 | 의존 |
| --- | --- | --- | --- |
| 0 | 골격, README | 정적 서버에서 셸 표시 | — |
| 1 | `diff.js`, 테스트 | 채점 테스트 통과, 예시 재현 | 0 |
| 2 | 문장 30개 | 데이터 검증 통과, 전 범주 플레이 | 0 |
| 3 | `storage.js` | 저장·복구·streak 테스트 통과 | 0 |
| 4 | `tts.js` | 수동 음성 QA 통과 | 0 |
| 5 | 연습 플로우 | 10문장 세트 완주 | 1·2·3·4 |
| 6 | 보조 화면 | 오답·기록·설정·업데이트 내역 동작 | 5 |
| 7 | QA·문서 | 수동 체크리스트 전 항목 통과 | 6 |

---

## 12. 완료 정의 (Definition of Done)

- [ ] `npm test` 전체 통과
- [ ] 10문장 세트 완주, 세트 결과와 오답 노트가 정상 반영
- [ ] 오답만 다시 풀기에서 맞히면 오답 횟수가 줄어든다
- [ ] 새로고침 후 설정·오답·통계·streak 유지
- [ ] TTS 없는 환경에서 배너와 보고 쓰기 모드 동작
- [ ] 키보드만으로 전체 플로우 완주
- [ ] 360px 폭에서 레이아웃 깨짐 없음
- [ ] 외부 네트워크 요청 0건(폰트·스크립트·이미지 포함)
- [ ] 번들 크기 150KB 이하
- [ ] `docs/UPDATELOG.md`와 `data/updatelog.js`에 이번 작업 기록
- [ ] README에 실행 방법과 지원 범위 정리

---

## 13. 이후 확장 연결

이번 구현이 끝나면 아래 순서로 확장한다.

1. **설계 Phase 2**: 범주별 문장을 10개 이상으로 늘려 필터 세트도 10문장 채우기
2. **설계 Phase 2**: 단어 카드 모드(짧은 단어 → 문장)
3. **설계 Phase 3**: 급수별 팩, 자유 연습(사용자 문장), PWA 오프라인
4. **설계 Phase 3**: 규칙 해설 카드, JSON 내보내기/가져오기

각 확장은 `data/sentences.json` 스키마를 유지하고, 새 화면은 같은 상태 머신에 뷰만 추가하는 방식으로 붙인다.

> **2026-12-07~08 구현 완료**: 문장 확장(70개), 단어 카드 모드(단어 50개), 급수(초1~초6) 필터, 규칙 해설 카드,
> 문장 팩·학습 기록 JSON 내보내기/가져오기, 자유 연습(내 문장), PWA 오프라인, 일일 목표.
> 구현하면서 `data/words.json`과 `js/data.js`가 추가되었고, 저장소에는 가져온 문장(`customSentences`)과
> 백업 복원(`importState`) 기능이 붙었다. PWA는 `manifest.webmanifest`, `sw.js`, `icons/`로 구성된다.
