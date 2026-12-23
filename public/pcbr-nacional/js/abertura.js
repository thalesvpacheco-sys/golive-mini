// Abertura do app no celular: a foice corta a tela, o martelo bate, as letras
// P C B R sobem, e a logo voa pro lugar dela na entrada.
//
// É um script comum (não módulo), logo depois do desenho no index.html, e é ele
// que liga o app. Preparar o código das chamadas ocupa o celular por um
// instante e congelava a foice no meio (pior no app instalado, em que tudo vem
// da memória e ligava junto). Então: o app baixa em paralelo, a logo se monta,
// o app liga com ela parada, e só depois ela voa pro lugar dela.
//
// Não toca pra quem chega pelo link de convite (essa pessoa quer entrar), no
// computador, com "reduzir movimento" ligado, nem de novo ao recarregar.
(() => {
  function ligarApp() {
    for (const [src, type] of [
      ['/pcbr-nacional/vendor/livekit-client-2.22.3.umd.js', ''],
      ['/socket.io/socket.io.js', ''],
      ['/pcbr-nacional/js/app.js', 'module'],
    ]) {
      const s = document.createElement('script');
      s.async = false; // na ordem: o app usa os dois de cima
      s.type = type;
      s.src = src;
      document.body.append(s);
    }
  }

  const capa = document.getElementById('abertura');
  const entrada = document.getElementById('tela-entrada');
  const root = document.documentElement;
  const KEY = 'pcbr-abertura';
  let vista = false;
  try { vista = !!sessionStorage.getItem(KEY); sessionStorage.setItem(KEY, '1'); } catch { /* sem armazenamento */ }
  if (vista || new URLSearchParams(location.search).has('room') || !capa.animate
    || !matchMedia('(max-width: 899px)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    capa.remove();
    ligarApp();
    return;
  }

  const PANCADA = 1000; // quando o martelo bate (ms)
  const MONTADA = 1850; // a logo está inteira e parada
  const MACIO = 'cubic-bezier(.2,.8,.2,1)';
  const FOLHA = 'cubic-bezier(.32,.72,0,1)';
  const MOLA = 'cubic-bezier(.2,1.5,.4,1)';
  const $ = (id) => document.getElementById(id);
  const pouso = entrada.querySelector('.entry__logos img');
  const ujc = pouso.nextElementSibling;
  let vivas = [];
  let pular = false;
  const anima = (el, quadros, delay, duration, easing = 'linear') => {
    const a = el.animate(quadros, { delay, duration, easing, fill: 'both' });
    vivas.push(a);
    return a.finished.catch(() => {});
  };

  // com-abertura troca a animação da entrada; abrindo segura ela no começo
  root.classList.add('com-abertura', 'abrindo');
  document.querySelector('meta[name="theme-color"]').content = '#B3282D';
  pouso.style.visibility = 'hidden';
  capa.hidden = false;
  capa.addEventListener('click', () => { pular = true; vivas.forEach((a) => a.finish()); });

  function montar() {
    anima($('ab-eco'), [{ transform: 'rotate(-40deg) scale(1.15)' }, { transform: 'none' }], 0, 1500, MACIO);
    anima($('ab-fio'), [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], 120, 620, 'cubic-bezier(.5,0,.2,1)');
    anima($('ab-foice'), [{ transform: 'rotate(-75deg)' }, { transform: 'none' }], 120, 800, MACIO);
    anima($('ab-martelo'), [
      { transform: 'rotate(62deg)', opacity: 0 },
      { transform: 'rotate(66deg)', opacity: 1, offset: 0.35, easing: 'cubic-bezier(.7,0,1,.6)' },
      { transform: 'rotate(0)', opacity: 1 },
    ], PANCADA - 480, 480);
    // a tremida da pancada
    anima($('ab-simbolo'), [
      { transform: 'none' },
      { transform: 'translate(-2.6%,2.5%) rotate(-3deg)' },
      { transform: 'translate(1.5%,-1.1%) rotate(1.5deg)' },
      { transform: 'translate(-.6%,.4%)' },
      { transform: 'none' },
    ], PANCADA, 340, 'ease-out');
    [...$('ab-letras').children].forEach((letra, i) => {
      anima(letra, [{ transform: 'translateY(29.2%)' }, { transform: 'none' }], PANCADA + 60 + i * 85, 520, MOLA);
    });
    return anima(capa, [{ opacity: 1 }, { opacity: 1 }], 0, MONTADA); // só marca o tempo
  }

  // a entrada aparece quando o app carregou; se algo falhar, não prende ninguém
  const entradaPronta = new Promise((ok) => {
    if (!entrada.hidden) { ok(); return; }
    const obs = new MutationObserver(() => { if (!entrada.hidden) { obs.disconnect(); ok(); } });
    obs.observe(entrada, { attributes: true, attributeFilter: ['hidden'] });
    setTimeout(ok, 10000);
  });

  function voar() {
    root.classList.remove('abrindo');
    if (pular || entrada.hidden) return null;
    const logo = $('ab-logo');
    const de = logo.getBoundingClientRect();
    const pra = pouso.getBoundingClientRect();
    anima($('ab-fundo'), [{ opacity: 1 }, { opacity: 0 }], 60, 380);
    anima(ujc, [{ opacity: 0, transform: 'translateX(-14px)' }, { opacity: 1, transform: 'none' }], 480, 320, MACIO);
    return anima(logo, [
      { transform: 'none' },
      { transform: `translate(${pra.left - de.left}px,${pra.top - de.top}px) scale(${pra.width / de.width})` },
    ], 0, 620, FOLHA);
  }

  const quadro = () => new Promise((ok) => { requestAnimationFrame(ok); });
  // começa quando a tela já apareceu de fato: no app instalado o celular ainda
  // está tirando a tela de carregamento dele, e o começo se perdia
  quadro().then(quadro)
    .then(montar)
    .then(quadro)
    .then(ligarApp)
    .then(() => entradaPronta)
    .then(() => Promise.all([quadro().then(quadro), new Promise((ok) => { setTimeout(ok, pular ? 0 : 150); })])) // a entrada termina de se desenhar
    .then(voar).then(() => {
    pouso.style.visibility = '';
    capa.remove();
  });
})();
