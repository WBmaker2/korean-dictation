# 한글 받아쓰기 (Korean Dictation)

브라우저 음성으로 문장을 듣고 받아쓰면, 글자 단위로 채점해 주는 맞춤법 연습 앱입니다.
서버·API·외부 라이브러리 없이 HTML, CSS, Vanilla JavaScript만으로 동작합니다.

## 실행 방법

ES Modules와 `fetch`를 쓰기 때문에 `index.html`을 직접 열지 말고 로컬 서버로 실행합니다.

```bash
npm run serve
# 또는
python3 -m http.server 8080
```

브라우저에서 <http://localhost:8080> 을 엽니다.

## 테스트

```bash
npm test
```

`node:test`로 글자 비교·점수 계산, 저장소, 문장 데이터, 채점 속도를 검사합니다.

## 사용 방법

1. **연습 시작**에서 규칙 범주와 난이도를 고릅니다.
2. 문장을 듣고(느리게 재생 가능) 입력창에 적습니다.
3. **확인**을 누르면 틀린 글자, 빠진 글자, 더 쓴 글자를 색과 기호로 보여 줍니다.
4. 10문장을 마치면 정확도·별점·틀린 문장 목록이 나옵니다.
5. 틀린 문장은 **오답 노트**에 쌓이고, 오답만 다시 풀 수 있습니다.

다시 듣기 횟수, 재생 속도, 문장부호 채점 여부는 **설정**에서 바꿀 수 있습니다.
한국어 음성이 없는 브라우저에서는 문장을 보며 쓰는 **보고 쓰기** 모드로 자동 전환됩니다.

## 폴더 구조

```
.
├── index.html
├── styles.css
├── data/
│   ├── sentences.json   # 문장 30개
│   └── updatelog.js     # 업데이트 내역 모달 데이터
├── js/
│   ├── app.js           # 화면 상태, 세션, 이벤트
│   ├── diff.js          # 정규화 + 글자 단위 비교 + 점수 (순수 함수)
│   ├── storage.js       # localStorage 래퍼 (메모리 폴백)
│   ├── tts.js           # speechSynthesis 래퍼
│   └── ui.js            # 렌더링 헬퍼
├── tests/
└── docs/
    ├── IMPLEMENTATION_PLAN.md
    └── UPDATELOG.md
```

## 문장 추가하기

`data/sentences.json`에 아래 형식으로 추가하면 됩니다.

```json
{
  "id": "s031",
  "text": "새 문장",
  "category": "받침",
  "difficulty": 2,
  "hint": "선택: 짧은 힌트",
  "note": "선택: 왜 틀리기 쉬운지 설명"
}
```

- `category`: `받침`, `띄어쓰기`, `소리나는대로`, `자주틀리는말`, `외래어` 중 하나
- `difficulty`: 1(쉬움) ~ 3(어려움)
- `id`는 중복되지 않게, `text`는 공백을 정리했을 때 다른 문장과 겹치지 않게 합니다.
- 추가 후 `npm test`를 실행하면 형식 오류를 잡을 수 있습니다.

## 저장되는 데이터

- `localStorage`의 `korean-dictation:v1` 키에 설정, 오답 노트, 학습 통계, 연속 학습일이 저장됩니다.
- 서버로 전송되지 않으며, **설정 → 데이터 초기화**로 모두 지울 수 있습니다.
- 저장이 막힌 브라우저에서는 안내 배너를 보여 주고 세션 동안만 메모리로 동작합니다.

## 지원 브라우저

- 최신 Chrome, Edge, Safari, Firefox
- 음성은 브라우저의 `speechSynthesis`를 사용하며, 한국어 음성 품질은 운영체제에 따라 다릅니다.
- 모바일(iOS/Android)에서도 사용할 수 있으며, 입력창이 키보드에 가리지 않도록 스크롤됩니다.
