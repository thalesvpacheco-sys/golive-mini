// Medidor de som: as barrinhas no quadro, na lista de pessoas e o traço no
// botão do microfone seguem a voz DE VERDADE de cada um, não um desenho fixo.
//
// Cada microfone (o seu e o dos outros) passa por um analisador do próprio
// navegador — nada sai daqui, só lemos o volume do áudio que já está chegando.
// As 4 barras são faixas da voz (graves, médios, agudos), então mexem
// diferente conforme a pessoa fala. O seu traço no botão ajuda a ver se o
// microfone está pegando, o que também é o que vai pra ata.

import { state, dom, onPhone } from './state.js';

const { Track } = window.LivekitClient;

const FRAME_MS = onPhone ? 100 : 33; // ~30 por segundo; no celular 10, e o CSS amacia
const TALK_RMS = 0.012; // volume a partir do qual conta como fala
const HOLD_MS = 450; // as barras ficam um pouquinho depois da última sílaba
// faixas da voz em Hz (uma por barra); a ordem na tela põe os graves no meio
const BANDS = [[90, 250], [250, 600], [600, 1400], [1400, 3200]];
const ORDER = [2, 0, 1, 3];

let ctx = null;
const meters = new Map(); // chave da pessoa -> analisador e estado das barras
let raf = 0;
let last = 0;

function micTrack(key) {
  const room = state.room;
  if (!room) return null;
  const lp = key === 'local' ? room.localParticipant : room.remoteParticipants.get(key);
  const pub = lp?.getTrackPublication(Track.Source.Microphone);
  if (!pub || pub.isMuted) return null;
  const mst = pub.track?.mediaStreamTrack;
  return mst && mst.readyState === 'live' ? mst : null;
}

function audioCtx() {
  if (!ctx) {
    try { ctx = new AudioContext(); } catch { return null; }
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function drop(key) {
  const m = meters.get(key);
  if (!m) return;
  try { m.src.disconnect(); } catch { /* já desligado */ }
  meters.delete(key);
  paint(key, null);
}

// liga um analisador pra cada microfone ativo e solta os que acabaram
function sync() {
  const seen = new Set();
  state.participants.forEach((p, key) => {
    const mst = p.mic ? micTrack(key) : null;
    const m = meters.get(key);
    if (m && m.mst === mst) { seen.add(key); return; }
    if (m) drop(key);
    if (!mst) return;
    const c = audioCtx();
    if (!c) return;
    const src = c.createMediaStreamSource(new MediaStream([mst]));
    const an = c.createAnalyser();
    an.fftSize = 1024;
    an.smoothingTimeConstant = 0.55;
    an.minDecibels = -90;
    an.maxDecibels = -25;
    src.connect(an);
    const hz = c.sampleRate / an.fftSize;
    meters.set(key, {
      mst, src, an,
      bins: BANDS.map(([a, b]) => [Math.max(1, Math.round(a / hz)), Math.max(2, Math.round(b / hz))]),
      freq: new Uint8Array(an.frequencyBinCount),
      wave: new Float32Array(an.fftSize),
      bars: BANDS.map(() => 0),
      level: 0,
      until: 0,
    });
    seen.add(key);
  });
  [...meters.keys()].forEach((key) => { if (!seen.has(key)) drop(key); });
  if (meters.size && !raf) next();
}

function measure(m, now) {
  m.an.getFloatTimeDomainData(m.wave);
  let sum = 0;
  for (const v of m.wave) sum += v * v;
  const rms = Math.sqrt(sum / m.wave.length);
  if (rms > TALK_RMS) m.until = now + HOLD_MS;
  // volume em 0..1 (escala de decibéis, que é como o ouvido sente)
  const db = 20 * Math.log10(rms + 1e-8);
  const level = Math.min(1, Math.max(0, (db + 55) / 40));
  m.level = level > m.level ? level : m.level * 0.85;

  m.an.getByteFrequencyData(m.freq);
  m.bins.forEach(([a, b], i) => {
    let s = 0;
    for (let k = a; k < b; k++) s += m.freq[k];
    const v = Math.min(1, Math.max(0, (s / (b - a) / 255 - 0.12) / 0.6));
    // sobe rápido, desce macio
    m.bars[i] = v > m.bars[i] ? m.bars[i] + (v - m.bars[i]) * 0.7 : m.bars[i] * 0.8;
  });
  return now < m.until;
}

// escreve no quadro, na linha da lista e (pra você) no botão do mic
function paint(key, m, talking = false) {
  const p = state.participants.get(key);
  const targets = [];
  const badge = p?.tileEl?.querySelector('.pc-meter');
  if (badge) targets.push(badge);
  const row = dom.participantsList?.querySelector(`.person[data-peer-id="${CSS.escape(key)}"] .pc-meter`);
  if (row) targets.push(row);
  targets.forEach((el) => {
    el.classList.toggle('is-on', talking);
    if (!talking) return;
    el.querySelectorAll('i').forEach((bar, i) => {
      // nunca some de vez: um tracinho mínimo, e o grave puxa um pouco as outras
      const v = Math.max(0.18, m.bars[ORDER[i]] * 0.8 + m.level * 0.35);
      bar.style.transform = `scaleY(${Math.min(1, v).toFixed(3)})`;
    });
  });
  p?.tileEl?.classList.toggle('is-talking', talking);
  if (key === 'local') {
    const lv = m ? m.level.toFixed(3) : '0';
    [dom.micBtn, ...document.querySelectorAll('[data-proxy="mic"]')].forEach((el) => el?.style.setProperty('--lv', lv));
  }
}

// no celular um timer: o requestAnimationFrame acordaria o aparelho 60 a 120
// vezes por segundo só pra descobrir que ainda não é hora
function next() {
  raf = onPhone ? setTimeout(() => tick(performance.now()), FRAME_MS) : requestAnimationFrame(tick);
}

function tick(now) {
  raf = 0;
  if (!meters.size) return;
  next();
  if (document.hidden || (!onPhone && now - last < FRAME_MS)) return;
  last = now;
  meters.forEach((m, key) => {
    const talking = measure(m, now);
    // calado e já apagado: não tem o que redesenhar (menos o traço do seu mic)
    if (talking || m.shown || key === 'local') paint(key, m, talking);
    m.shown = talking;
  });
}

export function initMeter() {
  setInterval(sync, 400);
  // o navegador pode criar o áudio "pausado" até um clique
  window.addEventListener('pointerdown', () => { if (ctx?.state === 'suspended') ctx.resume().catch(() => {}); });
}
