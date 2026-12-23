// "Instalar o app no celular" na entrada. No Android o Chrome avisa que dá pra
// instalar e a gente guarda esse convite pro botão; no iPhone não existe
// convite, então o botão ensina o caminho. Já instalado, o botão nem aparece.

import { onPhone } from './state.js';
import { showToast } from './controls.js';

const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
// o iPad se apresenta como Mac, mas Mac não tem tela de toque
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function initInstall() {
  const btn = document.getElementById('install-btn');
  if (!onPhone || installed()) return;
  let invite = null;

  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // o convite sai pelo nosso botão, que não some sozinho
    invite = e;
    btn.hidden = false;
  });
  addEventListener('appinstalled', () => {
    btn.hidden = true;
    showToast('Pronto! O app está na sua tela de início', { icon: 'check' });
  });
  if (isApple) btn.hidden = false;

  btn.addEventListener('click', async () => {
    if (!invite) {
      showToast('Toque em Compartilhar e depois em “Adicionar à Tela de Início”', { icon: 'download', id: 'install', holdMs: 12000 });
      return;
    }
    const e = invite;
    invite = null; // cada convite só serve uma vez; o navegador manda outro
    btn.hidden = true;
    await e.prompt();
  });
}
