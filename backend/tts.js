// Cliente do servico Python/Flask de sintese de voz.
import { TTS_URL } from './config.js';

export async function sintetizarAudio(texto) {
  const resposta = await fetch(`${TTS_URL}/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ texto }),
  });
  if (!resposta.ok) throw new Error(`Servico de voz respondeu ${resposta.status}`);
  return Buffer.from(await resposta.arrayBuffer()); // WAV
}
