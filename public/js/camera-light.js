// Luz da câmera: quando a luz estoura (janela atrás, lâmpada, tela clara no
// rosto), a pessoa diminui a luz, segura as partes muito claras e mexe no
// contraste. Muda o vídeo que TODO MUNDO recebe, não só a sua tela.
//
// Funciona como um "processador" do LiveKit: a imagem da câmera passa por um
// canvas com WebGL (um sombreador pequeno) e sai como uma faixa nova. Com tudo
// no normal, o processador sai e a câmera vai direto, sem custo nenhum.
// O relógio dos quadros roda num worker, porque o navegador quase para os
// timers da página quando a aba fica em segundo plano — e aí o seu vídeo
// congelaria pros outros enquanto você olha outra aba.

import { state } from './state.js';

const { Track } = window.LivekitClient;

const KEY = 'golive-luz';
export const LIGHT_DEFAULT = { luz: 100, claro: 0, contraste: 100 };

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v === 'object') return { ...LIGHT_DEFAULT, ...v };
  } catch { /* nada salvo */ }
  return { ...LIGHT_DEFAULT };
}

const cfg = load();
export const getLight = () => ({ ...cfg });
export const isLightNormal = () => cfg.luz === 100 && cfg.claro === 0 && cfg.contraste === 100;

const VERT = `attribute vec2 p; varying vec2 v;
void main() { v = vec2(p.x * .5 + .5, .5 - p.y * .5); gl_Position = vec4(p, 0., 1.); }`;
const FRAG = `precision mediump float; varying vec2 v; uniform sampler2D t;
uniform float luz, claro, contraste;
void main() {
  vec3 c = texture2D(t, v).rgb;
  float l = dot(c, vec3(.2126, .7152, .0722));
  c *= 1. - smoothstep(.55, 1., l) * claro * .45; // escurece só o que está muito claro
  c *= luz;
  c = (c - .5) * contraste + .5;
  gl_FragColor = vec4(clamp(c, 0., 1.), 1.);
}`;

function workerTimer(ms, fn) {
  const src = 'let t;onmessage=(e)=>{clearInterval(t);if(e.data)t=setInterval(()=>postMessage(0),e.data)}';
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  const w = new Worker(url);
  URL.revokeObjectURL(url);
  w.onmessage = fn;
  w.postMessage(ms);
  return () => { w.postMessage(0); w.terminate(); };
}

function buildGl(canvas) {
  const gl = canvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: false });
  if (!gl) return null;
  const sh = (type, code) => { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((p) => gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return { gl, u: { luz: gl.getUniformLocation(prog, 'luz'), claro: gl.getUniformLocation(prog, 'claro'), contraste: gl.getUniformLocation(prog, 'contraste') } };
}

class LightProcessor {
  name = 'golive-luz';

  processedTrack = undefined;

  async init({ track }) { this.start(track); }

  async restart({ track }) { this.stop(); this.start(track); }

  async destroy() { this.stop(); }

  start(track) {
    const s = track.getSettings();
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = new MediaStream([track]);
    video.play().catch(() => {});
    const canvas = document.createElement('canvas');
    canvas.width = s.width || 1280;
    canvas.height = s.height || 720;
    const g = buildGl(canvas);
    // sem WebGL: o filtro do canvas 2D faz o básico (luz e contraste)
    const ctx2d = g ? null : canvas.getContext('2d');
    this.video = video;
    this.canvas = canvas;
    this.g = g;
    this.ctx2d = ctx2d;
    this.processedTrack = canvas.captureStream(s.frameRate || 30).getVideoTracks()[0];
    this.stopTimer = workerTimer(Math.round(1000 / Math.min(30, s.frameRate || 30)), () => this.draw());
  }

  draw() {
    const { video, canvas, g, ctx2d } = this;
    if (!video || video.readyState < 2 || !video.videoWidth) return;
    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    if (g) {
      const { gl, u } = g;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
      gl.uniform1f(u.luz, cfg.luz / 100);
      gl.uniform1f(u.claro, cfg.claro / 100);
      gl.uniform1f(u.contraste, cfg.contraste / 100);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else if (ctx2d) {
      ctx2d.filter = `brightness(${cfg.luz * (1 - cfg.claro * 0.002)}%) contrast(${cfg.contraste}%)`;
      ctx2d.drawImage(video, 0, 0, canvas.width, canvas.height);
    }
  }

  stop() {
    this.stopTimer?.();
    this.stopTimer = null;
    this.processedTrack?.stop();
    this.processedTrack = undefined;
    if (this.video) this.video.srcObject = null;
    this.g?.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.video = this.canvas = this.g = this.ctx2d = null;
  }
}

function cameraTrack() {
  return state.room?.localParticipant?.getTrackPublication(Track.Source.Camera)?.track || null;
}

let busy = Promise.resolve();

// liga, desliga ou só atualiza o processador conforme os ajustes
export function applyLight() {
  busy = busy.then(async () => {
    const track = cameraTrack();
    if (!track || typeof track.setProcessor !== 'function') return;
    const has = track.getProcessor?.()?.name === 'golive-luz';
    try {
      if (isLightNormal()) { if (has) await track.stopProcessor(); }
      else if (!has) await track.setProcessor(new LightProcessor());
    } catch (e) {
      console.warn('Não deu pra ajustar a luz da câmera.', e);
    }
  });
  return busy;
}

export function setLight(patch) {
  Object.assign(cfg, patch);
  try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* sem espaço */ }
  return applyLight();
}
