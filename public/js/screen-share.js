// Compartilhamento de tela: uma faixa própria no LiveKit, separada da câmera
// e do mic — dá pra mostrar câmera e tela ao mesmo tempo, e quem assiste
// controla o volume da voz e o da transmissão separadamente.

import { state } from './state.js';
import { setSharingScreen, attachScreen } from './participants.js';
import { PRESETS, getQuality, videoConstraints, clearQualityOverride } from './quality.js';
import { showToast, dismissToast, renderBar } from './controls.js';
import { t, tx } from './i18n.js';

const { Track, AudioPresets } = window.LivekitClient;

let busy = false; // seletor de tela aberto: ignora cliques repetidos

// restrictOwnAudio tira da captura o som que esta aba toca, mas o Chrome só
// consegue fazer isso no Windows 11 e no macOS 14.2+. No Windows 10 a captura
// sai MUDA (some o som do jogo junto), então lá ele fica desligado.
let ownAudioCheck;
function canRestrictOwnAudio() {
  ownAudioCheck ??= (async () => {
    if (!navigator.mediaDevices.getSupportedConstraints().restrictOwnAudio) return false;
    const ua = navigator.userAgentData;
    if (!ua?.getHighEntropyValues) return false;
    const { platform, platformVersion = '' } = await ua.getHighEntropyValues(['platformVersion']);
    const [major = 0, minor = 0] = platformVersion.split('.').map(Number);
    if (platform === 'Windows') return major >= 13; // 13+ = Windows 11
    if (platform === 'macOS') return major > 14 || (major === 14 && minor >= 2);
    return false;
  })().catch(() => false);
  return ownAudioCheck;
}
canRestrictOwnAudio(); // já resolve no carregamento: o clique não espera

function screenTrack() {
  return state.room?.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track;
}

export async function toggleScreenShare() {
  const lp = state.room?.localParticipant;
  if (!lp || busy) return;
  if (state.isScreenSharing) {
    stopScreenShare();
    return;
  }

  // celular e navegador antigo: não existe compartilhar tela
  if (!navigator.mediaDevices?.getDisplayMedia) {
    showToast(t('share.unsupported'), { holdMs: 6000 });
    return;
  }

  const preset = PRESETS[getQuality()];
  busy = true;
  try {
    const restrictOwnAudio = await canRestrictOwnAudio();
    await lp.setScreenShareEnabled(
      true,
      {
        // Filtros de voz desligados: em música e filme eles cortam grave e
        // fazem o volume "respirar". systemAudio:'include' deixa o Chrome
        // oferecer o som da tela inteira no Windows, não só o de uma aba.
        // restrictOwnAudio: o som do sistema inclui o que ESTA aba toca (a voz
        // e a tela dos outros); sem tirar isso, cada um ouve a si mesmo de
        // volta pela tela de quem compartilhou (só onde funciona, ver acima).
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...(restrictOwnAudio && { restrictOwnAudio: true }) },
        systemAudio: 'include',
        // Compartilhar a própria aba da sala dá espelho infinito e devolve o
        // som da chamada pra ela; o Chrome tira essa aba da lista.
        selfBrowserSurface: 'exclude',
        resolution: { width: preset.width.ideal, height: preset.height.ideal, frameRate: preset.frameRate.ideal },
        contentHint: 'motion',
      },
      {
        // Teto de bitrate: sem ele o encoder insiste no preset mesmo quando o
        // upload não aguenta, e o congestionamento vira atraso do outro lado.
        screenShareEncoding: { maxBitrate: preset.maxBitrate, maxFramerate: preset.frameRate.ideal },
        // Opus vem afinado pra voz (mono, ~32 kbps): filme e música soam
        // abafados. Estéreo a 128 kbps, sem os atalhos de voz (DTX/RED).
        audioPreset: AudioPresets.musicHighQualityStereo,
        forceStereo: true,
        dtx: false,
        red: false,
      },
    );
  } catch (e) {
    // Fechar o seletor também chega como NotAllowedError — esse fica calado.
    // "by system" = o sistema bloqueou (macOS sem permissão de gravar a tela).
    // Qualquer outra coisa é falha de verdade e precisa de aviso.
    if (e?.name === 'NotAllowedError' && /system/i.test(e.message || '')) {
      showToast(t('share.systemDenied'), { holdMs: 8000 });
    } else if (e?.name !== 'NotAllowedError' && e?.name !== 'AbortError') {
      console.warn('Não deu pra compartilhar a tela.', e);
      showToast(t('share.failed'), { holdMs: 6000 });
    }
    return;
  } finally {
    busy = false;
  }

  const track = screenTrack();
  if (!track) return;
  state.isScreenSharing = true;
  attachScreen('local', 'video', track);
  setSharingScreen('local', true);
  renderBar();
  // fica na tela enquanto durar: ninguém esquece que está mostrando a tela
  showToast(tx('Você está mostrando sua tela', "You're sharing your screen"), {
    icon: 'monitor-up', red: true, sticky: true, id: 'share',
    actions: [{ label: tx('Parar', 'Stop'), primary: true, run: () => stopScreenShare() }],
  });

  // Sem faixa de áudio = escolheu uma JANELA (o Chrome não captura som de
  // janela) ou desmarcou a opção no seletor. Avisa em vez de deixar o outro
  // lado achando que o som quebrou.
  if (!lp.getTrackPublication(Track.Source.ScreenShareAudio)) showToast(t('share.noAudio'), { holdMs: 7000 });
}

export function stopScreenShare() {
  if (!state.isScreenSharing) return;
  state.room?.localParticipant.setScreenShareEnabled(false).catch(() => {});
  screenShareEnded();
}

// Também chamado por room.js quando a faixa sai sozinha (botão nativo
// "Parar de compartilhar" do navegador).
export function screenShareEnded() {
  if (!state.isScreenSharing) return;
  state.isScreenSharing = false;
  clearQualityOverride(); // a queda automática vale só pra essa transmissão
  attachScreen('local', 'video', null);
  setSharingScreen('local', false);
  dismissToast('share');
  renderBar();
}

export function resetScreenShare() {
  stopScreenShare();
}

// Troca de preset NO MEIO de uma transmissão: aplica resolução/fps na hora e
// o novo teto de bitrate direto no sender, sem republicar a tela.
export function applyQualityNow() {
  const track = screenTrack();
  if (!track) return;
  track.mediaStreamTrack.applyConstraints(videoConstraints()).catch(() => {});
  const sender = track.sender;
  const params = sender?.getParameters();
  if (!params?.encodings?.length) return;
  const preset = PRESETS[getQuality()];
  params.encodings.forEach((enc) => {
    enc.maxBitrate = preset.maxBitrate;
    enc.maxFramerate = preset.frameRate.ideal;
  });
  sender.setParameters(params).catch(() => {});
}
