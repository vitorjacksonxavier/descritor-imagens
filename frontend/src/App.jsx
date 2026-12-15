import { useState } from 'react';
import Descrever from './components/Descrever.jsx';
import Galeria from './components/Galeria.jsx';
import Assistente from './components/Assistente.jsx';
import Configuracoes from './components/Configuracoes.jsx';

const ABAS = { Descrever, Galeria, Assistente, 'Configurações': Configuracoes };

export default function App() {
  const [aba, setAba] = useState('Descrever');
  const Tela = ABAS[aba];
  return (
    <main>
      <header>
        <h1>Descritor de Imagens</h1>
        <p>Legenda, tradução, áudio e perguntas sobre as suas imagens — com IA local, só na CPU.</p>
        <nav>
          {Object.keys(ABAS).map((nome) => (
            <button key={nome} className={nome === aba ? 'ativa' : ''} onClick={() => setAba(nome)}>{nome}</button>
          ))}
        </nav>
      </header>
      <Tela />
    </main>
  );
}
