'use strict';

async function openLesson() {
  const main = document.querySelector('main');
  const download = document.createElement('a');
  download.href = '../downloads/delphi/Project-' + currentLesson + '.zip';
  download.download = '';
  download.className = 'download';
  download.textContent = 'Скачать выполненную работу №' + currentLesson + ' · ZIP';
  const actions = document.createElement('div');
  actions.className = 'lesson-actions';
  actions.append(download);
  main.before(actions);
  try {
    const url = new URL('../downloads/delphi/prwork' + currentLesson + '.htm', location.href);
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
