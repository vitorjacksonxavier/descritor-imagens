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
export const perguntar = async (pergunta) => (await pedir('/api/assistente', json({ pergunta }))).json();

export async function falar(texto) {
  const blob = await (await pedir('/api/tts', json({ texto }))).blob();
  return URL.createObjectURL(blob);
}

// Configuracao dos modelos e benchmarks (tela Configuracoes).
export const lerConfig = async () => (await pedir('/api/config')).json();
export const salvarConfig = async (config) => (await pedir('/api/config', { ...json(config), method: 'PUT' })).json();
export const benchmark = async (tipo, item) => (await pedir(`/api/benchmark/${tipo}`, json(item))).json();
