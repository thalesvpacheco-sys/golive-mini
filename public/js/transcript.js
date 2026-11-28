// Transcrição da chamada, do jeito mais simples possível: cada navegador
// transcreve só o PRÓPRIO microfone com a Web Speech API (Chrome/Edge) e
// manda o texto pela sala. Como cada um só escuta a si mesmo, o nome de quem
// falou vem de graça. Todo mundo vai juntando as falas na memória da aba e
// pode baixar um .txt no fim — a ideia é jogar esse texto no Gemini/Claude
// pra montar a ata. Nada fica guardado no servidor.
//
// Ligar/desligar vale pra sala inteira (o servidor avisa todo mundo), mas cada
// um só transcreve enquanto o próprio mic está ligado — mic mudo não vira texto.

import { dom, state } from './state.js';
import { showToast } from './controls.js';
import { t, lang } from './i18n.js';

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

const tr = {
  on: false, // a sala está transcrevendo?
  lines: [], // { at: Date, name, text }
  recognition: null,
  running: false,
  denied: false,
  warnedUnsupported: false,
};

function shouldRun() {
  return tr.on && state.micEnabled && Boolean(SpeechRecognition) && !tr.denied && Boolean(state.roomId);
}

function addLine(name, text) {
  tr.lines.push({ at: new Date(), name, text });
  dom.transcriptDownloadBtn.disabled = false;
}

function createRecognition() {
  const rec = new SpeechRecognition();
  rec.continuous = true;
  rec.interimResults = false;
  rec.lang = lang === 'en' ? 'en-US' : 'pt-BR';

  rec.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (!result.isFinal) continue;
      const text = result[0].transcript.trim();
      if (!text) continue;
      addLine(state.myName, text);
      state.socket.emit('transcript-line', { text });
    }
  };

  rec.onerror = (event) => {
    // 'no-speech' e 'aborted' são normais (silêncio / a gente mesmo parou)
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      tr.denied = true;
      showToast(t('transcript.denied'), { holdMs: 6000 });
    } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
      console.warn('Transcrição: erro do reconhecimento de voz', event.error);
    }
  };

  // o Chrome encerra o reconhecimento sozinho depois de um tempo de silêncio
  // ou de uns minutos rodando — se ainda era pra estar ligado, reabre.
  rec.onend = () => {
    tr.running = false;
    if (shouldRun()) setTimeout(syncTranscription, 250);
  };
  return rec;
}

// liga/desliga o reconhecimento local conforme sala + mic
export function syncTranscription() {
  if (shouldRun() && !tr.running) {
    tr.recognition ??= createRecognition();
    try {
      tr.recognition.start();
      tr.running = true;
    } catch (e) {
      // start() em cima de uma sessão que ainda está fechando: o onend reabre
    }
  } else if (!shouldRun() && tr.running) {
    tr.recognition.stop();
  }
}

function setOn(on, by) {
  if (on === tr.on) return; // reconexão do socket reenvia o estado
  tr.on = on;
  dom.transcriptBtn.classList.toggle('is-on', on);
  dom.transcriptBtn.setAttribute('aria-pressed', String(on));
  dom.callTimer.classList.toggle('transcribing', on);
  if (by) showToast(t(on ? 'transcript.startedBy' : 'transcript.stoppedBy', { name: by }));
  if (on && !SpeechRecognition && !tr.warnedUnsupported) {
    tr.warnedUnsupported = true;
    showToast(t('transcript.unsupported'), { holdMs: 7000 });
  }
  if (on) tr.lines.push({ at: new Date(), marker: t('transcript.markerOn') });
  else if (tr.lines.length) tr.lines.push({ at: new Date(), marker: t('transcript.markerOff') });
  syncTranscription();
}

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

const hasSpeech = () => tr.lines.some((l) => !l.marker);

function downloadTranscript() {
  const lines = tr.lines.filter((l) => !l.marker);
  if (!lines.length) return showToast(t('transcript.empty'));
  const start = lines[0].at;
  const date = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
  const header = t('transcript.header', { room: state.roomId, date }) + '\n\n';
  const body = tr.lines
    .map((l) => (l.marker ? `--- ${l.marker} (${hhmm(l.at)}) ---` : `[${hhmm(l.at)}] ${l.name}: ${l.text}`))
    .join('\n');
  const blob = new Blob([header + body + '\n'], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `transcricao-${state.roomId}-${date}-${pad(start.getHours())}${pad(start.getMinutes())}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function initTranscript() {
  dom.transcriptBtn.onclick = () => state.socket.emit('transcript-toggle', { on: !tr.on });
  dom.transcriptDownloadBtn.onclick = downloadTranscript;
  // fechar a aba com transcrição não baixada: o navegador pergunta antes
  window.addEventListener('beforeunload', (e) => {
    if (state.roomId && hasSpeech()) e.preventDefault();
  });
}

// chamado ao entrar na sala (o socket é o mesmo entre salas, então os
// listeners são trocados aqui e removidos no resetTranscript)
export function bindTranscriptSocket() {
  state.socket.on('transcript-state', ({ on, by }) => setOn(Boolean(on), by));
  state.socket.on('transcript-line', ({ peerId, name, text }) => {
    if (!tr.on) return;
    addLine(name || state.participants.get(peerId)?.name || '?', text);
  });
}

// chamado no começo do leaveRoom (ainda com state.roomId preenchido): se teve
// fala, baixa o .txt sozinho pra ninguém perder a transcrição ao clicar em Sair
export function resetTranscript() {
  if (hasSpeech()) downloadTranscript();
  state.socket.removeAllListeners('transcript-state');
  state.socket.removeAllListeners('transcript-line');
  tr.on = false;
  syncTranscription(); // para o reconhecimento
  tr.lines = [];
  tr.denied = false;
  dom.transcriptBtn.classList.remove('is-on');
  dom.transcriptBtn.setAttribute('aria-pressed', 'false');
  dom.transcriptDownloadBtn.disabled = true;
  dom.callTimer.classList.remove('transcribing');
}
