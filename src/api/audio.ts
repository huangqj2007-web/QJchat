import { ApiError, apiFetch, apiRawFetch, parseErrorMessage } from './client';

/**
 * Fallback audio transcription endpoint for Open WebUI (`POST /api/v1/audio/transcriptions`)
 * used when browser native Web Speech API is unavailable.
 */
export async function transcribeAudio(
  baseUrl: string,
  token: string,
  audioBlob: Blob,
  filename = 'recording.webm',
): Promise<string> {
  const formData = new FormData();
  formData.append('file', audioBlob, filename);

  const res = await apiFetch<{ text?: string } | string>(
    baseUrl,
    '/api/v1/audio/transcriptions',
    {
      method: 'POST',
      token,
      body: formData,
    },
  );

  if (typeof res === 'string') return res.trim();
  return typeof res?.text === 'string' ? res.text.trim() : '';
}

/**
 * Calls Open WebUI backend TTS (`POST /api/v1/audio/speech`) via unified apiRawFetch
 * and returns the synthesized audio Blob (mp3/wav/opus).
 */
export async function synthesizeSpeech(
  baseUrl: string,
  token: string,
  input: string,
  options?: { voice?: string; speed?: number; model?: string; signal?: AbortSignal },
): Promise<Blob> {
  const body: Record<string, unknown> = {
    input: input.trim(),
    ...(options?.voice ? { voice: options.voice } : {}),
    ...(typeof options?.speed === 'number' ? { speed: options.speed } : {}),
    ...(options?.model ? { model: options.model } : {}),
  };

  const res = await apiRawFetch(baseUrl, '/api/v1/audio/speech', {
    method: 'POST',
    token,
    body: JSON.stringify(body),
    signal: options?.signal,
  });

  if (!res.ok) {
    const detail = await parseErrorMessage(res);
    throw new ApiError(detail, res.status, detail);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json') || contentType.includes('text/')) {
    const detail = await parseErrorMessage(res);
    throw new ApiError(detail || '后端未返回有效音频流', 500);
  }

  return res.blob();
}

export interface AudioConfigSummary {
  ttsEngine: string;
  ttsVoice: string;
  ttsModel: string;
}

export async function getAudioConfig(
  baseUrl: string,
  token: string,
): Promise<AudioConfigSummary> {
  const raw = await apiFetch<Record<string, unknown>>(baseUrl, '/api/v1/audio/config', {
    method: 'GET',
    token,
  });
  const tts = (raw?.tts && typeof raw.tts === 'object' ? raw.tts : {}) as Record<string, unknown>;
  return {
    ttsEngine: String(tts.ENGINE ?? ''),
    ttsVoice: String(tts.VOICE ?? ''),
    ttsModel: String(tts.MODEL ?? ''),
  };
}

/**
 * Ironclad GET -> merge -> POST for /api/v1/audio/config/update (preserves all stt & other tts fields).
 */
export async function updateAudioConfig(
  baseUrl: string,
  token: string,
  patch: Partial<{ ttsEngine: string; ttsVoice: string; ttsModel: string }>,
): Promise<AudioConfigSummary> {
  const current = await apiFetch<Record<string, unknown>>(baseUrl, '/api/v1/audio/config', {
    method: 'GET',
    token,
  });
  const currentTts =
    current?.tts && typeof current.tts === 'object'
      ? { ...(current.tts as Record<string, unknown>) }
      : {};
  const currentStt =
    current?.stt && typeof current.stt === 'object'
      ? { ...(current.stt as Record<string, unknown>) }
      : {};

  if (patch.ttsEngine !== undefined) currentTts.ENGINE = patch.ttsEngine;
  if (patch.ttsVoice !== undefined) currentTts.VOICE = patch.ttsVoice.trim();
  if (patch.ttsModel !== undefined) currentTts.MODEL = patch.ttsModel.trim();

  const payload: Record<string, unknown> = {
    tts: currentTts,
    stt: currentStt,
    ...(current?.realtime !== undefined ? { realtime: current.realtime } : {}),
  };

  await apiFetch<unknown>(baseUrl, '/api/v1/audio/config/update', {
    method: 'POST',
    token,
    body: JSON.stringify(payload),
  });

  return getAudioConfig(baseUrl, token);
}
