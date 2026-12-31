// Docs e infos do PCBR: senha, arquivos com transcrição e a coluna de controle.
// O conteúdo vem do servidor depois da senha. O controle (andamento, lista e
// anotações) fica no localStorage: só neste navegador.
import { hydrateIcons, icon } from '../js/icons.js';

const API = '/pcbr-nacional/api/docs';
const KEY = 'pcbr-docs-controle';
const ANDAMENTO = ['A começar', 'Em andamento', 'Esperando alguém', 'Pronto'];
const $ = (id) => document.getElementById(id);

// Tudo que vem do grupo entra como texto, nunca como HTML
function el(tag, props = {}, ...filhos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...filhos.flat().filter((f) => f !== undefined && f !== null && f !== false));
  return n;
}
const comIcone = (nome) => { const t = document.createElement('template'); t.innerHTML = icon(nome); return t.content; };
const simples = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

let dados;
let atual = 'geral';
let controle = {};
try { controle = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* sem armazenamento */ }

/* ---------- Senha ---------- */
function mostrarPorta(erro = '') {
  dados = null;
  pararSom();
  if ($('visor').open) $('visor').close();
  $('docs').hidden = true;
  $('miolo').replaceChildren();
  $('porta').hidden = false;
  $('erro-senha').textContent = erro;
  $('senha').focus();
}

async function carregar() {
  const res = await fetch(`${API}/indice`);
  if (!res.ok) return mostrarPorta(res.status === 401 ? '' : (await res.json().catch(() => ({}))).message || 'Não deu pra abrir agora.');
  dados = await res.json();
  $('titulo').textContent = `${dados.titulo} · ${dados.periodo}`;
  $('porta').hidden = true;
  $('docs').hidden = false;
  abrir(location.hash.slice(1));
}

$('form-senha').addEventListener('submit', async (e) => {
  e.preventDefault();
  const botao = e.submitter || e.target.querySelector('button');
  botao.disabled = true;
  try {
    const res = await fetch(`${API}/entrar`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha: $('senha').value }),
    });
    if (!res.ok) {
      $('erro-senha').textContent = (await res.json().catch(() => ({}))).message || 'Não deu pra entrar agora.';
      $('senha').select();
      return;
    }
    $('senha').value = '';
    await carregar();
  } catch {
    $('erro-senha').textContent = 'Sem conexão. Tente de novo.';
  } finally {
    botao.disabled = false;
  }
});
$('sair').addEventListener('click', async () => {
  try {
    const res = await fetch(`${API}/sair`, { method: 'POST' });
    if (res.ok) mostrarPorta();
  } catch { /* sem conexão: continua dentro, em vez de fingir que saiu */ }
});

/* ---------- Controle ---------- */
const doAssunto = (id) => (controle[id] ||= { andamento: ANDAMENTO[0], feitas: [], novas: [], notas: '' });
const pendencias = (a) => [...a.falta, ...doAssunto(a.id).novas];
const faltam = (a) => pendencias(a).filter((p) => !doAssunto(a.id).feitas.includes(p)).length;
function salvar() {
  try {
    localStorage.setItem(KEY, JSON.stringify(controle));
    return true;
  } catch {
    $('aviso-salvo').textContent = 'Este navegador não deixou salvar. Copie o controle antes de fechar.';
    return false;
  }
}

function desenharControle() {
  const a = dados.assuntos.find((x) => x.id === atual);
  const alvo = $('controle');
  const nota = el('p', { className: 'controle__nota', id: 'aviso-salvo' }, 'Fica salvo só neste aparelho. Pra mandar pra alguém, copie.');
  const copiar = el('button', { type: 'button', className: 'pc-btn pc-btn--secondary', onclick: copiarControle }, comIcone('copy'), 'Copiar controle');
  if (!a) {
    alvo.replaceChildren(
      el('h2', {}, 'Controle geral'),
      el('div', {}, el('h3', {}, el('label', { htmlFor: 'notas' }, 'Anotações')), campoNotas('geral')),
      copiar, nota,
    );
    return;
  }
  const c = doAssunto(a.id);
  const itens = pendencias(a).map((p) => el('div', { className: 'pendencia' },
    el('label', {},
      el('input', {
        type: 'checkbox', checked: c.feitas.includes(p),
        onchange: (e) => {
          c.feitas = c.feitas.filter((x) => x !== p);
          if (e.target.checked) c.feitas.push(p);
          salvar(); desenharAssuntos();
        },
      }), el('span', {}, p)),
    c.novas.includes(p) && el('button', {
      type: 'button', className: 'pc-btn pc-btn--ghost pc-btn--icon', ariaLabel: `Apagar: ${p}`,
      onclick: () => { c.novas = c.novas.filter((x) => x !== p); c.feitas = c.feitas.filter((x) => x !== p); salvar(); desenharAssuntos(); desenharControle(); },
    }, comIcone('x'))));
  const nova = el('input', { className: 'pc-input', ariaLabel: 'Nova pendência', placeholder: 'Nova pendência', maxLength: 200 });
  alvo.replaceChildren(
    el('h2', {}, 'Controle'),
    el('div', {}, el('h3', {}, el('label', { htmlFor: 'andamento' }, 'Andamento')),
      el('select', { id: 'andamento', onchange: (e) => { c.andamento = e.target.value; salvar(); desenharAssuntos(); } },
        ANDAMENTO.map((x) => el('option', { selected: x === c.andamento }, x)))),
    el('div', {}, el('h3', {}, 'Falta conseguir'), itens,
      el('form', {
        className: 'nova',
        onsubmit: (e) => {
          e.preventDefault();
          const texto = nova.value.trim();
          if (!texto || pendencias(a).includes(texto)) return;
          c.novas.push(texto); salvar(); desenharAssuntos(); desenharControle();
          $('controle').querySelector('.nova input').focus();
        },
      }, nova, el('button', { className: 'pc-btn pc-btn--secondary' }, 'Incluir'))),
    el('div', {}, el('h3', {}, el('label', { htmlFor: 'notas' }, 'Anotações')), campoNotas(a.id)),
    copiar, nota,
  );
}
const campoNotas = (id) => el('textarea', { id: 'notas', value: doAssunto(id).notas, oninput: (e) => { doAssunto(id).notas = e.target.value; salvar(); } });

async function copiarControle(e) {
  const botao = e.currentTarget;
  const texto = [`${dados.titulo}: controle em ${new Date().toLocaleDateString('pt-BR')}`,
    ...dados.assuntos.map((a) => {
      const c = doAssunto(a.id);
      return [`\n${a.nome}: ${c.andamento}`, ...pendencias(a).map((p) => `${c.feitas.includes(p) ? '[x]' : '[ ]'} ${p}`), c.notas.trim() && `Anotações: ${c.notas.trim()}`].filter(Boolean).join('\n');
    }), doAssunto('geral').notas.trim() && `\nAnotações gerais: ${doAssunto('geral').notas.trim()}`].filter(Boolean).join('\n');
  try {
    await navigator.clipboard.writeText(texto);
    botao.lastChild.textContent = 'Copiado';
  } catch {
    botao.lastChild.textContent = 'Não deu pra copiar';
  }
  setTimeout(() => { botao.lastChild.textContent = 'Copiar controle'; }, 2000);
}

/* ---------- Assuntos ---------- */
function desenharAssuntos() {
  const item = (id, nome, detalhe) => el('button', {
    type: 'button', className: 'assunto', 'aria-current': id === atual && !$('busca').value ? 'page' : undefined,
    onclick: () => { $('busca').value = ''; abrir(id, true); },
  }, nome, el('small', {}, detalhe));
  $('assuntos').replaceChildren(
    item('geral', 'Visão geral', 'O que usar e o que falta'),
    ...dados.assuntos.map((a) => {
      const n = faltam(a);
      return item(a.id, a.nome, [doAssunto(a.id).andamento, n && `${n === 1 ? 'falta' : 'faltam'} ${n}`].filter(Boolean).join(' · '));
    }),
    item('conversa', 'Conversa completa', `${dados.conversa.length} mensagens`),
  );
}

function abrir(id, focar) {
  atual = ['geral', 'conversa', ...dados.assuntos.map((a) => a.id)].includes(id) ? id : 'geral';
  history.replaceState(null, '', atual === 'geral' ? location.pathname : `#${atual}`);
  desenharAssuntos();
  desenharControle();
  const a = dados.assuntos.find((x) => x.id === atual);
  $('miolo').replaceChildren(...(a ? telaAssunto(a) : atual === 'conversa' ? telaConversa() : telaGeral()));
  atualizarSom();
  $('miolo').scrollTop = 0;
  if (!focar) return;
  $('miolo').focus({ preventScroll: true });
  $('assuntos').querySelector('[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  if (matchMedia('(max-width: 1099px)').matches) $('miolo').scrollIntoView();
}

/* ---------- Miolo ---------- */
const lista = (tag, itens) => el(tag, { className: 'lista' }, itens.map((x) => el('li', {}, x)));
const titulo = (t) => el('h1', { className: 'pc-h1' }, t);
const tempo = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const fonte = (f) => `${API}/arquivo/${f.id}`;
const todos = () => dados.assuntos.flatMap((a) => a.arquivos);
const desenho = (d) => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${d}</svg>`; return t.content; };
const PLAY = '<path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8A.8.8 0 0 0 8 5.2z"/>';
const PAUSA = '<rect x="6" y="5" width="4.5" height="14" rx="1"/><rect x="13.5" y="5" width="4.5" height="14" rx="1"/>';

function marcar(texto, busca) {
  const i = busca ? texto.toLowerCase().indexOf(busca.toLowerCase()) : -1;
  return i < 0 ? [texto] : [texto.slice(0, i), el('mark', {}, texto.slice(i, i + busca.length)), texto.slice(i + busca.length)];
}

/* Um player só: continua tocando enquanto a pessoa lê ou troca de assunto */
const som = new Audio();
som.preload = 'none';
let tocando = null;
function tocar(f) {
  if (tocando?.id === f.id) return som.paused ? som.play().catch(() => {}) : som.pause();
  tocando = f;
  const vel = som.playbackRate;
  som.src = fonte(f);
  som.defaultPlaybackRate = vel;
  som.playbackRate = vel;
  $('player-nome').textContent = f.titulo;
  $('player-quem').textContent = f.quem;
  $('player').hidden = false;
  document.body.classList.add('com-player');
  som.play().catch(() => {}); // o erro de verdade chega no evento 'error'
  atualizarSom();
}
function pararSom() {
  som.pause();
  som.removeAttribute('src');
  tocando = null;
  $('player').hidden = true;
  document.body.classList.remove('com-player');
  atualizarSom();
}
function atualizarSom() {
  const ativo = tocando && !som.paused;
  document.querySelectorAll('[data-som]').forEach((b) => {
    const este = b.dataset.som === tocando?.id;
    b.replaceChildren(desenho(este && ativo ? PAUSA : PLAY));
    b.ariaLabel = `${este && ativo ? 'Pausar' : 'Ouvir'}: ${b.dataset.titulo}`;
    b.closest('.audio').classList.toggle('is-atual', este);
  });
  $('player-botao').replaceChildren(desenho(ativo ? PAUSA : PLAY));
  $('player-botao').ariaLabel = ativo ? 'Pausar' : 'Tocar';
}
function andarSom() {
  if (!tocando || som.error) return;
  const total = tocando.segundos || som.duration || 0;
  $('player-barra').max = total;
  $('player-barra').value = som.currentTime;
  $('player-barra').setAttribute('aria-valuetext', `${tempo(som.currentTime)} de ${tempo(total)}`);
  $('player-tempo').textContent = `${tempo(som.currentTime)} / ${tempo(total)}`;
}
['play', 'pause', 'ended'].forEach((e) => som.addEventListener(e, atualizarSom));
['timeupdate', 'loadedmetadata', 'emptied'].forEach((e) => som.addEventListener(e, andarSom));
som.addEventListener('error', () => { if (tocando) $('player-tempo').textContent = 'Este aparelho não conseguiu tocar. Leia a transcrição ou baixe.'; });
$('player-botao').addEventListener('click', () => tocando && tocar(tocando));
$('player-barra').addEventListener('input', (e) => { som.currentTime = Number(e.target.value); });
$('player-vel').addEventListener('click', (e) => {
  som.playbackRate = { 1: 1.5, 1.5: 2, 2: 1 }[som.playbackRate] || 1;
  e.currentTarget.textContent = `${String(som.playbackRate).replace('.', ',')}x`;
});
$('player-fechar').addEventListener('click', pararSom);

function audio(f, busca) {
  const longa = !busca && f.transcricao.length > 190;
  const fala = el('p', { className: `audio__fala${longa ? ' is-curta' : ''}` }, marcar(f.transcricao, busca));
  return el('article', { className: 'audio' },
    el('button', { type: 'button', className: 'audio__play', 'data-som': f.id, 'data-titulo': f.titulo, onclick: () => tocar(f) }, desenho(PLAY)),
    el('div', { className: 'audio__corpo' },
      el('h3', {}, marcar(f.titulo, busca)),
      el('p', { className: 'audio__info num' }, `${f.quem} · ${f.dia} · ${tempo(f.segundos)}`),
      fala,
      el('div', { className: 'audio__acoes' },
        longa && el('button', {
          type: 'button', ariaExpanded: 'false',
          onclick: (e) => { const curta = fala.classList.toggle('is-curta'); e.currentTarget.ariaExpanded = String(!curta); e.currentTarget.textContent = curta ? 'Ler tudo' : 'Ler menos'; },
        }, 'Ler tudo'),
        el('a', { href: `${fonte(f)}?baixar`, download: f.nome, ariaLabel: `Baixar: ${f.titulo}` }, 'Baixar'))));
}

function ver(f) {
  const video = f.tipo === 'video';
  if (video) som.pause();
  $('visor-nome').textContent = f.titulo;
  $('visor-baixar').href = `${fonte(f)}?baixar`;
  $('visor-baixar').download = f.nome;
  $('visor-corpo').replaceChildren(
    video ? el('video', { src: fonte(f), controls: true, playsInline: true, autoplay: true }) : el('img', { src: fonte(f), alt: f.titulo }),
    ...(f.transcricao ? [el('p', {}, f.transcricao)] : []));
  $('visor').showModal();
}
$('visor').addEventListener('close', () => $('visor-corpo').replaceChildren());
$('visor').addEventListener('click', (e) => { if (e.target === $('visor')) $('visor').close(); });
$('visor-fechar').addEventListener('click', () => $('visor').close());

const midia = (f, busca) => el('button', { type: 'button', className: 'midia', onclick: () => ver(f) },
  el('span', { className: `midia__capa${f.tipo === 'video' ? ' midia__capa--video' : ''}` },
    f.tipo === 'video' ? desenho(PLAY) : el('img', { src: fonte(f), alt: '', loading: 'lazy' })),
  el('span', { className: 'midia__nome' }, marcar(f.titulo, busca)),
  el('small', {}, `${f.tipo === 'video' ? 'Vídeo' : 'Imagem'}${f.dia ? ` · ${f.dia}` : ''}`));
const grade = (fs, busca) => el('div', { className: 'midias' }, fs.map((f) => midia(f, busca)));

function numeros(d) {
  return el('div', { className: 'numeros' },
    el('div', { className: 'numeros__linha' }, d.itens.map(([valor, legenda]) => el('p', { className: valor.length > 10 ? 'is-frase' : '' }, el('strong', { className: 'num' }, valor), legenda))),
    el('p', { className: 'numeros__nota' }, d.nota));
}

function telaGeral() {
  return [
    titulo('Visão geral'),
    el('div', { className: 'frentes' }, dados.assuntos.filter((a) => a.destaque).map((a) => {
      const total = pendencias(a).length;
      const feitas = total - faltam(a);
      return el('button', { type: 'button', className: 'frente', onclick: () => abrir(a.id, true) },
        el('span', { className: 'frente__nome' }, a.nome, el('small', {}, a.situacao)),
        el('span', { className: 'frente__dado num' }, a.destaque.itens.map(([v, legenda]) => el('span', { className: v.length > 10 ? 'is-frase' : '' }, v, el('small', {}, legenda)))),
        el('span', { className: 'frente__falta' }, `Conseguido: ${feitas} de ${total}`,
          el('span', { className: 'frente__barra' }, el('span', { style: `width:${total ? (feitas / total) * 100 : 0}%` }))));
    })),
    el('div', { className: 'lados' },
      el('section', { className: 'bloco bloco--alerta' }, el('h2', {}, 'O que não pode ir para post'), lista('ul', dados.naoPostar)),
      el('section', { className: 'bloco' }, el('h2', {}, 'Sugestão de ordem'), lista('ol', dados.ordem))),
    ...dados.documentos.map((d) => el('p', { className: 'resumo' }, 'Pra ler fora daqui: ', el('a', { href: fonte(d), download: d.nome }, 'baixar o resumo em Word'))),
  ];
}

function telaAssunto(a) {
  const escrito = a.temos.filter(([t]) => /^(Documentado|Escrito|Por escrito|Conta)/.test(t));
  const falado = a.temos.filter((x) => !escrito.includes(x));
  const bloco = (nome, itens) => itens.length > 0 && el('section', { className: 'bloco' }, el('h2', {}, nome),
    el('dl', {}, itens.map(([t, d]) => el('div', {}, el('dt', {}, t), el('dd', {}, d)))));
  const audios = a.arquivos.filter((f) => f.tipo === 'audio');
  const vistos = a.arquivos.filter((f) => f.tipo !== 'audio');
  const n = faltam(a);
  return [
    titulo(a.nome),
    el('div', { className: 'situacao' }, el('span', { className: 'pc-faixa' }, a.situacao),
      n > 0 && el('button', { type: 'button', className: 'so-celular', onclick: () => $('controle').scrollIntoView({ behavior: 'smooth' }) }, `Ver o que falta (${n})`)),
    a.destaque && numeros(a.destaque),
    a.temos.length > 0 && el('div', { className: 'lados' }, bloco('Por escrito', escrito), bloco('Relatos e falas', falado)),
    vistos.length > 0 && el('h2', { className: 'secao' }, 'Prints e vídeos'), vistos.length > 0 && grade(vistos),
    audios.length > 0 && listaDeAudios(audios),
  ].filter(Boolean);
}

function listaDeAudios(audios) {
  const vozes = ['Sindicato', 'Evaldo', 'Grupo'].filter((v) => audios.some((f) => f.quem === v));
  const caixa = el('div', { className: 'audios' });
  const filtros = el('div', { className: 'filtros', role: 'group', ariaLabel: 'Quem fala' });
  const mostrar = (voz) => {
    const visiveis = audios.filter((f) => !voz || f.quem === voz);
    caixa.replaceChildren(...visiveis.map((f) => audio(f)));
    [...filtros.children].forEach((b) => { b.ariaPressed = String((b.dataset.voz || '') === voz); });
    atualizarSom();
  };
  const opcao = (voz, nome, n) => el('button', { type: 'button', 'data-voz': voz, onclick: () => mostrar(voz) }, `${nome} (${n})`);
  filtros.append(opcao('', 'Todos', audios.length), ...vozes.map((v) => opcao(v, v, audios.filter((f) => f.quem === v).length)));
  mostrar('');
  return el('section', {},
    el('div', { className: 'secao secao--audios' }, el('h2', {}, 'Áudios'), vozes.length > 1 && filtros),
    el('p', { className: 'pc-muted aviso' }, 'A transcrição é automática e pode ter erro. Ouça antes de citar.'), caixa);
}

// link vira link; o endereço comprido vira só o nome do site
const comLinks = (texto) => texto.split(/(https?:\/\/\S+)/).map((p) => (/^https?:\/\//.test(p) && URL.canParse(p)
  ? el('a', { href: p, target: '_blank', rel: 'noopener noreferrer' }, `Abrir link (${new URL(p).hostname.replace('www.', '')})`) : p));

function mensagem(m, busca, seguida) {
  const f = m.arquivo && todos().find((x) => x.id === m.arquivo);
  return el('div', { className: `msg${/^Evaldo/.test(m.autor || '') ? ' msg--evaldo' : ''}${seguida ? ' msg--seguida' : ''}` },
    !seguida && el('p', { className: 'msg__autor' }, m.autor || 'Aviso do grupo'),
    m.texto && el('p', { className: 'msg__texto' }, busca ? marcar(m.texto, busca) : comLinks(m.texto)),
    f && (f.tipo === 'audio' ? audio(f) : midia(f)),
    el('span', { className: 'msg__hora num' }, busca ? `${m.dia} ${m.hora}` : m.hora));
}
function telaConversa() {
  const dias = [...new Set(dados.conversa.map((m) => m.dia))];
  const partes = dias.map((dia) => {
    const secao = el('section', { className: 'dia' }, el('h2', {}, dia));
    let avisos = [];
    let anterior = null;
    const fecharAvisos = () => {
      if (avisos.length) secao.append(el('details', { className: 'avisos' }, el('summary', {}, avisos.length === 1 ? '1 aviso do grupo' : `${avisos.length} avisos do grupo`), avisos.map((m) => el('p', {}, `${m.hora} ${m.texto}`))));
      avisos = [];
    };
    for (const m of dados.conversa.filter((x) => x.dia === dia)) {
      if (!m.autor) { avisos.push(m); anterior = null; continue; }
      fecharAvisos();
      secao.append(mensagem(m, '', m.autor === anterior));
      anterior = m.autor;
    }
    fecharAvisos();
    return secao;
  });
  return [
    titulo('Conversa completa'),
    el('div', { className: 'filtros filtros--dias', role: 'group', ariaLabel: 'Ir para o dia' }, dias.map((d, i) => el('button', { type: 'button', onclick: () => partes[i].scrollIntoView({ behavior: 'smooth' }) }, d))),
    ...partes,
  ];
}

$('busca').addEventListener('input', () => {
  const busca = $('busca').value.trim();
  if (!busca) return abrir(atual);
  const q = simples(busca);
  const achados = todos().filter((f) => simples(`${f.titulo} ${f.transcricao || ''}`).includes(q));
  const audios = achados.filter((f) => f.tipo === 'audio');
  const vistos = achados.filter((f) => f.tipo !== 'audio');
  const msgs = dados.conversa.filter((m) => m.texto && simples(m.texto).includes(q));
  const parte = (nome, itens, corpo) => (itens.length ? [el('h2', { className: 'secao' }, `${nome} (${itens.length})`), corpo()] : []);
  desenharAssuntos();
  $('miolo').replaceChildren(
    titulo('Busca'),
    ...(achados.length + msgs.length ? [] : [el('p', {}, `Nada com “${busca}”. Tente outra palavra.`)]),
    ...parte('Áudios', audios, () => el('div', { className: 'audios' }, audios.map((f) => audio(f, busca)))),
    ...parte('Prints e vídeos', vistos, () => grade(vistos, busca)),
    ...parte('Conversa', msgs, () => el('div', { className: 'dia' }, msgs.map((m) => mensagem(m, busca)))),
  );
  atualizarSom();
  $('miolo').scrollTop = 0;
});

hydrateIcons();
carregar().catch(() => mostrarPorta('Sem conexão. Tente de novo.'));
