// Benchmark de modelos: mede o tempo de carga e o de execucao com uma entrada fixa
// e devolve o resultado. Serve para comparar o modelo atual com candidatos novos.
// (O benchmark de legenda roda no navegador, porque e la que esse modelo executa.)
import { carregarTradutor, traduzir } from './tradutor.js';
import { carregarEmbeddings, gerarEmbedding, similaridade } from './embeddings.js';
import { carregarLlm, gerar, lerChamadaFerramenta } from './assistente.js';
import { sintetizarAudio } from './tts.js';
import { liberarInativos } from './modelos.js';

const segundos = (inicio) => Number(((performance.now() - inicio) / 1000).toFixed(2));

const FRASE_EN = 'A brown dog is running on the green grass next to a red ball.';
const FRASE_PT = 'Um cão marrom está correndo na grama verde ao lado de uma bola vermelha.';
const CONTEXTO_LLM = [
  { id: 1, criadoEm: '2026-01-10 10:00:00', descricaoPt: 'Um cão marrom correndo na areia da praia.' },
  { id: 2, criadoEm: '2026-01-11 15:30:00', descricaoPt: 'Um carro vermelho estacionado em uma rua da cidade.' },
];

const TESTES = {
  traducao: {
    carregar: carregarTradutor,
    executar: async (cfg) => ({ entrada: FRASE_EN, saida: await traduzir(FRASE_EN, cfg) }),
  },
  embeddings: {
    carregar: carregarEmbeddings,
    executar: async (cfg) => {
      const [base, parecida, diferente] = await Promise.all(
        ['um cachorro correndo na grama', 'a dog running on the grass', 'um carro vermelho na rua'].map((t) => gerarEmbedding(t, cfg)),
      );
      const sim1 = similaridade(base, parecida);
      const sim2 = similaridade(base, diferente);
      return {
        dimensoes: base.length,
        'similaridade "cachorro na grama" x "dog on the grass"': Number(sim1.toFixed(3)),
        'similaridade "cachorro na grama" x "carro vermelho"': Number(sim2.toFixed(3)),
        aprovado: sim1 > sim2,
      };
    },
  },
  llm: {
    carregar: carregarLlm,
    executar: async (cfg) => {
      const pergunta = 'Tem alguma foto de cachorro?';
      const resposta = await gerar(pergunta, CONTEXTO_LLM, cfg);
      const pedido = 'Exclua a foto do carro';
      const saidaPedido = await gerar(pedido, CONTEXTO_LLM, cfg);
      const chamada = lerChamadaFerramenta(saidaPedido);
      return {
        contexto: CONTEXTO_LLM.map((i) => `Imagem ${i.id}: ${i.descricaoPt}`).join(' | '),
        [pergunta]: resposta,
        [pedido]: chamada ? `chamou excluir_imagens(${JSON.stringify(chamada.ids)})` : `não chamou a ferramenta: ${saidaPedido}`,
        'resposta cita a imagem 1': /\b1\b/.test(resposta),
        'ferramenta correta': JSON.stringify(chamada?.ids) === '[2]',
        aprovado: /\b1\b/.test(resposta) && JSON.stringify(chamada?.ids) === '[2]',
      };
    },
  },
};

export async function executarBenchmark(tipo, cfg) {
  if (tipo === 'voz') {
    // O Flask mede a carga e a sintese; o audio volta para o navegador tocar.
    const inicio = performance.now();
    const audio = await sintetizarAudio(FRASE_PT, cfg);
    return {
      cargaSegundos: audio.tempos.carga,
      execucaoSegundos: audio.tempos.execucao,
      totalSegundos: segundos(inicio),
      resultado: { entrada: FRASE_PT },
      audio: `data:audio/wav;base64,${audio.toString('base64')}`,
    };
  }
  const teste = TESTES[tipo];
  if (!teste) throw Object.assign(new Error(`Sem benchmark no servidor para "${tipo}".`), { status: 400 });
  try {
    let inicio = performance.now();
    await teste.carregar(cfg);
    const cargaSegundos = segundos(inicio);
    inicio = performance.now();
    const resultado = await teste.executar(cfg);
    return { cargaSegundos, execucaoSegundos: segundos(inicio), resultado };
  } finally {
    await liberarInativos(tipo); // nao deixa o candidato ocupando memoria
  }
}
