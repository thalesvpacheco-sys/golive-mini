// Ata da reunião (a "Transcrição" da Toca), do jeito mais simples possível: cada navegador
// transcreve só o PRÓPRIO microfone com a Web Speech API (Chrome/Edge) e
// manda o texto pela sala. Como cada um só escuta a si mesmo, o nome de quem
// falou vem de graça. Todo mundo vai juntando as falas na memória da aba e
// pode baixar um .txt no fim — a ideia é jogar esse texto no Gemini/Claude
// pra montar a ata. Nada fica guardado no servidor.
//
// No celular isso não funciona (o microfone é da chamada): quem transcreve é um
// computador da sala, ver ata-ajuda.js. Sem computador, o Android ainda tenta
// sozinho e, se não sair texto, avisa.
//
// Ligar/desligar vale pra sala inteira (o servidor avisa todo mundo), mas cada
// um só transcreve enquanto o próprio mic está ligado — mic mudo não vira texto.

import { dom, state, onPhone } from './state.js';
import { showToast } from './controls.js';
import { t, lang } from './i18n.js';
import { escapeHtml } from './participants.js';
import { stickerText } from './stickers.js';
import { helper, canHelp, cannotHelp, syncHelp, resetHelp } from './ata-ajuda.js';
import { nearBottom, toBottom, setTab, onTabChange } from './chat.js';

const ATA_MAX = 200; // linhas na tela; o .txt baixado tem todas
let ataNew = 0; // falas que chegaram enquanto você lia lá em cima

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

// No iPhone e no iPad, ligar o reconhecimento durante a chamada pode deixar a
// pessoa muda pros outros: lá nem tenta.
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const ownVoice = Boolean(SpeechRecognition) && !isApple;
const WAIT_MS = 3000; // celular: tempo pra um computador da sala se apresentar
const TRY_MS = 12_000; // tempo de fala sem nenhum texto até desistir (celular)

const tr = {
  on: false, // a sala está transcrevendo?
  onAt: 0, // desde quando
  lines: [], // { at: Date, name, text }
  recognition: null,
  running: false,
  denied: false,
  failed: false, // o navegador tem a API mas ela não funciona (ex: Brave → erro 'network')
  unheardMs: 0, // celular: quanto já falou sem sair nenhum texto
  networkErrors: 0, // erros 'network' seguidos, sem nenhuma frase no meio
  lastAta: null, // último status publicado pros outros (evita reenviar igual)
  warnedUnsupported: false,
  savedCount: 0, // quantas falas já estavam no último .txt baixado
};

export const isTranscribing = () => tr.on;

const cantAlone = () => !ownVoice || tr.denied || tr.failed;
// celular, ou navegador que não transcreve: precisa de um computador da sala
const needsHelp = () => onPhone || cantAlone();
// o computador (de outra pessoa) que está escrevendo a minha fala
function scribe() {
  const h = needsHelp() ? helper() : null;
  return h && !h.isLocal ? h : null;
}
const waited = () => Date.now() - tr.onAt >= WAIT_MS;

function shouldRun() {
  return tr.on && state.micEnabled && !cantAlone() && Boolean(state.roomId) && !(onPhone && !waited()) && !scribe();
}

// Status da MINHA transcrição pra sala ver na lista de participantes:
// 'on' = minha fala está entrando na ata; 'fail' = o navegador não transcreve
// (fala some da ata sem ninguém perceber — é isso que o selinho denuncia);
// '' = transcrição desligada ou mic mudo (não tem o que transcrever).
function ataStatus() {
  if (!tr.on) return '';
  if (cantAlone() && !scribe()) return waited() ? 'fail' : '';
  return state.micEnabled ? 'on' : '';
}

function publishAtaStatus() {
  dom.appEl.dataset.ata = tr.on ? 'on' : 'off';
  renderStatus();
  const status = ataStatus();
  const needs = tr.on && needsHelp();
  const helps = tr.on && canHelp();
  const key = `${status}|${needs}|${helps}`;
  if (key === tr.lastAta || !state.room) return;
  if (tr.lastAta === null && !tr.on) return; // entrou com a ata desligada: nada a dizer
  tr.lastAta = key;
  state.room.localParticipant.setAttributes({ ata: status, ataPrecisa: needs ? '1' : '', ataAjuda: helps ? '1' : '' })
    .catch(() => { tr.lastAta = null; });
  // o servidor só aceita fala transcrita por outro de quem disse que precisa
  state.socket.emit('transcript-needs', { on: needs });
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
    dom.transcriptJump.querySelector('span').textContent = `Voltar pro fim · ${ataNew} ${ataNew === 1 ? 'fala nova' : 'falas novas'}`;
    dom.transcriptJump.hidden = false;
  }
}

function clearAtaNew() {
  ataNew = 0;
  dom.transcriptJump.hidden = true;
}

// lista vazia: explica o que é a ata
function renderEmptyHint() {
  const list = dom.transcriptLines;
  list.querySelector('.ata__off')?.remove();
  if (list.querySelector('.ata__line, .ata__marker')) return;
  const p = document.createElement('p');
  p.className = 'ata__off';
  p.textContent = tr.on
    ? 'As falas aparecem aqui conforme o pessoal fala, com o nome de quem falou.'
    : 'A ata está desligada. Ligue a chave aqui em cima pra transformar as falas em texto, pra todo mundo da sala.';
  list.appendChild(p);
}

function renderStatus() {
  const mine = ataStatus();
  const by = scribe();
  dom.transcriptLabel.innerHTML = !tr.on
    ? '<b>Ata desligada.</b> Nada do que for falado agora vai pra ata.'
    : mine === 'fail'
      ? '<b>Ata ligada.</b> Mas sua fala não está entrando: precisa de alguém na sala com o Chrome no computador.'
      : by
        ? `<b>Ata ligada.</b> O computador de ${escapeHtml(by.name)} escreve a sua fala.`
        : '<b>Ata ligada.</b> As falas viram texto com o nome de quem falou.';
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
      tr.unheardMs = 0;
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
      cannotHelp();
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
  syncHelp({
    on: tr.on && Boolean(state.roomId),
    lang: lang === 'en' ? 'en-US' : 'pt-BR',
    onText(peerId, text) {
      const p = state.participants.get(peerId);
      if (!p || !tr.on) return;
      addLine(p.name, text);
      state.socket.emit('transcript-line', { text, from: peerId });
    },
    onBroken: () => syncTranscription(),
  });
  publishAtaStatus();
}

// Celular sem computador na sala: o reconhecimento liga, mas costuma receber só
// silêncio. Se a pessoa falou um bom tempo e não saiu texto, avisa em vez de
// fingir que está anotando (e de ficar religando à toa).
function watchPhone() {
  if (!onPhone || !shouldRun()) { tr.unheardMs = 0; return; }
  if (state.participants.get('local')?.speaking) tr.unheardMs += 1000;
  if (tr.unheardMs < TRY_MS) return;
  tr.failed = true;
  showToast(t('transcript.failed'), { holdMs: 9000, icon: 'file-text' });
  syncTranscription();
}

function setOn(on, by) {
  if (on === tr.on) return; // reconexão do socket reenvia o estado
  tr.on = on;
  tr.onAt = Date.now();
  dom.transcriptBtn.setAttribute('aria-checked', String(on));
  dom.callTimer.closest('.pc-live')?.classList.toggle('is-ata', on);
  if (by) showToast(t(on ? 'transcript.startedBy' : 'transcript.stoppedBy', { name: by }), { icon: 'file-text' });
  // só depois de dar tempo de um computador se apresentar
  if (on) {
    setTimeout(() => {
      if (!tr.on) return;
      syncTranscription();
      if (ataStatus() !== 'fail' || tr.warnedUnsupported) return;
      tr.warnedUnsupported = true;
      showToast(t('transcript.unsupported'), { holdMs: 8000, icon: 'file-text' });
    }, WAIT_MS + 50);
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
  a.download = `ata-${state.roomId}-${date}-${pad(start.getHours())}${pad(start.getMinutes())}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  tr.savedCount = lines.length;
}

export function initTranscript() {
  // a chave liga/desliga pra sala toda (o servidor avisa todo mundo)
  dom.transcriptBtn.onclick = () => {
    if (!tr.on) setTab('ata'); // quem liga já vê a ata
    state.socket.emit('transcript-toggle', { on: !tr.on });
  };
  dom.transcriptDownloadBtn.onclick = downloadTranscript;
  dom.transcriptLines.addEventListener('scroll', () => { if (nearBottom(dom.transcriptLines)) clearAtaNew(); }, { passive: true });
  dom.transcriptJump.addEventListener('click', () => { toBottom(dom.transcriptLines, true); clearAtaNew(); });
  onTabChange((tab) => { if (tab === 'ata') requestAnimationFrame(() => { if (!ataNew) toBottom(dom.transcriptLines); }); });
  renderStatus();
  renderEmptyHint();
  setInterval(watchPhone, 1000);
  // fechar a aba com ata não baixada: o navegador pergunta antes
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
    addLine(name || state.participants.get(peerId)?.name || '?', text, peerId === state.myId);
  });
  // caiu e voltou: o servidor esqueceu quem precisa de ajuda (depois do join-room)
  state.socket.on('transcript-state', () => state.socket.emit('transcript-needs', { on: tr.on && needsHelp() }));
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
  tr.unheardMs = 0;
  resetHelp();
  tr.lastAta = null;
  dom.appEl.dataset.ata = 'off';
  dom.transcriptBtn.setAttribute('aria-checked', 'false');
  dom.transcriptDownloadBtn.disabled = true;
  dom.callTimer.closest('.pc-live')?.classList.remove('is-ata');
  renderStatus();
  renderEmptyHint();
}
