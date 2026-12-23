// Ponto de entrada: liga os botões e inicializa a sala.
// Carregado como <script type="module"> no index.html.
// (public/pcbr-nacional/js é uma cópia própria destes módulos, com a cara
// do partido: mexer aqui não muda nada lá.)

import { dom, state, bp } from './state.js';
import { hydrateIcons } from './icons.js';
import { toggleMic, toggleCamera, toggleHand, spawnPointerPing, renderBar } from './controls.js';
import { initDevices } from './devices.js';
import { toggleScreenShare } from './screen-share.js';
import { initUserMenu, openUserMenu, toggleHideSelf } from './user-menu.js';
import { initRoom } from './room.js';
import { initChat, appendChatMessage } from './chat.js';
import { initFullscreen } from './fullscreen.js';
import { initShortcuts } from './shortcuts.js';
import { initLayout, videoContentRect, requestLayout } from './layout.js';
import { initPopout } from './popout.js';
import { togglePanel, setPanel, resetPanels, fitPanels, closePanels } from './panels.js';
import { initTranscript, recordChat } from './transcript.js';
import { initMeter } from './meter.js';
import { initLightPanel } from './light-panel.js';
import { initMenus, closePops, syncScrim } from './menus.js';
import { closeUserMenu } from './user-menu.js';
import { setTab } from './chat.js';
import { initTouch, sheetDrag } from './touch.js';
import { ready as i18nReady } from './i18n.js';
import { mountAnimatedGradientBackground } from './gradient-bg.js';
import { syncThemeColor } from './theme.js';

// Espera a detecção de idioma (IP -> pt/en) antes de desenhar qualquer coisa:
// os textos já nascem no idioma certo, sem trocar debaixo do usuário.
await i18nReady;
hydrateIcons();
syncThemeColor();

// Tela de entrada: o fundo que respira (íris/ciano) e o mascote. Os dois só
// rodam com a entrada à vista: dentro da sala ficariam animando escondidos.
const joinBackground = mountAnimatedGradientBackground(dom.joinSection);
let mascot = null;
if (window.lottie) {
  mascot = window.lottie.loadAnimation({
    container: document.getElementById('join-mascot'),
    renderer: 'svg',
    loop: true,
    autoplay: true,
    path: 'https://lottie.host/8cf4ba71-e5fb-44f3-8134-178c4d389417/0CCsdcgNIP.json',
  });
} else {
  console.warn('lottie-web não carregou — mascote da tela inicial fica sem animação.');
}
new MutationObserver(() => {
  if (dom.joinSection.hidden) { joinBackground.pause(); mascot?.pause(); }
  else { joinBackground.resume(); mascot?.play(); }
}).observe(dom.joinSection, { attributes: true, attributeFilter: ['hidden'] });

// Celular, iPad e navegador sem getDisplayMedia não mostram a tela: em vez de
// um botão que só diria "não dá", ele nem aparece (o Mais explica).
if (!navigator.mediaDevices?.getDisplayMedia) {
  dom.screenBtn.hidden = true;
  document.querySelector('.bar__sep')?.classList.add('is-gone');
  document.getElementById('empty-screen').hidden = true;
}

dom.micBtn.onclick = () => toggleMic();
dom.camBtn.onclick = () => toggleCamera();
dom.screenBtn.onclick = () => toggleScreenShare();
dom.handBtn.onclick = () => toggleHand();
document.getElementById('empty-cam').onclick = () => toggleCamera();
document.getElementById('empty-self').onclick = () => toggleHideSelf();
document.getElementById('empty-screen').onclick = () => toggleScreenShare();
document.querySelectorAll('[data-proxy="mic"]').forEach((b) => { b.onclick = () => toggleMic(); });
document.querySelectorAll('[data-proxy="hand"]').forEach((b) => { b.onclick = () => toggleHand(); });
// o "Baixar" da fila
dom.queueList.addEventListener('click', (e) => { if (e.target.closest('[data-lower]')) toggleHand(false); });

// apontador ao vivo: clicar na tela ampliada mostra um sinal pra todo mundo,
// na posição exata do clique — em % da IMAGEM (sem as faixas), pra cair no
// mesmo ponto em qualquer tamanho de janela.
initLayout({
  onScreenClick(e, tile) {
    const rect = videoContentRect(tile.querySelector('video'));
    const xPercent = ((e.clientX - rect.left) / rect.width) * 100;
    const yPercent = ((e.clientY - rect.top) / rect.height) * 100;
    if (xPercent < 0 || xPercent > 100 || yPercent < 0 || yPercent > 100) return;
    const sharerId = tile.dataset.peerId;
    spawnPointerPing(xPercent, yPercent, state.myName, sharerId);
    state.socket.emit('pointer', { x: xPercent, y: yPercent, sharer: sharerId === 'local' ? state.myId : sharerId });
  },
  onMore(tile, x, y) {
    openUserMenu(tile.dataset.peerId, tile.dataset.key, x, y);
  },
});

initFullscreen();
initPopout();
resetPanels();

// painéis: botões do topo (tablet e computador), "chips" (celular) e o X
dom.peopleBtn.onclick = () => togglePanel('people');
dom.chatBtn.onclick = () => {
  togglePanel('chat');
  if (dom.appEl.dataset.chat === 'open' && bp() === 'desk') dom.chatInput.focus();
};
document.querySelectorAll('[data-sheet]').forEach((b) => {
  b.onclick = () => {
    const which = b.dataset.sheet;
    if (which === 'people') { setPanel('people', true); return; }
    setTab(which);
    setPanel('chat', true);
  };
});
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => setPanel(b.dataset.close, false); });

initChat({
  onSend(text) {
    appendChatMessage({ text, own: true });
    recordChat({ name: state.myName, text, own: true });
    state.socket.emit('chat-message', { text });
  },
});

// cronômetro da chamada, a partir de state.callStartedAt (marcado ao entrar)
setInterval(() => {
  if (!state.callStartedAt) return;
  const total = Math.floor((Date.now() - state.callStartedAt) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  dom.callTimer.textContent = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}, 1000);

// mudou de aparelho (girou o tablet, redimensionou a janela): menus abertos
// fecham e os botões trocam o texto curto/longo
let lastBp = bp();
window.addEventListener('resize', () => {
  const now = bp();
  if (now === lastBp) return;
  const wasDesk = lastBp === 'desk';
  lastBp = now;
  closePops();
  closeUserMenu();
  // no computador os painéis ficam ao lado; fora dele cobrem o palco
  if (now === 'desk') resetPanels();
  else if (wasDesk) closePanels();
  else fitPanels();
  renderBar();
  syncScrim();
  requestLayout();
});

renderBar();
initMenus();
initShortcuts();
initTranscript();
initMeter();
initLightPanel({ toggleCamera });

// Celular: folhas que fecham arrastando a alça ou o cabeçalho pra baixo
initTouch();
const hidePop = (el) => () => { if (el.matches(':popover-open')) el.hidePopover(); };
sheetDrag(document.getElementById('people-panel'), '.sheet-grip, .panel__head', () => setPanel('people', false));
sheetDrag(document.getElementById('chat-panel'), '.sheet-grip, .panel__tabs', () => setPanel('chat', false));
sheetDrag(dom.moreMenu, '.menu__head', () => closePops({ instant: true }));
sheetDrag(dom.userMenu, '.pmenu__head', hidePop(dom.userMenu));
const lightEl = document.getElementById('light-panel');
sheetDrag(lightEl, '.pmenu__head', hidePop(lightEl));

initUserMenu();
initDevices();
initRoom();
