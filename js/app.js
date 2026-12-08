import { normalize, scoreSentence, toDisplayTokens } from './diff.js';
import { createStore, toDateKey } from './storage.js';
import { CATEGORY_TIPS_EN, buildBackup, buildPack, mergeItems, parseBackup, parsePack, sanitizeItem } from './data.js';
import { pickWeakCategory } from './learning.js';
import { categoryLabel, gradeLabel, summaryText, translate, weekdayLabels } from './i18n.js';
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

const t = (key, params) => translate(state.settings.language, key, params);
const categoryName = (category) => categoryLabel(category, state.settings.language);
const gradeName = (grade) => gradeLabel(grade, state.settings.language);

/** html lang, 문서 제목, 화면 밖 배너 문구를 언어 설정에 맞춘다. */
function applyDocumentLanguage() {
  document.documentElement.lang = state.settings.language === 'en' ? 'en' : 'ko';
  document.title = t('app.title');

  const storageText = document.getElementById('storage-warning-text');
  if (storageText) storageText.textContent = t('storage.warning');
  const updateText = document.getElementById('update-banner-text');
  if (updateText) updateText.textContent = t('update.ready');
  const updateButton = document.getElementById('update-btn');
  if (updateButton) updateButton.textContent = t('update.reload');
}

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
  applyDocumentLanguage();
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
  if (snapshot.streak.days > 0) badges.push(t('app.streak', { days: snapshot.streak.days }));
  if (snapshot.stats.totalStars > 0) badges.push(`★ ${snapshot.stats.totalStars}`);
  const wrongCount = snapshot.wrongNotes.length;

  return `
    <section class="screen home">
      <header class="brand">
        <h1 id="view-title" tabindex="-1">${t('app.title')}</h1>
        <p class="tagline">${t('app.tagline')}</p>
        ${badges.length ? `<p class="badges">${badges.map((badge) => `<span class="badge">${escapeHtml(badge)}</span>`).join('')}</p>` : ''}
      </header>
      ${ttsBanner()}
      ${dailyGoalCard()}
      ${reviewCard()}
      ${focusCard()}
      <nav class="menu" aria-label="${t('app.menu')}">
        <button class="btn btn-primary btn-pulse" data-action="open-setup">${t('home.practice')}</button>
        <button class="btn" data-action="open-word-setup">${t('home.words')}</button>
        <button class="btn" data-action="go-mine">${t('home.mine')}</button>
        <button class="btn" data-action="go-wrong">${t('home.wrong')}${wrongCount ? ` <span class="count">${wrongCount}</span>` : ''}</button>
        <button class="btn" data-action="go-stats">${t('home.stats')}</button>
        <button class="btn" data-action="go-settings">${t('home.settings')}</button>
        <button class="btn btn-ghost" data-action="open-updates">${t('home.updates')}</button>
      </nav>
      <footer class="foot">${t('app.footer', { sentences: state.sentences.length, words: state.words.length })}</footer>
    </section>`;
}

function ttsBanner() {
  if (state.canListen) return '';
  const text = state.ttsSupported ? t('tts.noKorean') : t('tts.unsupported');
  return `<p class="banner" role="status">🔇 ${text}</p>`;
}

function dailyGoalCard() {
  const progress = store.getDailyProgress(toDateKey());
  if (!progress.goal) return '';

  const percent = Math.min(100, Math.round((progress.attempts / progress.goal) * 100));
  const remaining = Math.max(0, progress.goal - progress.attempts);
  const message = progress.reached
    ? t('goal.reached')
    : progress.attempts > 0
      ? t('goal.remaining', { count: remaining })
      : t('goal.start');

  return `
    <div class="goal-card ${progress.reached ? 'reached' : ''}">
      <div class="goal-head">
        <span>${t('goal.title')}</span>
        <b>${progress.attempts} / ${progress.goal}</b>
      </div>
      <div class="bar-wide" role="progressbar" aria-valuemin="0" aria-valuemax="${progress.goal}" aria-valuenow="${Math.min(progress.attempts, progress.goal)}" aria-label="${t('goal.aria')}">
        <span style="width:${percent}%"></span>
      </div>
      <p class="muted small">${message}</p>
    </div>`;
}

function reviewCard() {
  const { due } = store.getWrongSummary(toDateKey());
  if (!due) return '';
  return `
    <div class="review-card">
      <div>
        <p class="muted small">${t('review.title')}</p>
        <p class="review-count">${t('review.count', { count: due })}</p>
      </div>
      <button class="btn btn-primary btn-sm btn-pulse" data-action="review-due">${t('review.action')}</button>
    </div>`;
}

function dueLabel(dueDate, today = toDateKey()) {
  if (!dueDate || dueDate <= today) return t('wrong.dueToday');
  const days = Math.round(
    (Date.parse(`${dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000,
  );
  return days === 1 ? t('wrong.dueTomorrow') : t('wrong.dueIn', { days });
}

function shortDate(key) {
  const [, month, day] = key.split('-');
  return `${Number(month)}/${Number(day)}`;
}

function weekChart() {
  const days = store.getWeekHistory(toDateKey());
  const total = days.reduce((sum, day) => sum + day.attempts, 0);
  if (!total) return '';

  const goal = Number(state.settings.dailyGoal) || 0;
  const max = Math.max(1, goal, ...days.map((day) => day.attempts));
  const weekdays = weekdayLabels(state.settings.language);
  const detail = days.map((day) => t('week.detail', { date: shortDate(day.date), count: day.attempts })).join(', ');

  return `
    <div class="week-card">
      <div class="week-head"><span>${t('week.title')}</span><b>${t('week.total', { count: total })}</b></div>
      <div class="week-chart" role="img" aria-label="${escapeHtml(t('week.aria', { detail }))}">
        ${days.map((day) => {
          const date = new Date(`${day.date}T00:00:00`);
          const height = Math.round((day.attempts / max) * 100);
          const done = goal > 0 && day.attempts >= goal;
          return `
            <div class="week-col" aria-hidden="true">
              <div class="week-bar"><span class="${done ? 'done' : ''}" style="height:${day.attempts ? Math.max(height, 6) : 0}%"></span></div>
              <span class="week-day">${weekdays[date.getDay()]}</span>
            </div>`;
        }).join('')}
      </div>
    </div>`;
}

function focusCard() {
  const weak = pickWeakCategory(store.getState().stats.byCategory);
  if (!weak) return '';
  const percent = Math.round(weak.accuracy * 100);
  return `
    <div class="focus-card">
      <div>
        <p class="muted small">${t('focus.title')}</p>
        <p class="focus-title">${escapeHtml(categoryName(weak.category))} <b>${percent}%</b></p>
      </div>
      <button class="btn btn-sm" data-action="focus-practice">${t('focus.action')}</button>
    </div>`;
}

function viewPractice() {
  const session = state.session;
  const item = currentItem();
  if (!session || !item) return viewHome();

  const isWord = session.mode === 'word';
  const modeLabel = isWord ? `${t('mode.word')} · ` : '';
  const label = state.canListen
    ? t(isWord ? 'practice.labelWord' : 'practice.labelSentence')
    : t(isWord ? 'practice.labelWordRead' : 'practice.labelSentenceRead');

  return `
    <section class="screen practice">
      <h1 id="view-title" class="sr-only" tabindex="-1">${t('practice.title', { index: session.index + 1 })}</h1>
      <header class="practice-head">
        <button class="btn btn-ghost btn-sm" data-action="quit">${t('practice.quit')}</button>
        <span class="progress">${session.index + 1} / ${session.queue.length}</span>
        <span class="chip">${escapeHtml(modeLabel + categoryName(item.category))}</span>
      </header>
      ${ttsBanner()}
      ${listenSection(item)}
      <div class="answer">
        <label for="answer-input" class="label">${label}</label>
        <input id="answer-input" class="input" type="text" name="answer"
          autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">
        <button id="submit-btn" class="btn btn-primary" data-action="submit" disabled>${t('practice.check')}</button>
      </div>
      <div class="hint-row">
        <button class="btn btn-ghost btn-sm" data-action="toggle-hint" aria-expanded="false" aria-controls="hint-box">${t('practice.hintShow')}</button>
        <div id="hint-box" class="hint" hidden>${hintContent(item)}</div>
      </div>
    </section>`;
}

function listenSection(item) {
  if (!state.canListen) {
    return `
      <div class="read-card">
        <p class="muted small">${t(item.kind === 'word' ? 'practice.readWord' : 'practice.readSentence')}</p>
        <p class="read-text ${item.kind === 'word' ? 'is-word' : ''}" lang="ko">${escapeHtml(item.text)}</p>
      </div>`;
  }
  return `
    <div class="listen-row">
      <button id="listen-btn" class="btn btn-primary btn-big" data-action="listen" data-autofocus>${t(item.kind === 'word' ? 'practice.listenWord' : 'practice.listenSentence')}</button>
      <button id="slow-btn" class="btn btn-big" data-action="listen-slow">${t('practice.slow')}</button>
    </div>
    <p id="plays-left" class="muted small">${t('practice.playsLeft', { count: state.session.playsLeft })}</p>`;
}

function hintContent(item) {
  const parts = [];
  if (item.rule) parts.push(`<p><strong>${t('practice.ruleLabel')}:</strong> <span lang="ko">${escapeHtml(item.rule)}</span></p>`);
  if (item.hint) parts.push(`<p><strong>${t('practice.hintLabel')}:</strong> <span lang="ko">${escapeHtml(item.hint)}</span></p>`);
  if (!parts.length) parts.push(`<p class="muted">${t('practice.noHint')}</p>`);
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
      <h1 id="view-title" tabindex="-1">${t('result.title')}</h1>
      <div class="compare">
        <p><span class="muted">${t('result.correct')}</span> <span lang="ko">${escapeHtml(result.correctText)}</span></p>
        <p><span class="muted">${t('result.yours')}</span> <span lang="ko">${escapeHtml(result.inputText || t('common.empty'))}</span></p>
      </div>
      <p class="tokens" aria-label="${t('result.tokensAria')}" lang="ko">${tokens.map(renderToken).join('')}</p>
      ${jamoDetails(result.ops)}
      <p class="summary ${result.stars === 3 ? 'good' : 'bad'}">
        ${t('result.summary', { summary: summaryText(result.counts, state.settings.language), percent: Math.round(result.accuracy * 100) })}
      </p>
      ${explainCard(item)}
      <button class="btn btn-primary btn-pulse" data-action="next">${last ? t('result.seeResults') : t(isWord ? 'result.nextWord' : 'result.nextSentence')}</button>
    </section>`;
}

function explainCard(item) {
  if (!item) return '';
  const rule = item.rule || t('result.ruleFallback', { category: categoryName(item.category) });
  const body = item.note || t('result.noteFallback');
  const tipEn = CATEGORY_TIPS_EN[item.category];
  return `
    <aside class="explain" aria-label="${t('result.explainAria')}">
      <p class="explain-head"><span class="chip">${escapeHtml(categoryName(item.category))}</span> ${t('result.explainTitle')}</p>
      <p class="explain-rule"${item.rule ? ' lang="ko"' : ''}>${escapeHtml(rule)}</p>
      <p class="explain-body"${item.note ? ' lang="ko"' : ''}>${escapeHtml(body)}</p>
      ${tipEn ? `
        <details class="explain-en">
          <summary>${t('result.englishTip')}</summary>
          <p lang="en">${escapeHtml(tipEn)}</p>
        </details>` : ''}
    </aside>`;
}

function jamoDetails(ops) {
  const details = ops.filter((op) => op.type === 'substitute' && op.jamo);
  if (!details.length) return '';
  const shown = details.slice(0, 5);
  return `
    <ul class="jamo-list" aria-label="${t('result.jamoAria')}">
      ${shown.map((op) => `<li><b>${escapeHtml(op.correct)}</b> → <b>${escapeHtml(op.input)}</b>: ${escapeHtml(op.jamo)}</li>`).join('')}
      ${details.length > shown.length ? `<li class="muted">${t('result.more', { count: details.length - shown.length })}</li>` : ''}
    </ul>`;
}

function renderToken(token) {
  switch (token.kind) {
    case 'ok':
      return `<span class="tok tok-ok">${escapeHtml(token.correct)}</span>`;
    case 'change':
      return `<span class="tok tok-change"><s>${escapeHtml(fmtText(token.correct))}</s><span class="arrow" aria-hidden="true">→</span><b>${escapeHtml(fmtText(token.input))}</b><span class="sr-only"> ${t('result.markWrong')}</span></span>`;
    case 'missing':
      return `<span class="tok tok-missing">${escapeHtml(fmtText(token.correct))}<span class="tag">${t('result.tagMissing')}</span></span>`;
    case 'extra':
      return `<span class="tok tok-extra">${escapeHtml(fmtText(token.input))}<span class="tag">${t('result.tagExtra')}</span></span>`;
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
      <h2 class="section-title">${t('set.wrongTitle')}</h2>
      <ul class="wrong-list">
        ${wrong.map((answer) => `<li><span lang="ko">${escapeHtml(answer.result.correctText)}</span> → <span class="was" lang="ko">${escapeHtml(answer.result.inputText || t('common.empty'))}</span></li>`).join('')}
      </ul>
      <button class="btn btn-primary btn-pulse" data-action="retry-wrong">${t('set.retry')}</button>`
    : `
      <p class="summary good">${t('set.perfect')}</p>
      <button class="btn btn-primary btn-pulse" data-action="start-set">${t('set.another')}</button>`;

  return `
    <section class="screen result">
      <h1 id="view-title" tabindex="-1">${t('set.title')}</h1>
      <p class="stars" role="img" aria-label="${t('set.starsAria', { count: overall })}">${stars}</p>
      <div class="score-row">
        <div class="stat"><b>${Math.round(summary.accuracy * 100)}%</b>${t('set.accuracy')}</div>
        <div class="stat"><b>${summary.correctCount}</b>${t('set.correct')}</div>
        <div class="stat"><b>${summary.wrongCount}</b>${t('set.wrong')}</div>
        <div class="stat"><b>${summary.score}</b>${t('set.score')}</div>
      </div>
      ${wrongBlock}
      <button class="btn btn-ghost" data-action="go-home">${t('set.home')}</button>
    </section>`;
}

function viewWrongNotes() {
  const today = toDateKey();
  const notes = [...store.getState().wrongNotes]
    .sort((a, b) => (a.dueDate || a.lastAt).localeCompare(b.dueDate || b.lastAt) || b.count - a.count);
  const due = notes.filter((note) => !note.dueDate || note.dueDate <= today);

  return `
    <section class="screen">
      <header class="screen-head">
        <button class="btn btn-ghost btn-sm" data-action="go-home">${t('common.backHome')}</button>
        <h1 id="view-title" tabindex="-1">${t('wrong.title')}</h1>
      </header>
      ${notes.length ? `
        ${due.length ? `<button class="btn btn-primary btn-pulse" data-action="review-due">${t('wrong.review', { count: Math.min(due.length, 10) })}</button>` : ''}
        <button class="btn ${due.length ? '' : 'btn-primary btn-pulse'}" data-action="start-wrong">${t('wrong.all', { count: Math.min(notes.length, 10) })}</button>
        <ul class="note-list">
          ${notes.map((note) => `
            <li class="note-item">
              <div class="note-main">
                <p class="note-correct"><span class="chip chip-mode">${t(note.kind === 'word' ? 'wrong.kindWord' : 'wrong.kindSentence')}</span> <span lang="ko">${escapeHtml(note.correct)}</span></p>
                <p class="note-wrong">${t('wrong.wrote', { text: escapeHtml(note.wrong) })}</p>
                <p class="muted small">${t('wrong.meta', { due: dueLabel(note.dueDate, today), stage: note.stage ?? 0, count: note.count })}</p>
              </div>
              <button class="btn btn-ghost btn-sm" data-action="delete-note" data-id="${escapeHtml(note.sentenceId)}"
                aria-label="${t('wrong.delete')}">${t('common.delete')}</button>
            </li>`).join('')}
        </ul>
      ` : `
        <div class="empty">
          <p class="empty-icon" aria-hidden="true">📒</p>
          <p>${t('wrong.empty')}</p>
          <button class="btn btn-primary" data-action="open-setup">${t('wrong.practice')}</button>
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
        <button class="btn btn-ghost btn-sm" data-action="go-home">${t('common.backHome')}</button>
        <h1 id="view-title" tabindex="-1">${t('mine.title')}</h1>
      </header>
      ${noticeBanner()}
      <div class="card stack">
        <h2 class="section-title">${t('mine.addTitle')}</h2>
        <p class="muted small">${t('mine.body')}</p>
        <form id="add-sentence-form" class="stack">
          <label class="label" for="new-sentence-text">${t('mine.sentenceLabel')}</label>
          <input id="new-sentence-text" class="input" type="text" maxlength="120" required
            placeholder="${escapeHtml(t('mine.placeholder'))}" autocomplete="off">
          <div class="row">
            <label class="inline-field" for="new-sentence-category">${t('mine.category')}
              <select id="new-sentence-category">
                ${categories.map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(categoryName(category))}</option>`).join('')}
              </select>
            </label>
            <label class="inline-field" for="new-sentence-grade">${t('mine.grade')}
              <select id="new-sentence-grade">
                ${[1, 2, 3, 4, 5, 6].map((grade) => `<option value="${grade}">${gradeName(grade)}</option>`).join('')}
              </select>
            </label>
          </div>
          <button class="btn btn-primary btn-pulse" type="submit">${t('mine.add')}</button>
        </form>
      </div>
      ${custom.length ? `
        <div class="stack">
          <div class="row row-between">
            <h2 class="section-title">${t('mine.count', { count: custom.length })}</h2>
            <button class="btn btn-sm" data-action="practice-custom">${t('mine.practice')}</button>
          </div>
          <ul class="note-list">
            ${custom.map((item) => `
              <li class="note-item">
                <div class="note-main">
                  <p class="note-correct" lang="ko">${escapeHtml(item.text)}</p>
                  <p class="muted small">${escapeHtml(categoryName(item.category))} · ${escapeHtml(item.grade ? gradeName(item.grade) : t('mine.gradeUnknown'))}</p>
                </div>
                <button class="btn btn-ghost btn-sm" data-action="delete-custom" data-id="${escapeHtml(item.id)}"
                  aria-label="${t('mine.delete')}">${t('common.delete')}</button>
              </li>`).join('')}
          </ul>
        </div>` : `
        <div class="empty">
          <p class="empty-icon" aria-hidden="true">✍️</p>
          <p>${t('mine.empty')}</p>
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
        <button class="btn btn-ghost btn-sm" data-action="go-home">${t('common.backHome')}</button>
        <h1 id="view-title" tabindex="-1">${t('stats.title')}</h1>
      </header>
      ${dailyGoalCard()}
      ${snapshot.stats.attempts === 0 ? `
        <div class="empty">
          <p class="empty-icon" aria-hidden="true">📊</p>
          <p>${t('stats.empty')}</p>
          <button class="btn btn-primary" data-action="open-setup">${t('stats.start')}</button>
        </div>
      ` : `
        <div class="score-row">
          <div class="stat"><b>${snapshot.stats.attempts}</b>${t('stats.attempts')}</div>
          <div class="stat"><b>${snapshot.stats.correct}</b>${t('stats.correct')}</div>
          <div class="stat"><b>${accuracy}%</b>${t('stats.accuracy')}</div>
          <div class="stat"><b>${snapshot.stats.totalStars}</b>${t('stats.stars')}</div>
          <div class="stat"><b>${snapshot.streak.days}</b>${t('stats.streak')}</div>
        </div>
        ${weekChart()}
        ${rows.length ? `
          <h2 class="section-title">${t('stats.byCategory')}</h2>
          <table class="table">
            <thead>
              <tr><th scope="col">${t('stats.colCategory')}</th><th scope="col">${t('stats.colAttempts')}</th><th scope="col">${t('stats.colCorrect')}</th><th scope="col">${t('stats.colAccuracy')}</th></tr>
            </thead>
            <tbody>
              ${rows.map(([category, value]) => {
                const percent = value.attempts ? Math.round((value.correct / value.attempts) * 100) : 0;
                return `<tr>
                  <th scope="row">${escapeHtml(categoryName(category))}</th>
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
    ? t('settings.ttsUnsupported')
    : state.canListen
      ? t('settings.ttsAvailable')
      : t('settings.ttsNoKorean');
  const customCount = store.getCustomSentences().length;

  return `
    <section class="screen">
      <header class="screen-head">
        <button class="btn btn-ghost btn-sm" data-action="go-home">${t('common.backHome')}</button>
        <h1 id="view-title" tabindex="-1">${t('settings.title')}</h1>
      </header>

      <div class="card">
        <div class="setting">
          <label for="setting-rate">${t('settings.rate')}</label>
          <select id="setting-rate" data-setting="rate">
            ${rates.map((rate) => `<option value="${rate}" ${Number(settings.rate) === rate ? 'selected' : ''}>${rate.toFixed(1)}×</option>`).join('')}
          </select>
        </div>
        <div class="setting">
          <label for="setting-repeat">${t('settings.repeat')}</label>
          <select id="setting-repeat" data-setting="repeat">
            ${repeats.map((count) => `<option value="${count}" ${Number(settings.repeat) === count ? 'selected' : ''}>${count === 0 ? t('settings.repeatNone') : t('settings.repeatMore', { count, total: count + 1 })}</option>`).join('')}
          </select>
        </div>
        <div class="setting">
          <label for="setting-goal">${t('settings.goal')}</label>
          <select id="setting-goal" data-setting="dailyGoal">
            ${[0, 5, 10, 20, 30].map((goal) => `<option value="${goal}" ${Number(settings.dailyGoal) === goal ? 'selected' : ''}>${goal === 0 ? t('settings.goalOff') : t('settings.goalCount', { count: goal })}</option>`).join('')}
          </select>
        </div>
        <div class="setting">
          <label for="setting-language">${t('settings.language')}</label>
          <select id="setting-language" data-setting="language">
            ${['ko', 'en'].map((lang) => `<option value="${lang}" ${settings.language === lang ? 'selected' : ''}>${t(`lang.${lang}`)}</option>`).join('')}
          </select>
        </div>
        <div class="setting">
          <label class="check" for="setting-punctuation">
            <input type="checkbox" id="setting-punctuation" data-setting="punctuation" ${settings.punctuation ? 'checked' : ''}>
            ${t('settings.punctuation')}
          </label>
        </div>
      </div>

      <div class="card stack">
        <h2 class="section-title">${t('settings.packTitle')}</h2>
        <p class="muted small">${t('settings.packBody', { count: customCount })}</p>
        <div class="row">
          <button class="btn" data-action="export-pack">${t('settings.export')}</button>
          <button class="btn" data-action="import-pack">${t('settings.import')}</button>
          <button class="btn btn-ghost" data-action="clear-custom" ${customCount ? '' : 'disabled'}>${t('settings.clearCustom')}</button>
        </div>
        <input type="file" id="pack-import" accept=".json,application/json" hidden>
      </div>

      <div class="card stack">
        <h2 class="section-title">${t('settings.backupTitle')}</h2>
        <p class="muted small">${t('settings.backupBody')}</p>
        <div class="row">
          <button class="btn" data-action="export-backup">${t('settings.backupExport')}</button>
          <button class="btn" data-action="import-backup">${t('settings.backupImport')}</button>
        </div>
        <input type="file" id="backup-import" accept=".json,application/json" hidden>
        ${noticeBanner()}
      </div>

      <div class="card stack">
        <p class="muted small">${t('settings.ttsStatus', { status: ttsStatus })}</p>
        <p class="muted small">${t('settings.localOnly')}</p>
        <button class="btn btn-danger" data-action="reset-data">${t('settings.reset')}</button>
      </div>
    </section>`;
}

function viewError() {
  return `
    <section class="screen">
      <h1 id="view-title" tabindex="-1">${t('error.title')}</h1>
      <p>${t('error.body')}</p>
      <p class="muted">${t('error.tipPrefix')} <code>python3 -m http.server</code>${t('error.tipSuffix')}</p>
      <button class="btn btn-primary" data-action="reload">${t('error.retry')}</button>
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
      ? t('practice.playsLeft', { count: session.playsLeft })
      : t('practice.playsDone');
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
  button.textContent = willOpen ? t('practice.hintHide') : t('practice.hintShow');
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
  announce(t('announce.result', {
    summary: summaryText(result.counts, state.settings.language),
    percent: Math.round(result.accuracy * 100),
  }));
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

function startWrongSession(dueOnly = false) {
  const today = toDateKey();
  const notes = [...store.getState().wrongNotes]
    .filter((note) => !dueOnly || !note.dueDate || note.dueDate <= today)
    .sort((a, b) => (a.dueDate || a.lastAt).localeCompare(b.dueDate || b.lastAt) || b.count - a.count);
  const queue = notes
    .map((note) => state.itemById.get(note.sentenceId))
    .filter(Boolean)
    .slice(0, 10);
  if (!queue.length) return;
  startSession({ mode: modeOf(queue), source: 'wrong', queue });
}

function startFocusPractice() {
  const weak = pickWeakCategory(store.getState().stats.byCategory);
  if (!weak) return;
  const pool = state.sentences.filter((item) => item.category === weak.category);
  if (!pool.length) return;
  startSession({ mode: 'sentence', source: 'focus', queue: shuffle(pool).slice(0, 10) });
}

function deleteWrongNote(sentenceId) {
  if (!confirm(t('wrong.deleteConfirm'))) return;
  store.removeWrongNote(sentenceId);
  render();
}

function quitSession() {
  const answered = state.session?.answers.length ?? 0;
  if (answered > 0 && !confirm(t('practice.quitConfirm'))) return;
  state.session = null;
  state.setSummary = null;
  state.view = 'home';
  tts.cancel();
  render();
}

async function resetData() {
  if (!confirm(t('settings.resetConfirm'))) return;
  store.reset();
  state.settings = store.getSettings();
  state.notice = null;
  await loadSentences();
  rebuildItemIndex();
  announce(t('announce.reset'));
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
    <h2 id="setup-title">${t(isWord ? 'setup.wordTitle' : 'setup.sentenceTitle')}</h2>
    <fieldset class="field">
      <legend>${t('setup.category')}</legend>
      <div class="options">
        <label class="option"><input type="radio" name="category" value="" checked> ${t('setup.all')}</label>
        ${categories.map((category) => `<label class="option"><input type="radio" name="category" value="${escapeHtml(category)}"> ${escapeHtml(categoryName(category))}</label>`).join('')}
      </div>
    </fieldset>
    <fieldset class="field">
      <legend>${t('setup.grade')}</legend>
      <div class="options">
        <label class="option"><input type="radio" name="grade" value="" checked> ${t('setup.all')}</label>
        ${[1, 2, 3, 4, 5, 6].map((grade) => `<label class="option"><input type="radio" name="grade" value="${grade}"> ${gradeName(grade)}</label>`).join('')}
      </div>
    </fieldset>
    <fieldset class="field">
      <legend>${t('setup.difficulty')}</legend>
      <div class="options">
        <label class="option"><input type="radio" name="difficulty" value="" checked> ${t('setup.all')}</label>
        <label class="option"><input type="radio" name="difficulty" value="1"> ${t('setup.easy')}</label>
        <label class="option"><input type="radio" name="difficulty" value="2"> ${t('setup.normal')}</label>
        <label class="option"><input type="radio" name="difficulty" value="3"> ${t('setup.hard')}</label>
      </div>
    </fieldset>
    <p class="muted small" id="setup-count"></p>
    <div class="dialog-actions">
      <button type="button" class="btn btn-ghost" data-close>${t('common.cancel')}</button>
      <button type="button" class="btn btn-primary" id="setup-start">${t('common.start')}</button>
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
      ? t('setup.empty')
      : t(isWord ? 'setup.wordCount' : 'setup.sentenceCount', { count, max: Math.min(10, count) });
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
    <h2 id="updates-title">${t('updates.title')}</h2>
    ${updates.length ? `
      <div class="timeline">
        ${updates.map((entry) => `
          <section class="timeline-item">
            <h3>${escapeHtml(formatDateKey(entry.date))}</h3>
            <ul>${entry.items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
          </section>`).join('')}
      </div>` : `<p class="muted">${t('updates.empty')}</p>`}
    <div class="dialog-actions">
      <button type="button" class="btn btn-primary" data-close>${t('common.close')}</button>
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
  setNotice('ok', t('settings.exportedPack'));
}

function exportBackup() {
  downloadJson(`korean-dictation-backup-${toDateKey()}.json`, buildBackup(store.getState()));
  setNotice('ok', t('settings.exportedBackup'));
}

function importErrorMessage(error) {
  return error.code ? t(`error.${error.code}`) : error.message;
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
    const parts = [added.length ? t('settings.imported', { count: added.length }) : t('settings.noNew')];
    if (skippedTotal) parts.push(t('settings.skipped', { count: skippedTotal }));
    setNotice('ok', parts.join(' '));
  } catch (error) {
    setNotice('error', importErrorMessage(error));
  }
}

async function importBackup(file) {
  if (!file) return;
  try {
    const restored = parseBackup(await file.text());
    if (!confirm(t('settings.restoreConfirm'))) return;
    store.importState(restored);
    state.settings = store.getSettings();
    await loadSentences();
    rebuildItemIndex();
    setNotice('ok', t('settings.restored'));
  } catch (error) {
    setNotice('error', importErrorMessage(error));
  }
}

async function clearCustomSentences() {
  if (!store.getCustomSentences().length) return;
  if (!confirm(t('settings.clearCustomConfirm'))) return;
  store.clearCustomSentences();
  await loadSentences();
  rebuildItemIndex();
  setNotice('ok', t('settings.clearedCustom'));
}

async function addCustomSentence() {
  const text = document.getElementById('new-sentence-text')?.value ?? '';
  const category = document.getElementById('new-sentence-category')?.value ?? '';
  const grade = Number(document.getElementById('new-sentence-grade')?.value ?? 1);

  const sanitized = sanitizeItem({ text, category, grade, difficulty: 1 }, { kind: 'sentence' });
  if (!sanitized) {
    setNotice('error', t('mine.errorEmpty'));
    return;
  }

  const { added } = mergeItems(state.sentences, [sanitized]);
  if (!added.length) {
    setNotice('error', t('mine.errorDuplicate'));
    return;
  }

  store.addCustomSentences(added);
  await loadSentences();
  rebuildItemIndex();
  setNotice('ok', t('mine.added'));
}

async function deleteCustomSentence(id) {
  if (!id) return;
  if (!confirm(t('mine.deleteConfirm'))) return;
  store.removeCustomSentence(id);
  await loadSentences();
  rebuildItemIndex();
  setNotice('ok', t('mine.deleted'));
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
    case 'review-due':
      startWrongSession(true);
      break;
    case 'focus-practice':
      startFocusPractice();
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
  if (field.dataset.setting === 'language') render();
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
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      window.location.reload();
    }, { once: true });
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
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
