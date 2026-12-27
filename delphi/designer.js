'use strict';

const canvas = document.querySelector('canvas');
const ctx = canvas.getContext('2d');
const cols = 47, rows = 29, cell = 16;
const palette = ['#f9e6af', '#172c46', '#ba3642', '#d5803b', '#399893', '#73253b', '#769ab6', '#fffdf1'];
const labels = ['Песочный', 'Синий', 'Красный', 'Охра', 'Бирюзовый', 'Бордовый', 'Голубой', 'Белый'];
const undo = document.querySelector('#undo');
const stack = [];
let pixels = new Uint8Array(cols * rows);
let paint = 0, stroke = null;

function draw() {
  pixels.forEach((value, i) => {
    const x = (i % cols) * cell, y = Math.floor(i / cols) * cell;
    ctx.fillStyle = palette[value];
    ctx.fillRect(x, y, cell, cell);
    ctx.fillStyle = '#00000013';
    ctx.fillRect(x, y, 1, cell);
    ctx.fillRect(x, y, cell, 1);
  });
  undo.disabled = !stack.length;
}
function remember() {
  stack.push(pixels.slice());
  if (stack.length > 50) stack.shift();
}
function pattern() {
  const scheme = [[1,2,0,4,5,3],[5,1,3,6,2,0],[1,4,0,2,6,3],[2,5,0,1,3,4]][Math.floor(Math.random()*4)];
  const step = 3 + Math.floor(Math.random()*4);
  const ornament = Array.from({length: 9}, () => Math.floor(Math.random()*6));
  pixels.forEach((_, i) => {
    const x = Math.abs(i % cols - 23), y = Math.abs(Math.floor(i / cols) - 14);
    const edge = Math.min(23 - x, 14 - y);
    const distance = Math.abs(x - 16) + y;
    const center = x + y;
    let color = 0;
    if (edge < 5) color = [0,2,(x+y)%2 ? 1 : 3,2,4][edge];
    else if (center <= 9) color = [2,0,3,2,1,4,1,2,3,2][center];
    else if (distance < 7) color = [2,1,2,3,4,2,1][distance];
    else if ((x + y) % step === 0) color = ornament[(x*y)%9];
    else if (Math.abs(x - 8) + Math.abs(y - 6) < 3) color = 5;
    pixels[i] = scheme[color];
  });
  draw();
}
palette.forEach((color, i) => {
  const button = document.createElement('button');
  button.title = labels[i];
  button.style.background = color;
  button.setAttribute('aria-pressed', i === paint);
  button.onclick = () => {
    document.querySelector('.palette [aria-pressed=true]').setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-pressed', 'true');
    paint = i;
  };
  document.querySelector('.palette').append(button);
});
function brush(event) {
  if (!stroke || stroke.id !== event.pointerId) return;
  const box = canvas.getBoundingClientRect();
  const x = Math.floor((event.clientX - box.left) * cols / box.width);
  const y = Math.floor((event.clientY - box.top) * rows / box.height);
  if (x < 0 || y < 0 || x >= cols || y >= rows) return;
  const dx = (stroke.x ?? x) - x, dy = (stroke.y ?? y) - y;
  const steps = Math.max(1, Math.abs(dx), Math.abs(dy));
  for (let n = 0; n <= steps; n++) {
    const a = x + Math.round(dx * n / steps), b = y + Math.round(dy * n / steps);
    for (const col of [a, cols - 1 - a]) {
      for (const row of [b, rows - 1 - b]) pixels[row * cols + col] = paint;
    }
  }
  stroke = { x, y, id: event.pointerId };
  draw();
}
canvas.onpointerdown = event => {
  if (event.button !== 0 || stroke) return;
  remember();
  canvas.setPointerCapture(event.pointerId);
  stroke = { id: event.pointerId };
  brush(event);
};
canvas.onpointermove = brush;
canvas.onlostpointercapture = () => { stroke = null; };
undo.onclick = () => { pixels = stack.pop(); draw(); };
document.querySelector('#clear').onclick = () => { remember(); pixels.fill(7); draw(); };
document.querySelector('#pattern').onclick = () => { remember(); pattern(); };
pattern();
