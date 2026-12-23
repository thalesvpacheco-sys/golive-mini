// Estado dos painéis (Pessoas e Chat/Ata) num lugar só.
//
// O JS daqui só liga e desliga `data-people` / `data-chat` no #app — quem
// traduz isso em layout é o CSS:
//   computador (≥ 1100) → colunas que abrem e fecham, as duas juntas se quiser
//   tablet (600–1099)   → gaveta por cima do palco, uma de cada vez
//   celular (< 600)     → folha que sobe de baixo, uma de cada vez

import { dom, bp } from './state.js';
import { requestLayout } from './layout.js';

const listeners = new Set();
export const onPanelsChange = (fn) => listeners.add(fn);

export function isPanelOpen(name) {
  return dom.appEl.dataset[name] === 'open';
}

export function setPanel(name, open) {
  // fora do computador, abrir um painel fecha o outro (ocupam o mesmo lugar)
  if (open && bp() !== 'desk') {
    dom.appEl.dataset[name === 'chat' ? 'people' : 'chat'] = 'closed';
  }
  dom.appEl.dataset[name] = open ? 'open' : 'closed';
  sync();
}

export function togglePanel(name) {
  setPanel(name, !isPanelOpen(name));
}

export function closePanels() {
  dom.appEl.dataset.people = 'closed';
  dom.appEl.dataset.chat = 'closed';
  sync();
}

// Estado inicial: no computador o chat nasce aberto (e Pessoas também, se
// couber: ≥ 1280); no tablet e no celular nasce tudo fechado, senão o painel
// cobriria a reunião assim que alguém entra.
export function resetPanels() {
  const desk = bp() === 'desk';
  dom.appEl.dataset.people = desk && window.innerWidth >= 1280 ? 'open' : 'closed';
  dom.appEl.dataset.chat = desk ? 'open' : 'closed';
  sync();
}

// girou o tablet ou mudou o tamanho da janela de aparelho: se as duas
// estavam abertas e agora não cabem, fica só o chat
export function fitPanels() {
  if (bp() !== 'desk' && isPanelOpen('people') && isPanelOpen('chat')) dom.appEl.dataset.people = 'closed';
  sync();
}

function sync() {
  dom.peopleBtn.setAttribute('aria-pressed', String(isPanelOpen('people')));
  dom.chatBtn.setAttribute('aria-pressed', String(isPanelOpen('chat')));
  listeners.forEach((fn) => fn());
  requestLayout();
  setTimeout(requestLayout, 400); // depois da animação da coluna
}
