// Aba 1: envia a imagem -> legenda (navegador) -> traducao + audio + gravacao (backend).
import { useEffect, useRef, useState } from 'react';
import { salvarImagem } from '../api.js';

export default function Descrever() {
  const worker = useRef(null);
  const [arquivo, setArquivo] = useState(null);
  const [previa, setPrevia] = useState(null);
  const [status, setStatus] = useState('');
  const [legenda, setLegenda] = useState('');
  const [resultado, setResultado] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [tempos, setTempos] = useState({});

  useEffect(() => {
    worker.current = new Worker(new URL('../captionWorker.js', import.meta.url), { type: 'module' });
    return () => worker.current.terminate();
  }, []);

  function escolher(e) {
    const f = e.target.files[0];
    if (!f) return;
    setArquivo(f);
    setPrevia(URL.createObjectURL(f));
    setLegenda('');
    setResultado(null);
    setStatus('');
  }

  // Pede a legenda ao Web Worker e espera a resposta.
  function gerarLegenda(imagem) {
    return new Promise((resolve, reject) => {
      worker.current.onmessage = ({ data }) => {
        if (data.tipo === 'progresso') setStatus(`Baixando modelo de legenda (só na 1ª vez): ${data.arquivo} ${Math.round(data.pct)}%`);
        if (data.tipo === 'status') setStatus(data.texto);
        if (data.tipo === 'legenda') resolve(data.legenda);
        if (data.tipo === 'erro') reject(new Error(data.texto));
      };
      worker.current.postMessage({ imagem });
    });
  }

  async function processar() {
    setOcupado(true);
    setResultado(null);
    try {
      setStatus('Carregando modelo de legenda...');
      let t = performance.now();
      const textoEn = await gerarLegenda(arquivo);
      const tLegenda = performance.now() - t;
      setLegenda(textoEn);
      setStatus('Traduzindo, gerando áudio e gravando no banco...');
      t = performance.now();
      setResultado(await salvarImagem(arquivo, textoEn));
      setTempos({ legenda: tLegenda / 1000, backend: (performance.now() - t) / 1000 });
      setStatus('');
    } catch (erro) {
      setStatus(`Erro: ${erro.message}`);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="cartao">
      <h2>Descrever uma imagem</h2>
      <input type="file" accept="image/*" onChange={escolher} disabled={ocupado} />
      {previa && <img className="previa" src={previa} alt="Imagem escolhida" />}
      <button onClick={processar} disabled={!arquivo || ocupado}>
        {ocupado ? 'Processando...' : 'Gerar descrição, tradução e áudio'}
      </button>
      {status && <p className="status">{status}</p>}

      {legenda && (
        <div className="bloco">
          <h3>1. Legenda (inglês, gerada no navegador)</h3>
          <p>{legenda}</p>
        </div>
      )}
      {resultado && (
        <>
          <div className="bloco">
            <h3>2. Tradução (português)</h3>
            <p>{resultado.descricaoPt}</p>
          </div>
          <div className="bloco">
            <h3>3. Áudio</h3>
            <audio controls autoPlay src={resultado.audioUrl} />
          </div>
          <p className="dica">
            Gravada no banco como imagem {resultado.id}. Tempos: legenda {tempos.legenda.toFixed(1)} s · tradução + áudio + gravação {tempos.backend.toFixed(1)} s.
          </p>
        </>
      )}
    </section>
  );
}
