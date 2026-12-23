// Figurinhas do chat. Vão pela sala como um texto curto ("[fig:bolha-oi]") e
// cada navegador troca pelo desenho — assim o servidor não muda nada.
// São as duas bolhas do GoLive (íris e ciano, as do palco vazio) com caras,
// desenhadas em SVG (public/stickers/). Na transcrição entram como
// "(figurinha: ...)".

import { tx } from './i18n.js';

const LIST = [
  ['bolha-oi', 'Oi!', 'Hi!'],
  ['bolha-rindo', 'Rindo muito', 'Laughing hard'],
  ['bolha-uau', 'Uau', 'Whoa'],
  ['bolha-pipoca', 'Pipoca', 'Popcorn'],
  ['bolha-coracao', 'Apaixonado', 'In love'],
  ['bolha-chorando', 'Chorando', 'Crying'],
  ['bolha-dormindo', 'Dormindo', 'Sleepy'],
  ['bolha-juntinhos', 'Juntinhos', 'Together'],
];

export const STICKERS = LIST.map(([id, pt, en]) => ({
  id,
  get alt() { return tx(pt, en); }, // o idioma só é conhecido depois de carregar
  src: `/stickers/${id}.svg`,
}));

export const stickerToken = (id) => `[fig:${id}]`;

export function parseSticker(text) {
  const m = /^\[fig:([a-z0-9-]+)\]$/.exec(String(text || '').trim());
  return m ? STICKERS.find((s) => s.id === m[1]) || null : null;
}

// pra transcrição: troca o código pelo nome da figurinha
export function stickerText(text) {
  const s = parseSticker(text);
  return s ? tx(`(figurinha: ${s.alt})`, `(sticker: ${s.alt})`) : text;
}
