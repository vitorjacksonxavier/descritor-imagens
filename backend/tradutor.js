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

export async function traduzir(textoIngles, cfg = lerConfig().traducao) {
  const tradutor = await carregarTradutor(cfg);
  const [saida] = await tradutor(textoIngles, { ...idiomas(cfg.modelo), max_new_tokens: 256 });
  return saida.translation_text;
}
