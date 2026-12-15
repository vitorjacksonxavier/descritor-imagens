// Web Worker: gera a legenda da imagem NO NAVEGADOR com Transformers.js.
// Roda em segundo plano (a tela nao trava) e somente na CPU (WebAssembly).
// O modelo vem da tela Configuracoes. Tres fluxos: Florence-2 (tarefa <DETAILED_CAPTION>), SmolVLM (VLM que
// recebe uma instrucao em texto) e, para os demais, o pipeline image-to-text.
import { AutoModelForImageTextToText, AutoProcessor, Florence2ForConditionalGeneration, RawImage, StoppingCriteria, pipeline } from '@huggingface/transformers';

const TAREFA = '<DETAILED_CAPTION>';

const INSTRUCAO_VLM = "Describe this image in one or two detailed sentences. Start directly with the main subject, never with 'In this image'.";

// Varios modelos abrem a legenda falando da propria imagem, mesmo quando a instrucao pede o contrario:
// "In this image we can see...", "This image shows (a picture of)...", "The image is a...". Essa abertura nao
// descreve nada, entao e removida de qualquer modelo; se a legenda nao comeca assim, nada muda.
const IMAGEM = '(?:image|picture|photo|photograph)';
const PREFIXO = new RegExp(
  `^(?:in (?:this|the) ${IMAGEM}\\s*,?\\s*(?:(?:we|i) can (?:also )?see|there (?:is|are))` +
  `|(?:this|the) ${IMAGEM} (?:(?:shows|features|depicts|displays|presents|contains|captures)(?! (?:that|how)\\b)|is of|is(?= an? )))` +
  `\\s+(?:an? ${IMAGEM} of\\s+)?`, 'i');
function limparPrefixo(legenda) {
  const limpa = legenda.trim().replace(PREFIXO, '');
  return limpa ? limpa[0].toUpperCase() + limpa.slice(1) : legenda;
}
let atual = { chave: null, promessa: null };

const progresso = (p) => p.status === 'progress' && self.postMessage({ tipo: 'progresso', arquivo: p.file, pct: p.progress });

// Um VLM pequeno nao obedece ao "uma ou duas frases" da instrucao e as vezes continua escrevendo.
// Em vez de cortar no meio de uma frase, a geracao para assim que termina a 3a frase completa.
const MAX_FRASES = 3;
const MAX_TOKENS_VLM = 160; // so uma rede de seguranca: com MAX_FRASES, quase nunca e atingido
class ParaNoFimDaFrase extends StoppingCriteria {
  constructor(tokenizer, inicio) {
    super();
    this.tokenizer = tokenizer;
    this.inicio = inicio; // tamanho do prompt: conta so o texto gerado
  }
  _call(lotes) {
    return lotes.map((ids) => {
      const texto = this.tokenizer.decode(ids.slice(this.inicio), { skip_special_tokens: true }).trim();
      return /[.!?]$/.test(texto) && (texto.match(/[.!?](?:\s|$)/g) || []).length >= MAX_FRASES;
    });
  }
}

// Se ainda assim o limite de tokens for atingido (uma frase enorme), corta na ultima frase completa.
function frasesCompletas(texto) {
  const fim = Math.max(texto.lastIndexOf('. '), texto.lastIndexOf('! '), texto.lastIndexOf('? '));
  return /[.!?]$/.test(texto) || fim < 0 ? texto : texto.slice(0, fim + 1);
}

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
        return processador.post_process_generation(texto, TAREFA, imagem.size)[TAREFA];
      },
    };
  }
  if (/smolvlm/i.test(modelo)) {
    const [m, processador] = await Promise.all([
      // embed_tokens em fp32, como na documentacao do SmolVLM; o dtype escolhido vale para o resto
      AutoModelForImageTextToText.from_pretrained(modelo, { ...opcoes, dtype: { embed_tokens: 'fp32', vision_encoder: dtype, decoder_model_merged: dtype } }),
      AutoProcessor.from_pretrained(modelo),
    ]);
    const prompt = processador.apply_chat_template(
      [{ role: 'user', content: [{ type: 'image' }, { type: 'text', text: INSTRUCAO_VLM }] }],
      { add_generation_prompt: true },
    );
    return {
      descartar: () => m.dispose(),
      async legendar(imagem) {
        const entradas = await processador(prompt, [imagem], { do_image_splitting: false });
        const inicio = entradas.input_ids.dims.at(-1);
        const ids = await m.generate({
          ...entradas,
          max_new_tokens: MAX_TOKENS_VLM,
          do_sample: false,
          stopping_criteria: [new ParaNoFimDaFrase(processador.tokenizer, inicio)],
        });
        const novos = ids.slice(null, [inicio, null]); // so o texto gerado
        return frasesCompletas(processador.batch_decode(novos, { skip_special_tokens: true })[0].trim());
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
    const legenda = limparPrefixo(await legendador.legendar(imagem));
    self.postMessage({ tipo: 'legenda', legenda, carga, execucao: (performance.now() - inicio) / 1000 });
  } catch (erro) {
    self.postMessage({ tipo: 'erro', texto: erro.message });
  }
};
