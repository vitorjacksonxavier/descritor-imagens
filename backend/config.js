// Configuracao central: caminhos, modelos e enderecos (tudo pode ser trocado por variavel de ambiente).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '@huggingface/transformers';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const PORTA = Number(process.env.PORT || 3000);
export const PASTA_DADOS = process.env.PASTA_DADOS || path.join(raiz, 'data');
export const PASTA_FRONTEND = process.env.PASTA_FRONTEND || path.join(raiz, 'frontend', 'dist');
export const TTS_URL = process.env.TTS_URL || 'http://localhost:5000';

export const MODELOS = {
  traducao: process.env.MODELO_TRADUCAO || 'Xenova/nllb-200-distilled-600M',
  embeddings: process.env.MODELO_EMBEDDINGS || 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
  llm: process.env.MODELO_LLM || 'onnx-community/Qwen2.5-1.5B-Instruct',
};

// Modelos baixados do Hugging Face ficam numa pasta local (volume no Docker).
env.cacheDir = process.env.PASTA_MODELOS || path.join(raiz, 'modelos');
