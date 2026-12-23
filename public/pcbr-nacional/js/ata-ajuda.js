// A ata de quem está no celular, transcrita por um computador da sala.
//
// No celular o reconhecimento de voz e a chamada disputam o mesmo microfone, e
// a fala some. Mas o computador já recebe a voz de todo mundo pela chamada, e o
// Chrome de computador (135+) sabe transcrever esse áudio. Então:
//   - quem não consegue se transcrever publica ataPrecisa=1;
//   - quem consegue transcrever os outros publica ataAjuda=1;
//   - entre os que ajudam, UM faz o trabalho: o de menor identidade. Todos
//     chegam à mesma conta sozinhos, e se ele sair o próximo assume.

import { state, onPhone } from './state.js';

// Só o Chrome do Google: navegador que ignore a faixa de áudio ouviria o
// microfone do próprio computador e poria a fala no nome da pessoa errada.
const brands = navigator.userAgentData?.brands || [];
const chrome = brands.find((b) => b.brand === 'Google Chrome');
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
export const hearsTracks = Boolean(Recognition) && !onPhone && !navigator.userAgentData?.mobile && Number(chrome?.version) >= 135;

const MAX_FAILS = 3; // erros seguidos, sem nenhuma frase no meio
let broken = false; // este computador tentou e não conseguiu
let fails = 0;
const sessions = new Map(); // peerId -> sessão de reconhecimento

export const canHelp = () => hearsTracks && !broken;
export const cannotHelp = () => { broken = true; };
export const resetHelp = () => { broken = false; fails = 0; };

// quem está transcrevendo os celulares agora: { id, name, isLocal } ou null
export function helper() {
  const able = [...state.participants.values()]
    .filter((p) => (p.isLocal ? canHelp() : p.ataAjuda))
    .map((p) => ({ id: p.isLocal ? state.myId : p.peerId, name: p.name, isLocal: p.isLocal }));
  return able.sort((a, b) => (a.id < b.id ? -1 : 1))[0] || null;
}

function open(peerId, track, { lang, onText, onBroken }) {
  const s = { track, wanted: true, rec: new Recognition() };
  const { rec } = s;
  rec.continuous = true;
  rec.interimResults = false;
  rec.lang = lang;
  rec.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const text = event.results[i].isFinal && event.results[i][0].transcript.trim();
      if (text) { fails = 0; onText(peerId, text); }
    }
  };
  rec.onerror = (event) => {
    if (event.error === 'no-speech' || event.error === 'aborted') return;
    if (++fails < MAX_FAILS || broken) return;
    broken = true; // passa a vez pro próximo computador
    onBroken();
  };
  // o Chrome encerra sozinho no silêncio ou depois de uns minutos: reabre
  const start = () => {
    if (!s.wanted) return;
    try {
      rec.start(track);
    } catch (e) { // a faixa ainda não está pronta: tenta de novo, sem insistir pra sempre
      if (++fails < MAX_FAILS) setTimeout(start, 1000);
      else if (!broken) { broken = true; onBroken(); }
    }
  };
  rec.onend = () => { if (s.wanted) setTimeout(start, 200); };
  start();
  return s;
}

function close(peerId) {
  const s = sessions.get(peerId);
  if (!s) return;
  s.wanted = false;
  sessions.delete(peerId);
  try { s.rec.stop(); } catch { /* já parada */ } // stop() ainda entrega a última frase
}

// abre uma sessão pra cada celular com o microfone ligado e fecha as outras
export function syncHelp({ on, ...opts }) {
  const working = on && canHelp() && helper()?.isLocal;
  const tracks = new Map();
  if (working) {
    state.participants.forEach((p, peerId) => {
      const track = p.voiceTrack?.mediaStreamTrack;
      if (!p.isLocal && p.ataPrecisa && p.mic && track?.readyState === 'live') tracks.set(peerId, track);
    });
  }
  [...sessions].forEach(([peerId, s]) => { if (tracks.get(peerId) !== s.track) close(peerId); });
  tracks.forEach((track, peerId) => { if (!sessions.has(peerId)) sessions.set(peerId, open(peerId, track, opts)); });
}
