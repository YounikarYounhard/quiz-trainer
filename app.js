
'use strict';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const arg = value => esc(JSON.stringify(value));
const plural = (n, one, few, many) => {
  const last = n % 10, tens = n % 100;
  return n + ' ' + (last === 1 && tens !== 11 ? one : last >= 2 && last <= 4 && (tens < 10 || tens >= 20) ? few : many);
};
const questionCount = n => plural(n, 'вопрос', 'вопроса', 'вопросов');
const fmtDate = ms => new Date(ms).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtTime = secs => Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
const fmtNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format;
const fmtScore = number => fmtNumber(number) + '%';
const gradeSteps = [[40, 2], [60, 3], [75, 4], [90, 5]];
const probabilitySteps = [[0, 2], ...gradeSteps.slice(1)];
const stepsFor = test => test?.id === 'probability' ? probabilitySteps : gradeSteps;
function gradeOf(percent, test) {
  const rounded = Math.round(percent);
  return stepsFor(test).reduce((grade, [minimum, value]) => rounded >= minimum ? value : grade, 0);
}
function band(percent) {
  const grade = gradeOf(percent);
  return grade >= 4 ? 'positive' : grade === 3 ? 'caution' : 'negative';
}

let toastTimer;
function toast(message) {
  const element = $('#toast');
  element.firstElementChild.textContent = message;
  element.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('on'), 3500);
}

// Write to a new key so upgrading keeps a backup of the old browser data.
const storageKey = 'quizhub.device.v1';
function readDevice() {
  try {
    const current = JSON.parse(localStorage.getItem(storageKey));
    if (current) return current;
    const old = JSON.parse(localStorage.getItem('quizhub.v1'));
    if (old) return {
      stats: (old.v === 2 ? old.stats?.[old.cur] : old.stats) || {},
      runs: (old.v === 2 ? old.runs?.[old.cur] : old.runs) || {},
      tests: Array.isArray(old.tests) ? old.tests : []
    };
  } catch (error) {
    console.warn('Не удалось прочитать данные браузера', error);
  }
  return { stats: {}, runs: {}, tests: [] };
}
const device = readDevice();
// Retire only the bundled demo, including unfinished attempts from earlier versions.
if (device.stats['sample-python'] || device.runs['sample-python']) {
  delete device.stats['sample-python'];
  delete device.runs['sample-python'];
  save();
}
function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(device));
  } catch {
    toast('Браузер не смог сохранить прогресс. Оставь вкладку открытой.');
  }
}

// The parser accepts both repository questions and the older HTML-shaped format.
const entities = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const unescapeText = value => value.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, match => entities[match]);
function legacyText(value) {
  let code = '';
  const text = String(value ?? '')
    .replace(/<pre>\s*<code>([\s\S]*?)<\/code>\s*<\/pre>/gi, (_, content) => {
      code = unescapeText(content);
      return '';
    })
    .replace(/<code>([\s\S]*?)<\/code>/gi, (_, content) => '`' + content + '`')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '');
  return { text: unescapeText(text).trim(), code };
}
function normalizeQuestion(question) {
  const explanation = String(question.explanation ?? '');
  if (question.type === 'match') {
    return {
      q: String(question.q ?? ''),
      type: 'match',
      explanation,
      choices: Array.isArray(question.choices) ? question.choices.map(value => String(value).trim()) : [],
      pairs: Array.isArray(question.pairs) ? question.pairs.map(pair => ({
        t: String(pair.t ?? '').trim(), answer: String(pair.answer ?? '').trim()
      })) : []
    };
  }
  if (Array.isArray(question.opts)) {
    return {
      q: String(question.q ?? ''),
      code: String(question.code ?? ''),
      type: question.type === 'multi' ? 'multi' : 'single',
      explanation,
      opts: question.opts.map(option => ({ t: String(option.t ?? ''), code: String(option.code ?? ''), ok: !!option.ok }))
    };
  }
  const { text, code } = legacyText(question.text);
  const correct = (question.correct || []).map(value => String(value).toLowerCase());
  return {
    q: text, code, type: question.type === 'multiple' ? 'multi' : 'single',
    opts: (question.options || []).map(option => {
      const { text: label, code: snippet } = legacyText(option);
      const prefix = label.match(/^([1-9a-dа-д])\)\s*/i);
      return {
        t: prefix ? label.slice(prefix[0].length) : label,
        code: snippet,
        ok: correct.includes((prefix?.[1] || label.charAt(0)).toLowerCase())
      };
    })
  };
}
function validQuestion(question) {
  if (question.type !== 'match') return question.opts.length >= 2 && question.opts.some(option => option.ok);
  const { choices, pairs } = question;
  return choices.length >= 2 && new Set(choices).size === choices.length && choices.every(Boolean) &&
    pairs.length > 0 && pairs.every(pair => pair.t && choices.includes(pair.answer));
}
async function getJSON(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}
async function readTest(file) {
  const raw = await getJSON('tests/' + encodeURIComponent(file));
  const questions = (Array.isArray(raw) ? raw : raw.questions).map(normalizeQuestion);
  if (!questions.length || !questions.every(validQuestion)) {
    throw new Error('Проверь вопросы и ответы в ' + file);
  }
  return {
    id: String(raw.id || 'shared-' + file),
    title: String(raw.title || file.replace(/\.json$/i, '')),
    label: String(raw.label || ''),
    icon: typeof raw.icon === 'string' && /^[\w-]+\.(png|webp|svg)$/i.test(raw.icon) ? raw.icon : '',
    questions
  };
}

let shared = [], catalogLoading = true, catalogFailed = 0;
function libraryTests() {
  return shared.map(test => device.tests.find(local => local.id === test.id && local.questions?.length) || test);
}
function findTest(id) {
  return libraryTests().find(test => test.id === id);
}
async function loadCatalog() {
  catalogFailed = 0;
  catalogLoading = true;
  if (view === 'library' || view === 'answers') render();
  try {
    const manifest = await getJSON('tests/index.json');
    const files = Array.isArray(manifest) ? manifest : manifest.tests;
    const results = await Promise.allSettled(files.map(readTest));
    catalogFailed = results.filter(result => result.status === 'rejected').length;
    shared = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
  } catch {
    catalogFailed = 1;
  }
  catalogLoading = false;
  if (view === 'library') {
    const id = new URLSearchParams(location.search).get('t');
    render();
    if (id) openTestSetup(id);
  } else if (view === 'history' || view === 'answers') render();
}

const tokens = /(#[^\n]*)|('''[\s\S]*?'''|"""[\s\S]*?"""|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*")|\b(def|class|return|yield|import|from|as|if|elif|else|try|except|finally|raise|for|while|in|is|not|and|or|lambda|global|nonlocal|with|pass|break|continue|None|True|False|self|async|await|del|assert)\b|\b(print|open|len|range|int|float|str|bool|list|tuple|set|dict|input|type|sum|min|max|abs|sorted|enumerate|zip|map|filter|super|isinstance)(?=\s*\()|\b(\d+\.?\d*)\b/g;
function highlight(source) {
  let out = '', last = 0;
  for (const match of source.matchAll(tokens)) {
    out += esc(source.slice(last, match.index));
    const style = ['comment', 'string', 'keyword', 'function', 'number'][match.slice(1).findIndex(Boolean)];
    out += `<span class="code-${style}">${esc(match[0])}</span>`;
    last = match.index + match[0].length;
  }
  return out + esc(source.slice(last));
}
function renderMath(tex) {
  if (!window.katex) return esc(tex);
  return katex.renderToString(tex, { throwOnError: false });
}
function inline(text) {
  const parts = [];
  let rows = [];
  function flushRows() {
    if (!rows.length) return;
    const layout = rows.some(row => row.tex.includes('\\dots')) ? 'series'
      : rows.some(row => row.tex.includes('=')) ? 'equations' : 'paired';
    const items = rows.map(({ label, tex }) =>
      `<span class="math-row"><span>${label}</span><span>${renderMath('\\displaystyle ' + tex)}</span></span>`);
    parts.push(`<span class="math-list ${layout}">${items.join('')}</span>`);
    rows = [];
  }
  for (const line of String(text).split('\n')) {
    const row = line.match(/^([а-я]\))\s*\$(.+)\$$/i);
    if (row) {
      rows.push({ label: row[1], tex: row[2] });
      continue;
    }
    if (rows.length) flushRows();
    else if (parts.length) parts.push('<br>');
    parts.push(line.split(/(\$[^$]+\$)/g).map((part, i) => i % 2
      ? renderMath(part.slice(1, -1))
      : esc(part).replace(/`([^`]+)`|\*\*([^*]+)\*\*/g, (_, code, bold) => code ? `<code class="inline">${code}</code>` : `<strong>${bold}</strong>`)).join(''));
  }
  flushRows();
  return parts.join('');
}
const codeBlock = source => source?.trim() ? `<pre class="code" tabindex="0" aria-label="Блок кода"><code>${highlight(source.trimEnd())}</code></pre>` : '';

let view = 'library', session = null, answerTest = null;
const setupDialog = $('#test-settings');
const shortQuestionCount = 30;
const shortLimits = { probability: 40, networks: 20 };
const shortLimit = test => shortLimits[test.id] ?? shortQuestionCount;
const settings = { size: 'short', shuffleQuestions: true, shuffleAnswers: true };
const themeLabels = { auto: 'Системная', dark: 'Тёмная', light: 'Светлая' };
function clearTestLink() {
  const url = new URL(location.href);
  if (!url.searchParams.has('t')) return;
  url.searchParams.delete('t');
  history.replaceState(null, '', url);
}
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const tabIcons = {
  library: '<rect x="4" y="4" width="16" height="17" rx="3"/><path d="M9 2h6v4H9zM8 11l1 1 2-2m3 1h2m-8 5 1 1 2-2m3 1h2"/>',
  history: '<path d="M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2"/>',
  answers: '<path d="M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1Zm0 0v14M5 11l1.5 1.5L9 10m6 0h4m-4 4h3"/>'
};
function tabButton(id, label, active) {
  return `<button class="tab" title="${label}" aria-label="${label}" ${active ? 'aria-current="page"' : ''} onclick="go('${id}')">
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${tabIcons[id]}</svg>
    <span>${label}</span></button>`;
}

function animateView() {
  if (motionPreference.matches) return;
  const items = $$('.history-row, .result-stats > div, .exam-result tr').slice(0, 7);
  items.forEach((item, i) => item.animate([
    { opacity: 0, transform: 'translateY(7px)' },
    { opacity: 1, transform: 'none' }
  ], { duration: 230, delay: 32 * i, easing: 'ease-out', fill: 'backwards' }));
}

function go(next) {
  const previous = $('.tab[aria-current]')?.getBoundingClientRect();
  view = next;
  if (setupDialog.open) setupDialog.close();
  if (next === 'library' || next === 'answers') clearTestLink();
  render();
  const active = $('.tab[aria-current]');
  if (previous?.width && active && !motionPreference.matches) {
    const rect = active.getBoundingClientRect();
    const shift = previous.left + previous.width / 2 - rect.left - rect.width / 2;
    if (rect.width && shift) {
      active.style.setProperty('--shift', shift + 'px');
      active.classList.add('tab-enter');
    }
  }
  animateView();
  window.scrollTo(0, 0);
  $('#view').focus({ preventScroll: true });
}
function leaveForLibrary() {
  if (view === 'quiz') saveRun();
  go('library');
}
function cycleTheme() {
  const choices = Object.keys(themeLabels);
  const mode = choices[(choices.indexOf(themeMode()) + 1) % choices.length];
  themeMode(mode);
  if (!motionPreference.matches) $('#theme-button span').animate(
    [{ transform: 'rotate(-180deg)' }, { transform: 'rotate(0)' }], 350);
  $('#theme-button').setAttribute('aria-label', 'Тема — ' + themeLabels[mode].toLowerCase());
  $('#theme-button').title = 'Тема — ' + themeLabels[mode].toLowerCase();
  toast('Тема — ' + themeLabels[mode].toLowerCase());
}
function examActive() {
  return session?.test.id === 'probability' && session.exam && ['quiz', 'results'].includes(view);
}
function render() {
  document.body.classList.toggle('exam', !!examActive());
  const onTest = ['library', 'results'].includes(view);
  $('#topact').innerHTML = view === 'quiz'
    ? '<button class="btn small" onclick="leaveForLibrary()">Сохранить и выйти</button>'
    : `${tabButton('library', 'Тесты', onTest)}
       ${tabButton('history', 'История', view === 'history')}
       ${tabButton('answers', 'Ответы', ['answers', 'answer-key'].includes(view))}
       <button class="theme-button" id="theme-button" title="Тема — ${themeLabels[themeMode()].toLowerCase()}"
         aria-label="Тема — ${themeLabels[themeMode()].toLowerCase()}" onclick="cycleTheme()"><span aria-hidden="true">◐</span><span class="theme-text">Тема</span></button>`;
  ({ library: renderLibrary, quiz: renderQuestion, results: renderResults, history: renderHistory,
    answers: renderLibrary, 'answer-key': renderAnswerKey })[view]();
}

function testTile(test, answers) {
  const action = answers ? 'onclick="openAnswerKey(this.dataset.test)"' :
    'aria-haspopup="dialog" aria-controls="test-settings" aria-expanded="false" onclick="openTestSetup(this.dataset.test)"';
  return `<button class="test-tile" type="button" data-test="${esc(test.id)}" ${action}>
    ${test.icon
      ? `<img class="tile-icon" src="assets/${esc(test.icon)}" alt="" width="58" height="58">`
      : '<span class="tile-icon tile-icon-fallback" aria-hidden="true">✓</span>'}
    <strong>${esc(test.label || test.title)}</strong>
  </button>`;
}
function renderLibrary() {
  const answers = view === 'answers';
  const tests = libraryTests();
  const emptyText = catalogLoading ? 'Загрузка…' : catalogFailed ? 'Не удалось загрузить каталог.' : 'Пока нет опубликованных тестов.';
  $('#view').innerHTML = `<section class="test-library" aria-labelledby="library-title">
    <h1 id="library-title">${answers ? 'Ответы' : 'Тесты'}</h1>
    ${tests.length ? `<div class="test-tiles">${tests.map(test => testTile(test, answers)).join('')}</div>` : `<p>${emptyText}</p>`}
    ${catalogFailed ? '<button class="btn small" onclick="loadCatalog()">Повторить загрузку</button>' : ''}
  </section>${answers ? '' : `
  <section class="test-library tasks" aria-labelledby="tasks-title">
    <h2 id="tasks-title">Задачи</h2>
    <div class="test-tiles">
      <a class="test-tile" href="delphi/index.html">
        <img class="tile-icon" src="assets/delphi.svg" alt="" width="58" height="58">
        <strong>Delphi</strong>
      </a>
    </div>
  </section>`}`;
}

function openAnswerKey(id) {
  const test = findTest(id);
  if (!test) return;
  answerTest = test;
  go('answer-key');
}

function renderAnswerKey() {
  const { questions, label, title } = answerTest;
  $('#view').innerHTML = `<div class="page answer-key">
    <button class="back" type="button" onclick="go('answers')">← К ответам</button>
    <header class="page-head"><h1>Ответы · ${esc(label || title)}</h1></header>
    <div class="answer-search" role="search" aria-label="Поиск по вопросам">
      <label class="answer-search-field">
        <span class="answer-search-icon" aria-hidden="true"></span>
        <input type="search" aria-label="Поиск по вопросам" aria-controls="answer-search-results"
          placeholder="${answerTest.id === 'probability' ? 'Вопрос или формула, например C_n^k' : 'Поиск по вопросам'}" autocomplete="off" spellcheck="false">
      </label>
      <div id="answer-search-results" class="answer-search-results" hidden></div>
      <span class="answer-search-status" role="status"></span>
    </div>
    <div class="answer-list">${questions.map((question, index) => `
      <article class="answer-question">
        <h2 id="answer-question-${index}" tabindex="-1">
          <span class="review-num">${index + 1}.</span> ${inline(question.q || 'Вопрос с кодом')}
        </h2>
        ${codeBlock(question.code)}
        ${question.type === 'match'
          ? matchMarkup(question, question.pairs.map(pair => pair.answer), true)
          : `<div class="options">${optionMarkup(question, [], true, index)}</div>`}
        ${question.explanation ? `<p class="review-explanation">${inline(question.explanation)}</p>` : ''}
      </article>`).join('')}</div>
  </div>`;
  $('.answer-key').insertAdjacentHTML('beforeend', wordLink(answerTest));
  setupAnswerSearch(questions);
}

function setupAnswerSearch(questions) {
  const search = $('.answer-search');
  const input = $('input', search);
  const results = $('#answer-search-results');
  const status = $('.answer-search-status', search);
  const mathSearch = answerTest.id === 'probability';
  const normalize = value => {
    let text = value.normalize('NFKC').toLowerCase().replaceAll('ё', 'е');
    if (mathSearch) text = text.replace(/\\(frac|cdot|left|right|dots|bar|overline)\b/g, '')
      .replace(/λ/g, 'lambda').replace(/φ|ϕ/g, 'varphi').replace(/√/g, 'sqrt')
      .replace(/[авсеркмнтох]/g, c => 'abcepkmhtox'['авсеркмнтох'.indexOf(c)]);
    return text.match(/[\p{L}\p{N}]+/gu) || [];
  };
  const prompts = questions.map(question => {
    const title = question.q || question.code || '';
    const formulas = mathSearch ? [title, ...question.opts.map(o => o.t)]
      .flatMap(t => t.match(/\$[^$]+\$/g) || []) : [];
    return { title: title.split(/\n[а-я]\)/i)[0].replaceAll('\n', ' '), words: normalize(title).join(' '),
      formulas: formulas.map(source => ({ source, key: normalize(source).join('') })) };
  });
  function closeResults() {
    results.hidden = true;
    status.textContent = '';
  }
  function showResults() {
    const terms = normalize(input.value);
    if (!terms.length) return closeResults();
    const key = terms.join('');
    const query = input.value.trim();
    const formulaOnly = mathSearch && (/[_^⁰¹²³⁴⁵⁶⁷⁸⁹₀-₉]/.test(query) || /^\p{L}(?:\s+[\p{N}\p{L}])+$/u.test(query))
      && !/\p{L}{3}/u.test(query);
    const power = mathSearch && query.match(/^([a-zA-Z0-9]{1,12})\s*\^\s*(-?[0-9a-zA-Z]{1,8})$/);
    const hint = power ? `<p class="formula-query">${renderMath(power[1] + '^{' + power[2] + '}')}</p>` : '';
    const matches = prompts.flatMap(({ title, words, formulas }, index) => {
      const match = formulas.find(f => f.key.includes(key));
      if (!match && (formulaOnly || !terms.every(term => words.includes(term) || formulas.some(f => f.key.includes(term))))) return [];
      const preview = match && !title.includes(match.source) ? inline(match.source) : '';
      return [`<button type="button" data-index="${index}"><span class="review-num">${index + 1}.</span>
          <span class="answer-search-title">${inline(title || 'Вопрос с кодом')}${preview ? '<span class="formula-preview">' + preview + '</span>' : ''}</span></button>`];
    });
    results.innerHTML = hint + (matches.join('') || '<p>Вопросы не найдены</p>');
    status.textContent = matches.length ? `Найдено: ${matches.length}` : 'Вопросы не найдены';
    results.hidden = false;
  }
  input.addEventListener('input', showResults);
  input.addEventListener('focus', showResults);
  search.addEventListener('focusout', event => {
    if (event.relatedTarget && !search.contains(event.relatedTarget)) closeResults();
  });
  search.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !results.hidden) {
      event.preventDefault();
      input.focus();
      closeResults();
    } else if (event.key === 'ArrowDown' && event.target === input && !results.hidden) {
      const first = $('button', results);
      if (first) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  results.addEventListener('click', event => {
    const button = event.target.closest('button[data-index]');
    if (!button) return;
    const heading = $('#answer-question-' + button.dataset.index);
    $('.answer-question.is-selected')?.classList.remove('is-selected');
    heading.closest('.answer-question').classList.add('is-selected');
    closeResults();
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  });
}
document.addEventListener('pointerdown', event => {
  const results = $('#answer-search-results');
  if (results && !event.target.closest('.answer-search')) results.hidden = true;
});

// The prompt stays the same when questions and answer options are shuffled.
device.practice ??= {};
device.practiceRuns ??= {};
const practiceInterval = 10;
const promptKey = q => JSON.stringify([q.q, q.code || '']);

function practiceFor(test) {
  const practice = device.practice[test.id] ??= { round: 0, items: {} };
  if (practice.completed == null) {
    // Older versions kept only an aggregate count of finished attempts.
    practice.completed = device.stats[test.id]?.runs || 0;
    practice.publishedAt = practice.completed >= practiceInterval ? practice.completed : 0;
    practice.pending = {};
    save();
  }
  return practice;
}

function publishPractice(practice) {
  for (const [key, delta] of Object.entries(practice.pending)) {
    const item = practice.items[key] ??= { misses: 0, attempts: 0, needed: 0, round: 0 };
    item.attempts += delta.attempts;
    item.misses += delta.misses;
    if (delta.misses) {
      item.needed = Math.min(2, item.misses);
      item.round = 0;
    }
  }
  practice.pending = {};
  practice.publishedAt = practice.completed;
}

function collectAttempt(test, qs, ans, res) {
  // Early exam submission and unfinished runs don't advance the unlock counter.
  if (!qs.every((q, i) => selectionComplete(q, ans[i]) && typeof res[i] === 'boolean')) return;
  const practice = practiceFor(test);
  for (const [i, q] of qs.entries()) {
    const delta = practice.pending[promptKey(q)] ??= { attempts: 0, misses: 0 };
    delta.attempts++;
    if (!res[i]) delta.misses++;
  }
  practice.completed++;
  if (practice.completed === practiceInterval) publishPractice(practice);
}

function recordAnswer(i) {
  const { test, qs, ans, res, review } = session;
  if (answered(i)) return;
  const question = qs[i];
  res[i] = correct(question, ans[i] || []);
  if (!review) return;
  const practice = practiceFor(test);
  const item = practice.items[promptKey(question)];
  if (!item) return;
  item.attempts++;
  if (res[i]) item.needed = Math.max(0, item.needed - 1);
  else {
    item.misses++;
    item.needed = Math.min(2, item.misses);
  }
  item.round = practice.round;
}

function queuedQuestions(test) {
  const { items } = practiceFor(test);
  const entry = q => items[promptKey(q)];
  return test.questions.filter(q => entry(q)?.needed).sort((a, b) => {
    const x = entry(a), y = entry(b);
    return x.round - y.round || y.misses - x.misses || x.attempts - y.attempts;
  });
}

function practiceControl(test) {
  const { completed, publishedAt } = practiceFor(test);
  const progress = completed - publishedAt;
  const saved = device.practiceRuns[test.id];
  const count = publishedAt ? queuedQuestions(test).length : 0;
  const label = publishedAt && saved ? 'Продолжить разбор' : 'Работа над ошибками';
  const info = !publishedAt ? `Пройди тест ${practiceInterval}&nbsp;раз, чтобы открыть разбор.<br>Пройдено&nbsp;${completed}&nbsp;из&nbsp;${practiceInterval}.`
    : saved ? `Вопрос&nbsp;${saved.i + 1}&nbsp;из&nbsp;${saved.qs.length}`
    : count ? `В очереди ${questionCount(count).replace(' ', '&nbsp;')}. ${count > 10 ? 'За подход — 10. ' : ''}Для частых ошибок нужны два верных ответа подряд.`
    : 'В этой подборке ошибок не осталось.';
  return `<div class="practice">
    <button class="btn" type="button" onclick="startPractice(${arg(test.id)})" ${!publishedAt || (!saved && !count) ? 'disabled' : ''}>
      ${label}${count && !saved ? ' · ' + count : ''}</button>
    <p>${info}</p>
    ${!publishedAt ? '' : progress < practiceInterval
      ? `<p>До обновления подборки — ${plural(practiceInterval - progress, 'попытка', 'попытки', 'попыток').replace(' ', '&nbsp;')}.</p>`
      : saved ? '<p>Заверши разбор, чтобы обновить подборку.</p>'
      : `<button class="btn small refresh-practice" type="button" onclick="refreshPractice(${arg(test.id)})">Обновить подборку</button>`}
  </div>`;
}

const picker = $('#practice-picker');
let pickTimer;
function preparePractice(test, action) {
  if (picker.open) return;
  $('#picker-subject').textContent = test.title;
  picker.showModal();
  pickTimer = setTimeout(() => {
    if (!picker.open) return;
    picker.close();
    action();
  }, 2400);
}
picker.addEventListener('close', () => {
  if (!picker.open) clearTimeout(pickTimer);
});
addEventListener('pagehide', () => {
  if (picker.open) picker.close();
});

function refreshPractice(id) {
  const test = findTest(id);
  if (!test || device.practiceRuns[id]) return;
  const practice = practiceFor(test);
  if (!practice.publishedAt || practice.completed - practice.publishedAt < practiceInterval) return;
  preparePractice(test, () => {
    publishPractice(practice);
    save();
    const panel = $('.practice', setupDialog.open ? setupDialog : $('#view'));
    panel.outerHTML = practiceControl(test);
    toast('Подборка обновлена');
  });
}

function startPractice(id) {
  const test = findTest(id);
  if (!test || !practiceFor(test).publishedAt) return;
  if (device.practiceRuns[id]) return resumeRun(id, true);
  preparePractice(test, () => {
    const questions = queuedQuestions(test).slice(0, 10);
    if (!questions.length) return;
    practiceFor(test).round++;
    const mix = setupDialog.open ? setupDialog.querySelector('[name=shuffleAnswers]').checked : settings.shuffleAnswers;
    startSession(test, mix ? shuffledOptions(questions) : questions, true);
  });
}

function shuffledOptions(questions) {
  return questions.map(question => question.type === 'match'
    ? { ...question, choices: shuffle(question.choices) }
    : { ...question, opts: shuffle(question.opts) });
}

function wordLink(test) {
  if (!['probability', 'photoshop-defense', 'networks'].includes(test.id)) return '';
  return `<a class="word-download" href="downloads/${test.id}.docx" download="${esc(test.label || test.title).replace(/\.$/, '')}.docx">
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>
    Скачать вопросы и ответы (.docx)</a>`;
}

function openTestSetup(id) {
  const test = findTest(id);
  if (!test || setupDialog.open) return;
  if (view !== 'library') go('library');
  const tile = $$('.test-tile').find(button => button.dataset.test === id);
  tile?.setAttribute('aria-expanded', 'true');
  tile?.focus({ preventScroll: true });
  const short = Math.min(shortLimit(test), test.questions.length);
  const existing = device.runs[test.id];
  setupDialog.innerHTML = `<header class="test-settings-header">
      <div>
        <h2 id="test-settings-title">${esc(test.title)}</h2>
        <p>${questionCount(test.questions.length)}</p>
      </div>
      <button class="dialog-close" type="button" aria-label="Закрыть настройки" autofocus
        onclick="this.closest('dialog').close()">×</button>
    </header>
    <form class="setup-form" data-test="${esc(test.id)}" onsubmit="submitSetup(event)">
      <div class="setup-fields">
        ${existing ? `<div class="resume-banner"><div><strong>Незавершённый тест</strong><p>Вопрос ${existing.i + 1} из ${existing.qs.length}</p></div>
          <button class="btn small" type="button" onclick="resumeRun(${arg(test.id)})">Продолжить</button></div>` : ''}
        ${short < test.questions.length ? `<fieldset><legend>Объём</legend>
          <label class="choice"><input type="radio" name="size" value="short" ${settings.size === 'short' ? 'checked' : ''}>
            <strong>Короткий · ${questionCount(short)}</strong></label>
          <label class="choice"><input type="radio" name="size" value="all" ${settings.size === 'all' ? 'checked' : ''}>
            <strong>Полный · ${questionCount(test.questions.length)}</strong></label>
        </fieldset>` : ''}
        <label class="check"><input type="checkbox" name="shuffleQuestions" ${settings.shuffleQuestions ? 'checked' : ''}> Перемешать вопросы</label>
        <label class="check"><input type="checkbox" name="shuffleAnswers" ${settings.shuffleAnswers ? 'checked' : ''}> Перемешать варианты ответов</label>
        ${test.id === 'probability' ? `<label class="check"><input type="checkbox" name="exam" ${(existing?.exam ?? device.examTheme) ? 'checked' : ''}> Тема Online Test Pad</label>` : ''}
        <label class="check"><input type="checkbox" name="deferred" ${existing?.deferred ? 'checked' : ''}> Показывать ошибки только в конце</label>
        ${practiceControl(test)}
        ${wordLink(test)}
      </div>
      <div class="form-actions">
        <button class="btn" type="button" onclick="this.closest('dialog').close()">Назад</button>
        <button class="btn primary" type="submit">${existing ? 'Начать заново' : 'Начать'}</button>
      </div>
    </form>`;
  setupDialog.showModal();
}
setupDialog.addEventListener('close', () => {
  if (setupDialog.open) return;
  $('.test-tile[aria-expanded="true"]')?.setAttribute('aria-expanded', 'false');
  if (view === 'library') clearTestLink();
});
function submitSetup(event) {
  event.preventDefault();
  const test = findTest(event.currentTarget.dataset.test);
  if (!test) return;
  if (device.runs[test.id] && !confirm('Заменить незавершённую попытку новой?')) return;
  const form = new FormData(event.currentTarget);
  if (form.has('size')) settings.size = form.get('size');
  settings.shuffleQuestions = form.has('shuffleQuestions');
  settings.shuffleAnswers = form.has('shuffleAnswers');
  const matching = test.questions.filter(question => question.type === 'match');
  let regular = test.questions.filter(question => question.type !== 'match');
  if (settings.shuffleQuestions) regular = shuffle(regular);
  if (settings.size === 'short') regular = regular.slice(0, Math.max(0, shortLimit(test) - matching.length));
  let questions = [...regular, ...matching];
  if (settings.size === 'short') questions = questions.slice(0, shortLimit(test));
  if (settings.shuffleAnswers) questions = shuffledOptions(questions);
  if (test.id === 'probability') device.examTheme = form.has('exam');
  startSession(test, questions);
}

function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function correct(question, selected) {
  if (question.type === 'match') return question.pairs.every((pair, row) => selected[row] === pair.answer);
  return !!selected.length && question.opts.every((option, i) => !!option.ok === selected.includes(i));
}
function questionPoints(question, selected) {
  if (question.type === 'match') {
    return question.pairs.filter((pair, row) => selected[row] === pair.answer).length / question.pairs.length;
  }
  const rightTotal = question.opts.filter(option => option.ok).length;
  const wrongTotal = question.opts.length - rightTotal;
  const right = question.opts.filter((option, index) => option.ok && selected.includes(index)).length;
  const wrong = question.opts.filter((option, index) => !option.ok && selected.includes(index)).length;
  const points = right / rightTotal - (wrongTotal ? wrong / wrongTotal : 0);
  return question.type === 'multi' ? Math.max(0, points) : points;
}
function earnedPoints() {
  const { test, review, qs, ans, res } = session;
  return Math.max(0, qs.reduce((sum, question, index) => {
    if (!answered(index)) return sum;
    if (test.id === 'photoshop-defense' && !review && ans[index]?.length) {
      return sum + questionPoints(question, ans[index]);
    }
    return sum + Number(res[index] === true);
  }, 0));
}
function startSession(test, questions, review = false) {
  const deferred = setupDialog.open ? setupDialog.querySelector('[name=deferred]').checked : false;
  session = { test, review, deferred, exam: !review && test.id === 'probability' && device.examTheme, qs: questions, i: 0, ans: {}, res: {}, el: 0, started: Date.now() };
  saveRun();
  go('quiz');
}
const elapsed = () => session.el + Math.max(0, Math.round((Date.now() - session.started) / 1000));
function saveRun() {
  const { test, qs, i, ans, res, review } = session;
  practiceFor(test);
  const runs = review ? device.practiceRuns : device.runs;
  runs[test.id] = { qs, i, ans, res, review, deferred: session.deferred, exam: session.exam, el: elapsed(), d: Date.now() };
  save();
}
function updateSavedPhotoshopAnswers(run, test) {
  if (test.id !== 'photoshop-defense') return false;
  const updatedPrompts = new Set([
    'Что такое ретуширование графических изображений?',
    'Что происходит при использовании инструмента Ластик на слой Фон?',
    'Какие устройства используются для введения информации в компьютер?',
    'С какими форматами файлов работает программа Adobe Photoshop?'
  ]);
  let updated = false;
  for (const [index, previous] of run.qs.entries()) {
    if (!updatedPrompts.has(previous.q)) continue;
    const current = test.questions.find(question => question.q === previous.q);
    if (!current?.opts) continue;
    const opts = previous.opts.map(option => current.opts.find(next => next.t === option.t)).filter(Boolean);
    if (opts.length !== current.opts.length) continue;
    if (opts.length === previous.opts.length && opts.every((option, i) => option.ok === previous.opts[i].ok)) continue;

    run.qs[index] = { ...current, opts };
    updated = true;
    const answer = run.ans[index];
    if (!answer?.length) continue;
    const selected = answer.map(i => opts.findIndex(option => option.t === previous.opts[i]?.t));
    if (selected.includes(-1)) {
      delete run.ans[index];
      delete run.res?.[index];
    } else {
      run.ans[index] = selected;
      if (run.res && Object.hasOwn(run.res, index)) run.res[index] = correct(run.qs[index], selected);
    }
  }
  return updated;
}
function resumeRun(id, review = false) {
  const test = findTest(id), run = (review ? device.practiceRuns : device.runs)[id];
  if (test && review && !practiceFor(test).publishedAt) return;
  if (!test || !run?.qs?.length) return toast('Попытка недоступна.');
  session = { ...run, test, i: Math.min(Math.max(0, run.i), run.qs.length - 1), started: Date.now() };
  if (setupDialog.open) session.deferred = setupDialog.querySelector('[name=deferred]').checked;
  if (!review && id === 'probability') {
    session.exam = device.examTheme = setupDialog.querySelector('[name=exam]')?.checked ?? run.exam;
  }
  const updated = updateSavedPhotoshopAnswers(session, test);
  if (!session.res) {
    session.res = {};
    for (const [index, question] of session.qs.entries()) {
      const selected = session.ans[index];
      if (selectionComplete(question, selected)) session.res[index] = correct(question, selected);
    }
  }
  const savedResults = session.res;
  session.res = Object.fromEntries(session.qs.flatMap((_, index) => {
    const result = savedResults[index];
    return typeof result === 'boolean' ? [[index, result]] : [];
  }));
  if (updated || setupDialog.open || id === 'probability') saveRun();
  go('quiz');
}
addEventListener('pagehide', () => { if (view === 'quiz') saveRun(); });

function optionBody(option, index, state = '') {
  return `<span class="option-num" aria-hidden="true">${state === 'correct' ? '✓' : state === 'wrong' ? '×' : index + 1}</span>
    <span class="option-text">${option.t ? `<span class="option-label">${inline(option.t)}</span>` : ''}${option.code?.trim() ? `<code class="code">${highlight(option.code.trimEnd())}</code>` : ''}
      ${state ? `<span class="answer-state">${state === 'correct' ? 'Верный вариант' : 'Твой ответ'}</span>` : ''}
    </span>`;
}
function optionMarkup(question, selected, reveal, index) {
  return question.opts.map((option, key) => {
    const chosen = selected.includes(key);
    const state = option.ok ? 'correct' : chosen ? 'wrong' : '';
    if (reveal) return `<div class="option ${state}">${optionBody(option, key, state)}</div>`;
    return `<label class="option ${chosen ? 'selected' : ''}">
      <input type="${question.type === 'multi' ? 'checkbox' : 'radio'}" name="q-${index}" value="${key}" ${chosen ? 'checked' : ''} onchange="selectAnswer(${key}, this.checked)">
      ${optionBody(option, key)}
    </label>`;
  }).join('');
}
function matchMarkup(question, selected, reveal) {
  return `<div class="matching">${question.pairs.map((pair, row) => {
    const answer = selected[row] || '';
    if (reveal) {
      const state = answer === pair.answer ? 'correct' : answer ? 'wrong' : '';
      return `<div class="match-row ${state}">
        <strong>${inline(pair.t)}</strong>
        <div>${state !== 'correct' ? `<p class="match-attempt">${answer ? 'Твой ответ: ' + esc(answer) : 'Пара пропущена'}</p>` : ''}
          <p class="positive">Верная пара: ${esc(pair.answer)}</p></div>
      </div>`;
    }
    return `<label class="match-row">
      <strong>${inline(pair.t)}</strong>
      <select required onchange="selectMatch(${row}, this.value)">
        <option value="">Выбрать пару</option>
        ${question.choices.map(choice => `<option value="${esc(choice)}" ${choice === answer ? 'selected' : ''}>${esc(choice)}</option>`).join('')}
      </select>
    </label>`;
  }).join('')}</div>`;
}
function selectionComplete(question, selected) {
  return question.type === 'match' ? question.pairs.every((_, row) => !!selected?.[row]) : !!selected?.length;
}
function answered(index) {
  return Object.hasOwn(session.res, index);
}
function canCheck() {
  const { i, qs, ans } = session;
  return !answered(i) && selectionComplete(qs[i], ans[i]);
}
function questionNavigation() {
  const { i, qs } = session;
  let firstOther, previous, next;
  let remaining = 0;
  for (let index = 0; index < qs.length; index++) {
    if (answered(index)) continue;
    remaining++;
    if (index === i) continue;
    firstOther ??= index;
    if (index < i) previous = index;
    else next ??= index;
  }
  return { previous, next: next ?? firstOther, remaining };
}
function gradeScale() {
  const { qs, res } = session;
  const checked = Object.values(res);
  const correctCount = checked.filter(result => result === true).length;
  const wrongCount = checked.filter(result => result === false).length;
  const pending = qs.length - correctCount - wrongCount;
  const percent = earnedPoints() / qs.length * 100;
  const label = `Шкала оценки. Верно ${correctCount} из ${qs.length}. Ошибок ${wrongCount}. Набрано ${fmtScore(percent)}. Оценка ${gradeOf(percent, session.test)}.`;
  return `<div class="grade-scale" role="img" aria-label="${label}">
    <div class="grade-cells" aria-hidden="true" style="--cells:${qs.length}">
      ${'<span class="grade-cell correct"></span>'.repeat(correctCount)}
      ${'<span class="grade-cell wrong"></span>'.repeat(wrongCount)}
      ${'<span class="grade-cell"></span>'.repeat(pending)}
    </div>
    <div class="grade-ticks" aria-hidden="true">
      ${stepsFor(session.test).map(([minimum, grade]) => {
        // A rounded score reaches each threshold half a percentage point earlier.
        const position = Math.max(1, minimum - .5);
        return `<span class="grade-tick" style="--position:${position}%">${grade}</span>`;
      }).join('')}
    </div>
  </div>`;
}
function finishExam() {
  if (!examActive() || view !== 'quiz') return;
  const { qs, ans } = session;
  const skipped = qs.filter((q, i) => !answered(i) && !selectionComplete(q, ans[i])).length;
  if (skipped && !confirm(`Осталось без ответа: ${skipped}. Они будут засчитаны как ошибки. Завершить тест?`)) return;
  qs.forEach((_, i) => recordAnswer(i));
  finish();
}

function renderQuestion() {
  const { test, qs, i, ans, res } = session;
  const question = qs[i];
  const revealed = answered(i);
  const item = session.review && practiceFor(test).items[promptKey(question)];
  const partial = revealed && !res[i] && test.id === 'photoshop-defense' && !session.review &&
    questionPoints(question, ans[i] || []) > 0;
  $('#view').innerHTML = `<div class="quiz">
    ${examActive() ? `<div class="exam-progress">
      <strong>${i + 1}</strong><progress max="${qs.length}"></progress><span>${i + 1} из ${qs.length}</span>
    </div>` : `<div class="quiz-heading">
      <div>${session.review ? '<p class="meta">Работа над ошибками</p>' : ''}<p class="quiz-title">${esc(test.title)}</p></div>
      <span class="quiz-count"><strong>${i + 1}</strong> / ${qs.length}</span>
      <progress max="${qs.length}"></progress>
      ${session.review || session.deferred ? '' : gradeScale()}
    </div>`}
    <section class="question panel" aria-labelledby="question-title">
      <p class="meta">Вопрос ${i + 1} <span>·</span> ${question.type === 'match' ? 'Соответствие' : question.type === 'multi' ? (test.id === 'networks' ? '<span id="selection-count" aria-live="polite"></span>' : 'Несколько ответов') : 'Один ответ'}</p>
      ${item ? `<p class="miss-count">Ошибок — ${item.misses} · Всего ответов — ${item.attempts}</p>` : ''}
      <h1 id="question-title" tabindex="-1">${question.q ? inline(question.q) : 'Что делает этот код?'}</h1>
      ${codeBlock(question.code)}
      ${revealed ? `<p class="feedback ${res[i] ? 'positive' : 'negative'}" id="answer-feedback" tabindex="-1">
        ${res[i] ? 'Верно!' : partial ? 'Частично верно. Правильный ответ отмечен ниже.' : 'Неверно. Правильный ответ отмечен ниже.'}
      </p>` : ''}
      ${question.type === 'match'
        ? matchMarkup(question, ans[i] || [], revealed)
        : `<div class="options" role="group" aria-labelledby="question-title">${optionMarkup(question, ans[i] || [], revealed, i)}</div>`}
      ${revealed && !res[i] && question.explanation ? `<p class="review-explanation">${inline(question.explanation)}</p>` : ''}
      <div class="question-actions">
        <button class="btn" id="question-back" type="button" onclick="previousQuestion()">← Назад</button>
        <button class="btn primary" id="question-next" type="button" onclick="nextQuestion()">Далее →</button>
        ${examActive() ? '<button class="btn" id="exam-end" type="button" onclick="finishExam()">Завершить</button>' : ''}
      </div>
    </section>
  </div>`;
  updateQuestionProgress();
}
const selectionLimit = question => session.test.id === 'networks'
  ? question.opts.filter(option => option.ok).length : Infinity;
function syncChoices() {
  const { i, qs, ans } = session;
  const selected = ans[i] || [];
  const counter = $('#selection-count');
  const limit = counter ? selectionLimit(qs[i]) : 1;
  if (counter) counter.textContent = `Выбрано ${selected.length} из ${limit}`;
  $$('.option input', $('#view')).forEach(input => {
    input.checked = selected.includes(Number(input.value));
    input.disabled = !!counter && !input.checked && selected.length >= limit;
    input.closest('.option').classList.toggle('selected', input.checked);
  });
}
function selectAnswer(index, checked) {
  const { i, qs, ans } = session;
  if (answered(i)) return;
  const current = ans[i] || [];
  if (qs[i].type === 'multi' && checked && (current.includes(index) || current.length >= selectionLimit(qs[i]))) {
    syncChoices();
    return;
  }
  const updated = qs[i].type === 'multi'
    ? checked ? [...current, index] : current.filter(value => value !== index)
    : [index];
  if (updated.length) ans[i] = updated;
  else delete ans[i];
  updateQuestionProgress();
  saveRun();
}
function selectMatch(row, value) {
  const { i, ans } = session;
  if (answered(i)) return;
  const selected = ans[i] || [];
  selected[row] = value;
  if (selected.some(Boolean)) ans[i] = selected;
  else delete ans[i];
  updateQuestionProgress();
  saveRun();
}
function updateQuestionProgress() {
  syncChoices();
  const { previous, next, remaining } = questionNavigation();
  const readyToCheck = canCheck();
  const total = session.qs.length;
  const count = total - remaining;
  const progress = $('progress');
  progress.value = count;
  progress.setAttribute('aria-label', `Ответы ${count} из ${total}`);
  $('#question-back').disabled = previous === undefined || answered(session.i);
  const forward = $('#question-next');
  forward.disabled = !readyToCheck && remaining > 0 && next === undefined;
  if (examActive()) {
    progress.value = session.i + 1;
    progress.setAttribute('aria-label', 'Вопрос ' + progress.value + ' из ' + total);
    $('#question-back').hidden = $('#question-back').disabled;
    $('#question-back').textContent = 'Назад';
    forward.textContent = 'Далее';
    forward.hidden = !remaining;
    return;
  }
  forward.textContent = remaining ? 'Далее →' : 'Завершить тест';
}
function jump(index) {
  const direction = index < session.i ? -1 : 1;
  session.i = index;
  saveRun();
  renderQuestion();
  $('.question').style.setProperty('--slide', direction * 10 + 'px');
  window.scrollTo(0, 0);
  $('#question-title').focus({ preventScroll: true });
}
function previousQuestion() {
  if (answered(session.i)) return;
  const { previous } = questionNavigation();
  if (previous !== undefined) jump(previous);
}
function nextQuestion() {
  const checking = canCheck();
  if (checking) {
    const { i, res } = session;
    recordAnswer(i);
    if (!res[i] && !session.deferred) {
      saveRun();
      renderQuestion();
      $$('.grade-cell.wrong').at(-1)?.classList.add('earned');
      $('#answer-feedback').focus();
      return;
    }
  }
  const { next, remaining } = questionNavigation();
  if (remaining === 0) return finish();
  if (next === undefined) return;
  const returned = next < session.i;
  jump(next);
  if (checking) $$('.grade-cell.correct').at(-1)?.classList.add('earned');
  if (returned) toast('Возвращаемся к пропущенным вопросам');
}
addEventListener('keydown', event => {
  if (view !== 'quiz' || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  if (event.target.closest?.('select')) return;
  const interactive = event.target.closest?.('input, button, summary, pre, a');
  if (/^[1-9]$/.test(event.key) && !event.target.closest?.('pre')) {
    const option = $$('.option input')[Number(event.key) - 1];
    if (option) { event.preventDefault(); option.focus(); option.click(); }
  } else if ((!interactive || interactive.matches('input')) && event.key === 'Enter') {
    event.preventDefault();
    nextQuestion();
  } else if (!interactive && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault();
    if (event.key === 'ArrowRight') nextQuestion();
    else previousQuestion();
  }
});

function finish() {
  const { qs, test, review, res } = session;
  const ok = qs.filter((_, index) => res[index] === true).length;
  const points = earnedPoints();
  const now = Date.now(), p = points / qs.length * 100;
  session.result = { d: now, p, points, ok, n: qs.length, secs: elapsed() };
  if (!review) {
    collectAttempt(test, qs, session.ans, res);
    const previous = device.stats[test.id] || { best: 0, runs: 0, hist: [] };
    device.stats[test.id] = {
      best: Math.max(previous.best, p), runs: previous.runs + 1, last: now, title: test.title,
      hist: [session.result, ...(previous.hist || [])].slice(0, 30)
    };
  }
  delete (review ? device.practiceRuns : device.runs)[test.id];
  save();
  go('results');
}
function reviewQuestions(onlyErrors) {
  const { qs, ans, res } = session;
  return qs.map((question, index) => {
    if (onlyErrors && res[index] === true) return '';
    const status = res[index] ? 'Верно' : 'Ошибка';
    return `<details class="review">
      <summary><span class="review-num">${index + 1}</span>
        <span class="review-title">${inline(question.q || 'Вопрос с кодом')}</span>
        <span class="review-status ${res[index] ? 'positive' : 'negative'}">${status}</span>
      </summary>
      <div class="review-body">${codeBlock(question.code)}
        ${question.type === 'match'
          ? matchMarkup(question, ans[index] || [], true)
          : `<div class="options">${optionMarkup(question, ans[index] || [], true, index)}</div>`}
        ${question.explanation ? `<p class="review-explanation">${inline(question.explanation)}</p>` : ''}</div>
    </details>`;
  }).join('');
}
// Closing a review keeps its native open state until the content has folded up.
document.addEventListener('click', event => {
  const summary = event.target.closest('.review > summary');
  if (!summary || motionPreference.matches) return;
  event.preventDefault();
  const review = summary.parentElement;
  if (review.fold) {
    review.fold.reverse();
    return;
  }
  const opening = !review.open;
  review.open = true;
  const collapsed = summary.offsetHeight + 2;
  const expanded = review.offsetHeight;
  const fold = review.animate([{ height: collapsed + 'px' }, { height: expanded + 'px' }],
    { duration: 210, easing: 'ease-in-out', direction: opening ? 'normal' : 'reverse' });
  review.fold = fold;
  fold.onfinish = () => {
    review.open = opening === (fold.playbackRate > 0);
    delete review.fold;
  };
});

document.addEventListener('change', event => {
  if (motionPreference.matches) return;
  if (event.target.matches('.choice input, .check input')) {
    event.target.animate([{ transform: 'scale(.75)' }, { transform: 'scale(1.28)' },
      { transform: 'scale(1)' }], 230);
  }
  if (event.target.matches('.match-row select')) {
    event.target.closest('.match-row').animate([
      { boxShadow: 'inset 4px 0 var(--accent)' }, { boxShadow: 'inset 0 0 transparent' }
    ], 460);
  }
});

function filterReview(onlyErrors) {
  const list = $('#review-list');
  list.innerHTML = reviewQuestions(onlyErrors);
  if (!motionPreference.matches) list.animate([
    { opacity: .3, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }
  ], { duration: 200, easing: 'ease-out' });
  $$('.review-filter').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.errors === String(onlyErrors))));
}
function renderResults() {
  const { test, review, result } = session;
  const { p, points, ok, n, secs } = result;
  const grade = gradeOf(p, test);
  const wrongCount = n - ok;
  $('#view').innerHTML = `<div class="page">
    <button class="back" onclick="go('library')">← К тестам</button>
    <header class="page-head"><h1>${review ? 'Результат повтора' : 'Результат'}</h1>
      <p>${esc(test.title)}</p></header>
    ${examActive() ? `<section class="exam-result" aria-label="Итог попытки">
      <h2>Результат</h2>
      <div class="gauge ${band(p)}" style="--score:${p * 1.8}deg"><strong>${fmtScore(p)}</strong></div>
      <p>Ваша оценка <strong class="${band(p)}">${grade}</strong></p>
      <table><thead><tr><th>Показатель</th><th>Значение</th></tr></thead>
        <tbody><tr><td>Количество баллов (правильных ответов)</td><td>${ok}</td></tr>
        <tr><td>Максимальное количество баллов</td><td>${n}</td></tr>
        <tr><td>Процент</td><td>${fmtScore(p)}</td></tr>
        <tr><td>Ошибки</td><td>${wrongCount}</td></tr></tbody></table>
      <button class="btn" onclick="openTestSetup(${arg(test.id)})">Новая попытка</button>
    </section>` : `<section class="panel result-summary" aria-label="Итог попытки">
      ${review ? '' : `<div class="result-grade ${band(p)}" role="img" aria-label="Оценка ${grade}">${grade}</div>`}
      <dl class="result-stats"><div><dt>${review ? 'Верно за подход' : 'Верно'}</dt><dd>${ok} из ${n}</dd></div>
        <div><dt>${review ? 'Ошибок за подход' : 'Ошибки'}</dt><dd>${wrongCount}</dd></div>
        ${review ? '' : `<div><dt>Баллы</dt><dd>${fmtNumber(points)} из ${n}</dd></div>
          <div><dt>Процент</dt><dd>${fmtScore(p)}</dd></div>`}
        <div><dt>Время</dt><dd>${fmtTime(secs)}</dd></div></dl>
      <div class="actions">
        <button class="btn primary" onclick="openTestSetup(${arg(test.id)})">Новая попытка</button>
      </div>
    </section>`}
    ${practiceControl(test)}
    <section class="review-section">
      <div class="section-head"><h2>Разбор ответов</h2>
        ${wrongCount && ok ? `<div class="review-filters">
          <button class="btn small review-filter" aria-pressed="true" data-errors="true" onclick="filterReview(true)">Ошибки</button>
          <button class="btn small review-filter" aria-pressed="false" data-errors="false" onclick="filterReview(false)">Все</button>
        </div>` : ''}
      </div>
      <div id="review-list">${reviewQuestions(!!wrongCount)}</div>
    </section>
  </div>`;
}
function historyResult(attempt) {
  let { ok, n } = attempt;
  if (!Number.isSafeInteger(ok) || !Number.isSafeInteger(n) || ok < 0 || n < 1) return null;
  // Recover swapped counts only when their ratio matches the saved percentage.
  if (ok > n && Math.round(n / ok * 100) === Math.round(Math.abs(attempt.p))) [ok, n] = [n, ok];
  const points = Number.isFinite(attempt.points) && attempt.points >= 0 && attempt.points <= n ? attempt.points : ok;
  return ok <= n ? { ok, n, p: points / n * 100 } : null;
}
function renderHistory() {
  const rows = Object.entries(device.stats).flatMap(([id, stat]) =>
    (stat.hist || []).map(attempt => ({
      d: attempt.d, result: historyResult(attempt), title: findTest(id)?.title || stat.title || id
    }))
  ).sort((a, b) => b.d - a.d);
  $('#view').innerHTML = `<div class="page history">
    <header class="page-head"><h1>История</h1><p>Попытки, сохранённые в этом браузере.</p></header>
    ${rows.length ? `<div class="test-list history-list">${rows.map(({ title, d, result }) => `
      <article class="history-row">
        <div><h2>${esc(title)}</h2><p>${fmtDate(d)}</p></div>
        <div class="history-score">${result
          ? `<strong class="${band(result.p)}">${fmtScore(result.p)}</strong><span>${result.ok} из ${result.n}</span>`
          : '<span>Нет результата</span>'}</div>
      </article>`).join('')}</div>`
      : `<div class="panel history-empty"><h2>Здесь появятся результаты</h2>
        <p>Заверши тест, чтобы увидеть результат в истории.</p>
        <button class="btn primary" onclick="go('library')">К тестам</button></div>`}
  </div>`;
}

function setupGarland() {
  const garland = $('.garland');
  const shapes = ['star', 'bauble', 'spark', 'icicle'];
  const colors = ['#ffcc55', '#ff7465', '#71e2b4', '#91ceff', '#ffadc9', '#fff1aa'];
  const strands = [];
  const repairs = document.createElement('div');
  repairs.className = 'repairs';
  repairs.setAttribute('aria-hidden', 'true');
  garland.after(repairs);
  const reduced = motionPreference;
  const durability = () => 2 + Math.floor(Math.random() * 4);

  function lampPosition(lamp) {
    const rect = lamp.querySelector('.hit').getBoundingClientRect();
    const area = repairs.getBoundingClientRect();
    const x = rect.left + rect.width / 2 - area.left;
    const y = rect.top + rect.height / 2 - area.top;
    return { x, y, area };
  }

  // The spring adds rotation to the slow CSS sway without restarting it.
  const swinging = new Map();
  let lastFrame = 0;
  function tick(now) {
    const dt = Math.min(.032, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    for (const [node, state] of swinging) {
      state.speed -= (53 * state.angle + 6 * state.speed) * dt;
      state.angle += state.speed * dt;
      if (reduced.matches || (Math.abs(state.angle) < .05 && Math.abs(state.speed) < .3)) {
        node.style.removeProperty('rotate');
        swinging.delete(node);
      } else {
        node.style.rotate = state.angle + 'deg';
      }
    }
    if (swinging.size) requestAnimationFrame(tick);
  }
  function nudge(node, impulse) {
    if (reduced.matches) return;
    if (!swinging.size) {
      lastFrame = performance.now();
      requestAnimationFrame(tick);
    }
    const state = swinging.get(node) || { angle: 0, speed: 0 };
    state.speed = Math.max(-110, Math.min(110, state.speed + impulse));
    swinging.set(node, state);
  }
  function wave(lamp, radius, direction = 0) {
    if (reduced.matches) return;
    const lamps = $$('.lamp', garland);
    const origin = lamps.indexOf(lamp);
    lamps.forEach((neighbor, i) => {
      const distance = Math.abs(i - origin);
      if (distance > radius || neighbor.classList.contains('broken')) return;
      const swing = $('.swing', neighbor);
      if (direction) {
        nudge(swing, direction * (distance ? 12 : 65));
        return;
      }
      const delay = 65 * distance;
      setTimeout(() => nudge(swing, (i < origin ? 1 : -1) * 100 / (1 + distance * .35)), delay);
      $('.bulb > circle', neighbor).animate(
        [{ opacity: .38 }, { opacity: .82 }, { opacity: .38 }], { duration: 600, delay, easing: 'ease-in-out' });
    });
  }
  let lastPointerX;
  garland.addEventListener('pointermove', event => { lastPointerX = event.clientX; });
  garland.addEventListener('pointerleave', () => { lastPointerX = undefined; });
  garland.addEventListener('pointerover', event => {
    const lamp = event.target.closest('.lamp:not(.broken)');
    if (lamp && event.pointerType === 'mouse' && !lamp.contains(event.relatedTarget)) {
      wave(lamp, 1, event.clientX < lastPointerX ? 1 : -1);
    }
  });

  function shatter(lamp) {
    if (reduced.matches) return;
    const { x, y } = lampPosition(lamp);
    const color = lamp.getAttribute('color');
    for (let i = 0; i < 10; i++) {
      const shard = document.createElement('span');
      shard.className = 'shard';
      shard.style.left = x + 'px';
      shard.style.top = y + 'px';
      shard.style.color = color;
      shard.style.width = 3 + Math.random() * 5 + 'px';
      shard.style.height = 5 + Math.random() * 7 + 'px';
      repairs.append(shard);
      const vx = (i % 2 ? 1 : -1) * (28 + Math.random() * 110);
      const vy = Math.random() * 235 - 135;
      const spin = (Math.random() - .5) * 1440;
      const duration = 640 + Math.random() * 280;
      const frames = Array.from({ length: 17 }, (_, step) => {
        const progress = step / 16;
        const t = duration * progress / 1000;
        const dy = vy * t + 430 * t * t;
        return {
          transform: `translate(${vx * t}px, ${dy}px) rotate(${i * 43 + spin * t}deg) rotateY(${550 * t}deg)`,
          opacity: Math.min(1, (1 - progress) * 3)
        };
      });
      const flight = shard.animate(frames, duration);
      flight.onfinish = flight.oncancel = () => shard.remove();
    }
  }

  function repair(lamp) {
    const { x, y, area } = lampPosition(lamp);
    const duration = 1400;
    if (!reduced.matches && area.width) {
      // Each broken light attracts its own small trail of snow.
      for (let i = 0; i < 4; i++) {
        const crystal = document.createElement('i');
        const spread = (Math.random() - .5) * 190;
        const height = area.height * (.55 + Math.random() * .35);
        crystal.style.left = x + 'px';
        crystal.style.top = y + 'px';
        repairs.append(crystal);
        const flight = crystal.animate([
          { transform: `translate(${spread}px, ${height}px) rotate(0deg)`, opacity: 0 },
          { opacity: 1, offset: .24 },
          { transform: `translate(${-spread * .35}px, ${height * .4}px) rotate(140deg)`, opacity: 1, offset: .6 },
          { transform: 'translate(0,0) rotate(270deg) scale(.5)', opacity: .9 }
        ], { duration: duration - 300, delay: i * 100, easing: 'ease-in-out', fill: 'backwards' });
        flight.onfinish = () => crystal.remove();
      }
    }
    setTimeout(() => {
      lamp.classList.remove('broken');
      lamp.hitsLeft = durability();
      wave(lamp, 6);
      if (!reduced.matches) lamp.animate([{ filter: 'brightness(2.4)' }, { filter: 'brightness(1)' }], 520);
    }, duration);
  }

  garland.addEventListener('click', event => {
    const lamp = event.target.closest('.lamp');
    if (!lamp || lamp.classList.contains('broken')) return;
    wave(lamp, 4);
    if (--lamp.hitsLeft > 0) {
      if (!reduced.matches) lamp.animate([{ opacity: .18 }, { opacity: 1 }], 200);
      return;
    }
    shatter(lamp);
    lamp.classList.add('broken');
    setTimeout(() => repair(lamp), 1100);
  });

  // Keep the same bulbs when changing views, rotating or resizing the screen.
  function addStrand() {
    const strand = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    strand.setAttribute('viewBox', '0 0 312 45');
    const order = shuffle([...shapes, ...shuffle(shapes).slice(0, 2)]);
    const palette = shuffle(colors);
    strand.innerHTML = `<use href="#wire" stroke="#17231c" stroke-width="2.5"/>
      <use href="#wire" stroke="#998558" stroke-width=".9"/>` +
      order.map((shape, i) => {
        const x = 26 + 52 * i;
        const y = 56 * (x / 312) * (1 - x / 312);
        const angle = Math.random() * 24 - 12;
        const length = shape === 'icicle' ? .7 + Math.random() * .55 : 1;
        return `<g class="lamp" transform="translate(${x} ${y}) rotate(${angle})" color="${palette[i]}" fill="currentColor">
          <g class="swing" style="animation-delay:-${Math.random() * 8}s">
          <path d="M0 0V13" stroke="#b89961" stroke-width="1.2"/>
          <g class="bulb" style="animation-delay:-${Math.random() * 7}s">
            <circle cy="13" r="14" opacity=".38" filter="url(#glow)"/>
            <use href="#${shape}" transform="translate(0 13) scale(1 ${length})"/>
          </g>
          <path class="crack" d="M-1 7 1 11 -2 14 1 18" fill="none" stroke="#101822" stroke-width="1.5"/>
          </g>
          <circle class="hit" cy="13" r="20" fill="transparent"/>
        </g>`;
      }).join('');
    $$('.lamp', strand).forEach(lamp => { lamp.hitsLeft = durability(); });
    strands.push(strand);
    garland.append(strand);
  }
  new ResizeObserver(() => {
    const width = garland.clientHeight * 312 / 45;
    if (!width) return;
    while (strands.length < Math.ceil(garland.clientWidth / width) + 1) addStrand();
  }).observe(garland);
}
setupGarland();

function setupSnow() {
  const layer = $('#snowfall');
  const button = $('#snow-button');
  const motion = motionPreference;
  let preference = null;
  try { preference = localStorage.getItem('quizhub.snow'); } catch {}
  // Stagger depth layers so phones can use fewer flakes with the same mix.
  const flakes = document.createDocumentFragment();
  for (let i = 0; i < 80; i++) {
    const flake = document.createElement('i');
    const depth = i % 4;
    const crystal = i % 9 === 0;
    const duration = 22 - depth * 4 + Math.random() * 6;
    const drift = (Math.random() - .35) * 125;
    flake.className = crystal ? 'flake crystal' : 'flake';
    flake.style.left = ((i % 10 + Math.random()) * 10) + '%';
    flake.style.setProperty('--size', (crystal ? 10 + Math.random() * 8 : 1 + depth + Math.random()) + 'px');
    flake.style.setProperty('--drift', drift + 'px');
    flake.style.setProperty('--turn', (i % 2 ? 270 : -270) + 'deg');
    flake.style.opacity = .35 + Math.random() * .52;
    flake.style.animationDuration = duration + 's';
    // Spread each set of 40 across the viewport, including on mobile.
    const phase = ((i * 17) % 40 + Math.random()) / 40;
    flake.style.animationDelay = -(phase * duration) + 's';
    flakes.append(flake);
  }
  layer.append(flakes);
  // A tap on the open landscape sends a small flurry out from that point.
  document.addEventListener('click', event => {
    if (layer.hidden || motion.matches || view !== 'library' || setupDialog.open ||
        !event.target.matches('#view, .test-library, .test-tiles, body') ||
        layer.querySelector('.flurry')) return;
    const count = event.pointerType === 'touch' || innerWidth <= 650 ? 4 : 6;
    for (let i = 0; i < count; i++) {
      const flake = document.createElement('span');
      flake.className = 'flurry';
      flake.style.left = event.clientX + 'px';
      flake.style.top = event.clientY + 'px';
      layer.append(flake);
      const drift = (i / (count - 1) - .5) * 112;
      const lift = 22 + Math.random() * 22;
      const frames = Array.from({ length: 25 }, (_, step) => {
        const t = step / 24;
        const x = drift * t;
        const y = 52 * t * t - 4 * lift * t * (1 - t);
        return {
          transform: `translate3d(${x}px, ${y}px, 0) rotate(${90 * t}deg)`,
          opacity: .58 * Math.sin(Math.PI * t)
        };
      });
      const flight = flake.animate(frames, {
        duration: 1700 + Math.random() * 350, delay: i * 55, fill: 'both'
      });
      flight.onfinish = flight.oncancel = () => flake.remove();
    }
  });
  function apply() {
    const enabled = preference === null ? !motion.matches : preference === 'on';
    layer.hidden = !enabled || document.hidden;
    $('.garland').hidden = !enabled;
    button.setAttribute('aria-pressed', String(enabled));
    button.title = enabled ? 'Выключить снег и гирлянду' : 'Включить снег и гирлянду';
  }
  button.addEventListener('click', () => {
    preference = button.getAttribute('aria-pressed') === 'true' ? 'off' : 'on';
    try { localStorage.setItem('quizhub.snow', preference); } catch {}
    apply();
  });
  document.addEventListener('visibilitychange', apply);
  motion.addEventListener('change', apply);
  apply();
}

setupSnow();

render();
loadCatalog();
