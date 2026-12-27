'use strict';

const lessons = ['17', '18', '19', '27', '28'];
const requested = new URLSearchParams(location.search).get('n');
const current = lessons.includes(requested) ? requested : lessons[0];
const index = lessons.indexOf(current);
const nav = document.querySelector('nav');

function link(number, text, label) {
  if (!number) return '<span></span>';
  const active = text === current ? ' aria-current="page"' : '';
  return `<a href="lesson.html?n=${number}" aria-label="${label}"${active}>${text}</a>`;
}

nav.innerHTML = link(lessons[index - 1], '←', 'Предыдущая лекция')
  + lessons.map(n => link(n, n, 'Лекция ' + n)).join('')
  + link(lessons[index + 1], '→', 'Следующая лекция');
document.title = 'Занятие ' + current + ' · Delphi';

async function openLesson() {
  const main = document.querySelector('main');
  try {
    const url = new URL('../downloads/delphi/prwork' + current + '.htm', location.href);
    const response = await fetch(url);
    if (!response.ok) throw new Error();
    // Word exported the five original pages in Windows-1251 with relative file paths.
    const html = new TextDecoder('windows-1251').decode(await response.arrayBuffer());
    const lesson = new DOMParser().parseFromString(html, 'text/html');
    lesson.querySelectorAll('img').forEach(img => {
      img.src = new URL(img.getAttribute('src'), url);
    });
    lesson.querySelectorAll('a[href]').forEach(a => {
      a.href = new URL(a.getAttribute('href'), url);
      a.download = '';
    });
    document.head.prepend(...lesson.head.querySelectorAll('style'));
    main.replaceChildren(...lesson.body.childNodes);
  } catch {
    main.innerHTML = 'Не удалось открыть лекцию. <a href="">Попробовать ещё раз</a>';
  }
}

openLesson();
