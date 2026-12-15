// Aba 3: perguntas sobre o banco de imagens (RAG). O assistente tambem exclui imagens quando pedido.
import { useState } from 'react';
import { perguntar, falar, acompanharModelos } from '../api.js';

const EXEMPLOS = ['Tem alguma foto com montanhas?', 'Quais imagens são azuis?', 'O que tem na imagem 4?', 'Exclua a imagem do objeto azul'];

export default function Assistente() {
  const [pergunta, setPergunta] = useState('');
  const [conversa, setConversa] = useState([]);
  const [ocupado, setOcupado] = useState(false);
  const [status, setStatus] = useState(''); // download ou carga do modelo

  async function enviar(texto) {
    if (!texto.trim()) return;
    setOcupado(true);
    setPergunta('');
    const parar = acompanharModelos(setStatus);
    const t = performance.now();
    try {
      // As 2 ultimas trocas, da mais antiga para a mais nova, para o LLM entender "ele", "essa foto"...
      const historico = conversa.filter((c) => !c.erro).slice(0, 2).reverse().map(({ pergunta: p, resposta }) => ({ pergunta: p, resposta }));
      const r = await perguntar(texto, historico);
      setConversa((c) => [{ pergunta: texto, ...r, segundos: (performance.now() - t) / 1000 }, ...c]);
    } catch (erro) {
      setConversa((c) => [{ pergunta: texto, resposta: `Erro: ${erro.message}`, fontes: [], erro: true }, ...c]);
    } finally {
      parar();
      setStatus('');
      setOcupado(false);
    }
  }

  async function ouvir(item) {
    new Audio(await falar(item.resposta)).play();
  }

  return (
    <section className="cartao">
      <h2>Assistente do banco de imagens</h2>
      <p className="dica">Pergunte sobre as imagens gravadas ou peça para excluir alguma.</p>
      <form onSubmit={(e) => { e.preventDefault(); enviar(pergunta); }}>
        <input value={pergunta} onChange={(e) => setPergunta(e.target.value)} placeholder="Ex.: Tem alguma foto de praia?" disabled={ocupado} />
        <button disabled={ocupado}>{ocupado ? 'Pensando...' : 'Enviar'}</button>
      </form>
      <div className="exemplos">
        {EXEMPLOS.map((e) => <button key={e} className="leve" onClick={() => enviar(e)} disabled={ocupado}>{e}</button>)}
      </div>

      {ocupado && <p className="status">{status || 'Procurando nas imagens e escrevendo a resposta...'}</p>}

      {conversa.map((item, i) => (
        <div key={i} className="bloco">
          <p className="dica">Você: {item.pergunta}</p>
          <p className={item.acao ? 'acao' : ''}>{item.resposta}</p>
          {item.segundos && <p className="dica">{item.segundos.toFixed(1)} s · <button className="leve" onClick={() => ouvir(item)}>🔊 Ouvir</button></p>}
          {item.fontes?.length > 0 && (
            <details open>
              <summary>Imagens consultadas (RAG)</summary>
              <div className="fontes">
                {item.fontes.map((f) => (
                  <figure key={f.id}>
                    <img src={f.imagemUrl} alt={f.descricaoPt} />
                    <figcaption>#{f.id} · similaridade {f.score}</figcaption>
                  </figure>
                ))}
              </div>
            </details>
          )}
        </div>
      ))}
    </section>
  );
}
