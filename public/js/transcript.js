// Transcrição da chamada, do jeito mais simples possível: cada navegador
// transcreve só o PRÓPRIO microfone com a Web Speech API (Chrome/Edge) e
// manda o texto pela sala. Como cada um só escuta a si mesmo, o nome de quem
// falou vem de graça. Todo mundo vai juntando as falas na memória da aba e
// pode baixar um .txt no fim — a ideia é jogar esse texto no Gemini/Claude
// pra fazer um resumo. Nada fica guardado no servidor.
//
// Ligar/desligar vale pra sala inteira (o servidor avisa todo mundo), mas cada
// um só transcreve enquanto o próprio mic está ligado — mic mudo não vira texto.

import { dom, state } from './state.js';
import { showToast } from './controls.js';
import { t, tx, lang } from './i18n.js';
import { stickerText } from './stickers.js';
import { nearBottom, toBottom, setTab, onTabChange } from './chat.js';

const ATA_MAX = 200; // linhas na tela; o .txt baixado tem todas
let ataNew = 0; // falas que chegaram enquanto você lia lá em cima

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
  renderStatus();
  const status = ataStatus();
  if (status === tr.lastAta || !state.room) return;
  tr.lastAta = status;
  state.room.localParticipant.setAttributes({ ata: status }).catch(() => { tr.lastAta = null; });
}

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// painel ao vivo: mostra exatamente o que vai pro .txt (só frases finais).
// Mesma regra do chat: só desce sozinho se você já estava no fim.
function renderLine(line) {
  const list = dom.transcriptLines;
  const stick = nearBottom(list);
  list.querySelector('.ata__off')?.remove();
  const p = document.createElement('p');
  if (line.marker) {
    p.className = 'ata__marker';
    p.textContent = `${line.marker} · ${hhmm(line.at)}`;
  } else {
    p.className = 'ata__line' + (line.own ? ' is-own' : '') + (line.chat ? ' is-chat' : '');
    const time = document.createElement('time');
    time.textContent = hhmm(line.at);
    const who = document.createElement('b');
    who.textContent = `${line.name}${line.chat ? ` (${t('transcript.chatTag')})` : ''}:`;
    p.append(time, who, ` ${line.text}`);
  }
  list.appendChild(p);
  const rows = list.querySelectorAll('.ata__line, .ata__marker');
  if (rows.length > ATA_MAX) {
    for (let i = 0; i < rows.length - ATA_MAX; i++) rows[i].remove();
    dom.transcriptOlder.hidden = false;
  }
  if (stick) {
    toBottom(list);
  } else if (!line.marker) {
    ataNew++;
    dom.transcriptJump.querySelector('span').textContent = tx(`Voltar pro fim · ${ataNew} ${ataNew === 1 ? 'fala nova' : 'falas novas'}`, `Back to the end · ${ataNew} new ${ataNew === 1 ? 'line' : 'lines'}`);
    dom.transcriptJump.hidden = false;
  }
}

function clearAtaNew() {
  ataNew = 0;
  dom.transcriptJump.hidden = true;
}

// lista vazia: explica o que é a transcrição
function renderEmptyHint() {
  const list = dom.transcriptLines;
  list.querySelector('.ata__off')?.remove();
  if (list.querySelector('.ata__line, .ata__marker')) return;
  const p = document.createElement('p');
  p.className = 'ata__off';
  p.textContent = tr.on
    ? tx('As falas aparecem aqui conforme a galera fala, com o nome de quem falou.', 'Speech shows up here as people talk, with the name of who said it.')
    : tx('A transcrição está desligada. Ligue a chave aqui em cima pra transformar as falas em texto, pra todo mundo da sala.', 'Transcript is off. Flip the switch above to turn speech into text for everyone in the room.');
  list.appendChild(p);
}

function renderStatus() {
  const mine = ataStatus();
  dom.transcriptLabel.innerHTML = tr.on
    ? (mine === 'fail'
      ? tx('<b>Transcrição ligada.</b> Mas seu navegador não transcreve: sua fala não entra. Use Chrome ou Edge.', "<b>Transcript on.</b> But your browser can't transcribe: your speech won't be included. Use Chrome or Edge.")
      : tx('<b>Transcrição ligada.</b> As falas viram texto com o nome de quem falou.', '<b>Transcript on.</b> Speech becomes text with the name of who said it.'))
    : tx('<b>Transcrição desligada.</b> Nada do que for falado agora entra.', '<b>Transcript off.</b> Nothing said now gets written down.');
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
  if (tr.on) addLine(name, stickerText(text), own, true);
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
  dom.transcriptBtn.setAttribute('aria-checked', String(on));
  dom.callTimer.closest('.gl-live')?.classList.toggle('is-ata', on);
  if (by) showToast(t(on ? 'transcript.startedBy' : 'transcript.stoppedBy', { name: by }), { icon: 'file-text' });
  if (on && !SpeechRecognition && !tr.warnedUnsupported) {
    tr.warnedUnsupported = true;
    showToast(t('transcript.unsupported'), { holdMs: 8000, icon: 'file-text' });
  }
  if (on) pushLine({ at: new Date(), marker: t('transcript.markerOn') });
  else if (tr.lines.length) pushLine({ at: new Date(), marker: t('transcript.markerOff') });
  renderEmptyHint();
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
  a.download = `${tx('transcricao', 'transcript')}-${state.roomId}-${date}-${pad(start.getHours())}${pad(start.getMinutes())}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  tr.savedCount = lines.length;
}

export function initTranscript() {
  // a chave liga/desliga pra sala toda (o servidor avisa todo mundo)
  dom.transcriptBtn.onclick = () => {
    if (!tr.on) setTab('ata'); // quem liga já vê a transcrição
    state.socket.emit('transcript-toggle', { on: !tr.on });
  };
  dom.transcriptDownloadBtn.onclick = downloadTranscript;
  dom.transcriptLines.addEventListener('scroll', () => { if (nearBottom(dom.transcriptLines)) clearAtaNew(); }, { passive: true });
  dom.transcriptJump.addEventListener('click', () => { toBottom(dom.transcriptLines, true); clearAtaNew(); });
  onTabChange((tab) => { if (tab === 'ata') requestAnimationFrame(() => { if (!ataNew) toBottom(dom.transcriptLines); }); });
  renderStatus();
  renderEmptyHint();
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
  dom.transcriptLines.querySelectorAll('.ata__line, .ata__marker, .ata__off').forEach((el) => el.remove());
  dom.transcriptOlder.hidden = true;
  clearAtaNew();
  setTab('chat');
  tr.denied = false;
  tr.failed = false;
  tr.networkErrors = 0;
  tr.lastAta = null;
  dom.appEl.dataset.ata = 'off';
  dom.transcriptBtn.setAttribute('aria-checked', 'false');
  dom.transcriptDownloadBtn.disabled = true;
  dom.callTimer.closest('.gl-live')?.classList.remove('is-ata');
  renderStatus();
  renderEmptyHint();
}
