'use strict';

(() => {
  const panel = document.querySelector('.scene');
  const canvas = panel.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const pause = document.querySelector('#pause');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const logo = new Image();
  logo.src = '../assets/delphi.svg';
  const cycle = 28;
  let time = reduced.matches ? 19 : 0;
  let paused = reduced.matches, previous, frame;
  let ink, muted, paper, surface, edge, accent, dark;

  // [time, x, y, click]. A drag uses linear progress between the two corners.
  const path = [
    [0, 382, 350], [.64, 86, 76, 1], [1.32, 120, 194, 1], [2.35, 640, 502, 1],
    [3.1, 237, 76, 1], [3.82, 133, 547, 1], [4.52, 382, 76, 1],
    [5.18, 262, 545, 1], [5.94, 524, 76, 1], [6.62, 464, 545, 1],
    [7.03, 520, 548, 1], [7.21, 520, 548, 1], [8, 661, 504],
    [12.4, 661, 504], [13.32, 674, 76, 1], [14.45, 547, 545, 1],
    [15.2, 680, 478], [19, 680, 478], [19.9, 285, 547, 1],
    [20.45, 285, 547], [21.08, 546, 546, 1], [21.84, 687, 469],
    [26, 687, 469], [26.9, 688, 76, 1], [28, 382, 350]
  ];
  const code = [
    'procedure TForm1.Button1Click(Sender: TObject);',
    'var i, n, x, y: Integer;',
    '    a: Double;',
    'begin',
    '  n := StrToInt(Edit1.Text);',
    '  with Image1.Canvas do begin',
    '    FillRect(ClipRect);',
    '    for i := 0 to 2400 do begin',
    '      a := i * Pi / 1200;',
    '      x := Round(82 * Cos(13*a) + 60 * Cos((13-n)*a));',
    '      y := Round(82 * Sin(13*a) + 60 * Sin((13-n)*a));',
    '      Pen.Color := RGB(200, 125 + i div 20, 96);',
    '      if i = 0 then MoveTo(260+x, 154+y)',
    '      else LineTo(260+x, 154+y);',
    '    end;',
    '  end;',
    'end;'
  ];
  const clamp = t => Math.max(0, Math.min(1, t));
  const ease = t => t * t * (3 - 2 * t);
  function box(x, y, w, h, color, radius = 0, border) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fillStyle = color;
    ctx.fill();
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  function text(value, x, y, size = 17, color = ink, bold = false, mono = false) {
    ctx.fillStyle = color;
    ctx.font = (bold ? '600 ' : '') + size + (mono ? 'px Consolas, monospace' : 'px "Segoe UI", sans-serif');
    ctx.fillText(value, x, y);
  }
  function selection(x, y, w, h) {
    ctx.strokeStyle = accent;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
    for (const a of [x, x + w]) for (const b of [y, y + h]) box(a - 3, b - 3, 6, 6, accent);
  }
  function dots(x, y, width, height) {
    ctx.fillStyle = edge;
    for (let a = x; a < x + width; a += 16) {
      for (let b = y; b < y + height; b += 16) ctx.fillRect(a, b, 1.6, 1.6);
    }
  }
  function editor(t) {
    box(1, 103, 758, 516, paper);
    box(1, 103, 63, 516, surface);
    const count = Math.floor(clamp((t - 7.48) / 4.95) * (code.length - 4) * 32);
    let remaining = count;
    for (let i = 0; i < code.length; i++) {
      const y = 138 + 28 * i;
      const line = code[i];
      const typing = i >= 4 && remaining < 32;
      const shown = typing ? line.slice(0, Math.floor(remaining * line.length / 32)) : line;
      if (typing) box(65, y - 20, 694, 28, surface);
      text(String(i + 1).padStart(2), 22, y, 17, muted, false, true);
      let x = 82;
      for (const word of shown.split(/\b/)) {
        const keyword = /^(procedure|var|begin|end|with|for|to|do|if|then|else)$/i.test(word);
        const color = keyword ? accent : /^\d+$/.test(word) ? (dark ? '#ffce8b' : '#9a4f15') : ink;
        text(word, x, y, 18, color, keyword, true);
        x += ctx.measureText(word).width;
      }
      if (typing) {
        box(x + 1, y - 16, 2, 19, accent);
        break;
      }
      if (i >= 4) remaining -= 32;
    }
  }
  function trace(n, progress) {
    const end = Math.floor(2400 * ease(clamp(progress)));
    const point = i => {
      const a = i * Math.PI / 1200;
      return [380 + 82 * Math.cos(13*a) + 60 * Math.cos((13-n)*a),
              348 + 82 * Math.sin(13*a) + 60 * Math.sin((13-n)*a)];
    };
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    for (let i = 0; i < end; i += 32) {
      ctx.beginPath();
      ctx.moveTo(...point(i));
      for (let j = i + 1; j <= Math.min(end, i + 32); j++) ctx.lineTo(...point(j));
      ctx.strokeStyle = `rgb(200,${125 + Math.floor(i / 20)},96)`;
      ctx.stroke();
    }
    if (end < 2400) {
      const [x, y] = point(end);
      ctx.shadowBlur = 12;
      ctx.shadowColor = '#ffda80';
      box(x - 4, y - 4, 8, 8, '#fffacc', 4);
      ctx.shadowBlur = 0;
    }
  }
  function form(t, x, y, running) {
    box(1, 103, 758, 516, surface);
    dots(10, 112, 746, 500);
    ctx.shadowColor = '#0003';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 5;
    box(96, 130, 568, 462, paper, 7, edge);
    ctx.shadowBlur = ctx.shadowOffsetY = 0;
    box(96, 130, 568, 40, '#284d43', [7,7,0,0]);
    if (logo.naturalWidth) ctx.drawImage(logo, 109, 139, 22, 22);
    text(running ? 'Спирограф' : 'Form1', 140, 157, 18, '#fff9ea', true);
    text('—     □     ×', 558, 156, 17, '#fff9ea');
    if (!running) dots(108, 182, 548, 400);
    if (t >= 1.32) {
      const w = t < 2.35 ? x - 120 : 520, h = t < 2.35 ? y - 194 : 308;
      box(120, 194, w, h, '#102622', 3);
      if (t >= 2.35 && !running) text('Image1', 140, 224, 16, '#9cbcb2', false, true);
      if (t < 3.82) selection(120, 194, w, h);
    }
    if (t >= 3.82) {
      text('Лепестки', 125, 555, 20, ink, true);
      if (t < 5.18) selection(120, 527, 108, 40);
    }
    if (t >= 5.18) {
      box(246, 525, 104, 44, surface, 4, edge);
      if (t >= 19.9 && t < 20.3) box(258, 534, 18, 26, '#4085c5');
      text(t >= 20.3 ? '11' : '7', 261, 555, 21, ink, false, true);
      if (t < 6.62) selection(246, 525, 104, 44);
    }
    if (t >= 6.62) {
      const press = [6.62, 7.03, 7.21, 14.45, 21.08].some(at => t >= at && t < at + .13);
      box(444, press ? 528 : 525, 196, 44, accent, 5);
      text('Нарисовать', 486, press ? 556 : 553, 19, dark ? '#32171d' : '#fff', true);
      if (!running) selection(444, 525, 196, 44);
    }
    if (t >= 21.08) trace(11, (t - 21.08) / 4.1);
    else if (t >= 14.45) trace(7, (t - 14.45) / 3.7);
  }
  function draw() {
    const t = time;
    const editing = t >= 7.32 && t < 13.32;
    const running = t >= 13.32 && t < 26.9;
    const next = path.findIndex(([at]) => at > t);
    const [at, ax, ay, clicked] = path[next - 1];
    const [until, bx, by] = path[next];
    const fraction = ease(clamp((t - at) / (until - at) * 1.18));
    const x = ax + fraction * (bx - ax), y = ay + fraction * (by - ay);
    ctx.clearRect(-5000, -5000, 10000, 10000);
    ctx.save();
    ctx.shadowColor = '#071e2040';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 10;
    box(0, 0, 760, 620, paper, 10, edge);
    ctx.restore();
    box(0, 0, 760, 48, '#142923', [10,10,0,0]);
    if (logo.naturalWidth) ctx.drawImage(logo, 16, 10, 28, 28);
    text('Delphi   /   Project1', 55, 31, 19, '#fff9ea', true);
    text(editing ? 'Unit1.pas' : running ? 'Project1.exe' : 'Unit1.dfm', 609, 31, 17, '#e3ce99', false, true);
    const selected = running ? 4 : editing ? -1 : [0.64,3.1,4.52,5.94].filter(a => t >= a).length - 1;
    ['TImage','TLabel','TEdit','TButton',running ? 'Стоп' : 'Запуск'].forEach((label, i) => {
      const a = 12 + i * 148;
      if (selected === i || (y > 49 && y < 102 && x >= a && x < a + 144)) box(a, 55, 144, 40, surface, 5, edge);
      if (i === 0) {
        box(a+14,65,24,20,'#88bdcc',2);
        ctx.fillStyle = '#306652';
        ctx.fill(new Path2D('M26 85l9-13 5 7 4-5 6 11Z'));
        box(a+29,68,5,5,'#fff4bd',3);
      } else if (i === 1) text('Aa',a+12,82,20,accent,true);
      else if (i === 2) { box(a+14,65,25,20,paper,2,muted); text('I',a+22,81,16); }
      else if (i === 3) { box(a+12,67,28,16,edge,3,muted); box(a+19,74,14,2,ink); }
      else if (running) box(a+17,67,16,16,'#d55454',2);
      else text('▶',a+15,82,20,dark ? '#8bd49b' : '#23875a');
      text(label, a+47, 81, 17, ink, true);
    });
    if (editing) editor(t);
    else form(running ? t : t >= 26.9 ? 0 : t, x, y, running);
    ctx.save();
    ctx.translate(x, y);
    const age = t - at;
    if (clicked && age < .32) {
      ctx.strokeStyle = '#f59d43';
      ctx.lineWidth = 3;
      ctx.globalAlpha = 1 - age / .32;
      ctx.beginPath(); ctx.arc(0,0,6 + age * 78,0,Math.PI*2); ctx.stroke();
      ctx.globalAlpha = 1;
      const scale = 1 - .2 * Math.sin(age / .32 * Math.PI);
      ctx.scale(scale, scale);
    }
    const pointer = new Path2D('M0 0L2 28L9 21L15 34L21 31L15 18L25 18Z');
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.fillStyle = '#101b23';
    ctx.strokeStyle = '#fff';
    ctx.fill(pointer); ctx.stroke(pointer);
    ctx.restore();
  }

  function tick(now) {
    if (previous !== undefined) time = (time + Math.min(now - previous, 80) / 1000) % cycle;
    previous = now;
    draw();
    frame = requestAnimationFrame(tick);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    previous = undefined;
    pause.textContent = paused ? '▶' : 'Ⅱ';
    pause.title = paused ? 'Продолжить анимацию' : 'Приостановить анимацию';
    pause.setAttribute('aria-label', pause.title);
    if (panel.hidden || document.hidden) return;
    dark = document.documentElement.dataset.theme === 'dark';
    ink = dark ? '#f6f1e4' : '#242d27';
    muted = dark ? '#bfcec6' : '#54665c';
    surface = dark ? '#293f3a' : '#e5ebe6';
    paper = dark ? '#192d2a' : '#fffef9';
    edge = dark ? '#58726a' : '#a6b5ad';
    accent = dark ? '#efb9a6' : '#853045';
    const scale = Math.min(devicePixelRatio, 2);
    const w = panel.clientWidth, h = panel.clientHeight;
    canvas.width = w * scale; canvas.height = h * scale;
    const zoom = Math.min((w - 24) / 760, (h - 94) / 620, 1.28);
    ctx.setTransform(scale * zoom, 0, 0, scale * zoom, (w - 760 * zoom) * scale / 2, (h - 620 * zoom - 34) * scale / 2);
    draw();
    if (!paused) frame = requestAnimationFrame(tick);
  }
  pause.onclick = () => { paused = !paused; refresh(); };
  reduced.addEventListener('change', () => { paused = reduced.matches; refresh(); });
  document.addEventListener('visibilitychange', refresh);
  new ResizeObserver(refresh).observe(panel);
  new MutationObserver(refresh).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(refresh).observe(document.documentElement, { attributeFilter: ['data-theme'] });
  logo.onload = refresh;
  refresh();
})();
