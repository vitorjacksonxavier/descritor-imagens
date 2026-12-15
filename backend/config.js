// Configuracao central: caminhos e enderecos (variaveis de ambiente).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '@huggingface/transformers';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const PORTA = Number(process.env.PORT || 3000);
export const PASTA_DADOS = process.env.PASTA_DADOS || path.join(raiz, 'data');
export const PASTA_FRONTEND = process.env.PASTA_FRONTEND || path.join(raiz, 'frontend', 'dist');
export const TTS_URL = process.env.TTS_URL || 'http://localhost:5000';

// Modelos baixados do Hugging Face ficam numa pasta local (volume no Docker).
env.cacheDir = process.env.PASTA_MODELOS || path.join(raiz, 'modelos');
