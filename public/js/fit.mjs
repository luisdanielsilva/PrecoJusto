// Make a block exactly fill the screen between where it starts and the tab bar, so nothing needs scrolling
// (Digitalizar and Fotografar etiqueta: the camera takes whatever space is left).
export function fitToScreen(box) {
  const top = box.getBoundingClientRect().top + window.scrollY;
  box.style.height = `calc(100dvh - ${Math.round(top)}px - var(--nav-h) - env(safe-area-inset-bottom) - 12px)`;
}
