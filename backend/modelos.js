// Cache dos modelos carregados na memoria: cada modelo e carregado uma unica vez.
// Ao trocar de modelo (ou depois de um benchmark), os que nao estao em uso sao descartados.
import { lerConfig } from './configuracao.js';

const cache = new Map(); // "tipo|modelo|dtype" -> Promise do modelo

const chave = (tipo, cfg) => `${tipo}|${cfg.modelo}|${cfg.dtype}`;

// Opcoes comuns do Transformers.js: so CPU, sem "memory arena" (economiza ~1,5 GB) e com
// numero de threads controlado (THREADS_CPU; 0 = automatico do ONNX Runtime).
const THREADS = Number(process.env.THREADS_CPU ?? 4);
export const opcoes = (cfg) => ({
  dtype: cfg.dtype,
  device: 'cpu',
  session_options: { enableCpuMemArena: false, ...(THREADS > 0 && { intraOpNumThreads: THREADS }) },
});

export function obterModelo(tipo, cfg, criar) {
  const k = chave(tipo, cfg);
  if (!cache.has(k)) {
    const promessa = criar();
    promessa.catch(() => cache.delete(k)); // falhou (ex.: modelo inexistente): permite tentar de novo
    cache.set(k, promessa);
  }
  return cache.get(k);
}

// Descarta da memoria os modelos do tipo que nao sao o configurado.
export async function liberarInativos(tipo) {
  const ativo = chave(tipo, lerConfig()[tipo]);
  for (const [k, promessa] of cache) {
    if (!k.startsWith(`${tipo}|`) || k === ativo) continue;
    cache.delete(k);
    const m = await promessa.catch(() => null);
    for (const parte of [m, m?.modelo]) await parte?.dispose?.().catch(() => {});
  }
}
