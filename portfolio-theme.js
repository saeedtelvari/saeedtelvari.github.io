// Apply the saved palette before the first paint on the portfolio and CV.
(() => {
  const root=document.documentElement;
  const themeColor=document.querySelector('meta[name="theme-color"]');
  const key='portfolio-theme';
  function apply(deep) {
    root.dataset.tone=deep?'deep':'day';
    themeColor.content=deep?'#132c45':'#f4f8f9';
    const toggle=document.getElementById('theme');
    if(toggle) {
      toggle.setAttribute('aria-pressed',String(deep));
      toggle.title=deep?'Switch to daylight':'Switch to deep blue';
    }
  }
  let deep=false;
  try { deep=localStorage.getItem(key)==='deep'; } catch {}
  apply(deep);
  document.addEventListener('DOMContentLoaded',()=>{
    apply(deep);
    document.getElementById('theme')?.addEventListener('click',()=>{
      deep=!deep;
      apply(deep);
      try { localStorage.setItem(key,root.dataset.tone); } catch {}
    });
  });
})();
