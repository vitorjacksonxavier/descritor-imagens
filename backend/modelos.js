// Cache dos modelos carregados na memoria: cada modelo e carregado uma unica vez.
// Ao trocar de modelo (ou depois de um benchmark), os que nao estao em uso sao descartados.
import { lerConfig } from './configuracao.js';

const cache = new Map(); // "tipo|modelo|dtype" -> Promise do modelo

// Modelos sendo carregados agora: nome -> (arquivo -> { loaded, total }). A tela consulta para avisar o usuario.
const carregando = new Map();

// [{ modelo, baixando, baixado, total }] (bytes). Arquivo ja em disco so informa 100%: nao conta como download.
export const modelosCarregando = () => [...carregando].map(([modelo, arquivos]) => {
  const lista = [...arquivos.values()];
  const soma = (campo) => lista.reduce((t, a) => t + a[campo], 0);
  return { modelo, baixando: lista.some((a) => a.loaded < a.total), baixado: soma('loaded'), total: soma('total') };
});

const chave = (tipo, cfg) => `${tipo}|${cfg.modelo}|${cfg.dtype}`;

// Opcoes comuns do Transformers.js: so CPU, sem "memory arena" (economiza ~1,5 GB) e com
// numero de threads controlado (THREADS_CPU; 0 = automatico do ONNX Runtime).
const THREADS = Number(process.env.THREADS_CPU ?? 4);
export const opcoes = (cfg) => ({
  dtype: cfg.dtype,
  device: 'cpu',
  progress_callback: (p) => {
    if (p.status === 'progress' && p.total) carregando.get(p.name)?.set(p.file, { loaded: p.loaded, total: p.total });
  },
  session_options: { enableCpuMemArena: false, ...(THREADS > 0 && { intraOpNumThreads: THREADS }) },
});

export function obterModelo(tipo, cfg, criar) {
  const k = chave(tipo, cfg);
  if (!cache.has(k)) {
    carregando.set(cfg.modelo, new Map());
    const promessa = criar().finally(() => carregando.delete(cfg.modelo));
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
