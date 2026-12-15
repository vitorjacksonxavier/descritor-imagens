// Web Worker: gera a legenda da imagem NO NAVEGADOR com Transformers.js.
// Roda em segundo plano (a tela nao trava) e somente na CPU (WebAssembly).
import { AutoProcessor, Florence2ForConditionalGeneration, RawImage } from '@huggingface/transformers';

const MODELO = 'onnx-community/Florence-2-base-ft';
const TAREFA = '<DETAILED_CAPTION>';
let carregando = null;

function carregar() {
  carregando ??= Promise.all([
    Florence2ForConditionalGeneration.from_pretrained(MODELO, {
      dtype: 'q8',
      device: 'wasm', // CPU: nao usa GPU/WebGPU
      progress_callback: (p) => p.status === 'progress' && self.postMessage({ tipo: 'progresso', arquivo: p.file, pct: p.progress }),
    }),
    AutoProcessor.from_pretrained(MODELO),
  ]);
  return carregando;
}

self.onmessage = async ({ data }) => {
  try {
    const [modelo, processador] = await carregar();
    self.postMessage({ tipo: 'status', texto: 'Gerando legenda...' });
    const imagem = await RawImage.fromBlob(data.imagem);
    const entradas = await processador(imagem, TAREFA);
    const ids = await modelo.generate({ ...entradas, max_new_tokens: 100 });
    const texto = processador.batch_decode(ids, { skip_special_tokens: false })[0];
    const legenda = processador.post_process_generation(texto, TAREFA, imagem.size)[TAREFA];
    self.postMessage({ tipo: 'legenda', legenda: legenda.trim() });
  } catch (erro) {
    self.postMessage({ tipo: 'erro', texto: erro.message });
  }
};
