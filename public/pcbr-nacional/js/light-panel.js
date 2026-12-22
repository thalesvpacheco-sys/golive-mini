// Painel "Luz da câmera": abre pelo botão de sol no seu quadro, pelo seu
// menu ou pelo Mais. Fica aberto do lado do palco (no celular, uma folha
// embaixo) pra você ver o próprio quadro mudando enquanto mexe.

import { state } from './state.js';
import { icon } from './icons.js';
import { getLight, setLight, isLightNormal, LIGHT_DEFAULT } from './camera-light.js';

const SLIDERS = [
  { k: 'luz', t: 'Luz', d: 'Diminua se a luz estoura: janela ou lâmpada atrás de você, tela clara no rosto', min: 40, max: 120, step: 2, fmt: (v) => `${v}%` },
  { k: 'claro', t: 'Segurar o claro', d: 'Escurece só as partes muito claras', min: 0, max: 100, step: 5, fmt: (v) => (v ? `${v}%` : 'desligado') },
  { k: 'contraste', t: 'Contraste', d: 'Menos contraste suaviza sombra e brilho fortes', min: 60, max: 130, step: 2, fmt: (v) => `${v}%` },
];

const panel = () => document.getElementById('light-panel');

function render() {
  const el = panel();
  const L = getLight();
  let h = `<div class="pmenu__head"><span class="light__ico">${icon('sun')}</span><b>Luz da câmera</b><button type="button" class="pc-btn pc-btn--ghost pc-btn--icon" data-light-close aria-label="Fechar">${icon('x')}</button></div>`;
  if (!state.camEnabled) {
    h += `<p class="light__off">Ligue a câmera pra ajustar a luz. O ajuste fica salvo pras próximas reuniões.</p>
      <div class="light__foot"><button type="button" class="pc-btn pc-btn--primary" data-light-cam>${icon('video')}Ligar câmera</button></div>`;
  } else {
    h += SLIDERS.map((s) => `<div class="light__row">
        <label for="light-${s.k}"><span>${s.t}</span><span class="num" id="light-${s.k}-v">${s.fmt(L[s.k])}</span></label>
        <input type="range" id="light-${s.k}" data-k="${s.k}" min="${s.min}" max="${s.max}" step="${s.step}" value="${L[s.k]}">
        <small>${s.d}</small>
      </div>`).join('');
    h += `<div class="light__foot"><span class="light__note">Muda o que todo mundo vê</span><button type="button" class="pc-btn pc-btn--secondary" data-light-reset ${isLightNormal() ? 'disabled' : ''}>${icon('rotate-ccw')}Voltar ao normal</button></div>`;
  }
  el.innerHTML = h;
}

export function openLightPanel() {
  const el = panel();
  if (!el) return;
  render();
  if (!el.matches(':popover-open')) el.showPopover();
}

export function initLightPanel({ toggleCamera }) {
  const el = panel();
  if (!el) return;
  el.addEventListener('input', (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    const v = +e.target.value;
    setLight({ [k]: v });
    const s = SLIDERS.find((x) => x.k === k);
    document.getElementById(`light-${k}-v`).textContent = s.fmt(v);
    const reset = el.querySelector('[data-light-reset]');
    if (reset) reset.disabled = isLightNormal();
  });
  el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-light-close]')) el.hidePopover();
    else if (e.target.closest('[data-light-reset]')) { setLight({ ...LIGHT_DEFAULT }); render(); }
    else if (e.target.closest('[data-light-cam]')) { await toggleCamera(); render(); }
  });
}
