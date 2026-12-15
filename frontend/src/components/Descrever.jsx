// Aba 1: envia a imagem -> legenda (navegador) -> traducao + audio + gravacao (backend).
import { useState } from 'react';
import { salvarImagem, lerConfig } from '../api.js';
import { gerarLegenda } from '../legenda.js';

export default function Descrever() {
  const [arquivo, setArquivo] = useState(null);
  const [previa, setPrevia] = useState(null);
  const [status, setStatus] = useState('');
  const [legenda, setLegenda] = useState('');
  const [resultado, setResultado] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [tempos, setTempos] = useState({});

  function escolher(e) {
    const f = e.target.files[0];
    if (!f) return;
    setArquivo(f);
    setPrevia(URL.createObjectURL(f));
    setLegenda('');
    setResultado(null);
    setStatus('');
  }

  async function processar() {
    setOcupado(true);
    setResultado(null);
    try {
      setStatus('Carregando modelo de legenda...');
      let t = performance.now();
      const { atual } = await lerConfig(); // modelo de legenda escolhido em Configuracoes
      const { legenda: textoEn } = await gerarLegenda(arquivo, atual.legenda, setStatus);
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
