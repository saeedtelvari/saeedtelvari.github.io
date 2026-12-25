// The light version for phones and tablets. Their browsers close a page that uses too much graphics memory.
// Level 0 is the full art, for a computer. Level 1 is for a touch screen: no rock photos, no blending or blur, no WebGL sea,
// low-resolution canvases and fewer frames. Level 2 is still: no loops and the end of the model run. It comes after a crash.
// The address can ask for a level, for a check on a computer: index.html#lite=1.
const SITE_LITE_KEY = 'site-open', SITE_STILL_KEY = 'site-still', SITE_STILL_MS = 7 * 86400000;
// The mark says "this page is open and in view". A normal exit removes it. If it is still there at the next visit,
// the browser closed the page by itself, so the still version loads for a week.
const siteLiteLevel = ({ touch, hash = '', store, now }) => {
  const asked = /[#&]lite=([012])/.exec(hash);
  if (asked) return Number(asked[1]);
  if (!touch) return 0;
  try {
    if (store.getItem(SITE_LITE_KEY)) { store.removeItem(SITE_LITE_KEY); store.setItem(SITE_STILL_KEY, String(now + SITE_STILL_MS)); }
    return Number(store.getItem(SITE_STILL_KEY)) > now ? 2 : 1;
  } catch (error) { return 1; } // no storage: the light version, without the memory of a crash
};
const siteLiteMark = (win, store) => {
  const mark = () => { try { if (win.document.hidden) store.removeItem(SITE_LITE_KEY); else store.setItem(SITE_LITE_KEY, '1'); } catch (error) { /* no storage */ } };
  const clear = () => { try { store.removeItem(SITE_LITE_KEY); } catch (error) { /* no storage */ } };
  mark();
  win.document.addEventListener('visibilitychange', mark);
  win.addEventListener('pageshow', mark);
  win.addEventListener('pagehide', clear);
};
const siteLite = (() => {
  if (typeof window === 'undefined' || !window.matchMedia) return 0;
  const touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  let store = null;
  try { store = window.localStorage; } catch (error) { /* blocked */ }
  const level = siteLiteLevel({ touch, hash: window.location ? window.location.hash : '', store, now: Date.now() });
  if (touch) siteLiteMark(window, store);
  if (level) document.documentElement.dataset.lite = String(level);
  return level;
})();
