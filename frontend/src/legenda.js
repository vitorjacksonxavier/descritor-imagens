// Acesso unico ao Web Worker de legenda (usado pelas abas Descrever e Configuracoes).
let worker = null;
let fila = Promise.resolve(); // uma legenda por vez

export function gerarLegenda(imagem, config, aoProgredir = () => {}) {
  worker ??= new Worker(new URL('./captionWorker.js', import.meta.url), { type: 'module' });
  const tarefa = fila.then(() => new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.tipo === 'progresso') aoProgredir(`Baixando modelo de legenda (só na 1ª vez): ${data.arquivo} ${Math.round(data.pct)}%`);
      if (data.tipo === 'status') aoProgredir(data.texto);
      if (data.tipo === 'legenda') resolve(data); // { legenda, carga, execucao }
      if (data.tipo === 'erro') reject(new Error(data.texto));
    };
    worker.postMessage({ imagem, config });
  }));
  fila = tarefa.catch(() => {});
  return tarefa;
}
