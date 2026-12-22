// Figurinhas do chat. Vão pela sala como um texto curto ("[fig:stalin-cachimbo]")
// e cada navegador troca pelo desenho — assim o servidor não muda nada.
// Fotos históricas em domínio público, do Wikimedia Commons, recortadas em
// círculo (figurinhas/). Na ata entram como "(figurinha: ...)".

export const STICKERS = [
  { id: 'stalin-cachimbo', alt: 'Stalin com cachimbo' },
  { id: 'stalin-retrato-1942', alt: 'Stalin, retrato de 1942' },
  { id: 'stalin-teera-1943', alt: 'Stalin em Teerã, 1943' },
  { id: 'stalin-retrato-1948', alt: 'Stalin, retrato de 1948' },
  { id: 'stalin-colorida', alt: 'Stalin em cor, 1943' },
  { id: 'stalin-palmas', alt: 'Stalin e Maria Demchenko aplaudindo' },
  { id: 'stalin-gorki', alt: 'Stalin e Gorki' },
  { id: 'stalin-ficha-1911', alt: 'Stalin jovem, ficha de 1911' },
].map((s) => ({ ...s, src: `/pcbr-nacional/figurinhas/${s.id}.webp` }));

export const stickerToken = (id) => `[fig:${id}]`;

export function parseSticker(text) {
  const m = /^\[fig:([a-z0-9-]+)\]$/.exec(String(text || '').trim());
  return m ? STICKERS.find((s) => s.id === m[1]) || null : null;
}

// pra ata: troca o código pelo nome da figurinha
export function stickerText(text) {
  const s = parseSticker(text);
  return s ? `(figurinha: ${s.alt})` : text;
}
