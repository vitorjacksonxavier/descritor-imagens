// Aba 2: lista o banco de imagens, com descricao, audio e exclusao manual.
import { useEffect, useState } from 'react';
import { listarImagens, excluirImagem } from '../api.js';

export default function Galeria() {
  const [imagens, setImagens] = useState(null);
  const [erro, setErro] = useState('');

  const carregar = () => listarImagens().then(setImagens).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, []);

  async function excluir(img) {
    if (!confirm(`Excluir a imagem ${img.id}?`)) return;
    await excluirImagem(img.id).catch((e) => setErro(e.message));
    carregar();
  }

  if (erro) return <p className="status">Erro: {erro}</p>;
  if (!imagens) return <p className="status">Carregando...</p>;
  if (!imagens.length) return <p className="status">Nenhuma imagem no banco. Use a aba Descrever.</p>;

  return (
    <section className="grade">
      {imagens.map((img) => (
        <article key={img.id} className="cartao">
          <img src={img.imagemUrl} alt={img.descricaoPt} />
          <p><strong>#{img.id}</strong> · {img.criadoEm}</p>
          <p>{img.descricaoPt}</p>
          <p className="dica">{img.legendaEn}</p>
          {img.audioUrl && <audio controls src={img.audioUrl} />}
          <button className="perigo" onClick={() => excluir(img)}>Excluir</button>
        </article>
      ))}
    </section>
  );
}
