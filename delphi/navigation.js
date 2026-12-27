'use strict';

const lessons = new Map([
  ['17', 'Работа с базами данных'],
  ['18', 'Работа с сеткой DBGrid'],
  ['19', 'Сортировка и фильтрация'],
  ['27', 'Отчёты в Word'],
  ['28', 'Отчёты в Excel']
]);
const requested = new URLSearchParams(location.search).get('n');
const currentLesson = document.querySelector('.lecture') ? (lessons.has(requested) ? requested : '17') : null;
const exam = !!document.querySelector('.assignment');
const sidebar = document.querySelector('.sidebar');
const selected = active => active ? 'aria-current="page"' : '';
const folder = '<i class="folder" aria-hidden="true"></i>';
const sheet = '<i class="sheet" aria-hidden="true"></i>';
const disk = '<i class="disk" aria-hidden="true"></i>';
sidebar.innerHTML = `
  <a class="back" href="../index.html" aria-label="На главную — Тренажёр тестов">
    <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
      <path d="M15 3 2 16l13 13v-8h14V11H15Z" fill="#68ae39" stroke="#285b15" stroke-linejoin="round"/>
      <path d="M5 16 14 7v6h13" fill="none" stroke="#cef5a4" stroke-width="2"/>
    </svg>
    <span>На главную<small>Тренажёр тестов</small></span>
  </a>
  <div class="brand">
    <a href="index.html"><img src="../assets/delphi.svg" width="24" height="24" alt="">Delphi 2007</a>
    <button type="button" aria-controls="sections" aria-expanded="false">Разделы ▾</button>
  </div>
  <div id="sections">
    <nav aria-label="Дерево проекта">
      <div class="pane-title">Менеджер проекта</div>
      <a class="root" href="index.html" ${selected(!exam && !currentLesson)}><img src="../assets/delphi.svg" width="16" height="16" alt="">Ковёр · Form1</a>
      <div class="tree">
        <details id="lectures">
          <summary>${folder}Лекции</summary>
          <div class="branch">
            ${Array.from(lessons, ([n, title]) => `<a href="lesson.html?n=${n}" ${selected(n === currentLesson)}>${sheet}<span>${n}. ${title}</span></a>`).join('')}
          </div>
        </details>
        <details id="exam">
          <summary>${folder}Экзамен</summary>
          <div class="branch"><a href="exam.html" ${selected(exam)}>${sheet}Задание</a></div>
        </details>
      </div>
    </nav>
    <section class="files">
      <div class="pane-title">Загрузки</div>
      <a href="../downloads/delphi/Delphi-projects.zip" download>${disk}Все выполненные работы <small>9,4 МБ</small></a>
      <a href="../downloads/delphi/Delphi-2007-Lite.zip" download>${disk}Delphi 2007 Lite <small>141 МБ</small></a>
      <small>Установщик без цифровой подписи. Инструкция в архиве.</small>
    </section>
  </div>`;
for (const group of sidebar.querySelectorAll('details')) {
  let saved;
  try { saved = sessionStorage.getItem('delphi.' + group.id); } catch {}
  group.open = !!group.querySelector('[aria-current]') || (saved === null ? group.id === 'lectures' : saved === 'true');
  group.addEventListener('toggle', () => {
    try { sessionStorage.setItem('delphi.' + group.id, group.open); } catch {}
  });
}
const toggle = sidebar.querySelector('button');
toggle.onclick = () => toggle.setAttribute('aria-expanded', toggle.getAttribute('aria-expanded') !== 'true');
sidebar.addEventListener('keydown', event => {
  if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
    toggle.click();
    toggle.focus();
  }
});
if (currentLesson) document.title = lessons.get(currentLesson) + ' · Delphi';
