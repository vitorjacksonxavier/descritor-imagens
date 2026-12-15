# Descritor de Imagens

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
5. Na aba **Assistente**, o usuário faz perguntas em linguagem natural. O sistema **recupera** as imagens mais relacionadas (RAG) e um LLM local responde com base nelas. O assistente usa o **histórico da conversa** (as 2 últimas trocas), então dá para continuar o assunto: depois de *"Qual o tamanho do polvo?"*, ele entende *"Ele é grande?"*. Pedidos como *"exclua a imagem do objeto azul"* fazem o LLM **chamar a ferramenta** `excluir_imagens`.

> A legenda é gerada em inglês porque os melhores modelos públicos de legenda são treinados em inglês (o padrão da área). A tradução é sempre EN → PT.

---

## 2. Arquitetura

```
┌──────────────────────── Navegador ────────────────────────┐
│ React (Vite)                                              │
│  ├─ aba Descrever ── Web Worker + Transformers.js          │
│  │                   SmolVLM (legenda, CPU/WebAssembly)   │
│  ├─ aba Galeria                                           │
│  ├─ aba Assistente                                        │
│  └─ aba Configurações (modelos + benchmark)               │
└──────────────┬────────────────────────────────────────────┘
               │ HTTP /api/*  (JSON e multipart)
┌──────────────▼──────────── Node.js / Express ─────────────┐
│ server.js     rotas; serve o build do React e /data       │
│ tradutor.js   NLLB-200 (EN → PT)        ─┐                │
│ embeddings.js MiniLM multilíngue         ├ Transformers.js│
│ assistente.js RAG + ferramenta (Qwen3.5) ─┘  (CPU)        │
│ configuracao.js / modelos.js  modelos escolhidos e cache  │
│ benchmark.js  teste de tempo e resultado de cada modelo   │
│ db.js         SQLite (node:sqlite) + arquivos em data/    │
│ tts.js        cliente HTTP do serviço de voz              │
└──────────────┬────────────────────────────────────────────┘
               │ HTTP POST /tts  {texto, modelo} → audio/wav
┌──────────────▼──────────── Python / Flask ────────────────┐
│ app.py        pipeline text-to-speech (padrão MMS-TTS)    │
└───────────────────────────────────────────────────────────┘
```

| Componente | Pasta | Responsabilidade |
|---|---|---|
| Frontend React | `frontend/` | Interface com 4 abas. Gera a legenda no navegador, num Web Worker, para não travar a tela. Fala **somente** com o Node. |
| Backend Node.js | `backend/` | API REST, tradução, embeddings, banco, RAG com o assistente e integração com o Flask. Em produção, também serve o build do React. |
| Serviço de voz | `tts-service/` | Recebe um texto (e, opcionalmente, o modelo) e devolve um WAV. Mantém um modelo carregado por vez. |
| Dados | `data/` (criada na execução) | `banco.db`, `imagens/`, `audios/` e `config.json` (modelos escolhidos na tela Configurações). |
| Modelos | `modelos/` (cache) | Modelos baixados do Hugging Face na primeira execução (os do Node e, em `modelos/hf`, o de voz). |

### API do backend

| Método e rota | Entrada | Saída |
|---|---|---|
| `POST /api/imagens` | multipart: `imagem`, `legenda` (inglês) | `{id, imagemUrl, audioUrl, legendaEn, descricaoPt, criadoEm}`: traduz, gera o áudio e grava |
| `GET /api/imagens` | — | lista das imagens do banco |
| `DELETE /api/imagens/:id` | — | 204 |
| `POST /api/traduzir` | `{texto}` | `{traducao}` |
| `POST /api/tts` | `{texto}` | `audio/wav` (repassa ao Flask) |
| `POST /api/assistente` | `{pergunta, historico}` (`historico` opcional: `[{pergunta, resposta}]`, valem as 2 últimas trocas) | `{resposta, acao, fontes}` |
| `GET /api/config` | — | `{atual, padrao, dtypes}`: modelos em uso e padrões |
| `PUT /api/config` | `{legenda, traducao, voz, embeddings, llm}` (cada um `{modelo, dtype}`) | salva; se o modelo de embeddings mudar, reindexa o banco |
| `POST /api/benchmark/:tipo` | `{modelo, dtype}` | `{cargaSegundos, execucaoSegundos, resultado}` (tipo = `traducao`, `voz`, `embeddings` ou `llm`) |

### Como funciona o RAG com gerenciamento (`backend/assistente.js`)

1. **Indexação.** Ao gravar uma imagem, o texto `descrição PT + legenda EN` vira um vetor de 384 dimensões (MiniLM multilíngue), guardado no SQLite.
2. **Recuperação.** A pergunta também vira vetor. O backend calcula a similaridade de cosseno com todas as imagens e monta uma lista de até 5, nesta ordem: as citadas pelo número (*"imagem 4"*), as que têm na descrição uma palavra da pergunta (*"polvo"*), as citadas na resposta anterior e as mais parecidas acima de 0,30. Se a pergunta só aponta para a resposta anterior (*"ele é grande?"*, *"nessa foto"*), usa apenas as imagens dela. Se nada for recuperado, a resposta é *"Não encontrei..."* sem chamar o LLM (evita respostas inventadas).
3. **Geração aumentada.** O prompt do Qwen3.5-4B recebe essas descrições (número e descrição). Há **dois prompts**, porque um LLM pequeno erra mais quando um único prompt tenta responder perguntas **e** decidir exclusões:
   - **Pergunta:** responder só com as descrições listadas, citar o número da imagem, dizer que não encontrou se nenhuma servir e dizer o que a descrição informa e o que falta. Recebe também as **2 últimas trocas da conversa**, para entender *"ele"* ou *"essa foto"*. Vai **sem** a ferramenta, então uma pergunta nunca exclui nada.
   - **Pedido de exclusão** (o texto contém *excluir, apagar, remover, deletar* ou *eliminar*): vai **com** a definição da ferramenta `excluir_imagens(ids)`, pelo template de *tool calling* do próprio modelo, e com a lista dos números válidos. **Quem escolhe quais imagens excluir é o LLM.** O histórico não é usado aqui: *"exclua ele"* pede o número ou a descrição, para não apagar a imagem errada.

   O assistente lê o **texto** das descrições, não a imagem: se a legenda não fala do céu, ele não sabe a cor do céu. Um número que não existe no banco (*"imagem 50"*) é respondido direto, sem chamar o LLM.
4. **Ação.** Se o modelo responde com uma chamada `<tool_call>` para `excluir_imagens` (o formato do Qwen3.5 e o formato JSON do Qwen2.5 são aceitos), o Node confere se os ids estavam entre as imagens recuperadas (proteção contra exclusões indevidas) e exclui o registro, a imagem e o áudio. Senão, devolve a resposta em texto.
5. A tela mostra a resposta, as **imagens consultadas** com a similaridade e um botão **Ouvir** (TTS).

---

## 3. Modelos públicos utilizados

| Etapa | Modelo | Onde roda | Tamanho | Fonte |
|---|---|---|---|---|
| Legenda (image-to-text) | SmolVLM-500M-Instruct (q8), um VLM que recebe a imagem e uma instrução | Navegador, Transformers.js, WebAssembly (CPU) | ~650 MB | https://huggingface.co/HuggingFaceTB/SmolVLM-500M-Instruct |
| Tradução EN → PT | NLLB-200-distilled-600M (q8) | Node, Transformers.js | ~870 MB | https://huggingface.co/Xenova/nllb-200-distilled-600M |
| Síntese de voz (text-to-speech) | MMS-TTS Português (VITS) | Python/Flask, PyTorch CPU | ~140 MB | https://huggingface.co/facebook/mms-tts-por |
| Embeddings | paraphrase-multilingual-MiniLM-L12-v2 (q8) | Node, Transformers.js | ~130 MB | https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2 |
| LLM (RAG e ferramenta) | Qwen3.5-4B (q4) | Node, Transformers.js | ~3,1 GB | https://huggingface.co/onnx-community/Qwen3.5-4B-ONNX |

**Por que esses modelos.**
- Todos têm versão quantizada (q8/q4), cabem com folga em 16 GB de RAM e respondem em poucos segundos sem GPU.
- A legenda usa o **SmolVLM-500M-Instruct**, um **VLM** (*Vision-Language Model*, modelo de visão e linguagem). Ele recebe a imagem **e uma instrução em texto**: aqui, *"descreva a imagem em uma ou duas frases, começando pelo assunto principal"*. Ele foi comparado, com as mesmas imagens, no navegador e só na CPU, com os outros modelos aceitos pela tela Configurações:

  | Modelo (q8) | Download | Execução | Exemplo de legenda |
  |---|---|---|---|
  | **SmolVLM-500M-Instruct** (padrão) | ~650 MB | **6 a 7 s** | *Water, mountains, trees and the sun.* |
  | Florence-2-base-ft | ~270 MB | ~9 s | *The water, grass, trees, mountains and the sun in the sky.* |
  | SmolVLM-256M-Instruct | ~260 MB | ~7 s | Descrições longas, às vezes com detalhes inventados |
  | Florence-2-large-ft | ~830 MB | bem mais lento | — |
  | ViT-GPT2 | ~250 MB | rápido | Frases curtas e genéricas |

  O SmolVLM-500M foi o mais rápido e deu descrições corretas e objetivas, mesmo baixando mais que o Florence-2. É uma comparação de referência, não uma medição científica: cada pessoa pode medir com as próprias imagens pelo botão **Benchmark**.
  - No Hugging Face, o SmolVLM e o Florence-2 estão na categoria *image-text-to-text*, porque também recebem texto. Na aplicação, cumprem a função *image-to-text*: entra uma imagem, sai uma legenda.
  - Alguns modelos, como o SmolVLM e o Florence-2, têm um hábito vindo do treino: muitas legendas começam falando da própria imagem, como *"In this image we can see…"*, *"This image shows…"* ou *"The image is a…"*, que traduzido vira *"Nesta imagem podemos ver…"* ou *"Esta imagem mostra…"*. A instrução já pede para não começar assim, mas um modelo pequeno nem sempre obedece, e o Florence-2 nem aceita instrução livre. Como essa abertura não descreve nada, o código a remove da legenda, **qualquer que seja o modelo** (`limparPrefixo`, em `frontend/src/captionWorker.js`). Exemplo: *"In this image I can see a person holding a dog"* vira *"A person holding a dog"*. Se a legenda não começa assim, nada muda.
  - Um VLM pequeno não obedece direito ao *"uma ou duas frases"* da instrução e às vezes continua escrevendo até o limite de tokens, terminando com uma frase pela metade. Por isso a geração **para sozinha ao fim da 3ª frase completa** (critério de parada `ParaNoFimDaFrase`, em `frontend/src/captionWorker.js`), com um limite de 160 tokens só como rede de segurança. Isso também deixa a legenda mais rápida.
- O NLLB traduz bem EN → PT. A tradução é feita **frase a frase**: com várias frases de uma vez, o NLLB às vezes omite a última.
- O **MMS-TTS** foi escolhido em vez do **Bark**: o Bark é bem mais expressivo, mas em CPU de escritório leva de 20 a 60 s por frase, enquanto o MMS leva de 1 a 3 s.
- O **Qwen3.5-4B** foi escolhido por teste: 42 casos executados com o código e os prompts do app (perguntas com sinônimos, perguntas sem resposta e exclusões). Uma pergunta conta como acerto se a resposta cita ao menos uma imagem correta, ou se diz que não encontrou quando não há nenhuma. Ele é o mais lento, mas foi o único que não escolheu nenhuma imagem errada para excluir:

  | LLM (q4) | Perguntas | Exclusões | Exclusões com imagem errada | Tempo médio |
  |---|---|---|---|---|
  | **Qwen3.5-4B** (padrão) | 28 de 29 | 13 de 13 | 0 | 14,9 s |
  | Qwen3.5-2B | 28 de 29 | 10 de 13 | 3 | 6,6 s |
  | Qwen2.5-1.5B-Instruct | 13 de 29 | 9 de 13 | 3 | 3,8 s |

  Num PC mais modesto, o `onnx-community/Qwen3.5-2B-ONNX` é a opção mais rápida. O LLM pode ser trocado e medido na tela **Configurações** (seção 6).

---

## 4. Tecnologias

| Tecnologia | Uso |
|---|---|
| React 19 + Vite | Interface (abas Descrever, Galeria, Assistente e Configurações) |
| Transformers.js (`@huggingface/transformers`) | Legenda no navegador e tradução, embeddings e LLM no Node |
| Node.js 24 + Express 5 + Multer | API, upload de imagens e integração |
| `node:sqlite` | Banco de dados (já vem com o Node, sem dependência nativa) |
| Python 3 + Flask + Hugging Face Transformers + PyTorch (CPU) | Serviço de síntese de voz |
| Docker + Docker Compose | Containerização (2 containers) |

---

## 5. Instalação e execução

Há duas formas de rodar a aplicação. Escolha **uma**:

| | **Opção A — Docker (recomendado)** | **Opção B — Instalação direta** |
|---|---|---|
| O que instalar | **Só o Docker Desktop** (Windows/macOS) ou Docker Engine (Linux) | Node.js, Python e Git |
| Node.js, Python e bibliotecas | Já vêm dentro das imagens do Docker: **não instale nada disso** | Instalados no computador |
| Como obter o código | `git clone` ou **Download ZIP** no GitHub (não precisa de Git) | `git clone` |
| Quando usar | Para usar a aplicação | Para desenvolver ou se não puder usar o Docker |

Na primeira execução os modelos (~4,9 GB no total) são baixados do Hugging Face, então é preciso internet. O Assistente mostra o andamento do download do LLM. Depois disso, tudo roda localmente. O modelo de legenda fica no cache do navegador.

### Requisitos de hardware e software

Medidos com os modelos padrão carregados (legenda, tradução, voz, embeddings e LLM).

| | **Mínimo** | **Desejável** |
|---|---|---|
| CPU | 4 núcleos x86-64 com AVX2 (Intel Core i3 12ª geração, AMD Ryzen 3 5000) | 6 núcleos ou mais (Intel Core i5 12ª geração, AMD Ryzen 5 5000/7000) |
| GPU | Não é necessária (tudo roda na CPU) | — |
| Navegador | Chrome, Edge ou Firefox recentes (WebAssembly e Web Workers) | Chrome ou Edge |
| Internet | Só na primeira execução (download de ~4,9 GB de modelos) | Banda larga |

**Docker (Opção A)**

| | **Mínimo** | **Desejável** |
|---|---|---|
| RAM do computador | 16 GB | 32 GB |
| RAM liberada ao Docker | **10 GB** (o container `app` usa até ~7,6 GB e o `tts` ~0,6 GB) | 12 GB ou mais |
| Disco | 12 GB livres (imagens ~3,8 GB + modelos ~4,9 GB + folga) | SSD com 20 GB livres |
| Software | **Só** o Docker Desktop 4.x (Windows/macOS) ou Docker Engine 24+ com Compose v2 (Linux). Node.js e Python **não** são necessários. | Versão mais recente |

> **Windows:** o Docker Desktop (WSL 2) usa, por padrão, só metade da RAM (8 GB num PC de 16 GB), o que não basta. Crie o arquivo `%UserProfile%\.wslconfig` com:
> ```ini
> [wsl2]
> memory=10GB
> ```
> e rode `wsl --shutdown` antes de abrir o Docker de novo.

**Instalação direta (Opção B)**

| | **Mínimo** | **Desejável** |
|---|---|---|
| RAM do computador | 16 GB (backend Node ~5,5 GB + voz ~0,6 GB + aba do navegador ~1,5 GB) | 32 GB |
| Disco | 8 GB livres (dependências ~2,2 GB + modelos ~4,9 GB) | SSD com 15 GB livres |
| Node.js | 22.13 (traz o `node:sqlite`) | 24 LTS |
| Python | 3.10 | 3.12 ou 3.13 |
| Git | Qualquer versão recente | — |
| Sistema | Windows 10/11, Linux (glibc) ou macOS | Windows 11 ou Ubuntu 24.04 |

Os tempos da seção 7 foram obtidos num PC acima do mínimo. Em processadores com menos núcleos, espere tempos maiores.

### Opção A — Docker (recomendado)

Só é preciso ter o **Docker** instalado. O Node.js, o Python e todas as bibliotecas são instalados **dentro das imagens** durante o build, sem tocar no seu computador.

**1. Instale o Docker** (se ainda não tiver):
- Windows/macOS: [Docker Desktop](https://www.docker.com/products/docker-desktop/). No Windows, faça também o ajuste de memória do `.wslconfig` descrito acima.
- Linux: [Docker Engine](https://docs.docker.com/engine/install/) com o plugin Compose.

Abra o Docker Desktop e espere ele indicar que está em execução.

**2. Baixe o código**, de uma destas formas:
- Sem Git: no GitHub, clique em **Code → Download ZIP** e extraia o arquivo.
- Com Git: `git clone https://github.com/vitorjacksonxavier/descritor-imagens.git`

**3. Inicie a aplicação.** Abra um terminal (PowerShell, cmd ou terminal do Linux/macOS) **dentro da pasta do projeto**, a que contém o arquivo `docker-compose.yml`, e rode:

```bash
docker compose up --build
```

A primeira vez demora alguns minutos (build das imagens e download dos modelos). O terminal fica aberto mostrando os logs de execução dos dois serviços. Deixe-o aberto e abra **http://localhost:3000** no navegador. O container `app` só sobe depois que o `tts` estiver saudável.

**Uso no dia a dia:**

| Ação | Comando (na pasta do projeto) |
|---|---|
| Parar | **Ctrl+C** no terminal dos logs (ou parar os containers no Docker Desktop) |
| Iniciar de novo | `docker compose up` |
| Atualizar depois de baixar uma versão nova do código | `docker compose up --build` |

Os modelos e os dados ficam nos volumes `modelos` e `dados`, que sobrevivem a `docker compose down`. Para remover tudo, veja [Desinstalação](#desinstalação).

### Opção B — Instalação direta

Só é necessária se você **não** for usar o Docker. Requisitos: **Node.js 22.13+** (recomendado 24), **Python 3.10+** e **Git**.

Windows (PowerShell):
```powershell
git clone https://github.com/vitorjacksonxavier/descritor-imagens.git
cd descritor-imagens
.\iniciar.ps1
```

Windows (Prompt de Comando, cmd):
```bat
git clone https://github.com/vitorjacksonxavier/descritor-imagens.git
cd descritor-imagens
powershell .\iniciar.ps1
```

> **Erro "a execução de scripts foi desabilitada neste sistema"?** Esses comandos dependem da política de execução de scripts do Windows:
> - A política `RemoteSigned` (comum em computadores de desenvolvimento) permite rodar os scripts, e um projeto baixado com `git clone` também não tem problema.
> - Num Windows recém-instalado, a política padrão costuma ser `Restricted`, e o PowerShell recusa qualquer script. Isso vale tanto para a opção do PowerShell quanto para a do cmd.
> - O erro também acontece se o projeto vier de um `.zip` baixado pelo navegador.
>
> Nesses casos, use o comando alternativo abaixo. Ele funciona no PowerShell e no cmd, libera o script só nessa execução e não altera nenhuma configuração do Windows:
> ```powershell
> powershell -ExecutionPolicy Bypass -File .\iniciar.ps1
> ```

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

### Desinstalação

Os scripts removem tudo o que a instalação criou, mas **mantêm o código-fonte** e **não alteram** o Python, o Node ou o Docker. Antes de remover, listam o que vai ser apagado e pedem confirmação (`-Sim` no Windows ou `--sim` no Linux/macOS pula a pergunta).

No Windows, se aparecer o erro *"a execução de scripts foi desabilitada neste sistema"*, use o comando alternativo explicado na [Opção B](#opção-b--instalação-direta), trocando o nome do script: `powershell -ExecutionPolicy Bypass -File .\desinstalar.ps1` ou `powershell -ExecutionPolicy Bypass -File .\desinstalar-docker.ps1`.

> **Atenção:** o banco de dados, com as imagens, as descrições e os áudios gravados, também é apagado.

**Instalação direta (Opção B).** Feche antes o Descritor de Imagens (o terminal do Node e a janela do serviço de voz).

Windows (PowerShell):
```powershell
.\desinstalar.ps1
```

Windows (Prompt de Comando, cmd):
```bat
powershell .\desinstalar.ps1
```

Linux/macOS:
```bash
./desinstalar.sh
```

São removidos `tts-service/.venv`, `frontend/node_modules`, `frontend/dist`, `backend/node_modules`, `data/` (banco, imagens e áudios) e `modelos/` (todos os modelos baixados, inclusive o de voz).

**Docker (Opção A).** Com o Docker em execução:

Windows (PowerShell):
```powershell
.\desinstalar-docker.ps1
```

Windows (Prompt de Comando, cmd):
```bat
powershell .\desinstalar-docker.ps1
```

Linux/macOS:
```bash
./desinstalar-docker.sh
```

Sem os scripts (por exemplo, se o Windows bloquear a execução), o mesmo resultado sai com um comando do próprio Docker, na pasta do projeto:
```bash
docker compose down --volumes --rmi local
```

São removidos os containers `app` e `tts`, as imagens criadas pelo build e os volumes `modelos` e `dados`. É o mesmo que `docker compose down --volumes --rmi local`.

**O que fica fora do projeto (opcional remover à mão):**

| Item | Como remover |
|---|---|
| Modelo de legenda (~650 MB), no cache do navegador | Apagar os dados do site `localhost:3000`. No Chrome/Edge: *Configurações → Privacidade → Dados de sites*. No Firefox: *Configurações → Privacidade → Cookies e dados de sites*. |
| Caches de download do pip e do npm (instalação direta) | `python -m pip cache purge` e `npm cache clean --force`. Esses caches são compartilhados com outros projetos. |
| Cache de build e imagens base `node`/`python` (Docker) | `docker builder prune` e `docker image prune`. Esses comandos afetam também outros projetos do Docker. |

Depois disso, basta apagar a pasta do projeto.

### Configuração (variáveis de ambiente)

| Serviço | Variável | Padrão | Descrição |
|---|---|---|---|
| Node | `PORT` | `3000` | Porta do app |
| Node | `TTS_URL` | `http://localhost:5000` | Endereço do serviço Flask |
| Node | `PASTA_DADOS` / `PASTA_MODELOS` | `./data` / `./modelos` | Banco, arquivos e cache de modelos |
| Node | `SIMILARIDADE_MINIMA` | `0.3` | Corte da recuperação do RAG |
| Node | `THREADS_CPU` | `4` | Threads de CPU do ONNX Runtime por modelo (`0` = automático) |
| Flask | `PORT` | `5000` | Porta do serviço de voz |
| Flask | `TTS_MODELO` | `facebook/mms-tts-por` | Modelo de voz pré-carregado na partida |
| Flask | `TTS_THREADS` | `4` | Threads de CPU do PyTorch |
| Flask | `HF_HOME` | `./modelos/hf` | Pasta dos modelos de voz baixados |

Os **modelos** não são configurados por variável de ambiente: são escolhidos na tela **Configurações** (seção 6) e ficam salvos em `data/config.json`.

---

## 6. Como usar

1. **Descrever.** Escolha uma imagem e clique em *Gerar descrição, tradução e áudio*. Aparecem a legenda em inglês, a tradução e o player de áudio, e a imagem é gravada no banco.
2. **Galeria.** Mostra as imagens do banco com as descrições e o áudio. O botão *Excluir* remove uma imagem manualmente.
3. **Assistente.** Faça perguntas (*"Tem alguma foto com montanhas?"*) ou peça ações (*"Exclua a imagem do objeto azul"*). Você pode continuar o assunto (*"Há imagem de cachorro?"* e depois *"Qual a cor dele?"*): o assistente leva em conta o histórico da conversa, isto é, as 2 últimas perguntas e respostas. Para excluir, diga sempre o número ou descreva a imagem. Use *Ouvir* para escutar a resposta.
4. **Configurações.** Mostra o modelo de cada etapa (legenda, tradução, voz, embeddings e LLM) e a precisão (`dtype`: fp32, q8, q4...). Os modelos evoluem rápido e os computadores também, então qualquer modelo público compatível do Hugging Face pode ser informado no formato `autor/nome`.
   - **Benchmark**, ao lado de cada modelo, testa o modelo digitado **antes de salvar**. Mostra o tempo de **carga** e de **execução** em segundos e o **resultado**: a legenda de uma imagem, a tradução de uma frase fixa, o áudio gerado, a similaridade entre frases parecidas e diferentes, ou, no LLM, uma resposta e um pedido de exclusão, indicando se a ferramenta foi chamada (✔/✘).
   - **Salvar configuração** passa a usar os modelos escolhidos. Ao trocar o modelo de embeddings, o banco é reindexado. **Restaurar padrões** volta aos modelos testados deste README.
   - A legenda roda no navegador, então o benchmark dela também roda ali, com a imagem mais recente do banco ou com uma imagem escolhida.

![Tela Configurações com os benchmarks](docs/05-configuracoes.jpg)

---

## 7. Exemplos de entradas e saídas

| Entrada | Saída |
|---|---|
| Imagem de um lago ao pôr do sol | **Legenda:** *Water, mountains, trees and the sun.*<br>**Tradução:** *Água, montanhas, árvores e sol.*<br>**Áudio:** WAV em português |
| Texto *"A brown dog is running on the green grass next to a red ball."* | *Um cão marrom está correndo na grama verde ao lado de uma bola vermelha.* ([áudio gerado](docs/exemplo-audio.wav)) |
| Pergunta *"Tem alguma foto com montanhas?"* | *Sim, tanto a imagem 3 quanto a imagem 7 mostram montanhas.* (imagens consultadas: 7, similaridade 0,579, e 3, similaridade 0,428) |
| Pergunta *"Tem alguma foto de cachorro?"*, com uma imagem descrita como *"Um cão marrom correndo na areia da praia"* | *Sim, a imagem 1 mostra um cão marrom correndo na areia da praia.* (teste do Benchmark) |
| Pedido *"Exclua a imagem do objeto azul"* | *Pronto! Excluí do banco a(s) imagem(ns) de id 5.* A imagem some da Galeria |

### Evidências de funcionamento

| Descrever (legenda → tradução → áudio) | Galeria (banco de imagens) |
|---|---|
| ![](docs/01-descrever.jpg) | ![](docs/02-galeria.jpg) |
| **Assistente (RAG e exclusão pela IA)** | **Galeria após a exclusão pedida ao assistente** |
| ![](docs/03-assistente.jpg) | ![](docs/04-galeria-apos-exclusao.jpg) |
| **Configurações (benchmark de cada modelo)** | |
| ![](docs/05-configuracoes.jpg) | |

### Tempos de referência (CPU, sem GPU)

Os tempos abaixo mostram apenas o **cenário geral esperado**. **Não são uma medição científica**: foram observados em poucas execuções, com o botão **Benchmark** e no uso normal, com os modelos já em cache.

Máquina do teste: **AMD Ryzen 9 5900XT** (16 núcleos), **64 GB de RAM**, sem uso de GPU. Em computadores mais modestos, como os da configuração mínima, os tempos tendem a ser maiores. Para medir no seu computador, use o botão **Benchmark** da tela Configurações.

| Etapa | Direto (Windows) | Docker |
|---|---|---|
| Legenda no navegador (SmolVLM-500M q8, WebAssembly) | 6 a 7 s | 6 a 7 s |
| Tradução de uma frase (NLLB-200 q8) | ~6 s | ~4 s |
| Síntese de voz de uma frase (MMS-TTS) | ~1 s | ~1 s |
| Embeddings de uma frase (MiniLM q8) | 0,02 s | 0,02 s |
| Resposta do assistente (RAG + Qwen3.5-4B q4) | não medido | 8 a 26 s |

A primeira chamada de cada etapa é mais lenta porque carrega o modelo na memória. Depois disso, ele fica carregado.

**Memória RAM** com todos os modelos carregados: backend Node ~5,5 GB (direto, estimado) ou até ~7,6 GB (container, por causa do ajuste de alocação descrito na seção 8), serviço de voz ~0,6 GB e aba do navegador ~1,5 GB (o SmolVLM-500M usa ~1,4 GB). Cabe num PC de 16 GB.

---

## 8. Desempenho e otimizações aplicadas

- **Execução só na CPU.**
  - No navegador: `device: 'wasm'`.
  - No Node: `device: 'cpu'`.
  - No Flask: PyTorch da versão CPU, com `torch.set_num_threads`.
- **Modelos quantizados** (q8 e q4): menos memória e inferência mais rápida.
- **Menos memória no ONNX Runtime:** `enableCpuMemArena: false` (−1,5 GB no backend).
- **Ajuste do alocador no Linux/Docker.** Sem a arena do ONNX Runtime, o `malloc` da glibc devolvia ao sistema e pedia de novo os blocos grandes a cada token, e a tradução levava 19 s. Com `MALLOC_MMAP_THRESHOLD_` e `MALLOC_TRIM_THRESHOLD_` altos (no `Dockerfile` e no `iniciar.sh`), cai para ~4 s, ao custo de ~1 GB de RAM.
- **Threads controladas:** 4 por modelo (`THREADS_CPU`), para não disputar a CPU quando a voz e o LLM rodam juntos.
- **Um modelo por etapa na memória:** ao trocar um modelo na tela Configurações, ou depois de um benchmark de outro modelo, o anterior é descartado (`dispose`), para não dobrar o uso de RAM.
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
│  └─ src/  App.jsx · api.js · captionWorker.js · legenda.js
│           components/{Descrever,Galeria,Assistente,Configuracoes}.jsx
├─ backend/                  Node.js + Express
│  └─ server.js · config.js · configuracao.js · modelos.js · benchmark.js
│     db.js · tradutor.js · embeddings.js · assistente.js · tts.js · Dockerfile
├─ tts-service/              Python + Flask
│  └─ app.py · requirements.txt · Dockerfile
├─ docs/                     capturas de tela e exemplo de áudio
├─ docker-compose.yml
├─ iniciar.ps1 · iniciar.sh  instalação direta
├─ desinstalar.ps1 · desinstalar.sh · desinstalar-docker.ps1 · desinstalar-docker.sh
└─ README.md
```

## 10. Limitações e melhorias futuras

- O assistente só conhece o que está na descrição gravada e lê no máximo 5 imagens por pergunta. A busca por palavra compara palavras iguais (sem acento e sem o "s" do plural), não sinônimos; para estes, vale a similaridade. Se a imagem certa não vier, cite o número dela (*"imagem 4"*).
- O assistente lembra só das 2 últimas trocas, e a conversa recomeça ao recarregar a página.
- O LLM padrão leva de 8 a 26 s por resposta no computador de teste e tende a demorar mais em PCs modestos.
- O assistente exclui sem pedir confirmação. Um próximo passo é devolver uma ação pendente para o usuário confirmar.
- A legenda descreve a cena, mas não lê textos da imagem (um OCR poderia ser incluído).
- Possíveis evoluções:
  - Mais idiomas de tradução e de voz.
  - Upload em lote.
  - Autenticação.
  - Banco vetorial dedicado para grandes volumes.
