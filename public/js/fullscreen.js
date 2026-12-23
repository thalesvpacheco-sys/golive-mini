// Tela cheia no palco. Usa a tela cheia de verdade do navegador quando ele
// deixa; onde não deixa (iPhone), o palco cobre a página inteira do mesmo jeito.
// Na tela cheia aparece uma barrinha em cima (mic, mão, joinha, sair) que some
// quando o mouse para.
//
// A Fullscreen API só desenha o que está DENTRO do elemento em tela cheia, por
// isso os avisos (que moram fora do palco, pra aparecer também na entrada)
// entram no palco enquanto ela durar e voltam pro lugar depois.

import { dom } from './state.js';
import { requestLayout } from './layout.js';

let full = false;
let real = false; // a tela cheia do navegador pegou?
let idleTimer = null;
const touch = matchMedia('(hover: none)').matches;
const toastAnchor = document.createComment('toasts-anchor');

export const isFull = () => full;

export function enterFull() {
  if (full) return;
  full = true;
  dom.appEl.classList.add('is-full');
  dom.stage.requestFullscreen?.().then(() => { real = true; }).catch(() => {});
  wake();
  setTimeout(requestLayout, 30);
}

export function exitFull() {
  if (!full) return;
  full = false;
  dom.appEl.classList.remove('is-full');
  dom.stage.classList.remove('is-idle');
  clearTimeout(idleTimer);
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  real = false;
  setTimeout(requestLayout, 30);
}

export function toggleFullscreen() {
  if (full) exitFull();
  else enterFull();
}

// mexeu o mouse: a barrinha volta; parado 2,5 s, some (no toque fica sempre)
export function wake() {
  dom.stage.classList.remove('is-idle');
  clearTimeout(idleTimer);
  const overlay = full || dom.stage.classList.contains('is-popout');
  if (overlay && !touch) idleTimer = setTimeout(() => dom.stage.classList.add('is-idle'), 2500);
}

export function initFullscreen() {
  dom.toastLayer.after(toastAnchor);
  document.addEventListener('fullscreenchange', () => {
    const inStage = document.fullscreenElement === dom.stage;
    if (inStage) {
      dom.stage.appendChild(dom.toastLayer);
    } else {
      toastAnchor.after(dom.toastLayer);
      // Esc do navegador (ou o F11 dele) tirou da tela cheia de verdade
      if (real) { real = false; exitFull(); }
    }
  });
  dom.stage.addEventListener('pointermove', () => wake());
  dom.exitFullBtn.addEventListener('click', () => exitFull());
}
