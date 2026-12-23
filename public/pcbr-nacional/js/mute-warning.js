// "Você está mudo": avisa quando a pessoa fala com o mic desligado.
//
// Com o mic desligado o LiveKit manda silêncio, então não dá pra medir a voz
// por ele: abrimos uma captura própria, só local (nada sai do navegador), e
// medimos o volume. Só liga depois que a pessoa já usou o mic NESTA chamada —
// assim nunca abre o microfone de surpresa em quem nunca ligou.

import { state, onPhone } from './state.js';
import { showToast, toggleMic } from './controls.js';
import { t } from './i18n.js';

const TICK_MS = 100;
const LOUD_RMS = 0.025; // volume a partir do qual conta como fala
const LOUD_TICKS = 8; // ~0,8s de fala (com decaimento) antes de avisar
const COOLDOWN_MS = 30_000; // no máximo um aviso a cada 30s

let stream = null;
let ctx = null;
let timer = null;
let starting = false;
let loud = 0;
let lastWarn = 0;

// No celular não: seria o microfone aberto com a pessoa no mudo, gastando
// bateria e com a bolinha de "gravando" acesa.
const wanted = () => !onPhone && Boolean(state.room) && !state.micEnabled && state.micEverOn;

// chamada sempre que o mic liga/desliga e ao sair da sala
export function syncMuteWarning() {
  if (wanted()) {
    if (!stream && !starting) start();
  } else {
    stop();
  }
}

async function start() {
  starting = true;
  try {
    const deviceId = state.room?.getActiveDevice('audioinput');
    const s = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { deviceId } : true });
    if (!wanted()) { // ligou o mic ou saiu enquanto o navegador abria a captura
      s.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = s;
    ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(s).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      loud = rms > LOUD_RMS ? loud + 1 : Math.max(0, loud - 1);
      if (loud >= LOUD_TICKS && Date.now() - lastWarn > COOLDOWN_MS) {
        lastWarn = Date.now();
        loud = 0;
        showToast(t('mute.speaking'), {
          holdMs: 6000, icon: 'mic-off', red: true, id: 'mute',
          actions: [{ label: 'Ligar microfone', primary: true, run: () => toggleMic() }],
        });
      }
    }, TICK_MS);
  } catch (e) {
    // sem permissão ou sem mic: fica sem o aviso, nada quebra
  } finally {
    starting = false;
  }
}

function stop() {
  clearInterval(timer);
  timer = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  ctx?.close().catch(() => {});
  ctx = null;
  loud = 0;
}
