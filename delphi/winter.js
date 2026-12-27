'use strict';

(() => {
  const panel = document.querySelector('.scene');
  const canvas = panel.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const button = document.querySelector('#pause');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const tau = Math.PI * 2;
  let width, height, size, last, frame, elapsed = 0;
  let paused = reduced.matches;

  // Cache the light halos once, then project the lights onto a rotating cone.
  function sprite(color) {
    const image = document.createElement('canvas');
    image.width = image.height = 64;
    const c = image.getContext('2d');
    const gradient = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, '#fffde9');
    gradient.addColorStop(.12, color);
    gradient.addColorStop(.25, color + '88');
    gradient.addColorStop(.55, color + '24');
    gradient.addColorStop(1, color + '00');
    c.fillStyle = gradient;
    c.fillRect(0, 0, 64, 64);
    return image;
  }
  const gold = sprite('#ffbd56'), pearl = sprite('#fff3bc');
  const jade = sprite('#6de6bd'), snow = sprite('#c8e8ff'), red = sprite('#ff7558');
  function glow(image, x, y, radius, alpha) {
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.drawImage(image, x - radius, y - radius, radius * 2, radius * 2);
  }

  const rand = Math.random;
  const lights = Array.from({length: 1450}, () => ({
    t: Math.sqrt(rand()), angle: rand() * tau, depth: .35 + rand() * .65,
    radius: 1.5 + rand() * 6, phase: rand() * tau, speed: 5 + Math.floor(rand() * 10),
    image: rand() < .08 ? red : rand() < .42 ? gold : jade
  }));
  const flakes = Array.from({length: 190}, () => ({
    x: rand(), y: rand(), phase: rand() * tau, speed: 1 + Math.floor(rand() * 3)
  }));

  function draw() {
    const time = tau * (elapsed % 24000) / 24000;
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const f of flakes) {
      const y = ((f.y + time / tau * f.speed) % 1) * (height + 20) - 10;
      const x = f.x * width + 15 * Math.sin(time * 3 + f.phase);
      glow(snow, x, y, 1 + f.speed * 1.25, .48 + .2 * Math.sin(time * 4 + f.phase));
    }
    ctx.translate(width / 2, height * .49);
    ctx.scale(size / 600, size / 600);
    ctx.save();
    ctx.translate(0, 284);
    ctx.scale(1, .16);
    glow(gold, 0, 0, 320, .45);
    ctx.restore();
    for (const l of lights) {
      const a = l.angle + time;
      const r = l.t * 244 * l.depth;
      const z = Math.cos(a);
      const pulse = .5 + .5 * Math.sin(l.phase + time * l.speed);
      glow(l.image, Math.sin(a) * r, l.t * 534 - 270 + z * r * .17,
        l.radius * (.9 + pulse * .4), (.24 + .62 * pulse) * (.8 + .2 * z));
    }
    // A continuous strand with brighter waves travelling along its length.
    for (let i = 0; i <= 980; i++) {
      const t = Math.sqrt(i / 980);
      const a = t * tau * 6.5 + time * 2;
      const z = Math.cos(a);
      const r = t * 252;
      const x = Math.sin(a) * r, y = t * 534 - 270 + z * r * .17;
      const pulse = (.5 + .5 * Math.cos(t * tau * 5 - time * 8)) ** 6;
      glow(i % 5 ? gold : pearl, x, y, 4.5 + pulse * 4 + (i % 12 ? 0 : 8),
        (.62 + .37 * z) * (.75 + pulse * .5));
    }
    const pulse = Math.cos(time * 5);
    ctx.translate(0, -277);
    glow(gold, 0, 0, 88 + pulse * 10, .8);
    ctx.fillStyle = '#fff6c4';
    ctx.globalAlpha = 1;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = i * tau / 16;
      const r = i % 2 ? 6 : i % 4 ? 15 : 30 + pulse * 3;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function tick(now) {
    if (last !== undefined) elapsed += Math.min(60, now - last);
    last = now;
    draw();
    frame = requestAnimationFrame(tick);
  }
  function update() {
    cancelAnimationFrame(frame);
    last = undefined;
    button.textContent = paused ? '▶' : 'Ⅱ';
    button.title = paused ? 'Запустить анимацию' : 'Приостановить анимацию';
    button.setAttribute('aria-label', button.title);
    if (document.hidden || panel.hidden) return;
    width = panel.clientWidth;
    height = panel.clientHeight;
    size = Math.min(width * .98, height * .78);
    const scale = Math.min(devicePixelRatio, 1.5);
    canvas.width = width * scale;
    canvas.height = height * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    draw();
    if (!paused) frame = requestAnimationFrame(tick);
  }
  button.onclick = () => { paused = !paused; update(); };
  reduced.addEventListener('change', () => { paused = reduced.matches; update(); });
  document.addEventListener('visibilitychange', update);
  new ResizeObserver(update).observe(panel);
  new MutationObserver(update).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  update();
})();
