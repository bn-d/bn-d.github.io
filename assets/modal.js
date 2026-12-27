// Projects and Publications open as modals over the front page, so the
// animation is never interrupted. Each keeps its own URL: links can be shared,
// and the browser's back button closes the modal.
(() => {
  const dialogs = [...document.querySelectorAll("dialog[data-path]")];
  const homeTitle = document.body.dataset.title;

  function sync() {
    for (const d of dialogs) {
      const show = d.dataset.path === location.pathname;
      if (!show && d.open) d.close();
      if (show && !d.matches(":modal")) {
        d.removeAttribute("open"); // rendered open for visitors without JS
        d.showModal();
      }
    }
    const current = dialogs.find((d) => d.open);
    document.title = current ? current.dataset.title : homeTitle;
    for (const a of document.querySelectorAll(".bar nav a")) {
      if (current && a.pathname === current.dataset.path) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
  }

  function dismiss() {
    if (history.state?.modal) history.back(); // opened from the front page
    else { history.replaceState(null, "", "/"); sync(); }
  }

  document.addEventListener("click", (e) => {
    if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (dialogs.includes(e.target)) return dismiss(); // the backdrop
    const a = e.target.closest("a");
    if (!a) return;
    if (a.classList.contains("close")) { e.preventDefault(); dismiss(); }
    else if (dialogs.some((d) => d.dataset.path === a.pathname) && a.origin === location.origin) {
      e.preventDefault();
      history.pushState({ modal: true }, "", a.pathname);
      sync();
    }
  });
  for (const d of dialogs) d.addEventListener("cancel", (e) => { e.preventDefault(); dismiss(); }); // Esc
  addEventListener("popstate", sync);
  sync();
})();
