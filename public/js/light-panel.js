// Painel "Luz da câmera": abre pelo botão de sol no seu quadro, pelo seu
// menu ou pelo Mais. Fica aberto do lado do palco (no celular, uma folha
// embaixo) pra você ver o próprio quadro mudando enquanto mexe.

import { state } from './state.js';
import { icon } from './icons.js';
import { getLight, setLight, isLightNormal, LIGHT_DEFAULT } from './camera-light.js';
import { tx } from './i18n.js';

const SLIDERS = [
  { k: 'luz', t: ['Luz', 'Light'], d: ['Diminua se a luz estoura: janela ou lâmpada atrás de você, tela clara no rosto', 'Lower it if light blows out: a window or lamp behind you, a bright screen on your face'], min: 40, max: 120, step: 2, fmt: (v) => `${v}%` },
  { k: 'claro', t: ['Segurar o claro', 'Hold highlights'], d: ['Escurece só as partes muito claras', 'Darkens only the very bright parts'], min: 0, max: 100, step: 5, fmt: (v) => (v ? `${v}%` : tx('desligado', 'off')) },
  { k: 'contraste', t: ['Contraste', 'Contrast'], d: ['Menos contraste suaviza sombra e brilho fortes', 'Less contrast softens harsh shadows and glare'], min: 60, max: 130, step: 2, fmt: (v) => `${v}%` },
];

const panel = () => document.getElementById('light-panel');

function render() {
  const el = panel();
  const L = getLight();
  let h = `<div class="pmenu__head"><span class="light__ico">${icon('sun')}</span><b>${tx('Luz da câmera', 'Camera light')}</b><button type="button" class="gl-btn gl-btn--ghost gl-btn--icon" data-light-close aria-label="${tx('Fechar', 'Close')}">${icon('x')}</button></div>`;
  if (!state.camEnabled) {
    h += `<p class="light__off">${tx('Ligue a câmera pra ajustar a luz. O ajuste fica salvo pras próximas chamadas.', 'Turn on your camera to adjust the light. It stays saved for your next calls.')}</p>
      <div class="light__foot"><button type="button" class="gl-btn gl-btn--primary" data-light-cam>${icon('video')}${tx('Ligar câmera', 'Turn on camera')}</button></div>`;
  } else {
    h += SLIDERS.map((s) => `<div class="light__row">
        <label for="light-${s.k}"><span>${tx(...s.t)}</span><span class="num" id="light-${s.k}-v">${s.fmt(L[s.k])}</span></label>
        <input type="range" id="light-${s.k}" data-k="${s.k}" min="${s.min}" max="${s.max}" step="${s.step}" value="${L[s.k]}">
        <small>${tx(...s.d)}</small>
      </div>`).join('');
    h += `<div class="light__foot"><span class="light__note">${tx('Muda o que todo mundo vê', 'Changes what everyone sees')}</span><button type="button" class="gl-btn gl-btn--secondary" data-light-reset ${isLightNormal() ? 'disabled' : ''}>${icon('rotate-ccw')}${tx('Voltar ao normal', 'Reset')}</button></div>`;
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
