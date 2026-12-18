import React, { createContext, useContext } from 'react';
import type { TtsPreferences } from '../api';
import { DEFAULT_TTS_PREFS } from '../utils/speech';

export interface CanvasOpenPayload {
  content: string;
  title?: string;
  kind: 'markdown' | 'code';
  language?: string;
  sourceMessageId?: string;
}

export interface MediaContextValue {
  baseUrl: string;
  token: string;
  showCodeWhileGenerating: boolean;
  ttsPrefs: TtsPreferences;
  onOpenLightbox: (src: string, alt?: string) => void;
  onReferenceImage: (src: string, alt?: string) => void;
  onOpenCanvas: (payload: CanvasOpenPayload) => void;
}

const MediaContext = createContext<MediaContextValue>({
  baseUrl: '',
  token: '',
  showCodeWhileGenerating: false,
  ttsPrefs: DEFAULT_TTS_PREFS,
  onOpenLightbox: () => {},
  onReferenceImage: () => {},
  onOpenCanvas: () => {},
});

export const MediaProvider: React.FC<{
  value: MediaContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <MediaContext.Provider value={value}>{children}</MediaContext.Provider>
);

export function useMediaContext(): MediaContextValue {
  return useContext(MediaContext);
}
