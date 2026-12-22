// Jeito de aplicativo no celular: resposta ao toque, folhas que fecham
// arrastando pra baixo, saída animada e o teclado sem cobrir o chat.
//
// - buzz(): tremidinha curta (só Android; o iPhone ignora vibrate)
// - sheetDrag(): arrastar a alça/cabeçalho de uma folha pra baixo fecha
// - leave(): espera a animação de saída antes de esconder
// - --kb / --vvh: altura do teclado e da parte visível da tela, pro CSS
//   subir a folha do chat junto com o teclado (iPhone não encolhe a página)

import { bp, pageZoom } from './state.js';

const coarse = matchMedia('(pointer: coarse)');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

export function buzz(ms = 8) {
  // antes do primeiro toque de verdade o navegador recusa (e reclama no console)
  if (!coarse.matches || !navigator.vibrate || navigator.userActivation?.hasBeenActive === false) return;
  try { navigator.vibrate(ms); } catch { /* bloqueado pelo navegador */ }
}

const animates = () => bp() === 'mobile' && !reduced.matches;

export function leave(el, done, ms = 180) {
  clearTimeout(el._leaveT);
  if (!animates() || el.hidden) { el.classList.remove('is-leaving'); done(); return; }
  el.classList.add('is-leaving');
  el._leaveT = setTimeout(() => { el.classList.remove('is-leaving'); done(); }, ms);
}

export function cancelLeave(el) {
  clearTimeout(el._leaveT);
  el.classList.remove('is-leaving');
}

// Arrastar pra baixo a partir de `handles` (alça, cabeçalho). Passou de um
// quarto da folha ou soltou rápido: fecha. Senão volta pro lugar.
export function sheetDrag(el, handles, close) {
  if (!el) return;
  el.addEventListener('pointerdown', (e) => {
    if (bp() !== 'mobile' || e.button > 0) return;
    const z = pageZoom();
    const h = e.target.closest(handles);
    // a alça dos menus é desenho (::before): vale o toque no topo da folha
    const onTop = e.clientY - el.getBoundingClientRect().top < 28 * z;
    if ((!h || !el.contains(h)) && !onTop) return;
    if (e.target.closest('input, select, textarea')) return;
    const y0 = e.clientY;
    let dy = 0;
    let dragging = false;
    let lastY = y0;
    let lastT = performance.now();
    let v = 0;
    const move = (ev) => {
      const d = ev.clientY - y0;
      if (!dragging) {
        if (d < 6) return;
        dragging = true;
        el.style.transition = 'none';
        el.classList.add('is-dragging');
      }
      const now = performance.now();
      v = (ev.clientY - lastY) / Math.max(1, now - lastT);
      lastY = ev.clientY;
      lastT = now;
      dy = Math.max(0, d) / z;
      el.style.transform = `translateY(${dy}px)`;
      ev.preventDefault();
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      if (!dragging) return;
      // o dedo que arrastou não vale como toque no botão de baixo dele
      const swallow = (c) => { c.stopPropagation(); c.preventDefault(); };
      el.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => el.removeEventListener('click', swallow, true), 60);
      el.classList.remove('is-dragging');
      const shut = dy > Math.min(140, (el.offsetHeight / z) * 0.25) || v > 0.6;
      el.style.transition = 'transform 220ms var(--ease)';
      el.style.transform = shut ? 'translateY(105%)' : '';
      setTimeout(() => {
        if (shut) { buzz(6); close(); }
        el.style.transition = '';
        el.style.transform = '';
      }, 220);
    };
    addEventListener('pointermove', move, { passive: false });
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  });
}

function trackKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  const sync = () => {
    const z = pageZoom();
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    root.style.setProperty('--kb', `${Math.round(kb / z)}px`);
    root.style.setProperty('--vvh', `${Math.round(vv.height / z)}px`);
    root.classList.toggle('kb-open', kb > 80);
  };
  vv.addEventListener('resize', sync);
  vv.addEventListener('scroll', sync);
  sync();
}

export function initTouch() {
  // sem isso o Safari do iPhone não aplica o :active (o "afundar" do botão)
  document.addEventListener('touchstart', () => {}, { passive: true });

  // botões da barra e das abas: o ícone dá um pulinho e o aparelho treme leve
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.pc-ctl, .chip');
    if (!b || b.disabled) return;
    buzz(8);
    b.classList.remove('is-tap');
    void b.offsetWidth; // reinicia a animação se tocar de novo logo
    b.classList.add('is-tap');
    clearTimeout(b._tapT);
    b._tapT = setTimeout(() => b.classList.remove('is-tap'), 380);
  }, true);

  trackKeyboard();

  // barra do celular (e do app instalado) na cor da tela: vermelha na
  // entrada, por cima da foto do ato; branca na sala e na saída
  const meta = document.querySelector('meta[name="theme-color"]');
  const entry = document.getElementById('tela-entrada');
  const paint = () => { if (meta) meta.content = entry && !entry.hidden ? '#9C3034' : '#FFFFFF'; };
  new MutationObserver(paint).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  paint();
}
