// Traducao EN -> PT (Transformers.js, CPU). Padrao: NLLB-200.
import { pipeline } from '@huggingface/transformers';
import { lerConfig } from './configuracao.js';
import { obterModelo, opcoes } from './modelos.js';

// Cada familia de modelo usa seus proprios codigos de idioma.
function idiomas(modelo) {
  const m = modelo.toLowerCase();
  if (m.includes('nllb')) return { src_lang: 'eng_Latn', tgt_lang: 'por_Latn' };
  if (m.includes('m2m100')) return { src_lang: 'en', tgt_lang: 'pt' };
  if (m.includes('mbart')) return { src_lang: 'en_XX', tgt_lang: 'pt_XX' };
  return {}; // modelos de um unico par (ex.: opus-mt-en-xx)
}

export const carregarTradutor = (cfg = lerConfig().traducao) =>
  obterModelo('traducao', cfg, () => pipeline('translation', cfg.modelo, opcoes(cfg)));

// Traduz frase a frase: com varias frases de uma vez, o NLLB as vezes omite a ultima.
export async function traduzir(textoIngles, cfg = lerConfig().traducao) {
  const tradutor = await carregarTradutor(cfg);
  const frases = textoIngles.trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  const traduzidas = [];
  for (const frase of frases) {
    const [saida] = await tradutor(frase, { ...idiomas(cfg.modelo), max_new_tokens: 256 });
    traduzidas.push(saida.translation_text);
  }
  return traduzidas.join(' ');
}
