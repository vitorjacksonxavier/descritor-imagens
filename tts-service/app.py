"""Servico de sintese de voz (Text-to-Speech) em Python/Flask.

Recebe um texto em portugues e devolve um arquivo WAV gerado pelo
modelo publico facebook/mms-tts-por (VITS), executado somente na CPU.
"""
import io
import os
import re

import numpy as np
import scipy.io.wavfile
import torch
from flask import Flask, jsonify, request, send_file
from transformers import AutoTokenizer, VitsModel

MODELO = os.getenv("TTS_MODELO", "facebook/mms-tts-por")
LIMITE_CARACTERES = 1000

torch.set_num_threads(int(os.getenv("TTS_THREADS", "4")))  # so CPU

app = Flask(__name__)
_modelo = None
_tokenizer = None


def carregar_modelo():
    """Carrega o modelo uma unica vez (na primeira chamada)."""
    global _modelo, _tokenizer
    if _modelo is None:
        print(f"Carregando {MODELO}...", flush=True)
        _tokenizer = AutoTokenizer.from_pretrained(MODELO)
        _modelo = VitsModel.from_pretrained(MODELO).eval()
    return _modelo, _tokenizer


def sintetizar(texto):
    """Gera o audio frase a frase (frases curtas soam melhor e usam menos memoria)."""
    modelo, tokenizer = carregar_modelo()
    frases = [f for f in re.split(r"(?<=[.!?;])\s+", texto) if f.strip()]
    pausa = np.zeros(int(modelo.config.sampling_rate * 0.3), dtype=np.float32)
    partes = []
    with torch.inference_mode():
        for frase in frases:
            entradas = tokenizer(frase, return_tensors="pt")
            onda = modelo(**entradas).waveform[0].numpy()
            partes += [onda, pausa]
    return modelo.config.sampling_rate, np.concatenate(partes)


@app.get("/health")
def health():
    return jsonify(status="ok", modelo=MODELO)


@app.post("/tts")
def tts():
    texto = ((request.get_json(silent=True) or {}).get("texto") or "").strip()
    if not texto:
        return jsonify(erro="Informe o campo 'texto'."), 400
    taxa, audio = sintetizar(texto[:LIMITE_CARACTERES])
    buffer = io.BytesIO()
    scipy.io.wavfile.write(buffer, taxa, (audio * 32767).astype(np.int16))
    buffer.seek(0)
    return send_file(buffer, mimetype="audio/wav")


if __name__ == "__main__":
    carregar_modelo()  # baixa/carrega na partida para a primeira chamada ser rapida
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")))
