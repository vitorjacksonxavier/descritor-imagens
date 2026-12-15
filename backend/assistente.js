// Assistente com RAG: recupera as imagens mais parecidas com a pergunta e
// pede ao LLM (Qwen2.5, Transformers.js, CPU) uma resposta baseada nelas.
// O LLM tambem pode chamar a ferramenta "excluir_imagens" para gerenciar o banco.
import { AutoTokenizer, AutoModelForCausalLM } from '@huggingface/transformers';
import { MODELOS } from './config.js';
import { gerarEmbedding, similaridade } from './embeddings.js';
import { listarComEmbeddings, excluirImagem } from './db.js';

const QTD_CONTEXTO = 5;
const SIMILARIDADE_MINIMA = Number(process.env.SIMILARIDADE_MINIMA || 0.3); // descarta imagens pouco relacionadas

const FERRAMENTAS = [{
  type: 'function',
  function: {
    name: 'excluir_imagens',
    description: 'Exclui do banco de dados as imagens indicadas. Use SOMENTE quando o usuario pedir para excluir, apagar ou remover imagens.',
    parameters: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'integer' }, description: 'Ids das imagens a excluir' } },
      required: ['ids'],
    },
  },
}];

let tokenizer = null;
let modelo = null;

async function carregarLlm() {
  tokenizer ??= await AutoTokenizer.from_pretrained(MODELOS.llm);
  modelo ??= await AutoModelForCausalLM.from_pretrained(MODELOS.llm, { dtype: 'q4', device: 'cpu', session_options: { enableCpuMemArena: false } });
}

// 1) Recuperacao: as N imagens com descricao mais parecida com a pergunta (acima do minimo).
async function recuperar(pergunta) {
  const vetor = await gerarEmbedding(pergunta);
  return listarComEmbeddings()
    .map(({ embedding, ...img }) => ({ ...img, score: similaridade(vetor, embedding) }))
    .filter((img) => img.score >= SIMILARIDADE_MINIMA)
    .sort((a, b) => b.score - a.score)
    .slice(0, QTD_CONTEXTO);
}

// 2) Geracao: monta o prompt com o contexto e deixa o modelo responder.
async function gerar(pergunta, contexto) {
  await carregarLlm();
  const textoContexto = contexto.length
    ? contexto.map((i) => `- Imagem ${i.id} (gravada em ${i.criadoEm}): ${i.descricaoPt}`).join('\n')
    : '(o banco esta vazio)';
  const mensagens = [
    {
      role: 'system',
      content:
        'Voce e o assistente de um banco de imagens. Regras: responda em portugues, em uma ou duas frases; ' +
        'use SOMENTE as imagens listadas pelo usuario (nunca invente imagens); cite o numero da imagem ' +
        '(ex.: "A imagem 4 mostra..."); considere sinonimos (agua pode ser lago, mar ou rio); ' +
        'se nenhuma imagem combinar, diga que nao encontrou. ' +
        'Se o usuario pedir para excluir, apagar ou remover, chame a ferramenta excluir_imagens.',
    },
    { role: 'user', content: `Imagens do banco relacionadas:\n${textoContexto}\n\nPedido: ${pergunta}` },
  ];
  const entradas = tokenizer.apply_chat_template(mensagens, {
    tools: FERRAMENTAS, add_generation_prompt: true, return_dict: true,
  });
  const saida = await modelo.generate({ ...entradas, max_new_tokens: 200, do_sample: false });
  const novosTokens = saida.slice(null, [entradas.input_ids.dims[1], null]);
  return tokenizer.batch_decode(novosTokens, { skip_special_tokens: true })[0].trim();
}

// Le uma chamada de ferramenta no formato do Qwen: <tool_call>{"name":..., "arguments":...}</tool_call>
function lerChamadaFerramenta(texto) {
  const json = texto.match(/<tool_call>\s*([\s\S]*?)\s*(<\/tool_call>|$)/)?.[1]
    ?? (texto.trim().startsWith('{') ? texto.trim() : null);
  if (!json) return null;
  try {
    const chamada = JSON.parse(json);
    return chamada.name === 'excluir_imagens' ? chamada.arguments : null;
  } catch {
    return null;
  }
}

export async function perguntar(pergunta) {
  const contexto = await recuperar(pergunta);
  const textoModelo = await gerar(pergunta, contexto);
  const fontes = contexto.map(({ score, ...img }) => ({ ...img, score: Number(score.toFixed(3)) }));

  const args = lerChamadaFerramenta(textoModelo);
  if (args) {
    // Seguranca: so exclui ids que estavam no contexto recuperado.
    const permitidos = new Set(contexto.map((i) => i.id));
    const ids = (args.ids || []).map(Number).filter((id) => permitidos.has(id));
    const excluidos = ids.filter((id) => excluirImagem(id));
    const resposta = excluidos.length
      ? `Pronto! Excluí do banco a(s) imagem(ns) de id ${excluidos.join(', ')}.`
      : 'Não encontrei no banco a imagem que você pediu para excluir.';
    return { resposta, acao: { tipo: 'exclusao', ids: excluidos }, fontes: fontes.filter((f) => !excluidos.includes(f.id)) };
  }
  return { resposta: textoModelo, acao: null, fontes };
}
