// Sons da sala: um barulhinho diferente pra cada coisa que acontece.
// São gerados na hora pelo próprio navegador (Web Audio), sem arquivo de som:
//   mão levantada  → "blup blup" (duas bolhas subindo)
//   alguém entrou  → "tchuk tchuk" (duas batidinhas de madeira)
//   alguém saiu    → duas notas descendo
//   mensagem no chat (com o chat fechado) → um "tic"
//   alguém começou a mostrar a tela → três notas subindo
// Dá pra desligar no Mais ("Sons da sala"); a escolha fica salva.

const KEY = 'golive-sons';
let ctx = null;
let on = localStorage.getItem(KEY) !== 'off';
let quietUntil = 0;

export const soundsOn = () => on;
export function setSounds(v) {
  on = v;
  try { localStorage.setItem(KEY, v ? 'on' : 'off'); } catch { /* ok */ }
  if (v) playSound('hand'); // pra ouvir como fica
}

// logo ao entrar, a sala avisa de quem já estava lá: nada de tocar tudo junto
export function quietFor(ms) { quietUntil = performance.now() + ms; }

function audio() {
  if (!ctx) {
    try { ctx = new AudioContext(); } catch { return null; }
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

// bolha: seno que sobe rápido e some
function blip(c, at, from, to, dur = 0.09, vol = 0.22) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + dur * 0.8);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(c.destination);
  o.start(at);
  o.stop(at + dur + 0.02);
}

// batidinha de madeira: um estalo curto de ruído filtrado + um corpo grave
function knock(c, at, pitch = 1, vol = 0.3) {
  const len = Math.floor(c.sampleRate * 0.05);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const n = c.createBufferSource();
  n.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1900 * pitch;
  bp.Q.value = 4;
  const gn = c.createGain();
  gn.gain.value = vol;
  n.connect(bp).connect(gn).connect(c.destination);
  n.start(at);
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(260 * pitch, at);
  o.frequency.exponentialRampToValueAtTime(140 * pitch, at + 0.07);
  g.gain.setValueAtTime(vol * 0.9, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
  o.connect(g).connect(c.destination);
  o.start(at);
  o.stop(at + 0.1);
}

// nota macia (pra entrar/sair e tela)
function tone(c, at, f, dur = 0.16, vol = 0.14) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(c.destination);
  o.start(at);
  o.stop(at + dur + 0.02);
}

const SOUNDS = {
  hand: (c, t) => { blip(c, t, 420, 760); blip(c, t + 0.13, 560, 1020); },
  join: (c, t) => { knock(c, t, 1); knock(c, t + 0.15, 1.12); },
  leave: (c, t) => { tone(c, t, 660); tone(c, t + 0.14, 440, 0.22); },
  chat: (c, t) => { blip(c, t, 1300, 1500, 0.05, 0.12); },
  screen: (c, t) => { tone(c, t, 523, 0.12); tone(c, t + 0.1, 659, 0.12); tone(c, t + 0.2, 784, 0.2); },
};

export function playSound(name) {
  if (!on || performance.now() < quietUntil) return;
  const c = audio();
  const fn = SOUNDS[name];
  if (!c || !fn) return;
  fn(c, c.currentTime + 0.01);
}

// o navegador só libera o som depois de um clique na página
window.addEventListener('pointerdown', () => { if (ctx?.state === 'suspended') ctx.resume().catch(() => {}); });
