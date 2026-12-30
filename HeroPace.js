// The pace of the live art. A computer that cannot keep up gets fewer drawn frames and fewer small movements.
// Level 0 is the full art. Level 1 draws 20 frames per second and stops the small movements inside the drawings.
// Level 2 draws 10 frames per second, and the sea, the sky and the photo grain stay still. The model result is the same at each level.
const HERO_PACE_FRAME_MS = [0, 48, 98];
const HERO_PACE_LIMIT_MS = [25, 40];  // a mean frame time above this limit is too slow for the level
const HERO_PACE_WARM_MS = 2500;       // the page builds in this time, so it does not count
const HERO_PACE_WINDOW_MS = 1500;     // the mean of one window
const HERO_PACE_GAP_MS = 700;         // a longer gap is a covered window, a hidden tab or a computer that slept, not a slow computer
const HERO_PACE_SCROLL_MS = 1000;     // a scroll draws new parts of the page for the first time, so it does not count
const heroPace = { level: 0, ms: 0, listeners: new Set() };
const heroPaceSet = level => {
  heroPace.level = level;
  heroPace.ms = HERO_PACE_FRAME_MS[level];
  document.documentElement.dataset.pace = String(level);
  heroPace.listeners.forEach(listener => listener(level));
};
// The judge reads the time of each frame. It gives the next level after two slow windows in a row. It never goes back up,
// so the art does not change again and again.
const heroPaceJudge = (level = 0) => {
  let start = -1, last = 0, count = 0, slow = 0, place = 0;
  const restart = now => { start = now; count = 0; };
  return (now, scroll = 0) => {
    if (start < 0) { restart(now + HERO_PACE_WARM_MS); last = now; return level; }
    if (now - last > HERO_PACE_GAP_MS) { restart(now + 500); slow = 0; }
    last = now;
    if (scroll !== place) { place = scroll; restart(Math.max(start, now + HERO_PACE_SCROLL_MS)); }
    if (now < start) return level;
    count++;
    if (now - start < HERO_PACE_WINDOW_MS) return level;
    slow = level < 2 && (now - start) / count > HERO_PACE_LIMIT_MS[level] ? slow + 1 : 0;
    restart(now);
    if (slow === 2) { level++; slow = 0; restart(now + 500); }
    return level;
  };
};
// One watch for the page. It stops at the last level. Reduced motion has no loops, so it needs no watch.
const heroPaceWatch = () => {
  const judge = heroPaceJudge(heroPace.level);
  let frame = 0;
  const tick = now => {
    const level = document.hidden ? heroPace.level : judge(now, window.scrollY);
    if (level !== heroPace.level) heroPaceSet(level);
    if (level < 2) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
};
// A phone starts at level 1, and its still version at level 2.
if (siteLite) heroPaceSet(siteLite);
