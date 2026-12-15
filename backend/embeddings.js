// Embeddings (vetores de significado) para a busca semantica do RAG.
import { pipeline } from '@huggingface/transformers';
import { MODELOS } from './config.js';

let extrator = null;

export async function gerarEmbedding(texto) {
  extrator ??= await pipeline('feature-extraction', MODELOS.embeddings, { dtype: 'q8', device: 'cpu', session_options: { enableCpuMemArena: false } });
  const tensor = await extrator(texto, { pooling: 'mean', normalize: true });
  return Array.from(tensor.data);
}

// Vetores normalizados: o produto escalar e a similaridade de cosseno.
export function similaridade(a, b) {
  let soma = 0;
  for (let i = 0; i < a.length; i++) soma += a[i] * b[i];
  return soma;
}
