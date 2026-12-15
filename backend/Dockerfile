# Imagem do app web: build do React + servidor Node.js (que serve o build e a API).
FROM node:24-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:24-slim
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend/ ./
COPY --from=frontend /app/frontend/dist /app/frontend/dist
ENV PASTA_DADOS=/app/data PASTA_MODELOS=/app/modelos TTS_URL=http://tts:5000
EXPOSE 3000
CMD ["node", "server.js"]
