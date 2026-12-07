import { normalize, scoreSentence, summarize, toDisplayTokens } from './diff.js';
import { createStore, toDateKey } from './storage.js';
import { CATEGORY_TIPS_EN, GRADE_LABELS, buildBackup, buildPack, mergeItems, parseBackup, parsePack, sanitizeItem } from './data.js';
import * as tts from './tts.js';
import { updates } from '../data/updatelog.js';
import { announce, escapeHtml, fmtText, formatDateKey, mountDialog } from './ui.js';

const app = document.getElementById('app');
const storageWarning = document.getElementById('storage-warning');

const store = createStore();

const state = {
  view: 'home', // home | practice | sentenceResult | setResult | wrongNotes | stats | mySentences | settings | error
  sentences: [],
  words: [],
  itemById: new Map(),
  settings: store.getSettings(),
  session: null,
  setSummary: null,
  notice: null,
  voices: [],
  ttsSupported: false,
  canListen: false,
};

let lastView = 'home'; // 첫 렌더에서는 포커스를 옮기지 않는다.
let loadFailed = false;

// ---------------------------------------------------------------- 초기화

async function init() {
  if (store.isMemoryOnly()) storageWarning.hidden = false;
  store.onSaveError(() => {
    storageWarning.hidden = false;
  });

  await Promise.all([loadSentences(), loadWords(), initTts()]);
  rebuildItemIndex();
  if (loadFailed) state.view = 'error';
  render();
}

async function loadSentences() {
  try {
    const response = await fetch('./data/sentences.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const builtIn = await response.json();
    if (!Array.isArray(builtIn) || builtIn.length === 0) throw new Error('문장 데이터가 비어 있습니다.');

    const seen = new Set(builtIn.map((item) => normalize(item.text)));
    const merged = [...builtIn];
    for (const item of store.getCustomSentences()) {
      const key = normalize(item.text);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push({ ...item, kind: 'sentence' });
    }
    state.sentences = merged;
  } catch (error) {
    loadFailed = true;
    console.error(error);
  }
}

async function loadWords() {
  try {
    const response = await fetch('./data/words.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data) || data.length === 0) throw new Error('단어 데이터가 비어 있습니다.');
    state.words = data.map((item) => ({ ...item, kind: 'word' }));
  } catch (error) {
    loadFailed = true;
    console.error(error);
  }
}

function rebuildItemIndex() {
  state.itemById = new Map([...state.sentences, ...state.words].map((item) => [item.id, item]));
}

async function initTts() {
  state.ttsSupported = tts.isSupported();
  if (!state.ttsSupported) return;

  state.voices = await tts.loadVoices(1200);
  state.canListen = tts.hasKoreanVoice(state.voices);

  const synth = window.speechSynthesis;
  const refresh = () => {
    state.voices = synth.getVoices();
    const canListen = tts.hasKoreanVoice(state.voices);
    if (canListen === state.canListen) return;
    state.canListen = canListen;
    // 입력 중인 화면은 다시 그리지 않는다.
    if (['home', 'stats', 'settings', 'wrongNotes', 'setResult'].includes(state.view)) render();
  };
  if (typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', refresh);
  else synth.onvoiceschanged = refresh;
}

// ---------------------------------------------------------------- 렌더링

function render() {
  switch (state.view) {
    case 'practice':
      app.innerHTML = viewPractice();
      break;
    case 'sentenceResult':
      app.innerHTML = viewSentenceResult();
      break;
    case 'setResult':
      app.innerHTML = viewSetResult();
      break;
    case 'wrongNotes':
      app.innerHTML = viewWrongNotes();
      break;
    case 'stats':
      app.innerHTML = viewStats();
      break;
    case 'mySentences':
      app.innerHTML = viewMySentences();
      break;
    case 'settings':
      app.innerHTML = viewSettings();
      break;
    case 'error':
      app.innerHTML = viewError();
      break;
    default:
      app.innerHTML = viewHome();
  }

  if (state.view !== lastView) {
    lastView = state.view;
    const target = app.querySelector('[data-autofocus]') ?? app.querySelector('#view-title');
    target?.focus();
  }
  updatePulse();
}

function viewHome() {
  const snapshot = store.getState();
  const badges = [];
  if (snapshot.streak.days > 0) badges.push(`🔥 연속 ${snapshot.streak.days}일`);
  if (snapshot.stats.totalStars > 0) badges.push(`★ ${snapshot.stats.totalStars}`);
  const wrongCount = snapshot.wrongNotes.length;

  return `
    <section class="screen home">
      <header class="brand">
        <h1 id="view-title" tabindex="-1">한글 받아쓰기</h1>
        <p class="tagline">듣고, 쓰고, 바로 고쳐 보세요.</p>
        ${badges.length ? `<p class="badges">${badges.map((badge) => `<span class="badge">${escapeHtml(badge)}</span>`).join('')}</p>` : ''}
      </header>
      ${ttsBanner()}
      ${dailyGoalCard()}
      <nav class="menu" aria-label="메뉴">
        <button class="btn btn-primary btn-pulse" data-action="open-setup">✏️ 연습 시작</button>
        <button class="btn" data-action="open-word-setup">🃏 단어 카드</button>
        <button class="btn" data-action="go-mine">✍️ 내 문장</button>
        <button class="btn" data-action="go-wrong">📒 오답 노트${wrongCount ? ` <span class="count">${wrongCount}</span>` : ''}</button>
        <button class="btn" data-action="go-stats">📊 학습 기록</button>
        <button class="btn" data-action="go-settings">⚙️ 설정</button>
        <button class="btn btn-ghost" data-action="open-updates">업데이트 내역</button>
      </nav>
      <footer class="foot">문장 ${state.sentences.length}개 · 단어 ${state.words.length}개 · 모든 기록은 이 브라우저에만 저장돼요.</footer>
    </section>`;
}

function ttsBanner() {
  if (state.canListen) return '';
  const text = state.ttsSupported
    ? '한국어 음성이 없어서 보고 쓰기 모드로 연습해요.'
    : '이 브라우저는 음성 재생을 지원하지 않아 보고 쓰기 모드로 연습해요.';
  return `<p class="banner" role="status">🔇 ${text}</p>`;
}

function dailyGoalCard() {
  const progress = store.getDailyProgress(toDateKey());
  if (!progress.goal) return '';

  const percent = Math.min(100, Math.round((progress.attempts / progress.goal) * 100));
  const remaining = Math.max(0, progress.goal - progress.attempts);
  const message = progress.reached
    ? '오늘 목표를 달성했어요! 🎉'
    : progress.attempts > 0
      ? `${remaining}문제만 더 하면 오늘 목표를 채워요.`
      : '오늘도 한 문제씩 해 봐요.';

  return `
    <div class="goal-card ${progress.reached ? 'reached' : ''}">
      <div class="goal-head">
        <span>오늘의 목표</span>
        <b>${progress.attempts} / ${progress.goal}</b>
      </div>
      <div class="bar-wide" role="progressbar" aria-valuemin="0" aria-valuemax="${progress.goal}" aria-valuenow="${Math.min(progress.attempts, progress.goal)}" aria-label="오늘의 목표 진행률">
        <span style="width:${percent}%"></span>
      </div>
      <p class="muted small">${message}</p>
    </div>`;
}

function viewPractice() {
  const session = state.session;
  const item = currentItem();
  if (!session || !item) return viewHome();

  const isWord = session.mode === 'word';
  const modeLabel = isWord ? '단어 · ' : '';
  const label = state.canListen
    ? (isWord ? '들리는 단어를 적어 보세요' : '들리는 문장을 적어 보세요')
    : (isWord ? '단어를 보고 그대로 적어 보세요' : '문장을 보고 그대로 적어 보세요');

  return `
    <section class="screen practice">
      <h1 id="view-title" class="sr-only" tabindex="-1">연습 ${session.index + 1}번째 항목</h1>
      <header class="practice-head">
        <button class="btn btn-ghost btn-sm" data-action="quit">← 그만하기</button>
        <span class="progress">${session.index + 1} / ${session.queue.length}</span>
        <span class="chip">${escapeHtml(modeLabel + item.category)}</span>
      </header>
      ${ttsBanner()}
      ${listenSection(item)}
      <div class="answer">
        <label for="answer-input" class="label">${label}</label>
        <input id="answer-input" class="input" type="text" name="answer"
          autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">
        <button id="submit-btn" class="btn btn-primary" data-action="submit" disabled>확인</button>
      </div>
      <div class="hint-row">
        <button class="btn btn-ghost btn-sm" data-action="toggle-hint" aria-expanded="false" aria-controls="hint-box">힌트 보기</button>
        <div id="hint-box" class="hint" hidden>${hintContent(item)}</div>
      </div>
    </section>`;
}

function listenSection(item) {
  if (!state.canListen) {
    return `
      <div class="read-card">
        <p class="muted small">보고 쓰기 모드 · ${item.kind === 'word' ? '단어' : '문장'}을 그대로 적어 보세요</p>
        <p class="read-text ${item.kind === 'word' ? 'is-word' : ''}">${escapeHtml(item.text)}</p>
      </div>`;
  }
  return `
    <div class="listen-row">
      <button id="listen-btn" class="btn btn-primary btn-big" data-action="listen" data-autofocus>🔊 ${item.kind === 'word' ? '단어' : '문장'} 듣기</button>
      <button id="slow-btn" class="btn btn-big" data-action="listen-slow">🐢 느리게</button>
    </div>
    <p id="plays-left" class="muted small">듣기 ${state.session.playsLeft}회 남음</p>`;
}

function hintContent(item) {
  const parts = [];
  if (item.rule) parts.push(`<p><strong>규칙:</strong> ${escapeHtml(item.rule)}</p>`);
  if (item.hint) parts.push(`<p><strong>힌트:</strong> ${escapeHtml(item.hint)}</p>`);
  if (!parts.length) parts.push('<p class="muted">이 항목에는 힌트가 없어요.</p>');
  return parts.join('');
}

function viewSentenceResult() {
  const session = state.session;
  const answer = session?.answers[session.answers.length - 1];
  if (!session || !answer) return viewHome();

  const item = state.itemById.get(answer.sentenceId);
  const { result } = answer;
  const tokens = toDisplayTokens(result.ops);
  const last = session.index >= session.queue.length - 1;
  const isWord = item?.kind === 'word';

  return `
    <section class="screen result">
      <h1 id="view-title" tabindex="-1">채점 결과</h1>
      <div class="compare">
        <p><span class="muted">정답</span> ${escapeHtml(result.correctText)}</p>
        <p><span class="muted">내 답</span> ${escapeHtml(result.inputText || '(비어 있음)')}</p>
      </div>
      <p class="tokens" aria-label="글자별 비교">${tokens.map(renderToken).join('')}</p>
      <p class="summary ${result.stars === 3 ? 'good' : 'bad'}">
        ${escapeHtml(summarize(result.counts))} · 정확도 ${Math.round(result.accuracy * 100)}%
      </p>
      ${explainCard(item)}
      <button class="btn btn-primary btn-pulse" data-action="next">${last ? '결과 보기' : `다음 ${isWord ? '단어' : '문장'} →`}</button>
    </section>`;
}

function explainCard(item) {
  if (!item) return '';
  const rule = item.rule || `${item.category} 규칙`;
  const body = item.note || '틀린 부분을 소리 내어 다시 읽어 보세요.';
  const tipEn = CATEGORY_TIPS_EN[item.category];
  return `
    <aside class="explain" aria-label="규칙 해설">
      <p class="explain-head"><span class="chip">${escapeHtml(item.category)}</span> 규칙 해설</p>
      <p class="explain-rule">${escapeHtml(rule)}</p>
      <p class="explain-body">${escapeHtml(body)}</p>
      ${tipEn ? `
        <details class="explain-en">
          <summary>English tip</summary>
          <p lang="en">${escapeHtml(tipEn)}</p>
        </details>` : ''}
    </aside>`;
}

function renderToken(token) {
  switch (token.kind) {
    case 'ok':
      return `<span class="tok tok-ok">${escapeHtml(token.correct)}</span>`;
    case 'change':
      return `<span class="tok tok-change"><s>${escapeHtml(fmtText(token.correct))}</s><span class="arrow" aria-hidden="true">→</span><b>${escapeHtml(fmtText(token.input))}</b><span class="sr-only"> 틀림</span></span>`;
    case 'missing':
      return `<span class="tok tok-missing">${escapeHtml(fmtText(token.correct))}<span class="tag">빠짐</span></span>`;
    case 'extra':
      return `<span class="tok tok-extra">${escapeHtml(fmtText(token.input))}<span class="tag">더 씀</span></span>`;
    default:
      return '';
  }
}

function viewSetResult() {
  const summary = state.setSummary;
  if (!summary) return viewHome();

  const overall = summary.accuracy === 1 ? 3 : summary.accuracy >= 0.8 ? 2 : 1;
  const stars = [0, 1, 2]
    .map((index) => (index < overall ? '★' : '<span class="off">★</span>'))
    .join('');
  const wrong = summary.answers.filter((answer) => answer.result.distance > 0);

  const wrongBlock = wrong.length
    ? `
      <h2 class="section-title">틀린 문장</h2>
      <ul class="wrong-list">
        ${wrong.map((answer) => `<li><span>${escapeHtml(answer.result.correctText)}</span> → <span class="was">${escapeHtml(answer.result.inputText || '(비어 있음)')}</span></li>`).join('')}
      </ul>
      <button class="btn btn-primary btn-pulse" data-action="retry-wrong">틀린 문장 다시 풀기</button>`
    : `
      <p class="summary good">전부 맞혔어요! 멋져요 🎉</p>
      <button class="btn btn-primary btn-pulse" data-action="start-set">한 세트 더</button>`;

  return `
    <section class="screen result">
      <h1 id="view-title" tabindex="-1">오늘의 결과</h1>
      <p class="stars" role="img" aria-label="별 ${overall}개">${stars}</p>
      <div class="score-row">
        <div class="stat"><b>${Math.round(summary.accuracy * 100)}%</b>정확도</div>
        <div class="stat"><b>${summary.correctCount}</b>맞은 문장</div>
        <div class="stat"><b>${summary.wrongCount}</b>틀린 문장</div>
        <div class="stat"><b>${summary.score}</b>점수</div>
      </div>
      ${wrongBlock}
      <button class="btn btn-ghost" data-action="go-home">홈으로</button>
    </section>`;
}

function viewWrongNotes() {
  const notes = [...store.getState().wrongNotes]
    .sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt));

  return `
    <section class="screen">
      <header class="screen-head">
        <button class="btn btn-ghost btn-sm" data-action="go-home">← 홈</button>
        <h1 id="view-title" tabindex="-1">오답 노트</h1>
      </header>
      ${notes.length ? `
        <button class="btn btn-primary btn-pulse" data-action="start-wrong">오답만 다시 풀기 (${Math.min(notes.length, 10)}문장)</button>
        <ul class="note-list">
          ${notes.map((note) => `
            <li class="note-item">
              <div class="note-main">
                <p class="note-correct"><span class="chip chip-mode">${note.kind === 'word' ? '단어' : '문장'}</span> ${escapeHtml(note.correct)}</p>
                <p class="note-wrong">내가 쓴 답: ${escapeHtml(note.wrong)}</p>
                <p class="muted small">${note.count}번 틀림 · 마지막 ${escapeHtml(note.lastAt)}</p>
              </div>
              <button class="btn btn-ghost btn-sm" data-action="delete-note" data-id="${escapeHtml(note.sentenceId)}"
                aria-label="${escapeHtml(note.correct)} 오답 삭제">삭제</button>
            </li>`).join('')}
        </ul>
      ` : `
        <div class="empty">
          <p class="empty-icon" aria-hidden="true">📒</p>
          <p>아직 오답이 없어요.<br>연습에서 틀린 문장이 여기에 모여요.</p>
          <button class="btn btn-primary" data-action="open-setup">연습하러 가기</button>
        </div>
      `}
    </section>`;
}

function noticeBanner() {
  if (!state.notice) return '';
  return `<p class="banner ${state.notice.kind === 'error' ? 'banner-error' : 'banner-ok'}" role="status">${escapeHtml(state.notice.text)}</p>`;
}

function viewMySentences() {
  const custom = store.getCustomSentences()
    .sort((a, b) => a.text.localeCompare(b.text, 'ko'));
  const categories = [...new Set(state.sentences.map((item) => item.category))];

  return `
    <section class="screen">
      <header class="screen-head">
        <button class="btn btn-ghost btn-sm" data-action="go-home">← 홈</button>
        <h1 id="view-title" tabindex="-1">내 문장</h1>
      </header>
      ${noticeBanner()}
      <div class="card stack">
        <h2 class="section-title">문장 추가</h2>
        <p class="muted small">내가 쓴 문장도 듣기 연습에 쓸 수 있어요. 추가한 문장은 이 브라우저에 저장됩니다.</p>
        <form id="add-sentence-form" class="stack">
          <label class="label" for="new-sentence-text">문장</label>
          <input id="new-sentence-text" class="input" type="text" maxlength="120" required
            placeholder="예: 오늘은 하늘이 맑다" autocomplete="off">
          <div class="row">
            <label class="inline-field" for="new-sentence-category">범주
              <select id="new-sentence-category">
                ${categories.map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join('')}
              </select>
            </label>
            <label class="inline-field" for="new-sentence-grade">급수
              <select id="new-sentence-grade">
                ${[1, 2, 3, 4, 5, 6].map((grade) => `<option value="${grade}">${GRADE_LABELS[grade]}</option>`).join('')}
              </select>
            </label>
          </div>
          <button class="btn btn-primary btn-pulse" type="submit">문장 추가</button>
        </form>
      </div>
      ${custom.length ? `
        <div class="stack">
          <div class="row row-between">
            <h2 class="section-title">추가한 문장 ${custom.length}개</h2>
            <button class="btn btn-sm" data-action="practice-custom">내 문장으로 연습</button>
          </div>
          <ul class="note-list">
            ${custom.map((item) => `
              <li class="note-item">
                <div class="note-main">
                  <p class="note-correct">${escapeHtml(item.text)}</p>
                  <p class="muted small">${escapeHtml(item.category)} · ${escapeHtml(GRADE_LABELS[item.grade] ?? '급수 미정')}</p>
                </div>
                <button class="btn btn-ghost btn-sm" data-action="delete-custom" data-id="${escapeHtml(item.id)}"
                  aria-label="${escapeHtml(item.text)} 삭제">삭제</button>
              </li>`).join('')}
          </ul>
        </div>` : `
        <div class="empty">
          <p class="empty-icon" aria-hidden="true">✍️</p>
          <p>아직 내가 쓴 문장이 없어요.<br>위에서 첫 문장을 추가해 보세요.</p>
        </div>`}
    </section>`;
}

function viewStats() {
  const snapshot = store.getState();
  const accuracy = snapshot.stats.attempts
    ? Math.round((snapshot.stats.correct / snapshot.stats.attempts) * 100)
    : 0;
  const rows = Object.entries(snapshot.stats.byCategory);

  return `
    <section class="screen">
      <header class="screen-head">
        <button class="btn btn-ghost btn-sm" data-action="go-home">← 홈</button>
        <h1 id="view-title" tabindex="-1">학습 기록</h1>
      </header>
      ${dailyGoalCard()}
      ${snapshot.stats.attempts === 0 ? `
        <div class="empty">
          <p class="empty-icon" aria-hidden="true">📊</p>
          <p>아직 기록이 없어요.<br>첫 세트를 풀면 여기에 쌓여요.</p>
          <button class="btn btn-primary" data-action="open-setup">연습 시작</button>
        </div>
      ` : `
        <div class="score-row">
          <div class="stat"><b>${snapshot.stats.attempts}</b>시도</div>
          <div class="stat"><b>${snapshot.stats.correct}</b>정답</div>
          <div class="stat"><b>${accuracy}%</b>정확도</div>
          <div class="stat"><b>${snapshot.stats.totalStars}</b>누적 별</div>
          <div class="stat"><b>${snapshot.streak.days}일</b>연속 학습</div>
        </div>
        ${rows.length ? `
          <h2 class="section-title">범주별 정확도</h2>
          <table class="table">
            <thead>
              <tr><th scope="col">범주</th><th scope="col">시도</th><th scope="col">정답</th><th scope="col">정확도</th></tr>
            </thead>
            <tbody>
              ${rows.map(([category, value]) => {
                const percent = value.attempts ? Math.round((value.correct / value.attempts) * 100) : 0;
                return `<tr>
                  <th scope="row">${escapeHtml(category)}</th>
                  <td>${value.attempts}</td>
                  <td>${value.correct}</td>
                  <td><span class="bar" aria-hidden="true"><span style="width:${percent}%"></span></span>${percent}%</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        ` : ''}
      `}
    </section>`;
}

function viewSettings() {
  const { settings } = state;
  const rates = [0.7, 0.8, 0.9, 1, 1.1, 1.2];
  const repeats = [0, 1, 2, 3];
  const ttsStatus = !state.ttsSupported
    ? '지원하지 않음'
    : state.canListen
      ? '사용 가능 (한국어 음성)'
      : '지원하지만 한국어 음성이 없음';
  const customCount = store.getCustomSentences().length;

  return `
    <section class="screen">
      <header class="screen-head">
        <button class="btn btn-ghost btn-sm" data-action="go-home">← 홈</button>
        <h1 id="view-title" tabindex="-1">설정</h1>
      </header>

      <div class="card">
        <div class="setting">
          <label for="setting-rate">재생 속도</label>
          <select id="setting-rate" data-setting="rate">
            ${rates.map((rate) => `<option value="${rate}" ${Number(settings.rate) === rate ? 'selected' : ''}>${rate.toFixed(1)}×</option>`).join('')}
          </select>
        </div>
        <div class="setting">
          <label for="setting-repeat">다시 듣기 횟수</label>
          <select id="setting-repeat" data-setting="repeat">
            ${repeats.map((count) => `<option value="${count}" ${Number(settings.repeat) === count ? 'selected' : ''}>${count === 0 ? '추가 없음 (총 1회)' : `+${count}회 (총 ${count + 1}회)`}</option>`).join('')}
          </select>
        </div>
        <div class="setting">
          <label for="setting-goal">일일 목표</label>
          <select id="setting-goal" data-setting="dailyGoal">
            ${[0, 5, 10, 20, 30].map((goal) => `<option value="${goal}" ${Number(settings.dailyGoal) === goal ? 'selected' : ''}>${goal === 0 ? '끄기' : `${goal}문제`}</option>`).join('')}
          </select>
        </div>
        <div class="setting">
          <label class="check" for="setting-punctuation">
            <input type="checkbox" id="setting-punctuation" data-setting="punctuation" ${settings.punctuation ? 'checked' : ''}>
            문장부호도 채점하기
          </label>
        </div>
      </div>

      <div class="card stack">
        <h2 class="section-title">문장 팩</h2>
        <p class="muted small">JSON으로 문장을 주고받을 수 있어요. 가져온 문장은 이 브라우저에 저장됩니다. (지금 ${customCount}개)</p>
        <div class="row">
          <button class="btn" data-action="export-pack">내보내기</button>
          <button class="btn" data-action="import-pack">가져오기</button>
          <button class="btn btn-ghost" data-action="clear-custom" ${customCount ? '' : 'disabled'}>가져온 문장 삭제</button>
        </div>
        <input type="file" id="pack-import" accept=".json,application/json" hidden>
      </div>

      <div class="card stack">
        <h2 class="section-title">학습 기록 백업</h2>
        <p class="muted small">설정·오답 노트·통계를 백업하고 복원할 수 있어요.</p>
        <div class="row">
          <button class="btn" data-action="export-backup">백업 내보내기</button>
          <button class="btn" data-action="import-backup">백업 복원</button>
        </div>
        <input type="file" id="backup-import" accept=".json,application/json" hidden>
        ${noticeBanner()}
      </div>

      <div class="card stack">
        <p class="muted small">음성 상태: ${escapeHtml(ttsStatus)}</p>
        <p class="muted small">모든 기록은 이 브라우저에만 저장돼요.</p>
        <button class="btn btn-danger" data-action="reset-data">데이터 초기화</button>
      </div>
    </section>`;
}

function viewError() {
  return `
    <section class="screen">
      <h1 id="view-title" tabindex="-1">문제가 생겼어요</h1>
      <p>문장 데이터를 불러오지 못했어요.</p>
      <p class="muted">파일을 직접 열었다면 <code>python3 -m http.server</code> 같은 로컬 서버로 실행해 주세요.</p>
      <button class="btn btn-primary" data-action="reload">다시 시도</button>
    </section>`;
}

// ---------------------------------------------------------------- 세션

function currentItem() {
  const session = state.session;
  return session ? session.queue[session.index] : null;
}

function playsAvailable() {
  return 1 + Math.max(0, Math.round(Number(state.settings.repeat) || 0));
}

function startSession({ mode, source, queue }) {
  if (!queue.length) return;
  state.session = { mode, source, queue, index: 0, answers: [], playsLeft: playsAvailable() };
  state.setSummary = null;
  state.notice = null;
  state.view = 'practice';
  tts.cancel();
  render();
}

function playSentence(slow) {
  const session = state.session;
  const item = currentItem();
  if (!session || !item || session.playsLeft <= 0) return;

  const baseRate = Number(state.settings.rate) || 0.9;
  tts.speak(item.text, { rate: slow ? Math.max(0.5, baseRate - 0.2) : baseRate });
  session.playsLeft -= 1;
  updatePlaysUi();
}

function updatePlaysUi() {
  const session = state.session;
  if (!session) return;

  const label = document.getElementById('plays-left');
  if (label) {
    label.textContent = session.playsLeft > 0
      ? `듣기 ${session.playsLeft}회 남음`
      : '듣기를 모두 사용했어요. 이제 적어 보세요.';
  }
  for (const id of ['listen-btn', 'slow-btn']) {
    const button = document.getElementById(id);
    if (button) button.disabled = session.playsLeft <= 0;
  }
  updatePulse();
}

function toggleHint(button) {
  const box = document.getElementById('hint-box');
  if (!box) return;
  const willOpen = box.hidden;
  box.hidden = !willOpen;
  button.setAttribute('aria-expanded', String(willOpen));
  button.textContent = willOpen ? '힌트 숨기기' : '힌트 보기';
}

function submitAnswer() {
  const input = document.getElementById('answer-input');
  const session = state.session;
  if (!input || !session) return;

  const value = input.value;
  if (!value.trim()) {
    input.focus();
    return;
  }
  const item = currentItem();
  if (!item) return;

  const result = scoreSentence(item.text, value, { punctuation: state.settings.punctuation });
  session.answers.push({ sentenceId: item.id, input: value, result });

  store.recordAttempt({ sentence: item, result });
  if (result.distance === 0) store.resolveWrongNote(item.id);
  else store.addWrongNote({ sentence: item, wrongText: value });
  store.touchStreak(toDateKey());

  tts.cancel();
  state.view = 'sentenceResult';
  render();
  announce(`${summarize(result.counts)}. 정확도 ${Math.round(result.accuracy * 100)}퍼센트.`);
}

function nextSentence() {
  const session = state.session;
  if (!session) return;

  if (session.index < session.queue.length - 1) {
    session.index += 1;
    session.playsLeft = playsAvailable();
    state.view = 'practice';
    tts.cancel();
    render();
  } else {
    finishSet();
  }
}

function finishSet() {
  const session = state.session;
  if (!session) return;

  const answers = session.answers;
  const starsSum = answers.reduce((sum, answer) => sum + answer.result.stars, 0);
  const distance = answers.reduce((sum, answer) => sum + answer.result.distance, 0);
  const length = answers.reduce(
    (sum, answer) => sum + Math.max(1, Array.from(answer.result.correctText).length),
    0,
  );
  const accuracy = Math.min(1, Math.max(0, 1 - distance / Math.max(1, length)));
  const correctCount = answers.filter((answer) => answer.result.distance === 0).length;

  store.addStars(starsSum);

  state.setSummary = {
    answers,
    starsSum,
    score: starsSum * 10,
    accuracy,
    correctCount,
    wrongCount: answers.length - correctCount,
  };
  state.view = 'setResult';
  render();
}

function modeOf(queue) {
  const kinds = new Set(queue.map((item) => item.kind));
  return kinds.size === 1 ? [...kinds][0] : 'mixed';
}

function retryWrong() {
  const answers = state.setSummary?.answers ?? [];
  const ids = [...new Set(
    answers.filter((answer) => answer.result.distance > 0).map((answer) => answer.sentenceId),
  )];
  const queue = ids.map((id) => state.itemById.get(id)).filter(Boolean);
  if (!queue.length) return;
  startSession({ mode: modeOf(queue), source: 'wrong', queue: shuffle(queue) });
}

function startWrongSession() {
  const notes = [...store.getState().wrongNotes]
    .sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt));
  const queue = notes
    .map((note) => state.itemById.get(note.sentenceId))
    .filter(Boolean)
    .slice(0, 10);
  if (!queue.length) return;
  startSession({ mode: modeOf(queue), source: 'wrong', queue });
}

function deleteWrongNote(sentenceId) {
  if (!confirm('이 오답을 노트에서 지울까요?')) return;
  store.removeWrongNote(sentenceId);
  render();
}

function quitSession() {
  const answered = state.session?.answers.length ?? 0;
  if (answered > 0 && !confirm('연습을 그만둘까요? 지금까지 채점한 기록은 저장돼요.')) return;
  state.session = null;
  state.setSummary = null;
  state.view = 'home';
  tts.cancel();
  render();
}

async function resetData() {
  if (!confirm('모든 학습 기록과 설정, 가져온 문장을 지울까요? 되돌릴 수 없어요.')) return;
  store.reset();
  state.settings = store.getSettings();
  state.notice = null;
  await loadSentences();
  rebuildItemIndex();
  announce('데이터를 초기화했어요.');
  render();
}

function updatePulse() {
  const input = document.getElementById('answer-input');
  const submit = document.getElementById('submit-btn');
  const listen = document.getElementById('listen-btn');
  const hasText = Boolean(input?.value.trim());

  if (submit) submit.classList.toggle('btn-pulse', !submit.disabled);
  if (listen) listen.classList.toggle('btn-pulse', !hasText && !listen.disabled);
}

function shuffle(list) {
  const items = [...list];
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

// ---------------------------------------------------------------- 대화상자

function openSetupDialog({ mode = 'sentence' } = {}) {
  const isWord = mode === 'word';
  const items = isWord ? state.words : state.sentences;
  const categories = [...new Set(items.map((item) => item.category))];
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog';
  dialog.setAttribute('aria-labelledby', 'setup-title');
  dialog.innerHTML = `
    <h2 id="setup-title">${isWord ? '단어 카드 설정' : '연습 설정'}</h2>
    <fieldset class="field">
      <legend>규칙 범주</legend>
      <div class="options">
        <label class="option"><input type="radio" name="category" value="" checked> 전체</label>
        ${categories.map((category) => `<label class="option"><input type="radio" name="category" value="${escapeHtml(category)}"> ${escapeHtml(category)}</label>`).join('')}
      </div>
    </fieldset>
    <fieldset class="field">
      <legend>급수</legend>
      <div class="options">
        <label class="option"><input type="radio" name="grade" value="" checked> 전체</label>
        ${[1, 2, 3, 4, 5, 6].map((grade) => `<label class="option"><input type="radio" name="grade" value="${grade}"> ${GRADE_LABELS[grade]}</label>`).join('')}
      </div>
    </fieldset>
    <fieldset class="field">
      <legend>난이도</legend>
      <div class="options">
        <label class="option"><input type="radio" name="difficulty" value="" checked> 전체</label>
        <label class="option"><input type="radio" name="difficulty" value="1"> 쉬움</label>
        <label class="option"><input type="radio" name="difficulty" value="2"> 보통</label>
        <label class="option"><input type="radio" name="difficulty" value="3"> 어려움</label>
      </div>
    </fieldset>
    <p class="muted small" id="setup-count"></p>
    <div class="dialog-actions">
      <button type="button" class="btn btn-ghost" data-close>취소</button>
      <button type="button" class="btn btn-primary" id="setup-start">시작</button>
    </div>`;

  const countEl = dialog.querySelector('#setup-count');
  const startBtn = dialog.querySelector('#setup-start');

  const pool = () => {
    const category = dialog.querySelector('input[name="category"]:checked')?.value ?? '';
    const grade = dialog.querySelector('input[name="grade"]:checked')?.value ?? '';
    const difficulty = dialog.querySelector('input[name="difficulty"]:checked')?.value ?? '';
    return items.filter(
      (item) => (!category || item.category === category)
        && (!grade || item.grade === Number(grade))
        && (!difficulty || item.difficulty === Number(difficulty)),
    );
  };

  const updateCount = () => {
    const count = pool().length;
    countEl.textContent = count === 0
      ? '조건에 맞는 항목이 없어요. 다른 조건을 골라 주세요.'
      : `${isWord ? '단어' : '문장'} ${count}개 중 최대 ${Math.min(10, count)}개를 연습해요.`;
    startBtn.disabled = count === 0;
    startBtn.classList.toggle('btn-pulse', count > 0);
  };

  dialog.addEventListener('change', updateCount);
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  startBtn.addEventListener('click', () => {
    const queue = shuffle(pool()).slice(0, 10);
    dialog.close();
    startSession({ mode, source: 'set', queue });
  });

  updateCount();
  mountDialog(dialog);
}

function openUpdatesDialog() {
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog dialog-wide';
  dialog.setAttribute('aria-labelledby', 'updates-title');
  dialog.innerHTML = `
    <h2 id="updates-title">업데이트 내역</h2>
    ${updates.length ? `
      <div class="timeline">
        ${updates.map((entry) => `
          <section class="timeline-item">
            <h3>${escapeHtml(formatDateKey(entry.date))}</h3>
            <ul>${entry.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
          </section>`).join('')}
      </div>` : '<p class="muted">아직 기록이 없어요.</p>'}
    <div class="dialog-actions">
      <button type="button" class="btn btn-primary" data-close>닫기</button>
    </div>`;
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  mountDialog(dialog);
}

// ---------------------------------------------------------------- 내보내기 / 가져오기

function downloadJson(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function setNotice(kind, text) {
  state.notice = { kind, text };
  render();
}

function exportPack() {
  downloadJson(`korean-dictation-pack-${toDateKey()}.json`, buildPack(state.sentences));
  setNotice('ok', '문장 팩을 내보냈어요.');
}

function exportBackup() {
  downloadJson(`korean-dictation-backup-${toDateKey()}.json`, buildBackup(store.getState()));
  setNotice('ok', '학습 기록 백업을 내보냈어요.');
}

async function importPack(file) {
  if (!file) return;
  try {
    const { items, skipped } = parsePack(await file.text());
    const { added, skipped: duplicates } = mergeItems(state.sentences, items);
    if (added.length) store.addCustomSentences(added);
    await loadSentences();
    rebuildItemIndex();

    const skippedTotal = skipped + duplicates;
    const parts = [added.length ? `${added.length}개 문장을 가져왔어요.` : '새로 가져온 문장이 없어요.'];
    if (skippedTotal) parts.push(`${skippedTotal}개는 이미 있거나 형식이 맞지 않아 건너뛰었어요.`);
    setNotice('ok', parts.join(' '));
  } catch (error) {
    setNotice('error', error.message);
  }
}

async function importBackup(file) {
  if (!file) return;
  try {
    const restored = parseBackup(await file.text());
    if (!confirm('지금 기록을 백업 내용으로 덮어쓸까요? 되돌릴 수 없어요.')) return;
    store.importState(restored);
    state.settings = store.getSettings();
    await loadSentences();
    rebuildItemIndex();
    setNotice('ok', '학습 기록을 복원했어요.');
  } catch (error) {
    setNotice('error', error.message);
  }
}

async function clearCustomSentences() {
  if (!store.getCustomSentences().length) return;
  if (!confirm('가져온 문장을 모두 지울까요? 기본 문장은 그대로 남아요.')) return;
  store.clearCustomSentences();
  await loadSentences();
  rebuildItemIndex();
  setNotice('ok', '가져온 문장을 지웠어요.');
}

async function addCustomSentence() {
  const text = document.getElementById('new-sentence-text')?.value ?? '';
  const category = document.getElementById('new-sentence-category')?.value ?? '';
  const grade = Number(document.getElementById('new-sentence-grade')?.value ?? 1);

  const sanitized = sanitizeItem({ text, category, grade, difficulty: 1 }, { kind: 'sentence' });
  if (!sanitized) {
    setNotice('error', '문장을 입력하고 범주를 골라 주세요.');
    return;
  }

  const { added } = mergeItems(state.sentences, [sanitized]);
  if (!added.length) {
    setNotice('error', '이미 있는 문장이에요. 다르게 적어 보세요.');
    return;
  }

  store.addCustomSentences(added);
  await loadSentences();
  rebuildItemIndex();
  setNotice('ok', '문장을 추가했어요.');
}

async function deleteCustomSentence(id) {
  if (!id) return;
  if (!confirm('이 문장을 지울까요? 오답 노트의 기록은 남아요.')) return;
  store.removeCustomSentence(id);
  await loadSentences();
  rebuildItemIndex();
  setNotice('ok', '문장을 지웠어요.');
}

function practiceCustom() {
  const queue = store.getCustomSentences().map((item) => ({ ...item, kind: 'sentence' }));
  if (!queue.length) return;
  startSession({ mode: 'sentence', source: 'custom', queue: shuffle(queue).slice(0, 10) });
}

// ---------------------------------------------------------------- 이벤트

app.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;

  switch (target.dataset.action) {
    case 'open-setup':
    case 'start-set':
      openSetupDialog();
      break;
    case 'open-word-setup':
      openSetupDialog({ mode: 'word' });
      break;
    case 'go-home':
      state.session = null;
      state.setSummary = null;
      state.notice = null;
      state.view = 'home';
      tts.cancel();
      render();
      break;
    case 'go-wrong':
      state.notice = null;
      state.view = 'wrongNotes';
      render();
      break;
    case 'go-stats':
      state.notice = null;
      state.view = 'stats';
      render();
      break;
    case 'go-mine':
      state.notice = null;
      state.view = 'mySentences';
      render();
      break;
    case 'go-settings':
      state.notice = null;
      state.view = 'settings';
      render();
      break;
    case 'open-updates':
      openUpdatesDialog();
      break;
    case 'listen':
      playSentence(false);
      break;
    case 'listen-slow':
      playSentence(true);
      break;
    case 'toggle-hint':
      toggleHint(target);
      break;
    case 'submit':
      submitAnswer();
      break;
    case 'next':
      nextSentence();
      break;
    case 'quit':
      quitSession();
      break;
    case 'retry-wrong':
      retryWrong();
      break;
    case 'start-wrong':
      startWrongSession();
      break;
    case 'delete-note':
      deleteWrongNote(target.dataset.id);
      break;
    case 'delete-custom':
      deleteCustomSentence(target.dataset.id);
      break;
    case 'practice-custom':
      practiceCustom();
      break;
    case 'reset-data':
      resetData();
      break;
    case 'export-pack':
      exportPack();
      break;
    case 'import-pack':
      document.getElementById('pack-import')?.click();
      break;
    case 'clear-custom':
      clearCustomSentences();
      break;
    case 'export-backup':
      exportBackup();
      break;
    case 'import-backup':
      document.getElementById('backup-import')?.click();
      break;
    case 'reload':
      window.location.reload();
      break;
    default:
      break;
  }
});

app.addEventListener('submit', (event) => {
  if (event.target.id !== 'add-sentence-form') return;
  event.preventDefault();
  addCustomSentence();
});

app.addEventListener('input', (event) => {
  if (event.target.id !== 'answer-input') return;
  const submit = document.getElementById('submit-btn');
  if (submit) submit.disabled = !event.target.value.trim();
  updatePulse();
});

app.addEventListener('change', async (event) => {
  if (event.target.id === 'pack-import') {
    const file = event.target.files?.[0];
    event.target.value = '';
    await importPack(file);
    return;
  }
  if (event.target.id === 'backup-import') {
    const file = event.target.files?.[0];
    event.target.value = '';
    await importBackup(file);
    return;
  }

  const field = event.target.closest('[data-setting]');
  if (!field) return;
  const value = field.type === 'checkbox' ? field.checked : field.value;
  state.settings = store.saveSettings({ [field.dataset.setting]: value });
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  if (event.isComposing || event.keyCode === 229) return; // 한글 IME 조합 중
  if (event.target.closest('button, a, select, textarea, dialog')) return;

  if (state.view === 'practice') {
    event.preventDefault();
    submitAnswer();
  } else if (state.view === 'sentenceResult') {
    event.preventDefault();
    nextSentence();
  }
});

init();

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  const banner = document.getElementById('update-banner');
  const button = document.getElementById('update-btn');

  const showUpdate = () => {
    if (banner) banner.hidden = false;
  };

  button?.addEventListener('click', async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.waiting) {
      window.location.reload();
      return;
    }
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      window.location.reload();
    }, { once: true });
  });

  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('./sw.js');
      if (registration.waiting && navigator.serviceWorker.controller) showUpdate();

      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) showUpdate();
        });
      });
    } catch (error) {
      console.warn('서비스 워커를 등록하지 못했습니다.', error);
    }
  });
}

registerServiceWorker();
