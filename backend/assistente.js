// Assistente com RAG: recupera as imagens mais parecidas com a pergunta e
// pede ao LLM (padrao Qwen3.5-4B, Transformers.js, CPU) uma resposta baseada nelas.
// O LLM tambem pode chamar a ferramenta "excluir_imagens" para gerenciar o banco.
import { AutoTokenizer, AutoModelForCausalLM } from '@huggingface/transformers';
import { lerConfig } from './configuracao.js';
import { obterModelo, opcoes } from './modelos.js';
import { gerarEmbedding, similaridade } from './embeddings.js';
import { listarComEmbeddings, excluirImagem, buscarImagem } from './db.js';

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

export const carregarLlm = (cfg = lerConfig().llm) =>
  obterModelo('llm', cfg, async () => ({
    tokenizer: await AutoTokenizer.from_pretrained(cfg.modelo),
    modelo: await AutoModelForCausalLM.from_pretrained(cfg.modelo, opcoes(cfg)),
  }));

// Numeros citados: "imagem 4", "foto nº 4", "imagens 3 e 7".
const numerosCitados = (texto) =>
  [...texto.matchAll(/(?:imagens|imagem|fotos|foto)\s*(?:n[ºo.]*\s*)?#?(\d+(?:\s*(?:,|e)\s*\d+)*)/gi)]
    .flatMap((m) => m[1].match(/\d+/g).map(Number));

// Palavras do texto sem acento, sem plural simples e sem as que nao dizem nada sobre o conteudo da imagem.
const COMUNS = new Set(('imagem imagen foto tem alguma algum algun qual quai quanto quanta onde como esta esse essa este isso ' +
  'nao sao mas mai seu sua por num numa pode core mostra mostre banco sobre para pela pelo dela dele ela ele uma com que cor tamanho grande pequeno existe aparece ' +
  'exclua excluir apague apagar remova remover delete deletar elimine eliminar').split(' '));
const palavras = (texto) => new Set((texto.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z]+/g) || [])
  .map((p) => p.replace(/s$/, '')).filter((p) => p.length > 2 && !COMUNS.has(p)));

// A pergunta aponta para a resposta anterior: "ele é grande?", "a cor do céu nessa foto", "quais delas..."
const REFERENCIA = /(?<!\p{L})(?:[dn]?el[ea]s?|[dn]?ess[ea]s?|[dn]?est[ea]s?)(?!\p{L})/iu;

// 1) Recuperacao: ate N imagens, nesta ordem de prioridade: citadas pelo numero ("imagem 4"), com alguma palavra
// da pergunta na descricao ("polvo"), citadas na resposta anterior e as de descricao mais parecida com a
// pergunta (acima do minimo). Se a pergunta so aponta para a resposta anterior, usa apenas as imagens dela.
async function recuperar(pergunta, historico) {
  const vetor = await gerarEmbedding(pergunta);
  const citadas = numerosCitados(pergunta);
  const anteriores = historico.map((h) => numerosCitados(h.resposta)).findLast((ids) => ids.length) ?? [];
  const procuradas = palavras(pergunta);
  const prioridade = (img) => {
    if (citadas.includes(img.id)) return 3;
    if ([...palavras(img.descricaoPt)].some((p) => procuradas.has(p))) return 2;
    return anteriores.includes(img.id) ? 1 : 0;
  };
  const todas = listarComEmbeddings();
  const soAnteriores = !citadas.length && REFERENCIA.test(pergunta) && todas.some((img) => anteriores.includes(img.id));
  return (soAnteriores ? todas.filter((img) => anteriores.includes(img.id)) : todas)
    .map(({ embedding, ...img }) => ({ ...img, score: similaridade(vetor, embedding), prioridade: prioridade(img) }))
    .filter((img) => img.prioridade || img.score >= SIMILARIDADE_MINIMA)
    .sort((a, b) => b.prioridade - a.prioridade || b.score - a.score)
    .slice(0, QTD_CONTEXTO)
    .map(({ prioridade: _, ...img }) => img);
}

// 2) Geracao. Um LLM pequeno erra mais quando um unico prompt tenta responder perguntas E
// decidir exclusoes. Por isso ha dois prompts: pedidos de exclusao vao com a ferramenta excluir_imagens
// (o LLM escolhe quais imagens excluir); perguntas vao sem ferramenta, entao nunca excluem nada.
const PEDIDO_EXCLUSAO = /\b(exclu|apag|remov|delet|elimin)\w*/i;

const SISTEMA_PERGUNTA =
  'Você é o assistente de um banco de imagens. Responda em português, em uma ou duas frases, ' +
  'usando somente as descrições das imagens listadas.\n' +
  'Se alguma imagem mostrar o que o usuário procura, cite o número dela (ex.: "Sim, a imagem 3 mostra montanhas."). ' +
  'Se nenhuma mostrar, diga que não encontrou.\n' +
  'Se a descrição responder só em parte ou não responder, cite a imagem, diga o que a descrição informa sobre o assunto e avise o que falta.\n' +
  'Use a conversa anterior só para entender a que o usuário se refere (ex.: "ele", "essa foto").';

const SISTEMA_EXCLUSAO =
  'Você gerencia um banco de imagens. O usuário quer excluir imagens. ' +
  'Escolha na lista as imagens que correspondem ao pedido (pelo número citado ou pela descrição; ' +
  'considere sinônimos) e chame a ferramenta excluir_imagens com os números delas. ' +
  'Se nenhuma imagem da lista corresponder, responda em português que não encontrou.';

// historico: ultimas trocas [{ pergunta, resposta }]. So vale para perguntas: um "exclua ele" mal entendido apagaria
// a imagem errada, entao a exclusao exige o numero ou a descricao.
export async function gerar(pergunta, contexto, cfg = lerConfig().llm, historico = []) {
  const { tokenizer, modelo } = await carregarLlm(cfg);
  const exclusao = PEDIDO_EXCLUSAO.test(pergunta);
  // Sem a data de gravacao: nos testes, ela so atrapalhava o modelo a comparar as descricoes.
  const lista = contexto.length ? contexto.map((i) => `Imagem ${i.id}: ${i.descricaoPt}`).join('\n') : '(nenhuma)';
  const validos = exclusao ? `\n\nNúmeros válidos: ${contexto.map((i) => i.id).join(', ')}.` : '\n';
  const mensagens = [
    { role: 'system', content: exclusao ? SISTEMA_EXCLUSAO : SISTEMA_PERGUNTA },
    ...(exclusao ? [] : historico).flatMap((h) => [{ role: 'user', content: h.pergunta }, { role: 'assistant', content: h.resposta }]),
    { role: 'user', content: `Imagens encontradas no banco:\n${lista}${validos}\nPedido do usuário: ${pergunta}` },
  ];
  const entradas = tokenizer.apply_chat_template(mensagens, {
    ...(exclusao && { tools: FERRAMENTAS }), add_generation_prompt: true, return_dict: true,
    enable_thinking: false, // modelos com modo "pensamento" (ex.: Qwen3.5) respondem direto
  });
  const saida = await modelo.generate({ ...entradas, max_new_tokens: 200, do_sample: false });
  const novosTokens = saida.slice(null, [entradas.input_ids.dims[1], null]);
  const texto = tokenizer.batch_decode(novosTokens, { skip_special_tokens: true })[0];
  return texto.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}

// Le a chamada de ferramenta. Dois formatos, conforme a familia do modelo:
//   Qwen3.5:          <tool_call><function=excluir_imagens><parameter=ids>[2]</parameter></function></tool_call>
//   Qwen2.5 e outros: <tool_call>{"name":"excluir_imagens","arguments":{"ids":[2]}}</tool_call>
export function lerChamadaFerramenta(texto) {
  const ids = texto.match(/<function=excluir_imagens>\s*<parameter=ids>([\s\S]*?)<\/parameter>/)?.[1];
  if (ids !== undefined) return { ids: (ids.match(/\d+/g) || []).map(Number) };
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

export async function perguntar(pergunta, conversa = []) {
  const exclusao = PEDIDO_EXCLUSAO.test(pergunta);
  const historico = exclusao ? [] : conversa;
  // Numero citado que nao existe no banco: responde direto, sem chamar o LLM.
  const inexistente = numerosCitados(pergunta).find((id) => !buscarImagem(id));
  if (inexistente !== undefined) {
    return { resposta: `A imagem ${inexistente} não existe no banco.`, acao: null, fontes: [] };
  }
  const contexto = await recuperar(pergunta, historico);
  // Sem imagens relacionadas nao ha o que responder nem excluir: evita que o LLM invente.
  if (!contexto.length) {
    const resposta = exclusao
      ? 'Não encontrei a imagem para excluir. Diga o número dela ou descreva o que aparece nela.'
      : 'Não encontrei no banco imagens relacionadas ao seu pedido.';
    return { resposta, acao: null, fontes: [] };
  }
  const textoModelo = await gerar(pergunta, contexto, undefined, historico);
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
