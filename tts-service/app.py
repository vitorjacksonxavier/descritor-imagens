"""Servico de sintese de voz (Text-to-Speech) em Python/Flask.

Recebe um texto em portugues e devolve um arquivo WAV. O modelo padrao e o
facebook/mms-tts-por (VITS); qualquer modelo de text-to-speech do Hugging Face
(ex.: suno/bark-small) pode ser escolhido na tela Configuracoes. Somente CPU.
"""
import io
import os
import re
import time
from pathlib import Path

# Modelos baixados ficam dentro do projeto (modelos/hf), e nao no perfil do usuario.
# Precisa vir antes de importar transformers. No Docker, HF_HOME ja vem definido.
os.environ.setdefault("HF_HOME", str(Path(__file__).resolve().parent.parent / "modelos" / "hf"))

import numpy as np
import scipy.io.wavfile
import torch
from flask import Flask, jsonify, request, send_file
from transformers import pipeline

MODELO_PADRAO = os.getenv("TTS_MODELO", "facebook/mms-tts-por")
LIMITE_CARACTERES = 1000

torch.set_num_threads(int(os.getenv("TTS_THREADS", "4")))  # so CPU

app = Flask(__name__)
_carregado = {"nome": None, "pipe": None}  # um modelo por vez, para economizar memoria


def carregar_modelo(nome):
    """Carrega o modelo pedido (descartando o anterior). Devolve o pipeline e o tempo de carga."""
    if _carregado["nome"] == nome:
        return _carregado["pipe"], 0.0
    inicio = time.perf_counter()
    print(f"Carregando {nome}...", flush=True)
    _carregado.update(nome=None, pipe=None)  # libera o anterior antes de carregar o novo
    _carregado.update(nome=nome, pipe=pipeline("text-to-speech", model=nome, device="cpu"))
    return _carregado["pipe"], time.perf_counter() - inicio


def sintetizar(texto, nome):
    """Gera o audio frase a frase (frases curtas soam melhor e usam menos memoria)."""
    pipe, carga = carregar_modelo(nome)
    inicio = time.perf_counter()
    frases = [f for f in re.split(r"(?<=[.!?;])\s+", texto) if f.strip()]
    partes, taxa = [], None
    with torch.inference_mode():
        for frase in frases:
            saida = pipe(frase)
            taxa = saida["sampling_rate"]
            partes += [np.asarray(saida["audio"], dtype=np.float32).reshape(-1), np.zeros(int(taxa * 0.3), np.float32)]
    return taxa, np.concatenate(partes), carga, time.perf_counter() - inicio


@app.get("/health")
def health():
    return jsonify(status="ok", modelo=_carregado["nome"])


@app.post("/tts")
def tts():
    dados = request.get_json(silent=True) or {}
    texto = (dados.get("texto") or "").strip()
    nome = (dados.get("modelo") or MODELO_PADRAO).strip()
    if not texto:
        return jsonify(erro="Informe o campo 'texto'."), 400
    if not re.fullmatch(r"[\w.-]+/[\w.-]+", nome):
        return jsonify(erro="Modelo invalido: use o formato autor/nome."), 400
    try:
        taxa, audio, carga, sintese = sintetizar(texto[:LIMITE_CARACTERES], nome)
    except Exception as erro:  # modelo inexistente ou que nao e de text-to-speech
        _carregado.update(nome=None, pipe=None)
        return jsonify(erro=f"Falha no modelo {nome}: {erro}"), 500
    buffer = io.BytesIO()
    pico = max(float(np.abs(audio).max()), 1e-6)
    scipy.io.wavfile.write(buffer, taxa, (audio / max(pico, 1.0) * 32767).astype(np.int16))
    buffer.seek(0)
    resposta = send_file(buffer, mimetype="audio/wav")
    resposta.headers["X-Tempo-Carga"] = f"{carga:.2f}"
    resposta.headers["X-Tempo-Sintese"] = f"{sintese:.2f}"
    return resposta


if __name__ == "__main__":
    carregar_modelo(MODELO_PADRAO)  # baixa/carrega na partida para a primeira chamada ser rapida
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")))
