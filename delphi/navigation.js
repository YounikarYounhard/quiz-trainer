'use strict';

const lessons = new Map([
  ['17', 'Работа с базами данных'],
  ['18', 'Работа с сеткой DBGrid'],
  ['19', 'Сортировка и фильтрация'],
  ['27', 'Отчёты в Word'],
  ['28', 'Отчёты в Excel']
]);
const sidebar = document.querySelector('.sidebar');
const icon = path => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const folder = icon('M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18');
const disk = icon('M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5');
sidebar.innerHTML = `
  <a class="back" href="../index.html" aria-label="На главную — Тренажёр тестов">
    ${icon('M20 12H4m7-7-7 7 7 7')}
    <span>На главную<small>Тренажёр тестов</small></span>
  </a>
  <div class="brand">
    <a href="#home"><img src="../assets/delphi.svg" width="32" height="32" alt="">Delphi</a>
    <button id="menu" type="button" aria-controls="sections" aria-expanded="false">Разделы ▾</button>
  </div>
  <div id="theme" role="group" aria-label="Тема Delphi">
    <button type="button" data-mode="light">${icon('M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0')}Светлая</button>
    <button type="button" data-mode="dark">${icon('M20 15a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z')}Тёмная</button>
  </div>
  <div id="sections">
    <nav aria-label="Материалы Delphi">
      <div class="tree">
        <details id="lectures">
          <summary>${folder}Лекции</summary>
          <div class="branch">
            ${Array.from(lessons, ([n, title]) => `<a href="#lesson-${n}"><span>${n}</span>${title}</a>`).join('')}
          </div>
        </details>
        <details id="exam">
          <summary>${folder}Экзамен</summary>
          <div class="branch"><a href="#exam-task">Задание</a><a href="#guide-word" id="guide-link">Как выполнить</a></div>
        </details>
      </div>
    </nav>
    <section class="files">
      <div class="pane-title">Загрузки</div>
      <a href="../downloads/delphi/Delphi-projects.zip" download>${disk}Все работы <small>9,4 МБ</small></a>
      <a href="../downloads/delphi/Delphi-2007-Lite.zip" download>${disk}Delphi 2007 Lite <small>141 МБ</small></a>
      <small>Установщик без цифровой подписи. Инструкция в архиве.</small>
    </section>
  </div>`;
const modes = sidebar.querySelectorAll('#theme button');
function updateThemeButtons() {
  for (const button of modes) {
    button.setAttribute('aria-pressed', button.dataset.mode === document.documentElement.dataset.theme);
  }
}
for (const button of modes) button.onclick = () => themeMode(button.dataset.mode);
new MutationObserver(updateThemeButtons).observe(document.documentElement, { attributeFilter: ['data-theme'] });
updateThemeButtons();

const menu = document.querySelector('#menu');
menu.onclick = () => menu.setAttribute('aria-expanded', menu.getAttribute('aria-expanded') !== 'true');
sidebar.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    menu.click();
    menu.focus();
  }
});
for (const group of sidebar.querySelectorAll('details')) {
  let saved;
  try { saved = sessionStorage.getItem('delphi.' + group.id); } catch {}
  group.open = saved == null ? group.id === 'lectures' : saved === 'true';
  group.addEventListener('toggle', () => {
    try { sessionStorage.setItem('delphi.' + group.id, group.open); } catch {}
  });
}

const scene = document.querySelector('.scene');
const assignment = document.querySelector('.assignment');
const reader = document.querySelector('.reader');
const lecture = document.querySelector('.lecture');
const pages = new Map();
let activeLesson;

async function showLesson(number) {
  const download = reader.querySelector('.download');
  download.href = '../downloads/delphi/Project-' + number + '.zip';
  download.textContent = 'Скачать выполненную работу №' + number + ' · ZIP';
  lecture.textContent = 'Загрузка…';
  try {
    if (!pages.has(number)) {
      const url = new URL('../downloads/delphi/prwork' + number + '.htm', location.href);
      const response = await fetch(url);
      if (!response.ok) throw new Error();
      const html = new TextDecoder('windows-1251').decode(await response.arrayBuffer());
      const doc = new DOMParser().parseFromString(html, 'text/html');
      doc.querySelectorAll('img').forEach(img => {
        img.src = new URL(img.getAttribute('src'), url);
      });
      doc.querySelectorAll('a[href]').forEach(a => {
        a.href = new URL(a.getAttribute('href'), url);
        a.download = '';
      });
      pages.set(number, doc.body);
    }
    if (activeLesson === number) lecture.replaceChildren(...pages.get(number).cloneNode(true).childNodes);
  } catch {
    if (activeLesson !== number) return;
    lecture.innerHTML = 'Не удалось открыть лекцию. <button type="button">Повторить</button>';
    lecture.querySelector('button').onclick = () => showLesson(number);
  }
}

const guide = document.querySelector('.guide');
const chapters = [...guide.querySelectorAll('h2')];
guide.querySelectorAll('.steps button').forEach((button, index) => {
  button.onclick = () => chapters[index].scrollIntoView();
});

function switchGuide(mode) {
  const db = mode === 'word' ? 'personal.mdb' : 'sotr.mdb';
  guide.dataset.mode = mode;
  sidebar.querySelector('#guide-link').href = '#guide-' + mode;
  for (const link of guide.querySelectorAll('.guide-tabs a')) {
    if (link.hash === location.hash) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const database = guide.querySelector('[data-file=db]');
  database.textContent = 'База · ' + db;
  database.href = '../downloads/delphi/exam/' + db;
  guide.querySelector('[data-file=project]').href = '../downloads/delphi/exam/' + mode + '.zip';
  guide.querySelector('[data-file=templates]').href = '../downloads/delphi/exam/' + mode + '-templates.zip';
}

function navigate() {
  const number = location.hash.match(/^#lesson-(\d+)$/)?.[1];
  activeLesson = lessons.has(number) ? number : null;
  const exam = location.hash === '#exam-task';
  const mode = location.hash.match(/^#guide-(word|excel)$/)?.[1];
  const keepChapter = mode && !guide.hidden && window.scrollY > 100;
  const chapter = keepChapter && chapters.filter(h => h.getBoundingClientRect().top <= 90).pop();
  guide.hidden = !mode;
  if (mode) switchGuide(mode);
  document.title = (mode ? 'Как выполнить задание' : lessons.get(activeLesson) || (exam ? 'Задание на экзамен' : 'Задачи')) + ' · Delphi';
  scene.hidden = !!activeLesson || exam || !!mode;
  assignment.hidden = !exam;
  reader.hidden = !activeLesson;
  for (const link of sidebar.querySelectorAll('a[href^="#"]')) {
    if (link.hash === (location.hash || '#home')) {
      link.setAttribute('aria-current', 'page');
      const parent = link.closest('details');
      if (parent) parent.open = true;
    } else link.removeAttribute('aria-current');
  }
  menu.setAttribute('aria-expanded', 'false');
  if (activeLesson) showLesson(activeLesson);
  if (chapter) chapter.scrollIntoView();
  else window.scrollTo(0, 0);
}
sidebar.addEventListener('click', event => {
  const link = event.target.closest('a');
  if (link?.hash && link.hash === location.hash) navigate();
});
window.addEventListener('hashchange', navigate);
navigate();
