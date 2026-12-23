// Chat da sala e as abas Chat / Ata. Mensagens só existem na memória da aba:
// sem histórico, sem servidor guardando nada.
//
// Regra da rolagem: a lista só desce sozinha se você já estava lá embaixo (ou
// se a mensagem é sua). Se você subiu pra ler, nada te puxa: aparece o botão
// "N mensagens novas". E a lista guarda no máximo 300 mensagens, pra uma
// reunião longa não deixar a página pesada.

import { dom, state } from './state.js';
import { escapeHtml } from './participants.js';
import { isPanelOpen, onPanelsChange } from './panels.js';
import { playSound } from './sounds.js';
import { STICKERS, parseSticker, stickerToken } from './stickers.js';

const CHAT_MAX = 300;
let tab = 'chat';
let unseenBelow = 0; // chegaram enquanto você lia lá em cima

export const nearBottom = (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 56;
// sem animação: animado, a próxima mensagem chegaria "no meio do caminho"
export const toBottom = (el, smooth) => el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });

const hhmm = (d = new Date()) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;

export const currentTab = () => tab;
const chatVisible = () => isPanelOpen('chat') && tab === 'chat' && dom.appEl.classList.contains('active');

export function appendChatMessage({ name, text, own }) {
  const box = dom.chatMessages;
  if (!box) return;
  const stick = own || nearBottom(box);
  const el = document.createElement('div');
  el.className = own ? 'msg msg--me' : 'msg';
  const fig = parseSticker(text);
  const body = fig
    ? `<img class="msg__fig" src="${fig.src}" alt="${escapeHtml(fig.alt)}" title="${escapeHtml(fig.alt)}" width="120" height="120" loading="lazy">`
    : `<p class="msg__text">${escapeHtml(text)}</p>`;
  if (fig) el.classList.add('msg--fig');
  el.innerHTML = `<div class="msg__meta">${own ? '' : `<span class="msg__who">${escapeHtml(name || '')}</span>`}<span class="msg__time">${hhmm()}</span></div>${body}`;
  // só anima se está à vista: escondida, a animação tocaria toda junta ao abrir
  if (chatVisible()) {
    el.classList.add('is-new');
    el.addEventListener('animationend', () => el.classList.remove('is-new'), { once: true });
  }
  box.append(el);
  while (box.children.length > CHAT_MAX) box.firstElementChild.remove();
  if (stick) {
    toBottom(box);
  } else if (!own) {
    unseenBelow++;
    dom.chatJump.querySelector('span').textContent = unseenBelow === 1 ? '1 mensagem nova' : `${unseenBelow} mensagens novas`;
    dom.chatJump.hidden = false;
  }
  if (!own && !chatVisible()) {
    playSound('chat');
    state.unreadChat++;
    renderUnread();
  }
}

export function renderUnread() {
  const n = state.unreadChat;
  document.querySelectorAll('.js-unread').forEach((el) => { el.textContent = n; el.hidden = !n; });
  document.querySelectorAll('.js-unread-tab').forEach((el) => { el.textContent = n; el.hidden = !n || tab === 'chat'; });
}

function clearUnseen() {
  unseenBelow = 0;
  dom.chatJump.hidden = true;
}

// listeners de quem precisa saber da troca de aba (a ata rola pro fim)
const tabListeners = new Set();
export const onTabChange = (fn) => tabListeners.add(fn);

export function setTab(next) {
  tab = next;
  dom.tabChat.setAttribute('aria-selected', String(tab === 'chat'));
  dom.tabAta.setAttribute('aria-selected', String(tab === 'ata'));
  dom.paneChat.hidden = tab !== 'chat';
  dom.paneAta.hidden = tab !== 'ata';
  if (chatVisible()) {
    state.unreadChat = 0;
    clearUnseen();
    requestAnimationFrame(() => toBottom(dom.chatMessages));
  }
  tabListeners.forEach((fn) => fn(tab));
  renderUnread();
}

export function clearChat() {
  if (dom.chatMessages) dom.chatMessages.innerHTML = '';
  clearUnseen();
  state.unreadChat = 0;
  renderUnread();
}

export function initChat({ onSend }) {
  dom.chatMessages.addEventListener('scroll', () => { if (nearBottom(dom.chatMessages)) clearUnseen(); }, { passive: true });
  dom.chatJump.addEventListener('click', () => { toBottom(dom.chatMessages, true); clearUnseen(); });
  dom.tabChat.addEventListener('click', () => setTab('chat'));
  dom.tabAta.addEventListener('click', () => setTab('ata'));
  // figurinhas: a grade abre em cima da caixa de mensagem
  const figs = document.getElementById('figs');
  const figBtn = document.getElementById('fig-btn');
  const setFigs = (open) => {
    if (open && !figs.childElementCount) {
      figs.innerHTML = `<p class="figs__head">Figurinhas</p><div class="figs__grid">${STICKERS.map((s) => `<button type="button" class="figs__item" data-fig="${s.id}" title="${escapeHtml(s.alt)}"><img src="${s.src}" alt="${escapeHtml(s.alt)}" width="72" height="72"></button>`).join('')}</div>`;
    }
    figs.hidden = !open;
    figBtn.setAttribute('aria-expanded', String(open));
  };
  figBtn.addEventListener('click', () => setFigs(figs.hidden));
  figs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fig]');
    if (!b) return;
    onSend(stickerToken(b.dataset.fig));
    setFigs(false);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!figs.hidden && !e.target.closest('#figs, #fig-btn')) setFigs(false);
  });
  figs.addEventListener('keydown', (e) => { if (e.key === 'Escape') { setFigs(false); figBtn.focus(); } });

  dom.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = dom.chatInput.value.trim();
    if (!text) return;
    onSend(text);
    dom.chatInput.value = '';
  });
  // abriu o painel com o chat na frente: zera o contador
  onPanelsChange(() => {
    if (chatVisible()) {
      state.unreadChat = 0;
      renderUnread();
      requestAnimationFrame(() => { if (!unseenBelow) toBottom(dom.chatMessages); });
    }
  });
}
