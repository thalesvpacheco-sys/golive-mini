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
import { t, lang, ready as i18nReady } from './i18n.js';

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

const tr = {
  on: false, // a sala está transcrevendo?
  lines: [], // { at: Date, name, text }
  recognition: null,
  running: false,
  denied: false,
  failed: false, // o navegador tem a API mas ela não funciona (ex: Brave → erro 'network')
  networkErrors: 0, // erros 'network' seguidos, sem nenhuma frase no meio
  lastAta: null, // último status publicado pros outros (evita reenviar igual)
  warnedUnsupported: false,
  savedCount: 0, // quantas falas já estavam no último .txt baixado
};

export const isTranscribing = () => tr.on;

function shouldRun() {
  return tr.on && state.micEnabled && Boolean(SpeechRecognition) && !tr.denied && !tr.failed && Boolean(state.roomId);
}

// Status da MINHA transcrição pra sala ver na lista de participantes:
// 'on' = minha fala está entrando na ata; 'fail' = o navegador não transcreve
// (fala some da ata sem ninguém perceber — é isso que o selinho denuncia);
// '' = transcrição desligada ou mic mudo (não tem o que transcrever).
function ataStatus() {
  if (!tr.on) return '';
  if (!SpeechRecognition || tr.denied || tr.failed) return 'fail';
  return state.micEnabled ? 'on' : '';
}

function publishAtaStatus() {
  dom.appEl.dataset.ata = tr.on ? 'on' : 'off';
  const status = ataStatus();
  if (status === tr.lastAta || !state.room) return;
  tr.lastAta = status;
  state.room.localParticipant.setAttributes({ ata: status }).catch(() => { tr.lastAta = null; });
}

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// painel ao vivo: mostra exatamente o que vai pro .txt (só frases finais)
function renderLine(line) {
  const list = dom.transcriptLines;
  // só rola pro fim se a pessoa já estava lá embaixo (deixa ler o que passou)
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  const li = document.createElement('li');
  if (line.marker) {
    li.className = 'transcript-marker';
    li.textContent = `${line.marker} · ${hhmm(line.at)}`;
  } else {
    li.className = 'transcript-line' + (line.own ? ' own' : '') + (line.chat ? ' chat' : '');
    const parts = [['tl-time', hhmm(line.at)], ['tl-name', line.name], ['tl-text', line.text]];
    if (line.chat) parts.splice(1, 0, ['tl-tag', t('transcript.chatTag')]);
    for (const [cls, txt] of parts) {
      const span = document.createElement('span');
      span.className = cls;
      span.textContent = txt;
      li.appendChild(span);
    }
  }
  list.appendChild(li);
  if (atBottom) list.scrollTop = list.scrollHeight;
}

function pushLine(line) {
  tr.lines.push(line);
  renderLine(line);
}

function addLine(name, text, own = false, chat = false) {
  pushLine({ at: new Date(), name, text, own, chat });
  dom.transcriptDownloadBtn.disabled = false;
}

// Mensagem do chat entra na ata junto com as falas (link e decisão digitada
// também são parte da reunião) — só enquanto a transcrição está ligada.
export function recordChat({ name, text, own = false }) {
  if (tr.on) addLine(name, text, own, true);
}

export function isTranscriptView() {
  return dom.chatPanel.dataset.view === 'transcript';
}

export function setPanelView(view) {
  dom.chatPanel.dataset.view = view;
  dom.chatPanel.querySelectorAll('.panel-tab').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.view === view));
  });
  if (view === 'chat') {
    // mensagens que chegaram enquanto a aba de transcrição estava na frente
    state.unreadChat = 0;
    dom.chatBadge.hidden = true;
  }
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
      tr.networkErrors = 0;
      addLine(state.myName, text, true);
      state.socket.emit('transcript-line', { text });
    }
  };

  rec.onerror = (event) => {
    // 'no-speech' e 'aborted' são normais (silêncio / a gente mesmo parou)
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      tr.denied = true;
      showToast(t('transcript.denied'), { holdMs: 6000 });
      publishAtaStatus();
    } else if (event.error === 'language-not-supported' || (event.error === 'network' && ++tr.networkErrors >= 3)) {
      // Brave, Opera, Chromium sem chave do Google: a API existe mas toda
      // tentativa falha com 'network'. Antes ficava religando calado pra
      // sempre; 3 seguidos sem nenhuma frase no meio = não vai funcionar.
      tr.failed = true;
      showToast(t('transcript.failed'), { holdMs: 9000 });
      publishAtaStatus();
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
  publishAtaStatus();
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
  if (on) pushLine({ at: new Date(), marker: t('transcript.markerOn') });
  else if (tr.lines.length) pushLine({ at: new Date(), marker: t('transcript.markerOff') });
  syncTranscription();
}

const speechCount = () => tr.lines.filter((l) => !l.marker).length;
// tem fala que ainda não foi pra nenhum .txt? (evita baixar duas vezes e
// perguntar ao fechar a aba quando já está tudo salvo)
const hasUnsaved = () => speechCount() > tr.savedCount;

function downloadTranscript() {
  const lines = tr.lines.filter((l) => !l.marker);
  if (!lines.length) return showToast(t('transcript.empty'));
  const start = lines[0].at;
  const date = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
  const header = t('transcript.header', { room: state.roomId, date }) + '\n\n';
  const body = tr.lines
    .map((l) => {
      if (l.marker) return `--- ${l.marker} (${hhmm(l.at)}) ---`;
      return `[${hhmm(l.at)}] ${l.name}${l.chat ? ` (${t('transcript.chatTag')})` : ''}: ${l.text}`;
    })
    .join('\n');
  const blob = new Blob([header + body + '\n'], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `transcricao-${state.roomId}-${date}-${pad(start.getHours())}${pad(start.getMinutes())}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  tr.savedCount = lines.length;
}

export function initTranscript() {
  dom.transcriptBtn.onclick = () => {
    // quem liga já vê a aba da transcrição
    if (!tr.on) setPanelView('transcript');
    state.socket.emit('transcript-toggle', { on: !tr.on });
  };
  dom.chatPanel.querySelectorAll('.panel-tab').forEach((b) => {
    b.onclick = () => setPanelView(b.dataset.view);
  });
  i18nReady.then(() => { dom.transcriptLines.dataset.empty = t('transcript.emptyHint'); });
  dom.transcriptDownloadBtn.onclick = downloadTranscript;
  // fechar a aba com transcrição não baixada: o navegador pergunta antes
  window.addEventListener('beforeunload', (e) => {
    if (state.roomId && hasUnsaved()) e.preventDefault();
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
  if (hasUnsaved()) downloadTranscript();
  state.socket.removeAllListeners('transcript-state');
  state.socket.removeAllListeners('transcript-line');
  tr.on = false;
  syncTranscription(); // para o reconhecimento
  tr.lines = [];
  tr.savedCount = 0;
  dom.transcriptLines.innerHTML = '';
  setPanelView('chat');
  tr.denied = false;
  tr.failed = false;
  tr.networkErrors = 0;
  tr.lastAta = null;
  dom.appEl.dataset.ata = 'off';
  dom.transcriptBtn.classList.remove('is-on');
  dom.transcriptBtn.setAttribute('aria-pressed', 'false');
  dom.transcriptDownloadBtn.disabled = true;
  dom.callTimer.classList.remove('transcribing');
}
