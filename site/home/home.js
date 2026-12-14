// 달의 위상: 맨 위에서는 초승달, 내려갈수록 차올라 '소개'에서 반달로 멈춘다.
(() => {
  const lit = document.getElementById("litPath"), halo = document.getElementById("haloPath"), moon = document.getElementById("moon");
  const about = document.getElementById("about");
  const R = 100, START = 0.16, END = 0.5; // 밝은 면의 비율
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function draw(k) {
    const rx = Math.max(0, R * (1 - 2 * k));
    const d = `M0 ${-R}A${R} ${R} 0 0 1 0 ${R}A${rx.toFixed(2)} ${R} 0 0 0 0 ${-R}Z`;
    lit.setAttribute("d", d); halo.setAttribute("d", d);
  }
  let ticking = false;
  function update() {
    ticking = false;
    const end = about ? about.offsetTop - innerHeight * 0.35 : document.documentElement.scrollHeight - innerHeight;
    const t = Math.min(1, Math.max(0, scrollY / Math.max(1, end)));
    draw(reduced ? END : START + (END - START) * (1 - Math.pow(1 - t, 2)));
    // 글을 읽는 구간에서는 달빛을 낮춰 유리 위 글자가 잘 보이게
    moon.style.opacity = String(1 - 0.32 * Math.min(1, scrollY / (innerHeight * 0.9)));
  }
  addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  addEventListener("resize", update);
  update();

  // 유리 카드의 반사광이 포인터를 따라온다
  for (const card of document.querySelectorAll(".card")) {
    card.addEventListener("pointermove", (e) => {
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${e.clientX - r.left}px`);
      card.style.setProperty("--my", `${e.clientY - r.top}px`);
    });
  }
})();
