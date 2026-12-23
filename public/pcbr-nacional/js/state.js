// Estado global compartilhado entre os módulos + referências de DOM.
// Cópia da Toca adaptada pra tela do PCBR (ids do public/pcbr-nacional/index.html).

const $ = (id) => document.getElementById(id);

export const dom = {
  // entrada e saída
  joinSection: $('tela-entrada'),
  joinForm: $('join-form'),
  nameInput: $('name-input'),
  roomInput: $('room-input'),
  roomHint: $('room-hint'),
  joinBtn: $('join-btn'),
  createRoomBtn: $('create-room-btn'),
  leftSection: $('tela-saiu'),
  leftTime: $('left-time'),
  rejoinBtn: $('rejoin-btn'),
  homeBtn: $('home-btn'),

  // sala
  appEl: $('app'),
  connEl: $('conn'),
  callTimer: $('call-timer'),
  peopleBtn: $('people-btn'),
  chatBtn: $('chat-btn'),
  toastLayer: $('toasts'),
  stage: $('stage'),
  stageEmpty: $('empty'),
  emptyTitle: $('empty-title'),
  emptyText: $('empty-text'),
  tiles: $('tiles'),
  stripHandle: $('strip-handle'),
  reactionsLayer: $('reactions-layer'),
  reactionsList: $('reactions'),
  fullbar: $('fullbar'),
  exitFullBtn: $('exit-full'),
  dockBtn: $('stage-dock-btn'),
  stagePlaceholder: $('stage-placeholder'),

  // barra
  micBtn: $('mic-btn'),
  camBtn: $('cam-btn'),
  screenBtn: $('screen-btn'),
  handBtn: $('hand-btn'),
  thumbBtn: $('thumb-btn'),
  tray: $('tray'),
  moreBtn: $('more-btn'),
  moreMenu: $('menu'),
  scrim: $('scrim'),

  // pessoas
  participantsPanel: $('people-panel'),
  queueList: $('queue'),
  participantsList: $('people-list'),

  // chat e ata
  chatPanel: $('chat-panel'),
  tabChat: $('tab-chat'),
  tabAta: $('tab-ata'),
  paneChat: $('pane-chat'),
  paneAta: $('pane-ata'),
  chatMessages: $('chat-list'),
  chatJump: $('chat-jump'),
  chatForm: $('chat-form'),
  chatInput: $('chat-input'),
  transcriptBtn: $('ata-switch'),
  transcriptLabel: $('ata-label'),
  transcriptLines: $('ata-list'),
  transcriptOlder: $('ata-older'),
  transcriptJump: $('ata-jump'),
  transcriptDownloadBtn: $('ata-download'),

  // menus e janelas
  userMenu: $('pmenu'),
  devicesPicker: $('dlg-devices'),
  devicesNote: $('devices-note'),
  deviceOutputField: $('device-output-field'),
  qualityDialog: $('dlg-quality'),
  qualityStats: $('quality-stats'),
  keysDialog: $('dlg-keys'),
};

export const state = {
  socket: null, // chat, reações e apontador
  room: null, // LiveKit Room: áudio, vídeo, tela e quem está na sala
  myId: '', // minha identity no LiveKit (os outros me conhecem por ela)
  ticket: '', // passe assinado pelo servidor pra entrar no chat da sala
  participants: new Map(), // peerId -> participant state
  nextColorIndex: 0,
  activeSharerId: null, // transmissão mais recente, a que ganha o foco (null = ninguém)
  micEnabled: false,
  micEverOn: false, // já ligou o mic nesta chamada? (libera o aviso de "você está mudo")
  handRaised: false,
  camEnabled: false,
  isScreenSharing: false,
  cinemaMode: false,
  audioOnly: false, // "Só áudio": para de receber a câmera dos outros
  myName: '',
  roomId: '',
  callStartedAt: null, // Date.now() de quando entrei na sala — cronômetro do topo
  unreadChat: 0,
};

// celular < 600 · tablet 600–1099 · computador ≥ 1100 (o mesmo do CSS)
export function bp() {
  const w = window.innerWidth;
  return w < 600 ? 'mobile' : w < 1100 ? 'tablet' : 'desk';
}

// Celular ou tablet (dedo, sem mouse): aqui a gente economiza bateria.
export const onPhone = matchMedia('(hover: none) and (pointer: coarse)').matches;

// Zoom da página (no computador o CSS deixa tudo em 90%). O que o navegador
// mede na tela (getBoundingClientRect, clientX) já vem reduzido, mas o px que
// a gente escreve no estilo é reduzido de novo: divida por isto antes.
export function pageZoom(doc = document) {
  return parseFloat(getComputedStyle(doc.documentElement).zoom) || 1;
}
