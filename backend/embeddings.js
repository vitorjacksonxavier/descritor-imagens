// Embeddings (vetores de significado) para a busca semantica do RAG.
import { pipeline } from '@huggingface/transformers';
import { lerConfig } from './configuracao.js';
import { obterModelo, opcoes } from './modelos.js';

export const carregarEmbeddings = (cfg = lerConfig().embeddings) =>
  obterModelo('embeddings', cfg, () => pipeline('feature-extraction', cfg.modelo, opcoes(cfg)));

export async function gerarEmbedding(texto, cfg = lerConfig().embeddings) {
  const extrator = await carregarEmbeddings(cfg);
  const tensor = await extrator(texto, { pooling: 'mean', normalize: true });
  return Array.from(tensor.data);
}

// Vetores normalizados: o produto escalar e a similaridade de cosseno.
export function similaridade(a, b) {
  let soma = 0;
  for (let i = 0; i < a.length; i++) soma += a[i] * b[i];
  return soma;
}
