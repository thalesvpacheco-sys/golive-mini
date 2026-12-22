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
  el.innerHTML = `<div class="msg__meta">${own ? '' : `<span class="msg__who">${escapeHtml(name || '')}</span>`}<span class="msg__time">${hhmm()}</span></div><p class="msg__text">${escapeHtml(text)}</p>`;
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
