// Idioma automático: detecta o país por IP (ela é americana, então quem
// acessa de fora do Brasil já recebe a interface em inglês, sem precisar
// mexer em nada). Guardamos a escolha no localStorage pra não bater na API
// de geolocalização toda vez que a página carrega, e pra não "piscar" de
// idioma numa reconexão.
//
// Fallback em cascata se a API de geo falhar (rede bloqueada, CORS, etc.):
// 1) navigator.language do navegador (pt-* => português, resto => inglês)
// 2) português (idioma "nativo" do app, já que a maioria dos acessos é do BR)

const STRINGS = {
  'status.disconnected': { pt: 'Não conectado', en: 'Not connected' },
  'status.reconnecting': { pt: 'Reconectando...', en: 'Reconnecting...' },
  'status.lost': { pt: 'Conexão perdida — recarregue a página', en: 'Connection lost — reload the page' },
  'status.connected': { pt: 'Conectado (sala: {room})', en: 'Connected (room: {room})' },
  'status.error': { pt: 'Erro de conexão: {detail}', en: 'Connection error: {detail}' },
  'status.connectionLost': { pt: 'Conexão perdida, tentando reconectar...', en: 'Connection lost, trying to reconnect...' },

  'aria.callTimer': { pt: 'Duração da chamada', en: 'Call duration' },
  'aria.participants': { pt: 'Ver participantes', en: 'View participants' },
  'aria.closeParticipants': { pt: 'Fechar participantes', en: 'Close participants' },

  'share.button': { pt: 'Compartilhar sala', en: 'Share room' },
  'share.copied': { pt: 'Link copiado. Manda pra galera.', en: 'Link copied. Send it to your friends.' },
  'share.manualCopy': { pt: 'Copia manual: {url}', en: 'Copy manually: {url}' },
  'share.noAudio': {
    pt: 'Tela compartilhada sem som. Pra ir com áudio, escolha uma ABA do Chrome e deixe marcado "Compartilhar áudio da aba".',
    en: 'Screen shared without sound. To include audio, pick a Chrome TAB and keep "Share tab audio" checked.',
  },
  'share.unsupported': {
    pt: 'Este navegador não compartilha tela (no celular não dá). Use o Chrome ou o Edge no computador.',
    en: "This browser can't share the screen (phones can't). Use Chrome or Edge on a computer.",
  },
  'share.systemDenied': {
    pt: 'O sistema bloqueou a captura de tela. No Mac: Ajustes do Sistema → Privacidade e Segurança → Gravação de Tela, libere o navegador e reabra ele.',
    en: 'Your system blocked screen capture. On a Mac: System Settings → Privacy & Security → Screen Recording, allow your browser and reopen it.',
  },
  'share.failed': { pt: 'Não deu pra compartilhar a tela. Tenta de novo.', en: "Couldn't share your screen. Try again." },

  'join.tagline': { pt: 'Compartilhem a tela e assistam juntos, mesmo longe.', en: 'Share your screen and watch together, even far apart.' },
  'join.nameLabel': { pt: 'Seu nome', en: 'Your name' },
  'join.namePlaceholder': { pt: 'Como você aparece na sala', en: 'How you appear in the room' },
  'join.roomLabel': { pt: 'Sala', en: 'Room' },
  'join.roomPlaceholder': { pt: 'ID da sala (combinem um)', en: 'Room ID (agree on one together)' },
  'join.button': { pt: 'Entrar', en: 'Join' },
  'join.loading': { pt: 'Entrando...', en: 'Joining...' },
  'join.createRoom': { pt: 'Criar sala nova', en: 'Create a new room' },

  'action.shareScreen': { pt: 'Compartilhar tela', en: 'Share screen' },
  'action.enableCam': { pt: 'Ativar câmera', en: 'Turn on camera' },
  'action.fullscreen': { pt: 'Tela cheia', en: 'Fullscreen' },
  'stage.layout': { pt: 'Grade / foco (G)', en: 'Grid / focus (G)' },
  'stage.layoutAria': { pt: 'Alternar grade e foco', en: 'Toggle grid and focus' },
  'stage.strip': { pt: 'Ocultar/mostrar membros (H)', en: 'Hide/show members (H)' },
  'stage.stripAria': { pt: 'Ocultar/mostrar membros', en: 'Hide/show members' },
  'stage.noVideo': { pt: 'Mostrar/ocultar quem está sem vídeo', en: 'Show/hide participants without video' },
  'stage.follow': { pt: 'Seguir quem fala', en: 'Follow the speaker' },
  'stage.popout': { pt: 'Abrir em janela (P)', en: 'Pop out (P)' },
  'stage.popoutAria': { pt: 'Abrir em janela', en: 'Pop out' },
  'stage.poppedOut': { pt: 'O palco está numa janela separada.', en: 'The stage is in a separate window.' },
  'stage.dock': { pt: 'Trazer de volta', en: 'Bring it back' },
  'tile.live': { pt: 'AO VIVO', en: 'LIVE' },
  'tile.float': { pt: 'Desencaixar / encaixar', en: 'Undock / dock' },
  'action.leave': { pt: 'Sair', en: 'Leave' },

  'mic.title': { pt: 'Mic', en: 'Mic' },
  'mic.aria': { pt: 'Ligar/desligar microfone', en: 'Turn microphone on/off' },
  'cam.title': { pt: 'Câmera', en: 'Camera' },
  'cam.aria': { pt: 'Ligar/desligar câmera', en: 'Turn camera on/off' },
  'cinema.title': { pt: 'Modo cinema (C)', en: 'Cinema mode (C)' },
  'cinema.aria': { pt: 'Modo cinema', en: 'Cinema mode' },
  'hand.raise': { pt: 'Levantar a mão', en: 'Raise hand' },
  'hand.lower': { pt: 'Abaixar a mão', en: 'Lower hand' },
  'hand.label': { pt: 'Mão levantada', en: 'Hand raised' },
  'hand.raised': { pt: '{name} levantou a mão', en: '{name} raised their hand' },
  'mute.speaking': { pt: 'Você está falando no mudo', en: "You're talking on mute" },
  'devices.button': { pt: 'Microfone, câmera e saída de som', en: 'Microphone, camera and speaker' },
  'devices.title': { pt: 'Áudio e vídeo', en: 'Audio and video' },
  'devices.mic': { pt: 'Microfone', en: 'Microphone' },
  'devices.cam': { pt: 'Câmera', en: 'Camera' },
  'devices.speaker': { pt: 'Saída de som', en: 'Speaker' },
  'devices.none': { pt: 'Nenhum encontrado', en: 'None found' },
  'devices.noLabels': { pt: 'Ligue o microfone ou a câmera uma vez pra ver o nome dos aparelhos.', en: 'Turn on your mic or camera once to see the device names.' },
  'devices.failed': { pt: 'Não deu pra trocar o aparelho. Confira se ele está conectado.', en: "Couldn't switch the device. Check that it's connected." },
  'reaction.title': { pt: 'Reação', en: 'Reaction' },
  'reaction.aria': { pt: 'Abrir reações', en: 'Open reactions' },

  'participant.you': { pt: 'você', en: 'you' },
  'participant.anonymous': { pt: 'Alguém', en: 'Someone' },
  'panel.title': { pt: 'Participantes', en: 'Participants' },

  'menu.voice': { pt: 'Volume do usuário', en: 'User volume' },
  'menu.stream': { pt: 'Volume da transmissão', en: 'Stream volume' },
  'menu.mute': { pt: 'Silenciar', en: 'Mute' },
  'menu.unmute': { pt: 'Tirar do silêncio', en: 'Unmute' },
  'menu.muted': { pt: 'Silenciado', en: 'Muted' },
  'menu.focus': { pt: 'Focar', en: 'Focus' },
  'menu.unfocus': { pt: 'Desfocar', en: 'Unfocus' },
  'menu.float': { pt: 'Desencaixar (mini janela)', en: 'Undock (mini window)' },
  'menu.dock': { pt: 'Encaixar de volta', en: 'Dock back' },
  'menu.popout': { pt: 'Abrir em janela', en: 'Pop out' },
  'menu.popin': { pt: 'Trazer a janela de volta', en: 'Bring the window back' },
  'menu.hideVideo': { pt: 'Ocultar vídeo (só pra você)', en: 'Hide video (just for you)' },
  'menu.showVideo': { pt: 'Mostrar vídeo', en: 'Show video' },
  'menu.mirror': { pt: 'Espelhar minha câmera', en: 'Mirror my camera' },
  'menu.hideSelf': { pt: 'Ocultar minha câmera pra mim', en: 'Hide my camera from me' },

  'quality.title': { pt: 'Qualidade da transmissão', en: 'Streaming quality' },
  'quality.high': { pt: 'Alta (60fps)', en: 'High (60fps)' },
  'quality.standard': { pt: 'Padrão (30fps)', en: 'Standard (30fps)' },
  'quality.note': { pt: 'Vale na hora, inclusive no meio de uma transmissão.', en: 'Applies right away, even mid-stream.' },
  'quality.statsLoss': { pt: 'perda', en: 'loss' },
  'quality.statsEmpty': { pt: 'Medindo a conexão...', en: 'Measuring connection...' },
  'quality.autoDowngraded': {
    pt: 'Qualidade reduzida pra Padrão automaticamente — sua conexão não estava aguentando Alta.',
    en: 'Quality automatically lowered to Standard — your connection could not keep up with High.',
  },

  'theme.title': { pt: 'Tema', en: 'Theme' },
  // a chave 'theme.purple' é histórica (o tema padrão já foi roxo) — hoje ele
  // é o grafite. Mantida porque é a mesma chave salva no localStorage de quem
  // já usou o app; só o rótulo mudou.
  'theme.purple': { pt: 'Grafite', en: 'Graphite' },
  'theme.white': { pt: 'Claro', en: 'Light' },
  'theme.black': { pt: 'Preto', en: 'Black' },

  'chat.title': { pt: 'Chat', en: 'Chat' },
  'chat.close': { pt: 'Fechar chat', en: 'Close chat' },
  'chat.placeholder': { pt: 'Digite uma mensagem', en: 'Type a message' },
  'chat.send': { pt: 'Enviar', en: 'Send' },

  'transcript.tab': { pt: 'Transcrição', en: 'Transcript' },
  'transcript.emptyHint': {
    pt: 'Nada transcrito ainda. Clique no ícone de legenda aqui em cima pra ligar a transcrição da sala.',
    en: 'Nothing transcribed yet. Click the captions icon above to start transcribing the room.',
  },
  'transcript.toggle':{ pt: 'Transcrever chamada', en: 'Transcribe call' },
  'transcript.download': { pt: 'Baixar transcrição (.txt)', en: 'Download transcript (.txt)' },
  'transcript.startedBy': { pt: '{name} ligou a transcrição da chamada', en: '{name} started transcribing the call' },
  'transcript.stoppedBy': { pt: '{name} desligou a transcrição', en: '{name} stopped the transcript' },
  'transcript.unsupported': {
    pt: 'Seu navegador não transcreve voz: o que você falar não vai entrar na transcrição. Use Chrome ou Edge.',
    en: "Your browser can't transcribe speech: what you say won't be in the transcript. Use Chrome or Edge.",
  },
  'transcript.denied': { pt: 'Sem permissão de microfone: sua fala não entra na transcrição.', en: 'No microphone permission for transcription.' },
  'transcript.failed': {
    pt: 'Este navegador não está conseguindo transcrever (o Brave e alguns outros bloqueiam). Sua fala não vai entrar na transcrição: use Chrome ou Edge.',
    en: "This browser can't transcribe (Brave and some others block it). Your speech won't be in the transcript: use Chrome or Edge.",
  },
  'transcript.statusOn': { pt: 'Na transcrição: a fala dessa pessoa está sendo transcrita', en: "In the transcript: this person's speech is being transcribed" },
  'transcript.statusFail': { pt: 'Fora da transcrição: o navegador dessa pessoa não transcreve', en: "Not in the transcript: this person's browser can't transcribe" },
  'transcript.chatTag': { pt: 'chat', en: 'chat' },
  'transcript.empty': { pt: 'Ainda não tem nada transcrito.', en: 'Nothing transcribed yet.' },
  'transcript.header': { pt: 'Transcrição da chamada — sala {room} — {date}', en: 'Call transcript — room {room} — {date}' },
  'transcript.markerOn': { pt: 'transcrição ligada', en: 'transcript started' },
  'transcript.markerOff': { pt: 'transcrição desligada', en: 'transcript stopped' },

  'toast.joined': { pt: '{name} entrou', en: '{name} joined' },
  'toast.left': { pt: '{name} saiu', en: '{name} left' },

  'alert.noRoom': { pt: 'Digita o nome da sala.', en: 'Type in a room ID first.' },
  'alert.invalidRoom': { pt: 'ID de sala inválido. Use só letras, números, "-" ou "_" (até 40 caracteres).', en: 'Invalid room ID. Use only letters, numbers, "-" or "_" (up to 40 characters).' },
  'alert.micDenied': { pt: 'Não deu pra ligar o microfone. Libere a permissão no cadeado da barra de endereço e tente de novo — você continua na sala.', en: "Couldn't turn on your microphone. Allow it in the padlock icon in the address bar and try again — you're still in the room." },
  'alert.camDenied': { pt: 'Não deu pra ligar a câmera. Libere a permissão no cadeado da barra de endereço e tente de novo — você continua na sala.', en: "Couldn't turn on your camera. Allow it in the padlock icon in the address bar and try again — you're still in the room." },
  'alert.joinErrorDefault': { pt: 'Não foi possível entrar na sala.', en: 'Could not join the room.' },
};

// mensagens que só existem no servidor (validação de sala) — casamos pelo
// texto original em pt, já que o servidor não sabe (nem precisa saber) de
// idioma.
const SERVER_MESSAGES = {
  'Sala inválida.': { en: 'Invalid room.' },
  'Servidor de mídia não configurado.': { en: 'The media server is not configured.' },
  'Não deu pra entrar na sala agora. Tenta de novo.': { en: "Couldn't join the room right now. Try again." },
};

export let lang = localStorage.getItem('golive-lang') || 'pt';

export function t(key, params) {
  const entry = STRINGS[key];
  if (!entry) return key;
  let str = entry[lang] || entry.pt;
  if (params) {
    for (const [k, v] of Object.entries(params)) str = str.replace(`{${k}}`, v);
  }
  return str;
}

export function translateServerMessage(message) {
  if (lang === 'pt') return message;
  for (const [pt, tr] of Object.entries(SERVER_MESSAGES)) {
    if (message === pt || message.startsWith(pt.split('(')[0].trim())) return tr.en;
  }
  // mensagem dinâmica tipo "Sala cheia (máx. N pessoas)." — trata à parte
  const cheia = message.match(/Sala cheia \(máx\. (\d+) pessoas\)\./);
  if (cheia) return `Room is full (max. ${cheia[1]} people).`;
  return message;
}

// aplica o idioma detectado em todo texto estático marcado com data-i18n /
// data-i18n-placeholder / data-i18n-title / data-i18n-aria no HTML.
export function applyStaticI18n() {
  document.documentElement.lang = lang === 'pt' ? 'pt-BR' : 'en';
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
  });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  });
  if (lang !== 'en') return;
  // texto em inglês escrito do lado, no próprio HTML: data-en (o texto),
  // data-en-placeholder, data-en-title e data-en-aria
  document.querySelectorAll('[data-en]').forEach((el) => {
    // guarda os ícones (<svg>) e troca só o texto
    const text = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (text) text.textContent = el.dataset.en;
    else el.append(el.dataset.en);
  });
  document.querySelectorAll('[data-en-placeholder]').forEach((el) => { el.placeholder = el.dataset.enPlaceholder; });
  document.querySelectorAll('[data-en-title]').forEach((el) => { el.title = el.dataset.enTitle; });
  document.querySelectorAll('[data-en-aria]').forEach((el) => { el.setAttribute('aria-label', el.dataset.enAria); });
}

async function detectLang() {
  const saved = localStorage.getItem('golive-lang');
  if (saved) { lang = saved; return; }
  try {
    const res = await fetch('https://ipapi.co/json/');
    if (!res.ok) throw new Error('bad status');
    const data = await res.json();
    lang = data.country_code === 'BR' ? 'pt' : 'en';
  } catch (e) {
    console.warn('Não deu pra detectar país por IP, usando idioma do navegador.', e);
    lang = navigator.language?.toLowerCase().startsWith('pt') ? 'pt' : 'en';
  }
  localStorage.setItem('golive-lang', lang);
}

// roda a detecção uma vez e devolve uma Promise — quem importar este módulo
// espera ela resolver antes de aplicar as traduções, pra não desenhar a tela
// em português e trocar pra inglês um instante depois.
export const ready = detectLang().then(applyStaticI18n);

// Texto solto direto no código: tx('Sair', 'Leave'). Pra frase que só aparece
// num lugar não vale criar uma chave em STRINGS.
export function tx(pt, en) {
  return lang === 'en' ? en : pt;
}
