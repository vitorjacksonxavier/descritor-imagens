// Web Worker: gera a legenda da imagem NO NAVEGADOR com Transformers.js.
// Roda em segundo plano (a tela nao trava) e somente na CPU (WebAssembly).
// O modelo vem da tela Configuracoes: Florence-2 usa o fluxo proprio; os demais, o pipeline image-to-text.
import { AutoProcessor, Florence2ForConditionalGeneration, RawImage, pipeline } from '@huggingface/transformers';

const TAREFA = '<DETAILED_CAPTION>';

// Habito do Florence-2: quase toda legenda detalhada comeca com "In this image we/I can see".
// O prefixo nao descreve nada, entao e removido (so no fluxo do Florence-2; outros modelos ficam intactos).
const PREFIXO_FLORENCE = /^in this (?:image|picture|photo)\s*,?\s*(?:(?:we|i) can (?:also )?see|there (?:is|are))\s+/i;
function limparFlorence(legenda) {
  const limpa = legenda.replace(PREFIXO_FLORENCE, '');
  return limpa ? limpa[0].toUpperCase() + limpa.slice(1) : legenda;
}
let atual = { chave: null, promessa: null };

const progresso = (p) => p.status === 'progress' && self.postMessage({ tipo: 'progresso', arquivo: p.file, pct: p.progress });

async function criar({ modelo, dtype }) {
  const opcoes = { dtype, device: 'wasm', progress_callback: progresso }; // wasm = CPU
  if (/florence-2/i.test(modelo)) {
    const [m, processador] = await Promise.all([
      Florence2ForConditionalGeneration.from_pretrained(modelo, opcoes),
      AutoProcessor.from_pretrained(modelo),
    ]);
    return {
      descartar: () => m.dispose(),
      async legendar(imagem) {
        const entradas = await processador(imagem, TAREFA);
        const ids = await m.generate({ ...entradas, max_new_tokens: 100 });
        const texto = processador.batch_decode(ids, { skip_special_tokens: false })[0];
        return limparFlorence(processador.post_process_generation(texto, TAREFA, imagem.size)[TAREFA].trim());
      },
    };
  }
  const pipe = await pipeline('image-to-text', modelo, opcoes);
  return {
    descartar: () => pipe.dispose(),
    async legendar(imagem) {
      const [saida] = await pipe(imagem, { max_new_tokens: 100 });
      return saida.generated_text;
    },
  };
}

// Mantem um modelo por vez na memoria do navegador.
async function obter(cfg) {
  const chave = `${cfg.modelo}|${cfg.dtype}`;
  if (atual.chave !== chave) {
    const anterior = atual.promessa;
    atual = { chave, promessa: criar(cfg) };
    atual.promessa.catch(() => { atual = { chave: null, promessa: null }; });
    anterior?.then((m) => m.descartar()).catch(() => {});
  }
  return atual.promessa;
}

self.onmessage = async ({ data }) => {
  try {
    let inicio = performance.now();
    const legendador = await obter(data.config);
    const carga = (performance.now() - inicio) / 1000;
    self.postMessage({ tipo: 'status', texto: 'Gerando legenda...' });
    inicio = performance.now();
    const imagem = await RawImage.fromBlob(data.imagem);
    const legenda = (await legendador.legendar(imagem)).trim();
    self.postMessage({ tipo: 'legenda', legenda, carga, execucao: (performance.now() - inicio) / 1000 });
  } catch (erro) {
    self.postMessage({ tipo: 'erro', texto: erro.message });
  }
};
