// BANDAL 홈: 첫 화면 등장, 달이 반달로 차오르기, 스크롤로 카드가 나타나며 그림이 움직인다.
(() => {
  const root = document.documentElement;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // 달: 초승달에서 반달까지 차오른다 (밝은 면 비율 k: 0 → 0.5)
  const lit = document.getElementById("moonLit");
  const R = 92;
  const phase = (k) => {
    const rx = Math.max(0.01, R * Math.abs(1 - 2 * k));
    const sweep = k < 0.5 ? 0 : 1;
    lit.setAttribute("d", `M0 ${-R}A${R} ${R} 0 0 1 0 ${R}A${rx.toFixed(2)} ${R} 0 0 ${sweep} 0 ${-R}Z`);
  };
  if (lit) {
    if (reduced) phase(0.5);
    else {
      const t0 = performance.now(), dur = 1400, from = 0.08, to = 0.5;
      phase(from);
      const step = (now) => {
        const t = Math.min(1, (now - t0 - 250) / dur);
        if (t > 0) phase(from + (to - from) * (1 - Math.pow(1 - t, 3)));
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }

  // 첫 화면 글자는 한 줄씩 올라온다
  requestAnimationFrame(() => root.classList.add("ready"));

  // 스크롤하면 상단 바에 바탕이 생긴다
  const nav = document.getElementById("nav");
  const onScroll = () => nav && nav.classList.toggle("scrolled", scrollY > 8);
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // 카드는 화면에 들어올 때 한 번 나타나고, 그 안의 그림이 움직인다
  const items = document.querySelectorAll(".reveal");
  if (reduced || !("IntersectionObserver" in window)) { items.forEach((el) => el.classList.add("in")); return; }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
  }, { threshold: 0.18, rootMargin: "0px 0px -6% 0px" });
  items.forEach((el) => io.observe(el));
})();
