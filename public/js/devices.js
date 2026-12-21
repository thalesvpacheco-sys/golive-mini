// Escolher microfone, câmera e saída de som (a setinha ao lado do mic).
//
// A troca é do próprio LiveKit (room.switchActiveDevice): com o mic ou a
// câmera ligados ele troca na hora; desligados, guarda a escolha pra quando
// ligar. A saída de som vale pra voz E pro som da tela compartilhada.
// A escolha fica salva no navegador e volta na próxima chamada.

import { dom, state } from './state.js';
import { showToast } from './controls.js';
import { t } from './i18n.js';

const { Room } = window.LivekitClient;

const KEY = 'golive-devices';
const KINDS = ['audioinput', 'videoinput', 'audiooutput'];
const LABEL_KEY = { audioinput: 'devices.mic', videoinput: 'devices.cam', audiooutput: 'devices.speaker' };

// Safari e Firefox não deixam escolher a saída de som de um <audio>
export const canPickOutput = () => 'setSinkId' in HTMLMediaElement.prototype;

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch (e) {
    return {};
  }
}

function savePref(kind, deviceId) {
  const all = loadPrefs();
  all[kind] = deviceId;
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) {}
}

// Aparelhos salvos que ainda estão plugados, pra passar ao Room na entrada.
// Aparelho que sumiu (fone desconectado) fica de fora: pedir um que não existe
// fazia o mic falhar em vez de cair no padrão.
export async function savedDevices() {
  const prefs = loadPrefs();
  let present = [];
  try {
    present = await navigator.mediaDevices.enumerateDevices();
  } catch (e) {
    return {};
  }
  const out = {};
  KINDS.forEach((kind) => {
    const id = prefs[kind];
    if (!id || (kind === 'audiooutput' && !canPickOutput())) return;
    if (present.some((d) => d.kind === kind && d.deviceId === id)) out[kind] = id;
  });
  return out;
}

const selectOf = (kind) => document.getElementById(`device-${kind}`);

async function render() {
  const prefs = loadPrefs();
  let missingLabels = false;
  dom.deviceOutputField.hidden = !canPickOutput();

  await Promise.all(KINDS.map(async (kind) => {
    if (kind === 'audiooutput' && !canPickOutput()) return;
    const select = selectOf(kind);
    // false = não pede permissão só pra listar (isso abriria o pedido do navegador)
    const list = await Room.getLocalDevices(kind, false).catch(() => []);
    const usable = list.filter((d) => d.deviceId);
    select.innerHTML = '';
    if (!usable.length) {
      const opt = new Option(t('devices.none'), '');
      opt.disabled = true;
      select.append(opt);
      select.disabled = true;
      return;
    }
    select.disabled = false;
    usable.forEach((d, i) => {
      if (!d.label) missingLabels = true;
      select.append(new Option(d.label || `${t(LABEL_KEY[kind])} ${i + 1}`, d.deviceId));
    });
    const current = state.room?.getActiveDevice(kind) || prefs[kind] || 'default';
    select.value = usable.some((d) => d.deviceId === current) ? current : usable[0].deviceId;
  }));

  // sem permissão de mic/câmera ainda, o navegador esconde o nome dos aparelhos
  dom.devicesNote.hidden = !missingLabels;
}

async function onPick(e) {
  const select = e.target;
  const kind = select.dataset.kind;
  const deviceId = select.value;
  if (!kind || !deviceId || !state.room) return;
  try {
    await state.room.switchActiveDevice(kind, deviceId);
    savePref(kind, deviceId);
  } catch (err) {
    console.warn('Não deu pra trocar o aparelho.', err);
    showToast(t('devices.failed'), { holdMs: 5000 });
    render();
  }
}

export function initDevices() {
  dom.devicesPicker.addEventListener('toggle', (e) => {
    if (e.newState === 'open') render();
  });
  dom.devicesPicker.addEventListener('change', onPick);
  // plugou/desplugou um fone com o popover aberto: atualiza a lista
  navigator.mediaDevices?.addEventListener?.('devicechange', () => {
    if (dom.devicesPicker.matches(':popover-open')) render();
  });
}
