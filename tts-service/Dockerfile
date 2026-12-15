# Servico de voz: Python/Flask + MMS-TTS (PyTorch somente CPU).
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py .
ENV HF_HOME=/modelos
EXPOSE 5000
CMD ["python", "app.py"]
