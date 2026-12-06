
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
const fmtScore = number => Math.round(number) + '%';
const gradeOf = percent => percent >= 90 ? 5 : percent >= 80 ? 4 : percent >= 50 ? 3 : 2;
const band = percent => percent >= 80 ? 'positive' : percent >= 50 ? 'caution' : 'negative';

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
    desc: String(raw.desc || ''),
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
  if (view === 'library') render();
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
    if (id && findTest(id)) go('setup', id);
    else render();
  } else if (view === 'history') render();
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
const inline = text => esc(text).replace(/`([^`]+)`|\*\*([^*]+)\*\*/g,
  (_, code, bold) => code ? `<code class="inline">${code}</code>` : `<strong>${bold}</strong>`);
const codeBlock = source => source?.trim() ? `<pre class="code" tabindex="0" aria-label="Блок кода"><code>${highlight(source.trimEnd())}</code></pre>` : '';

let view = 'library', testId = null, selectedId = null, session = null;
const settings = { size: 'all', shuffleQuestions: true, shuffleAnswers: true };
const themeLabels = { auto: 'Системная', dark: 'Тёмная', light: 'Светлая' };
function go(next, id = null) {
  view = next;
  testId = id;
  if (id) selectedId = id;
  if (next === 'library' && new URLSearchParams(location.search).has('t')) {
    const url = new URL(location.href);
    url.searchParams.delete('t');
    history.replaceState(null, '', url);
  }
  render();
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
  $('#theme-button').setAttribute('aria-label', 'Тема — ' + themeLabels[mode].toLowerCase());
  $('#theme-button').title = 'Тема — ' + themeLabels[mode].toLowerCase();
  toast('Тема — ' + themeLabels[mode].toLowerCase());
}
function render() {
  const onTest = ['library', 'setup', 'results'].includes(view);
  $('#topact').innerHTML = view === 'quiz'
    ? '<button class="btn small" onclick="leaveForLibrary()">Сохранить и выйти</button>'
    : `<button class="tab" ${onTest ? 'aria-current="page"' : ''} onclick="go('library')">Тесты</button>
       <button class="tab" ${view === 'history' ? 'aria-current="page"' : ''} onclick="go('history')">История</button>
       <button class="theme-button" id="theme-button" title="Тема — ${themeLabels[themeMode()].toLowerCase()}"
         aria-label="Тема — ${themeLabels[themeMode()].toLowerCase()}" onclick="cycleTheme()"><span aria-hidden="true">◐</span><span class="theme-text">Тема</span></button>`;
  ({ library: renderLibrary, setup: renderSetup, quiz: renderQuestion, results: renderResults, history: renderHistory })[view]();
}

function testLink(test, selected) {
  const run = device.runs[test.id];
  const last = device.stats[test.id]?.hist?.[0];
  const status = run ? 'Вопрос ' + (run.i + 1) + ' из ' + run.qs.length
    : last ? 'Результат ' + fmtScore(last.p) : questionCount(test.questions.length);
  return `<button class="catalog-test" ${selected ? 'aria-current="true"' : ''} onclick="selectTest(${arg(test.id)})">
    <strong>${esc(test.title)}</strong><small>${status}</small>
  </button>`;
}
function selectTest(id) {
  if (selectedId !== id) {
    selectedId = id;
    renderLibrary();
  }
  $('#test-heading').focus();
}
function renderLibrary() {
  const tests = libraryTests();
  const test = findTest(selectedId) || tests.find(item => device.runs[item.id]) || tests[0];
  if (test) selectedId = test.id;
  const emptyText = catalogLoading ? 'Загрузка…' : catalogFailed ? 'Не удалось загрузить каталог.' : 'Пока нет опубликованных тестов.';
  $('#view').innerHTML = `<div class="workspace">
    <section class="test-detail" aria-labelledby="test-heading">
      ${test ? setupContent(test) : `<header class="test-heading"><h1 id="test-heading" tabindex="-1">Тесты группы</h1><p>${emptyText}</p></header>`}
      ${catalogFailed ? '<button class="btn small" onclick="loadCatalog()">Повторить загрузку</button>' : ''}
    </section>
    ${tests.length > 1 ? `<aside class="catalog" aria-label="Список тестов"><h2>Тесты группы</h2>
      ${tests.map(item => testLink(item, test.id === item.id)).join('')}</aside>` : ''}
  </div>`;
}

function renderSetup() {
  const test = findTest(testId);
  if (!test) return go('library');
  $('#view').innerHTML = `<div class="workspace">
    <section class="test-detail" aria-labelledby="test-heading">${setupContent(test)}</section>
    <div><button class="back" onclick="go('library')">← К тестам</button></div>
  </div>`;
}
function setupContent(test) {
  const short = Math.min(20, test.questions.length);
  const existing = device.runs[test.id];
  return `<header class="test-heading">
      <h1 id="test-heading" tabindex="-1">${esc(test.title)}</h1>
      ${test.desc ? `<p>${esc(test.desc)}</p>` : ''}
      <p class="test-count">${questionCount(test.questions.length)}</p>
    </header>
    ${existing ? `<div class="resume-banner"><div><strong>Незавершённый тест</strong><p>Вопрос ${existing.i + 1} из ${existing.qs.length}</p></div>
      <button class="btn primary" onclick="resumeRun(${arg(test.id)})">Продолжить →</button></div>` : ''}
    <form class="setup-form" data-test="${esc(test.id)}" onsubmit="submitSetup(event)">
      <div class="form-actions"><button class="btn ${existing ? '' : 'primary'}" type="submit">Начать ${existing ? 'новую попытку' : 'тест'} <span aria-hidden="true">→</span></button></div>
      <details class="settings"><summary>Параметры теста</summary>
      ${short < test.questions.length ? `<fieldset><legend>Объём</legend>
        <label class="choice compact"><input type="radio" name="size" value="short" ${settings.size === 'short' ? 'checked' : ''}>
          <span><strong>Короткий · ${questionCount(short)}</strong></span></label>
        <label class="choice compact"><input type="radio" name="size" value="all" ${settings.size === 'all' ? 'checked' : ''}>
          <span><strong>Полный · ${questionCount(test.questions.length)}</strong></span></label>
      </fieldset>` : ''}

        <label class="check"><input type="checkbox" name="shuffleQuestions" ${settings.shuffleQuestions ? 'checked' : ''}> Перемешать вопросы</label>
        <label class="check"><input type="checkbox" name="shuffleAnswers" ${settings.shuffleAnswers ? 'checked' : ''}> Перемешать варианты</label>
      </details>
    </form>`;
}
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
  if (settings.size === 'short') regular = regular.slice(0, Math.max(0, 20 - matching.length));
  let questions = [...regular, ...matching];
  if (settings.size === 'short') questions = questions.slice(0, 20);
  if (settings.shuffleAnswers) questions = questions.map(question => question.type === 'match'
    ? { ...question, choices: shuffle(question.choices) }
    : { ...question, opts: shuffle(question.opts) });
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
function startSession(test, questions, review = false) {
  session = { test, qs: questions, i: 0, ans: {}, res: {}, review, el: 0, started: Date.now() };
  saveRun();
  go('quiz', test.id);
}
const elapsed = () => session.el + Math.max(0, Math.round((Date.now() - session.started) / 1000));
function saveRun() {
  const { test, qs, i, ans, review } = session;
  device.runs[test.id] = { qs, i, ans, review, el: elapsed(), d: Date.now() };
  save();
}
function resumeRun(id) {
  const test = findTest(id), run = device.runs[id];
  if (!test || !run?.qs?.length) return toast('Попытка недоступна.');
  session = { ...run, test, i: Math.min(Math.max(0, run.i), run.qs.length - 1), started: Date.now() };
  session.res = {};
  go('quiz', id);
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
function answered(index) {
  const question = session.qs[index], selected = session.ans[index];
  return question.type === 'match' ? question.pairs.every((_, row) => !!selected?.[row]) : !!selected?.length;
}
function answerState(index) {
  if (answered(index)) return 'Есть ответ';
  return session.ans[index]?.some(Boolean) ? 'Ответ неполный' : 'Без ответа';
}
function renderQuestion() {
  const { test, qs, i, ans } = session;
  const question = qs[i];
  const count = qs.filter((_, index) => answered(index)).length;
  const final = i === qs.length - 1;
  $('#view').innerHTML = `<div class="quiz">
    <div class="quiz-heading">
      <div>${session.review ? '<p class="meta">Повтор ошибок</p>' : ''}<p class="quiz-title">${esc(test.title)}</p></div>
      <span class="quiz-count"><strong>${i + 1}</strong> / ${qs.length}</span>
      <progress value="${count}" max="${qs.length}" aria-label="Ответы ${count} из ${qs.length}"></progress>
    </div>
    <div class="quiz-layout">
      <section class="question panel" aria-labelledby="question-title">
        <p class="meta">Вопрос ${i + 1} <span>·</span> ${question.type === 'match' ? 'Соответствие' : question.type === 'multi' ? 'Несколько ответов' : 'Один ответ'}</p>
        <h1 id="question-title" tabindex="-1">${question.q ? inline(question.q) : 'Что делает этот код?'}</h1>
        ${codeBlock(question.code)}
        ${question.type === 'match'
          ? matchMarkup(question, ans[i] || [], false)
          : `<div class="options" role="group" aria-labelledby="question-title">${optionMarkup(question, ans[i] || [], false, i)}</div>`}
        <div class="question-actions">
          <button class="btn back-question" onclick="jump(${i - 1})" ${i === 0 ? 'disabled' : ''}>← Назад</button>
          ${final ? '<button class="btn primary" onclick="finish()">Завершить тест</button>'
            : `<button class="btn primary" onclick="jump(${i + 1})">Далее →</button>`}
        </div>
      </section>
      <aside class="question-map panel" aria-label="Навигация по вопросам">
        ${qs.length > 12 ? `<details ${matchMedia('(min-width: 860px)').matches ? 'open' : ''}><summary>Вопросы <span>${count} из ${qs.length}</span></summary>${renderMap()}</details>`
          : `<div class="map-title">Вопросы <span>${count} из ${qs.length}</span></div>${renderMap()}`}
        ${!final ? '<button class="btn map-finish" onclick="finish()">Завершить тест</button>' : ''}
      </aside>
    </div>
  </div>`;
}
function renderMap() {
  return `<div class="map-grid">${session.qs.map((_, index) => {
    const state = answerState(index);
    return `<button class="map-key ${answered(index) ? 'visited' : ''}"
      aria-label="Вопрос ${index + 1}, ${state.toLowerCase()}" ${index === session.i ? 'aria-current="step"' : ''}
      onclick="jump(${index})"><span>${index + 1}</span>${answered(index) ? `<span aria-hidden="true" class="map-symbol">✓</span>` : ''}</button>`;
  }).join('')}</div>`;
}
function selectAnswer(index, checked) {
  const { i, qs, ans } = session;
  const current = ans[i] || [];
  const updated = qs[i].type === 'multi'
    ? checked ? [...current, index] : current.filter(value => value !== index)
    : [index];
  if (updated.length) ans[i] = updated;
  else delete ans[i];
  $$('.option input', $('#view')).forEach(input => input.closest('.option').classList.toggle('selected', input.checked));
  updateMap(i);
  saveRun();
}
function selectMatch(row, value) {
  const { i, ans } = session;
  const selected = ans[i] || [];
  selected[row] = value;
  if (selected.some(Boolean)) ans[i] = selected;
  else delete ans[i];
  updateMap(i);
  saveRun();
}
function updateMap(index) {
  const count = session.qs.filter((_, key) => answered(key)).length;
  const progress = $('progress');
  progress.value = count;
  progress.setAttribute('aria-label', `Ответы ${count} из ${session.qs.length}`);
  $('.question-map summary span, .map-title span').textContent = count + ' из ' + session.qs.length;
  const button = $$('.map-key')[index];
  button.classList.toggle('visited', answered(index));
  button.setAttribute('aria-label', `Вопрос ${index + 1}, ${answerState(index).toLowerCase()}`);
  $('.map-symbol', button)?.remove();
  if (answered(index)) button.insertAdjacentHTML('beforeend', '<span aria-hidden="true" class="map-symbol">✓</span>');
}
function jump(index) {
  if (index < 0 || index >= session.qs.length) return;
  const mapOpen = $('.question-map details')?.open;
  session.i = index;
  saveRun();
  renderQuestion();
  const map = $('.question-map details');
  if (map && mapOpen !== undefined) map.open = mapOpen;
  window.scrollTo(0, 0);
  $('#question-title').focus({ preventScroll: true });
}
function primaryKey() {
  if (session.i === session.qs.length - 1) finish();
  else jump(session.i + 1);
}
addEventListener('keydown', event => {
  if (view !== 'quiz' || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  if (event.target.closest?.('select')) return;
  const interactive = event.target.closest?.('input, button, summary, pre, a');
  if (/^[1-9]$/.test(event.key) && !event.target.closest?.('pre')) {
    const input = $$('.option input')[Number(event.key) - 1];
    if (input) { event.preventDefault(); input.click(); input.focus(); }
  } else if ((!interactive || interactive.matches('input')) && event.key === 'Enter') {
    event.preventDefault();
    primaryKey();
  } else if (!interactive && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault();
    jump(session.i + (event.key === 'ArrowRight' ? 1 : -1));
  }
});

function finish() {
  const { qs, ans, test, review } = session;
  const unanswered = qs.length - qs.filter((_, i) => answered(i)).length;
  if (unanswered && !confirm(`Вопросов без полного ответа: ${unanswered}. Завершить попытку?`)) return;
  qs.forEach((question, i) => {
    if (answered(i)) session.res[i] = correct(question, ans[i]);
  });
  const ok = Object.values(session.res).filter(Boolean).length;
  const now = Date.now(), p = ok / qs.length * 100;
  session.result = { d: now, p, ok, n: qs.length, secs: elapsed(), skipped: unanswered };
  if (!review) {
    const previous = device.stats[test.id] || { best: 0, runs: 0, hist: [] };
    device.stats[test.id] = {
      best: Math.max(previous.best, p), runs: previous.runs + 1, last: now, title: test.title,
      hist: [session.result, ...(previous.hist || [])].slice(0, 30)
    };
  }
  delete device.runs[test.id];
  save();
  go('results', test.id);
}
function reviewQuestions(onlyErrors) {
  const { qs, ans, res } = session;
  return qs.map((question, index) => {
    if (onlyErrors && res[index] === true) return '';
    const status = res[index] === true ? 'Верно' : res[index] === false ? 'Ошибка' : 'Пропущен';
    return `<details class="review">
      <summary><span class="review-num">${index + 1}</span>
        <span class="review-title">${inline(question.q || 'Вопрос с кодом')}</span>
        <span class="review-status ${res[index] === true ? 'positive' : res[index] === false ? 'negative' : 'secondary'}">${status}</span>
      </summary>
      <div class="review-body">${codeBlock(question.code)}
        ${question.type === 'match'
          ? matchMarkup(question, ans[index] || [], true)
          : `<div class="options">${optionMarkup(question, ans[index] || [], true, index)}</div>`}
        ${question.explanation ? `<p class="review-explanation">${inline(question.explanation)}</p>` : ''}</div>
    </details>`;
  }).join('');
}
function filterReview(onlyErrors) {
  $('#review-list').innerHTML = reviewQuestions(onlyErrors);
  $$('.review-filter').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.errors === String(onlyErrors))));
}
function renderResults() {
  const { test, review, result } = session;
  const { p, ok, n, secs, skipped } = result;
  const toRedo = n - ok;
  $('#view').innerHTML = `<div class="page">
    <button class="back" onclick="go('library')">← К тестам</button>
    <header class="page-head">${review ? '<p class="meta">Повтор ошибок</p>' : ''}
      <h1>Результат</h1><p>${esc(test.title)}</p></header>
    <section class="panel result-summary" aria-label="Итог попытки">
      <div class="score ${band(p)}">${fmtScore(p)}</div>
      <dl class="result-stats"><div><dt>Верно</dt><dd>${ok} из ${n}</dd></div>
        <div><dt>Ошибки</dt><dd>${n - ok - skipped}</dd></div>
        ${skipped ? `<div><dt>Пропущено</dt><dd>${skipped}</dd></div>` : ''}
        <div><dt>Оценка</dt><dd>${gradeOf(p)}</dd></div>
        <div><dt>Время</dt><dd>${fmtTime(secs)}</dd></div></dl>
      <div class="actions">
        ${toRedo ? `<button class="btn primary" onclick="redoWrong()">Повторить ошибки и пропуски · ${toRedo}</button>` : ''}
        <button class="btn ${toRedo ? '' : 'primary'}" onclick="go('setup', ${arg(test.id)})">Новая попытка</button>
      </div>
    </section>
    <section class="review-section">
      <div class="section-head"><h2>Разбор ответов</h2>
        ${toRedo && ok ? `<div class="review-filters">
          <button class="btn small review-filter" aria-pressed="true" data-errors="true" onclick="filterReview(true)">Ошибки и пропуски</button>
          <button class="btn small review-filter" aria-pressed="false" data-errors="false" onclick="filterReview(false)">Все</button>
        </div>` : ''}
      </div>
      <div id="review-list">${reviewQuestions(!!toRedo)}</div>
    </section>
  </div>`;
}
function redoWrong() {
  const { test, qs, res } = session;
  startSession(test, qs.filter((_, i) => res[i] !== true), true);
}
function renderHistory() {
  const rows = Object.entries(device.stats).flatMap(([id, stat]) =>
    (stat.hist || []).map(attempt => ({ ...attempt, title: findTest(id)?.title || stat.title || id }))
  ).sort((a, b) => b.d - a.d);
  $('#view').innerHTML = `<div class="page history">
    <header class="page-head"><h1>История</h1><p>Попытки, сохранённые в этом браузере.</p></header>
    ${rows.length ? `<div class="test-list history-list">${rows.map(attempt => `
      <article class="history-row">
        <div><h2>${esc(attempt.title)}</h2><p>${fmtDate(attempt.d)}</p></div>
        <div class="history-score"><strong class="${band(attempt.p)}">${fmtScore(attempt.p)}</strong>
          <span>${Number(attempt.ok)} из ${Number(attempt.n)}</span></div>
      </article>`).join('')}</div>`
      : `<div class="panel history-empty"><h2>Здесь появятся результаты</h2>
        <p>Заверши тест, чтобы увидеть результат в истории.</p>
        <button class="btn primary" onclick="go('library')">К тестам</button></div>`}
  </div>`;
}

function setupSnow() {
  const layer = $('#snowfall');
  const button = $('#snow-button');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let preference = null;
  try { preference = localStorage.getItem('quizhub.snow'); } catch {}
  for (let i = 0; i < 64; i++) {
    const flake = document.createElement('i');
    const duration = 8 + Math.random() * 12;
    flake.style.left = Math.random() * 100 + '%';
    flake.style.setProperty('--diameter', (2 + Math.random() * 3.8) + 'px');
    flake.style.setProperty('--drift', (Math.random() * 84 - 42) + 'px');
    flake.style.opacity = .35 + Math.random() * .5;
    flake.style.animationDuration = duration + 's';
    flake.style.animationDelay = -Math.random() * duration + 's';
    layer.append(flake);
  }
  function apply() {
    const enabled = preference === null ? !motion.matches : preference === 'on';
    layer.hidden = !enabled || document.hidden;
    button.setAttribute('aria-pressed', String(enabled));
    button.title = enabled ? 'Выключить снег' : 'Включить снег';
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
