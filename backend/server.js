// Servidor Node.js/Express: API para o frontend React e integracao com o servico Flask.
import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PORTA, PASTA_DADOS, PASTA_FRONTEND } from './config.js';
import { inserirImagem, listarImagens, excluirImagem, listarTextos, atualizarEmbedding, PASTA_IMAGENS, PASTA_AUDIOS } from './db.js';
import { lerConfig, salvarConfig, validarItem, PADRAO, DTYPES, TIPOS } from './configuracao.js';
import { liberarInativos, modelosCarregando } from './modelos.js';
import { executarBenchmark } from './benchmark.js';
import { traduzir } from './tradutor.js';
import { gerarEmbedding } from './embeddings.js';
import { sintetizarAudio } from './tts.js';
import { perguntar } from './assistente.js';

const LIMITE_TEXTO = 1000;
const textoIndexado = (descricaoPt, legendaEn) => `${descricaoPt} ${legendaEn}`;
const app = express();
app.use(express.json({ limit: '1mb' }));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, arquivo, ok) => ok(null, arquivo.mimetype.startsWith('image/')),
});

// Envolve as rotas async: erro vira resposta JSON (400 de validacao ou 500).
const rota = (fn) => (req, res) =>
  fn(req, res).catch((erro) => {
    if (!erro.status) console.error(erro);
    res.status(erro.status || 500).json({ erro: erro.message });
  });

function textoObrigatorio(valor) {
  const texto = String(valor || '').trim().slice(0, LIMITE_TEXTO);
  if (!texto) throw Object.assign(new Error('Texto vazio.'), { status: 400 });
  return texto;
}

// Traduz um texto avulso (EN -> PT).
app.post('/api/traduzir', rota(async (req, res) => {
  res.json({ traducao: await traduzir(textoObrigatorio(req.body.texto)) });
}));

// Converte um texto avulso em audio (repassa ao Flask).
app.post('/api/tts', rota(async (req, res) => {
  res.type('audio/wav').send(await sintetizarAudio(textoObrigatorio(req.body.texto)));
}));

// Fluxo completo: recebe imagem + legenda (gerada no navegador), traduz,
// gera o audio, calcula o embedding e grava no banco.
app.post('/api/imagens', upload.single('imagem'), rota(async (req, res) => {
  if (!req.file) return res.status(400).json({ erro: 'Envie um arquivo de imagem.' });
  const legendaEn = textoObrigatorio(req.body.legenda);
  const descricaoPt = await traduzir(legendaEn);
  const audioWav = await sintetizarAudio(descricaoPt);

  const nome = randomUUID();
  const arquivo = nome + (path.extname(req.file.originalname) || '.jpg');
  fs.writeFileSync(path.join(PASTA_IMAGENS, arquivo), req.file.buffer);
  fs.writeFileSync(path.join(PASTA_AUDIOS, `${nome}.wav`), audioWav);

  const embedding = await gerarEmbedding(textoIndexado(descricaoPt, legendaEn));
  res.status(201).json(inserirImagem({ arquivo, legendaEn, descricaoPt, audio: `${nome}.wav`, embedding }));
}));

app.get('/api/imagens', (_req, res) => res.json(listarImagens()));

app.delete('/api/imagens/:id', (req, res) => {
  excluirImagem(Number(req.params.id)) ? res.status(204).end() : res.status(404).json({ erro: 'Imagem nao encontrada.' });
});

// Assistente RAG: responde perguntas e pode excluir imagens. A tela envia as ultimas trocas da conversa.
const MAX_TROCAS = 2; // mais historico = resposta mais lenta
const lerHistorico = (lista) => (Array.isArray(lista) ? lista : [])
  .filter((h) => h?.pergunta && h?.resposta).slice(-MAX_TROCAS)
  .map((h) => ({ pergunta: String(h.pergunta).slice(0, LIMITE_TEXTO), resposta: String(h.resposta).slice(0, LIMITE_TEXTO) }));

app.post('/api/assistente', rota(async (req, res) => {
  res.json(await perguntar(textoObrigatorio(req.body.pergunta), lerHistorico(req.body.historico)));
}));

// Progresso do download/carga dos modelos (a tela consulta enquanto espera uma resposta).
app.get('/api/modelos/carregando', (_req, res) => res.json(modelosCarregando()));

// Configuracao dos modelos (tela Configuracoes).
app.get('/api/config', (_req, res) => res.json({ atual: lerConfig(), padrao: PADRAO, dtypes: DTYPES }));

app.put('/api/config', rota(async (req, res) => {
  const anterior = lerConfig();
  const nova = salvarConfig(req.body);
  for (const tipo of TIPOS) await liberarInativos(tipo);
  // Vetores de modelos diferentes nao se comparam: recalcula o indice do RAG.
  let reindexadas = 0;
  if (JSON.stringify(anterior.embeddings) !== JSON.stringify(nova.embeddings)) {
    for (const img of listarTextos()) {
      atualizarEmbedding(img.id, await gerarEmbedding(textoIndexado(img.descricao_pt, img.legenda_en)));
      reindexadas++;
    }
  }
  res.json({ atual: nova, reindexadas });
}));

app.post('/api/benchmark/:tipo', rota(async (req, res) => {
  const cfg = validarItem(req.params.tipo, req.body);
  res.json(await executarBenchmark(req.params.tipo, cfg));
}));

// Arquivos gravados (imagens e audios) e o build do React.
app.use('/data', express.static(PASTA_DADOS));
app.use(express.static(PASTA_FRONTEND));
app.get('/{*caminho}', (_req, res) => res.sendFile(path.join(PASTA_FRONTEND, 'index.html')));

// Erros do Express/multer (ex.: arquivo grande demais).
app.use((erro, _req, res, _next) => res.status(erro.status || 400).json({ erro: erro.message }));

app.listen(PORTA, () => console.log(`Descritor de Imagens em http://localhost:${PORTA}`));
