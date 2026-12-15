// Chamadas ao backend Node.js (o frontend nunca fala direto com o Flask).
async function pedir(url, opcoes) {
  const resposta = await fetch(url, opcoes);
  if (!resposta.ok) {
    const corpo = await resposta.json().catch(() => ({}));
    throw new Error(corpo.erro || `Erro ${resposta.status}`);
  }
  return resposta.status === 204 ? null : resposta;
}

const json = (corpo) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });

export async function salvarImagem(arquivo, legenda) {
  const form = new FormData();
  form.append('imagem', arquivo);
  form.append('legenda', legenda);
  return (await pedir('/api/imagens', { method: 'POST', body: form })).json();
}

export const listarImagens = async () => (await pedir('/api/imagens')).json();
export const excluirImagem = (id) => pedir(`/api/imagens/${id}`, { method: 'DELETE' });
export const perguntar = async (pergunta, historico) => (await pedir('/api/assistente', json({ pergunta, historico }))).json();

// Consulta a cada segundo se o backend esta baixando ou carregando um modelo e avisa com um texto
// ('' quando nao ha nada). Devolve a funcao que encerra a consulta.
export function acompanharModelos(aoMudar) {
  const mb = (bytes) => Math.round(bytes / 1e6).toLocaleString('pt-BR');
  const consultar = async () => {
    const [m] = await (await pedir('/api/modelos/carregando')).json();
    if (!m) return aoMudar('');
    if (!m.baixando) return aoMudar(`Carregando o modelo ${m.modelo} na memória...`);
    aoMudar(`Baixando o modelo ${m.modelo} (só na 1ª vez): ${Math.floor((100 * m.baixado) / m.total)}% (${mb(m.baixado)} de ${mb(m.total)} MB). Isso pode levar alguns minutos.`);
  };
  const relogio = setInterval(() => consultar().catch(() => {}), 1000);
  return () => clearInterval(relogio);
}

export async function falar(texto) {
  const blob = await (await pedir('/api/tts', json({ texto }))).blob();
  return URL.createObjectURL(blob);
}

// Configuracao dos modelos e benchmarks (tela Configuracoes).
export const lerConfig = async () => (await pedir('/api/config')).json();
export const salvarConfig = async (config) => (await pedir('/api/config', { ...json(config), method: 'PUT' })).json();
export const benchmark = async (tipo, item) => (await pedir(`/api/benchmark/${tipo}`, json(item))).json();
