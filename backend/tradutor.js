// Traducao EN -> PT com o modelo NLLB-200 (Transformers.js, CPU).
import { pipeline } from '@huggingface/transformers';
import { MODELOS } from './config.js';

let tradutor = null; // carregado uma unica vez, na primeira traducao

export async function traduzir(textoIngles) {
  tradutor ??= await pipeline('translation', MODELOS.traducao, { dtype: 'q8', device: 'cpu', session_options: { enableCpuMemArena: false } });
  const [saida] = await tradutor(textoIngles, {
    src_lang: 'eng_Latn',
    tgt_lang: 'por_Latn',
    max_new_tokens: 256,
  });
  return saida.translation_text;
}
