// Modelos em uso: lidos/gravados em data/config.json e alterados pela tela Configuracoes.
// O padrao sao os modelos escolhidos e testados para PCs de escritorio (so CPU, 16 GB).
import fs from 'node:fs';
import path from 'node:path';
import { PASTA_DADOS } from './config.js';

export const PADRAO = {
  legenda: { modelo: 'HuggingFaceTB/SmolVLM-500M-Instruct', dtype: 'q8' },
  traducao: { modelo: 'Xenova/nllb-200-distilled-600M', dtype: 'q8' },
  voz: { modelo: 'facebook/mms-tts-por', dtype: 'fp32' },
  embeddings: { modelo: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', dtype: 'q8' },
  llm: { modelo: 'onnx-community/Qwen2.5-1.5B-Instruct', dtype: 'q4' },
};
export const TIPOS = Object.keys(PADRAO);
export const DTYPES = ['fp32', 'fp16', 'q8', 'int8', 'uint8', 'q4', 'q4f16', 'bnb4'];

const ARQUIVO = path.join(PASTA_DADOS, 'config.json');
let atual = null;

export function lerConfig() {
  if (!atual) {
    const salvo = fs.existsSync(ARQUIVO) ? JSON.parse(fs.readFileSync(ARQUIVO, 'utf8')) : {};
    atual = Object.fromEntries(TIPOS.map((t) => [t, { ...PADRAO[t], ...salvo[t] }]));
  }
  return atual;
}

// Valida um item de configuracao ({modelo, dtype}) vindo da tela.
export function validarItem(tipo, item) {
  if (!TIPOS.includes(tipo)) throw Object.assign(new Error(`Tipo de modelo invalido: ${tipo}`), { status: 400 });
  const modelo = String(item?.modelo || '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(modelo)) throw Object.assign(new Error(`Informe o modelo no formato "autor/nome" (${tipo}).`), { status: 400 });
  const dtype = DTYPES.includes(item?.dtype) ? item.dtype : PADRAO[tipo].dtype;
  return { modelo, dtype };
}

export function salvarConfig(nova) {
  const validada = Object.fromEntries(TIPOS.map((t) => [t, validarItem(t, nova[t] ?? lerConfig()[t])]));
  fs.writeFileSync(ARQUIVO, JSON.stringify(validada, null, 2));
  atual = validada;
  return atual;
}
