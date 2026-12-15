# Descritor de Imagens — Multimodal AI Studio

Plataforma web que **descreve imagens, traduz a descrição para português, converte o texto em áudio** e guarda tudo num **banco de imagens** que pode ser consultado por um **assistente com RAG**. O assistente também **gerencia o banco**: exclui imagens quando o usuário pede.

Todos os modelos são **públicos (Hugging Face)** e rodam **localmente, só na CPU**, em um computador de escritório comum (Intel Core i3/i5 da 12ª geração ou mais nova, ou AMD Ryzen 3/5 das séries 5000/7000, com 16 GB de RAM e sem placa de vídeo dedicada).

![Tela Descrever](docs/01-descrever.jpg)

---

## 1. Problema e solução

**Problema.** Produzir descrição de imagens (texto alternativo), traduzir e gerar áudio costuma exigir serviços pagos na nuvem, que precisam de internet o tempo todo e não deixam controlar os modelos. Para quem trabalha com conteúdo educacional e acessibilidade, isso significa custo, dependência de terceiros e envio de dados para fora.

**Solução.** Uma aplicação própria, com modelos públicos executados localmente:

1. O usuário envia uma imagem. O **navegador** gera a legenda com Transformers.js.
2. O **backend Node.js** traduz a legenda do inglês para o português.
3. O **serviço Python/Flask** sintetiza a voz em português.
4. Imagem, legenda, tradução, áudio e um vetor semântico (embedding) são gravados num **banco SQLite**.
5. Na aba **Assistente**, o usuário faz perguntas em linguagem natural. O sistema **recupera** as imagens mais relacionadas (RAG) e um LLM local responde com base nelas. Pedidos como *"exclua a imagem do objeto azul"* fazem o LLM **chamar a ferramenta** `excluir_imagens`.

> A legenda é gerada em inglês porque os melhores modelos públicos de legenda são treinados em inglês (o padrão da área). A tradução é sempre EN → PT.

---

## 2. Arquitetura

```
┌──────────────────────── Navegador ────────────────────────┐
│ React (Vite)                                              │
│  ├─ aba Descrever ── Web Worker + Transformers.js          │
│  │                   Florence-2 (legenda, CPU/WebAssembly)│
│  ├─ aba Galeria                                           │
│  └─ aba Assistente                                        │
└──────────────┬────────────────────────────────────────────┘
               │ HTTP /api/*  (JSON e multipart)
┌──────────────▼──────────── Node.js / Express ─────────────┐
│ server.js     rotas; serve o build do React e /data       │
│ tradutor.js   NLLB-200 (EN → PT)        ─┐                │
│ embeddings.js MiniLM multilíngue         ├ Transformers.js│
│ assistente.js RAG + ferramenta (Qwen2.5) ─┘  (CPU)        │
│ db.js         SQLite (node:sqlite) + arquivos em data/    │
│ tts.js        cliente HTTP do serviço de voz              │
└──────────────┬────────────────────────────────────────────┘
               │ HTTP POST /tts  {texto} → audio/wav
┌──────────────▼──────────── Python / Flask ────────────────┐
│ app.py        MMS-TTS português (VITS, PyTorch CPU)       │
└───────────────────────────────────────────────────────────┘
```

| Componente | Pasta | Responsabilidade |
|---|---|---|
| Frontend React | `frontend/` | Interface com 3 abas. Gera a legenda no navegador, num Web Worker, para não travar a tela. Fala **somente** com o Node. |
| Backend Node.js | `backend/` | API REST, tradução, embeddings, banco, RAG com o assistente e integração com o Flask. Em produção, também serve o build do React. |
| Serviço de voz | `tts-service/` | Recebe um texto e devolve um WAV. Carrega o modelo uma única vez. |
| Dados | `data/` (criada na execução) | `banco.db`, `imagens/` e `audios/`. |
| Modelos | `modelos/` (cache) | Modelos baixados do Hugging Face na primeira execução. |

### API do backend

| Método e rota | Entrada | Saída |
|---|---|---|
| `POST /api/imagens` | multipart: `imagem`, `legenda` (inglês) | `{id, imagemUrl, audioUrl, legendaEn, descricaoPt, criadoEm}`: traduz, gera o áudio e grava |
| `GET /api/imagens` | — | lista das imagens do banco |
| `DELETE /api/imagens/:id` | — | 204 |
| `POST /api/traduzir` | `{texto}` | `{traducao}` |
| `POST /api/tts` | `{texto}` | `audio/wav` (repassa ao Flask) |
| `POST /api/assistente` | `{pergunta}` | `{resposta, acao, fontes}` |

### Como funciona o RAG com gerenciamento (`backend/assistente.js`)

1. **Indexação.** Ao gravar uma imagem, o texto `descrição PT + legenda EN` vira um vetor de 384 dimensões (MiniLM multilíngue), guardado no SQLite.
2. **Recuperação.** A pergunta também vira vetor. O backend calcula a similaridade de cosseno com todas as imagens e fica com as 5 mais parecidas acima de 0,30.
3. **Geração aumentada.** O prompt do Qwen2.5-1.5B-Instruct recebe essas descrições (com id e data), a regra *"use somente as imagens listadas"* e a definição da ferramenta `excluir_imagens(ids)`, pelo template de *tool calling* do próprio modelo.
4. **Ação.** Se o modelo responde com `<tool_call>{"name":"excluir_imagens", ...}</tool_call>`, o Node confere se os ids estavam entre as imagens recuperadas (proteção contra exclusões indevidas) e exclui o registro, a imagem e o áudio. Senão, devolve a resposta em texto.
5. A tela mostra a resposta, as **imagens consultadas** com a similaridade e um botão **Ouvir** (TTS).

---

## 3. Modelos públicos utilizados

| Etapa | Modelo | Onde roda | Tamanho | Fonte |
|---|---|---|---|---|
| Legenda (image-to-text) | Florence-2-base-ft (q8), tarefa `<DETAILED_CAPTION>` | Navegador, Transformers.js, WebAssembly (CPU) | ~270 MB | https://huggingface.co/onnx-community/Florence-2-base-ft |
| Tradução EN → PT | NLLB-200-distilled-600M (q8) | Node, Transformers.js | ~870 MB | https://huggingface.co/Xenova/nllb-200-distilled-600M |
| Síntese de voz (text-to-speech) | MMS-TTS Português (VITS) | Python/Flask, PyTorch CPU | ~140 MB | https://huggingface.co/facebook/mms-tts-por |
| Embeddings | paraphrase-multilingual-MiniLM-L12-v2 (q8) | Node, Transformers.js | ~130 MB | https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2 |
| LLM (RAG e ferramenta) | Qwen2.5-1.5B-Instruct (q4) | Node, Transformers.js | ~1,7 GB | https://huggingface.co/onnx-community/Qwen2.5-1.5B-Instruct |

**Por que esses modelos.**
- Todos têm versão quantizada (q8/q4), cabem com folga em 16 GB de RAM e respondem em poucos segundos sem GPU.
- O Florence-2 gera descrições mais ricas que modelos clássicos como o ViT-GPT2, e isso melhora o RAG.
- O NLLB traduz bem EN → PT.
- O **MMS-TTS** foi escolhido em vez do **Bark**: o Bark é bem mais expressivo, mas em CPU de escritório leva de 20 a 60 s por frase, enquanto o MMS leva de 1 a 3 s.
- O Qwen2.5-1.5B é o menor modelo testado que segue o template de chamada de ferramentas de forma confiável.

---

## 4. Tecnologias

| Tecnologia | Uso |
|---|---|
| React 19 + Vite | Interface (aba Descrever, Galeria e Assistente) |
| Transformers.js (`@huggingface/transformers`) | Legenda no navegador e tradução, embeddings e LLM no Node |
| Node.js 24 + Express 5 + Multer | API, upload de imagens e integração |
| `node:sqlite` | Banco de dados (já vem com o Node, sem dependência nativa) |
| Python 3 + Flask + Hugging Face Transformers + PyTorch (CPU) | Serviço de síntese de voz |
| Docker + Docker Compose | Containerização (2 containers) |

---

## 5. Instalação e execução

Na primeira execução os modelos (~3 GB no total) são baixados do Hugging Face, então é preciso internet. Depois disso, tudo roda localmente. O modelo de legenda fica no cache do navegador.

### Opção A — Docker (recomendado)

Requisito: Docker Desktop (Windows/macOS) ou Docker Engine + Compose (Linux).

```bash
git clone https://github.com/vitorjacksonxavier/descritor-imagens.git
cd descritor-imagens
docker compose up --build
```

Abra **http://localhost:3000**. O container `app` só sobe depois que o `tts` estiver saudável. Os modelos e os dados ficam nos volumes `modelos` e `dados`, que sobrevivem a `docker compose down`. Para apagar tudo: `docker compose down -v`.

### Opção B — Instalação direta

Requisitos: **Node.js 22.13+** (recomendado 24) e **Python 3.10+**.

Windows (PowerShell):
```powershell
git clone https://github.com/vitorjacksonxavier/descritor-imagens.git
cd descritor-imagens
.\iniciar.ps1
```

Linux/macOS:
```bash
git clone https://github.com/vitorjacksonxavier/descritor-imagens.git
cd descritor-imagens
./iniciar.sh
```

O script cria o ambiente virtual Python, instala as dependências, gera o build do React e inicia os dois serviços. Abra **http://localhost:3000**.

<details>
<summary>Passo a passo manual (cada serviço separado)</summary>

```bash
# 1) Serviço de voz (Python/Flask) — porta 5000
cd tts-service
python -m venv .venv
.venv/Scripts/activate        # Windows  |  source .venv/bin/activate  (Linux/macOS)
pip install -r requirements.txt
python app.py

# 2) Frontend React — gera frontend/dist
cd frontend
npm install
npm run build                 # (ou npm run dev para desenvolvimento, porta 5173)

# 3) Backend Node.js — porta 3000 (serve o React e a API)
cd backend
npm install
npm start
```
</details>

### Configuração (variáveis de ambiente)

| Serviço | Variável | Padrão | Descrição |
|---|---|---|---|
| Node | `PORT` | `3000` | Porta do app |
| Node | `TTS_URL` | `http://localhost:5000` | Endereço do serviço Flask |
| Node | `PASTA_DADOS` / `PASTA_MODELOS` | `./data` / `./modelos` | Banco, arquivos e cache de modelos |
| Node | `MODELO_LLM` | `onnx-community/Qwen2.5-1.5B-Instruct` | Troca o LLM (ex.: `onnx-community/Qwen2.5-0.5B-Instruct` para PCs mais fracos) |
| Node | `MODELO_TRADUCAO`, `MODELO_EMBEDDINGS` | ver `backend/config.js` | Outros modelos |
| Node | `SIMILARIDADE_MINIMA` | `0.3` | Corte da recuperação do RAG |
| Flask | `PORT` | `5000` | Porta do serviço de voz |
| Flask | `TTS_MODELO` | `facebook/mms-tts-por` | Modelo de voz |
| Flask | `TTS_THREADS` | `4` | Threads de CPU do PyTorch |

---

## 6. Como usar

1. **Descrever.** Escolha uma imagem e clique em *Gerar descrição, tradução e áudio*. Aparecem a legenda em inglês, a tradução e o player de áudio, e a imagem é gravada no banco.
2. **Galeria.** Mostra as imagens do banco com as descrições e o áudio. O botão *Excluir* remove uma imagem manualmente.
3. **Assistente.** Faça perguntas (*"Tem alguma foto com montanhas?"*) ou peça ações (*"Exclua a imagem do objeto azul"*). Use *Ouvir* para escutar a resposta.

---

## 7. Exemplos de entradas e saídas

| Entrada | Saída |
|---|---|
| Imagem de um lago ao pôr do sol | **Legenda:** *In this image we can see the water, grass, trees, mountains and the sun in the sky.*<br>**Tradução:** *Nesta imagem podemos ver a água, a grama, as árvores, as montanhas e o sol no céu.*<br>**Áudio:** WAV de 7 s em português |
| Texto *"A brown dog is running on the green grass next to a red ball."* | *Um cão marrom está correndo na grama verde ao lado de uma bola vermelha.* ([áudio gerado](docs/exemplo-audio.wav)) |
| Pergunta *"Tem alguma foto com montanhas?"* | *A imagem 3 mostra a água, a grama, as árvores, as montanhas e o sol no céu.* (fonte: imagem 3, similaridade 0,479) |
| Pergunta *"Tem alguma foto de cachorro?"* | *Não encontrei fotos de cachorro no banco.* |
| Pedido *"Exclua a imagem do objeto azul"* | *Pronto! Excluí do banco a(s) imagem(ns) de id 5.* A imagem some da Galeria |

### Evidências de funcionamento

| Descrever (legenda → tradução → áudio) | Galeria (banco de imagens) |
|---|---|
| ![](docs/01-descrever.jpg) | ![](docs/02-galeria.jpg) |
| **Assistente (RAG e exclusão pela IA)** | **Galeria após a exclusão pedida ao assistente** |
| ![](docs/03-assistente.jpg) | ![](docs/04-galeria-apos-exclusao.jpg) |

### Tempos medidos (CPU, sem GPU)

Medições feitas com os modelos já em cache:

| Etapa | Tempo |
|---|---|
| Legenda no navegador (Florence-2, WebAssembly) | 7 a 11 s |
| Tradução + áudio + embedding + gravação | 2 a 5 s |
| Síntese de voz de uma frase (MMS-TTS) | ~1 s |
| Resposta do assistente (RAG + Qwen2.5-1.5B) | 3 a 9 s |

A primeira chamada de cada etapa é mais lenta porque carrega o modelo na memória. Depois disso, ele fica carregado.

**Memória RAM** com todos os modelos carregados: backend Node ~5,5 GB, serviço de voz ~0,6 GB e aba do navegador ~1 GB. O total fica perto de 7 GB e cabe num PC de 16 GB.

---

## 8. Desempenho e otimizações aplicadas

- **Execução só na CPU.**
  - No navegador: `device: 'wasm'`.
  - No Node: `device: 'cpu'`.
  - No Flask: PyTorch da versão CPU, com `torch.set_num_threads`.
- **Modelos quantizados** (q8 e q4): menos memória e inferência mais rápida.
- **Menos memória no ONNX Runtime:** `enableCpuMemArena: false` (−1,5 GB no backend).
- **Carregamento único e sob demanda** de cada modelo (padrão singleton). O Flask pré-carrega o modelo na partida.
- **Processamento distribuído:**
  - A legenda é gerada no computador do usuário, num Web Worker, então a tela não trava e o servidor fica livre.
  - O áudio é sintetizado frase a frase.
- **Limites de entrada:** imagem de até 10 MB, texto de até 1000 caracteres e geração de no máximo 200 tokens.
- **RAG simples:** busca vetorial em memória sobre os vetores guardados no SQLite. É suficiente para milhares de imagens sem um banco vetorial à parte.
- **Docker:**
  - Build multi-stage, com o React compilado numa etapa e só o resultado indo para a imagem final.
  - PyTorch CPU (imagem bem menor que a versão com CUDA).
  - Volumes para o cache dos modelos, que não são baixados de novo.

---

## 9. Estrutura do repositório

```
descritor-imagens/
├─ frontend/                 React + Vite
│  └─ src/  App.jsx · api.js · captionWorker.js · components/{Descrever,Galeria,Assistente}.jsx
├─ backend/                  Node.js + Express
│  └─ server.js · config.js · db.js · tradutor.js · embeddings.js · assistente.js · tts.js · Dockerfile
├─ tts-service/              Python + Flask
│  └─ app.py · requirements.txt · Dockerfile
├─ docs/                     capturas de tela e exemplo de áudio
├─ docker-compose.yml
├─ iniciar.ps1 · iniciar.sh  instalação direta
└─ README.md
```

## 10. Limitações e melhorias futuras

- O LLM de 1,5B às vezes é literal demais (por exemplo, não associa "lago" a "água"). Um modelo maior ou a busca híbrida (palavras-chave + vetores) melhoraria isso.
- O assistente exclui sem pedir confirmação. Um próximo passo é devolver uma ação pendente para o usuário confirmar.
- A legenda descreve a cena, mas não lê textos da imagem (um OCR poderia ser incluído).
- Possíveis evoluções:
  - Mais idiomas de tradução e de voz.
  - Upload em lote.
  - Autenticação.
  - Banco vetorial dedicado para grandes volumes.
