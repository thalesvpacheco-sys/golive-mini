// Atalhos de teclado (M / F / C / G / H / P / 1–9 / Esc / ?) — só valem DENTRO da sala
// e nunca enquanto alguém digita (não faz sentido "M" mutar no meio de uma
// mensagem do chat).
//
// Esc fecha o que estiver aberto, nesta ordem: menu → tela cheia → chat →
// pessoas → destaque (volta pra grade).

import { dom } from './state.js';
import { toggleMic, toggleCinemaMode } from './controls.js';
import { isPanelOpen, setPanel } from './panels.js';
import { toggleLayout, toggleStrip, exitFocus, focusNth } from './layout.js';
import { togglePopout } from './popout.js';
import { toggleFullscreen, isFull, exitFull } from './fullscreen.js';
import { closePops, openDialog, isDialogOpen } from './menus.js';
import { closeUserMenu } from './user-menu.js';

export function initShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (!dom.appEl.classList.contains('active')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    // Ctrl+P, Ctrl+1 etc. são do navegador (imprimir, trocar de aba)
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isDialogOpen()) return; // a janela aberta fecha sozinha no Esc

    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === 'Escape') {
      if (dom.userMenu.matches(':popover-open')) return closeUserMenu();
      if (closePops()) return;
      if (isFull()) return exitFull();
      if (isPanelOpen('chat')) return setPanel('chat', false);
      if (isPanelOpen('people')) return setPanel('people', false);
      exitFocus();
      return;
    }
    if (k === 'm') toggleMic();
    else if (k === 'f') toggleFullscreen();
    else if (k === 'c') toggleCinemaMode();
    else if (k === 'g') toggleLayout();
    else if (k === 'h') toggleStrip();
    else if (k === 'p') togglePopout();
    else if (k === '?') openDialog('keys');
    else if (/^[1-9]$/.test(k)) focusNth(Number(k));
  });
}
