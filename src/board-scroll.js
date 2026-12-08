export function setupBoardScroll(viewport, reel, toggle, t) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = motion.matches;
  let visible = false;
  let timer;

  function advance() {
    const atEnd = viewport.scrollTop >= viewport.scrollHeight - viewport.clientHeight - 1;
    viewport.scrollTop = atEnd ? 0 : viewport.scrollTop + 1;
    const atEdge = atEnd || viewport.scrollTop >= viewport.scrollHeight - viewport.clientHeight - 1;
    timer = setTimeout(advance, atEdge ? 1200 : 60);
  }

  function update() {
    clearTimeout(timer);
    toggle.hidden = viewport.scrollHeight <= viewport.clientHeight + 1;
    toggle.dataset.paused = String(paused);
    toggle.dataset.label = paused ? 'resumeScroll' : 'pauseScroll';
    toggle.setAttribute('aria-label', t(toggle.dataset.label));
    if (visible && !document.hidden && !paused && !toggle.hidden) {
      timer = setTimeout(advance, 600);
    }
  }

  function pause() {
    if (!paused) {
      paused = true;
      update();
    }
  }
  viewport.addEventListener('pointerdown', pause, { passive: true });
  viewport.addEventListener('wheel', pause, { passive: true });
  viewport.addEventListener('keydown', event => {
    if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(event.key)) pause();
  });
  toggle.onclick = () => { paused = !paused; update(); };
  motion.addEventListener('change', () => { paused = motion.matches; update(); });
  document.addEventListener('visibilitychange', update);
  const resize = new ResizeObserver(update);
  resize.observe(viewport);
  resize.observe(reel);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  }).observe(viewport);
}
