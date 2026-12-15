// Aba 4: escolha dos modelos de IA e benchmark de cada um (tempo em segundos + resultado).
import { useEffect, useState } from 'react';
import { lerConfig, salvarConfig, benchmark, listarImagens } from '../api.js';
import { gerarLegenda } from '../legenda.js';

const MODELOS = [
  { tipo: 'legenda', nome: 'Legenda da imagem', onde: 'Navegador (Transformers.js, CPU)',
    dica: 'Florence-2, SmolVLM (VLM) ou qualquer modelo image-to-text com ONNX. Ex.: onnx-community/Florence-2-large-ft, HuggingFaceTB/SmolVLM-256M-Instruct, HuggingFaceTB/SmolVLM-500M-Instruct' },
  { tipo: 'traducao', nome: 'Tradução EN → PT', onde: 'Node.js (Transformers.js, CPU)',
    dica: 'Famílias NLLB, M2M100 ou mBART com ONNX. Ex.: Xenova/m2m100_418M' },
  { tipo: 'voz', nome: 'Síntese de voz', onde: 'Python/Flask (PyTorch, CPU)',
    dica: 'Qualquer modelo text-to-speech do Hugging Face. Ex.: suno/bark-small (bem mais lento em CPU)' },
  { tipo: 'embeddings', nome: 'Embeddings (busca do RAG)', onde: 'Node.js (Transformers.js, CPU)',
    dica: 'Modelos feature-extraction multilíngues. Ao trocar, o banco é reindexado. Ex.: Xenova/multilingual-e5-small' },
  { tipo: 'llm', nome: 'LLM do assistente', onde: 'Node.js (Transformers.js, CPU)',
    dica: 'Modelos instruct com ONNX e suporte a chamada de ferramentas (tool calling). Use o Benchmark para conferir se a exclusão funciona.' },
];

export default function Configuracoes() {
  const [dados, setDados] = useState(null); // { atual, padrao, dtypes }
  const [edicao, setEdicao] = useState(null);
  const [resultados, setResultados] = useState({});
  const [testando, setTestando] = useState('');
  const [imagemTeste, setImagemTeste] = useState(null);
  const [mensagem, setMensagem] = useState('');

  useEffect(() => {
    lerConfig().then((d) => { setDados(d); setEdicao(d.atual); }).catch((e) => setMensagem(`Erro: ${e.message}`));
  }, []);

  const alterar = (tipo, campo, valor) => setEdicao((e) => ({ ...e, [tipo]: { ...e[tipo], [campo]: valor } }));

  async function salvar() {
    setMensagem('Salvando (trocar o modelo de embeddings reindexa o banco)...');
    try {
      const r = await salvarConfig(edicao);
      setDados((d) => ({ ...d, atual: r.atual }));
      setEdicao(r.atual);
      setMensagem(`Configuração salva.${r.reindexadas ? ` ${r.reindexadas} imagem(ns) reindexada(s).` : ''}`);
    } catch (e) {
      setMensagem(`Erro: ${e.message}`);
    }
  }

  // A legenda roda no navegador; os demais modelos, no servidor.
  async function testarLegenda(item) {
    let imagem = imagemTeste;
    if (!imagem) {
      const [recente] = await listarImagens();
      if (!recente) throw new Error('Escolha uma imagem de teste ou grave uma imagem na aba Descrever.');
      imagem = await (await fetch(recente.imagemUrl)).blob();
    }
    const r = await gerarLegenda(imagem, item, (texto) => setResultados((x) => ({ ...x, legenda: { status: texto } })));
    return { cargaSegundos: r.carga, execucaoSegundos: r.execucao, resultado: { legenda: r.legenda } };
  }

  async function testar(tipo) {
    setTestando(tipo);
    setResultados((x) => ({ ...x, [tipo]: { status: 'Executando (a 1ª vez inclui o download do modelo)...' } }));
    try {
      const r = tipo === 'legenda' ? await testarLegenda(edicao[tipo]) : await benchmark(tipo, edicao[tipo]);
      setResultados((x) => ({ ...x, [tipo]: r }));
    } catch (e) {
      setResultados((x) => ({ ...x, [tipo]: { erro: e.message } }));
    } finally {
      setTestando('');
    }
  }

  if (!edicao) return <p className="status">{mensagem || 'Carregando...'}</p>;
  const alterado = JSON.stringify(edicao) !== JSON.stringify(dados.atual);

  return (
    <section className="cartao">
      <h2>Configurações dos modelos de IA</h2>
      <p className="dica">
        O padrão são os modelos testados para PCs de escritório (só CPU, 16 GB de RAM). Use <strong>Benchmark</strong> para
        medir um modelo antes de salvar: mostra o tempo de carga, o tempo de execução (em segundos) e o resultado.
      </p>

      {MODELOS.map(({ tipo, nome, onde, dica }) => {
        const r = resultados[tipo];
        const ehPadrao = JSON.stringify(edicao[tipo]) === JSON.stringify(dados.padrao[tipo]);
        return (
          <div key={tipo} className="bloco config">
            <h3>{nome} <span className="dica">· {onde}{ehPadrao ? ' · padrão' : ''}</span></h3>
            <div className="linha">
              <input value={edicao[tipo].modelo} onChange={(e) => alterar(tipo, 'modelo', e.target.value)} aria-label={`Modelo de ${nome}`} />
              {tipo !== 'voz' && (
                <select value={edicao[tipo].dtype} onChange={(e) => alterar(tipo, 'dtype', e.target.value)} aria-label={`Precisão de ${nome}`}>
                  {dados.dtypes.map((d) => <option key={d}>{d}</option>)}
                </select>
              )}
              <button onClick={() => testar(tipo)} disabled={!!testando}>{testando === tipo ? 'Testando...' : 'Benchmark'}</button>
            </div>
            <p className="dica">{dica}</p>
            {tipo === 'legenda' && (
              <label className="dica">Imagem de teste (opcional; sem ela usa a mais recente do banco):{' '}
                <input type="file" accept="image/*" onChange={(e) => setImagemTeste(e.target.files[0] || null)} />
              </label>
            )}
            {r?.status && <p className="status">{r.status}</p>}
            {r?.erro && <p className="acao">Erro: {r.erro}</p>}
            {r?.execucaoSegundos !== undefined && (
              <div className="resultado">
                <p><strong>Carga: {r.cargaSegundos.toFixed(2)} s · Execução: {r.execucaoSegundos.toFixed(2)} s</strong></p>
                <ul>
                  {Object.entries(r.resultado).map(([k, v]) => (
                    <li key={k}><strong>{k}:</strong> {typeof v === 'boolean' ? (v ? '✔ sim' : '✘ não') : String(v)}</li>
                  ))}
                </ul>
                {r.audio && <audio controls src={r.audio} />}
              </div>
            )}
          </div>
        );
      })}

      <div className="linha">
        <button onClick={salvar} disabled={!alterado || !!testando}>Salvar configuração</button>
        <button className="leve" onClick={() => setEdicao(dados.padrao)} disabled={!!testando}>Restaurar padrões</button>
      </div>
      {mensagem && <p className="status">{mensagem}</p>}
    </section>
  );
}
