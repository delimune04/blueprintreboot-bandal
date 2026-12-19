// 반달 렌즈 — 뒤에 깔리는 밤하늘. 별은 천천히 반짝이고, 모션을 끄면 멈춘 한 장면만 그려요.
import { motionOK } from './util.js';

export function startSky(canvas) {
  const ctx = canvas.getContext('2d', { alpha: true });
  let stars = [], w = 0, h = 0, dpr = 1, raf = 0, last = 0;
  const seed = (() => { let s = 20261220; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; })();

  function layout() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const count = Math.round(Math.min(220, (w * h) / 9000));
    stars = Array.from({ length: count }, () => ({
      x: seed() * w, y: seed() * h * 0.92, r: seed() < 0.08 ? 1.5 + seed() * 0.9 : 0.5 + seed() * 0.8,
      base: 0.25 + seed() * 0.6, speed: 0.4 + seed() * 1.6, phase: seed() * Math.PI * 2,
      tint: seed() < 0.18 ? '255,233,214' : seed() < 0.4 ? '223,230,255' : '255,255,255',
    }));
    draw(performance.now());
  }
  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const t = now / 1000, moving = motionOK();
    for (const s of stars) {
      const a = moving ? s.base * (0.62 + 0.38 * Math.sin(t * s.speed + s.phase)) : s.base;
      ctx.fillStyle = `rgba(${s.tint},${a.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
      if (s.r > 1.4) { ctx.fillStyle = `rgba(${s.tint},${(a * 0.18).toFixed(3)})`; ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 3.2, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (now - last < 66) return; // ~15fps is plenty for twinkling
    last = now; draw(now);
  }
  function sync() {
    cancelAnimationFrame(raf);
    if (motionOK() && !document.hidden) raf = requestAnimationFrame(loop); else draw(performance.now());
  }
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(layout, 150); });
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('lens:motion', sync);
  layout(); sync();
}
