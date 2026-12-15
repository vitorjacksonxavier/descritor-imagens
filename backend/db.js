// Banco de dados SQLite (modulo nativo node:sqlite) com as imagens e suas descricoes.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { PASTA_DADOS } from './config.js';

export const PASTA_IMAGENS = path.join(PASTA_DADOS, 'imagens');
export const PASTA_AUDIOS = path.join(PASTA_DADOS, 'audios');
fs.mkdirSync(PASTA_IMAGENS, { recursive: true });
fs.mkdirSync(PASTA_AUDIOS, { recursive: true });

const db = new DatabaseSync(path.join(PASTA_DADOS, 'banco.db'));
db.exec(`CREATE TABLE IF NOT EXISTS imagens (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  arquivo      TEXT NOT NULL,
  legenda_en   TEXT NOT NULL,
  descricao_pt TEXT NOT NULL,
  audio        TEXT,
  embedding    TEXT NOT NULL,
  criado_em    TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
)`);

// Formato devolvido para o frontend (sem o vetor, com URLs).
function paraJson(linha) {
  return {
    id: linha.id,
    imagemUrl: `/data/imagens/${linha.arquivo}`,
    audioUrl: linha.audio ? `/data/audios/${linha.audio}` : null,
    legendaEn: linha.legenda_en,
    descricaoPt: linha.descricao_pt,
    criadoEm: linha.criado_em,
  };
}

export function inserirImagem({ arquivo, legendaEn, descricaoPt, audio, embedding }) {
  const r = db
    .prepare('INSERT INTO imagens (arquivo, legenda_en, descricao_pt, audio, embedding) VALUES (?, ?, ?, ?, ?)')
    .run(arquivo, legendaEn, descricaoPt, audio, JSON.stringify(embedding));
  return buscarImagem(Number(r.lastInsertRowid));
}

export function buscarImagem(id) {
  const linha = db.prepare('SELECT * FROM imagens WHERE id = ?').get(id);
  return linha ? paraJson(linha) : null;
}

export function listarImagens() {
  return db.prepare('SELECT * FROM imagens ORDER BY id DESC').all().map(paraJson);
}

// Usado pelo RAG: devolve tambem o vetor de cada imagem.
export function listarComEmbeddings() {
  return db.prepare('SELECT * FROM imagens').all()
    .map((l) => ({ ...paraJson(l), embedding: JSON.parse(l.embedding) }));
}

// Usado quando o modelo de embeddings muda: os vetores antigos deixam de ser comparaveis.
export function listarTextos() {
  return db.prepare('SELECT id, legenda_en, descricao_pt FROM imagens').all();
}

export function atualizarEmbedding(id, embedding) {
  db.prepare('UPDATE imagens SET embedding = ? WHERE id = ?').run(JSON.stringify(embedding), id);
}

// Exclui o registro e os arquivos (imagem e audio). Devolve true se existia.
export function excluirImagem(id) {
  const linha = db.prepare('SELECT * FROM imagens WHERE id = ?').get(id);
  if (!linha) return false;
  db.prepare('DELETE FROM imagens WHERE id = ?').run(id);
  fs.rmSync(path.join(PASTA_IMAGENS, linha.arquivo), { force: true });
  if (linha.audio) fs.rmSync(path.join(PASTA_AUDIOS, linha.audio), { force: true });
  return true;
}
