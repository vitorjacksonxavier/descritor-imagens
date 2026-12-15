// Cliente do servico Python/Flask de sintese de voz.
import { TTS_URL } from './config.js';
import { lerConfig } from './configuracao.js';

// Devolve o WAV e os tempos medidos pelo Flask (carga do modelo e sintese).
export async function sintetizarAudio(texto, cfg = lerConfig().voz) {
  const resposta = await fetch(`${TTS_URL}/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ texto, modelo: cfg.modelo }),
  });
  if (!resposta.ok) {
    const corpo = await resposta.json().catch(() => ({}));
    throw new Error(corpo.erro || `Servico de voz respondeu ${resposta.status}`);
  }
  const audio = Buffer.from(await resposta.arrayBuffer());
  audio.tempos = {
    carga: Number(resposta.headers.get('X-Tempo-Carga') || 0),
    execucao: Number(resposta.headers.get('X-Tempo-Sintese') || 0),
  };
  return audio;
}
