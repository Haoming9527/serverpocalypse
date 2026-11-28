import { useCallback, useEffect, useRef, useState } from 'react';
import { isLatinTranscript, parseVoiceCommand, type VoiceCommand } from '../game/voiceCommands';

export { colIndexToLetter, colLetterToIndex, parseVoiceCommand } from '../game/voiceCommands';
export type { VoiceCommand } from '../game/voiceCommands';

export type VoicePhase = 'idle' | 'listening' | 'hearing' | 'processing' | 'done';

type SpeechResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type BrowserSpeechRecognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
};

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;
type VoiceWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

type VoiceCapture = {
  signal: AbortSignal;
  onInterim: (transcript: string) => void;
  onTranscript: (transcript: string) => void;
  onError: (message: string) => void;
};

function getBrowserRecognition() {
  if (typeof window === 'undefined') return undefined;
  const voiceWindow = window as VoiceWindow;
  return voiceWindow.SpeechRecognition ?? voiceWindow.webkitSpeechRecognition;
}

function getMicrophoneError(error?: string) {
  switch (error) {
    case 'not-allowed':
    case 'service-not-allowed':
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Allow microphone access in your browser, then try again.';
    case 'audio-capture':
    case 'NotFoundError':
    case 'NotReadableError':
      return 'Check that a working microphone is connected and available.';
    case 'network':
      return 'Speech recognition could not connect. Check your connection and try again.';
    default:
      return 'The microphone could not start. Try turning it on again.';
  }
}

function listenInBrowser(Recognition: SpeechRecognitionConstructor, capture: VoiceCapture) {
  const { signal, onInterim, onTranscript, onError } = capture;
  let restartTimer: ReturnType<typeof setTimeout> | undefined;
  let recognition: BrowserSpeechRecognition | undefined;
  signal.addEventListener('abort', () => {
    clearTimeout(restartTimer);
    if (!recognition) return;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    recognition.abort();
  }, { once: true });

  function startRecognition() {
    if (signal.aborted) return;

    try {
      const session = new Recognition();
      recognition = session;
      session.continuous = true;
      session.interimResults = true;
      session.lang = 'en-US';

      let nextFinalIndex = 0;
      session.onresult = ({ resultIndex, results }) => {
        if (signal.aborted) return;
        const interim: string[] = [];
        let invalidInterim = false;

        for (let i = resultIndex; i < results.length; i++) {
          const result = results[i];
          const transcript = result[0]?.transcript.trim();
          if (!transcript) continue;
          if (!result.isFinal) {
            if (isLatinTranscript(transcript)) interim.push(transcript);
            else invalidInterim = true;
          } else if (i >= nextFinalIndex) {
            nextFinalIndex = i + 1;
            onTranscript(transcript);
          }
        }

        if (!signal.aborted && invalidInterim) onInterim('');
        else if (!signal.aborted && interim.length) onInterim(interim.join(' '));
      };
      session.onerror = ({ error }) => {
        if (signal.aborted || error === 'no-speech') return;
        onError(getMicrophoneError(error));
      };
      session.onend = () => {
        recognition = undefined;
        if (signal.aborted) return;
        onInterim('');
        restartTimer = setTimeout(startRecognition, 400);
      };

      session.start();
    } catch (error) {
      onError(getMicrophoneError(error instanceof Error ? error.name : undefined));
    }
  }

  startRecognition();
}

export function useVoiceController(
  onCommand: (command: VoiceCommand, transcript: string) => void,
  onFinalTranscript?: (transcript: string, matchedCommand: boolean) => void,
) {
  const browserRecognition = getBrowserRecognition();
  const isSupported = Boolean(browserRecognition);
  const [isListening, setIsListening] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [lastError, setLastError] = useState<string | null>(null);
  const [voicePhase, setVoicePhase] = useState<VoicePhase>('idle');
  const sessionRef = useRef<AbortController | null>(null);
  const doneTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const callbacksRef = useRef({ onCommand, onFinalTranscript });

  useEffect(() => {
    callbacksRef.current = { onCommand, onFinalTranscript };
  }, [onCommand, onFinalTranscript]);

  useEffect(() => () => {
    sessionRef.current?.abort();
    sessionRef.current = null;
    clearTimeout(doneTimerRef.current);
  }, []);

  const stopListening = useCallback(() => {
    sessionRef.current?.abort();
    sessionRef.current = null;
    clearTimeout(doneTimerRef.current);
    setIsListening(false);
    setLiveTranscript('');
    setVoicePhase('idle');
  }, []);

  const startListening = useCallback(() => {
    if (sessionRef.current || !browserRecognition) return;
    const session = new AbortController();
    sessionRef.current = session;
    setIsListening(true);
    setLastError(null);
    setVoicePhase('listening');

    const capture: VoiceCapture = {
      signal: session.signal,
      onInterim: transcript => {
        setLiveTranscript(transcript);
        if (transcript) {
          setVoicePhase('hearing');
        } else {
          setVoicePhase(phase => phase === 'done' ? phase : 'listening');
        }
      },
      onTranscript: transcript => {
        if (session.signal.aborted) return;
        const validTranscript = isLatinTranscript(transcript) ? transcript : '';
        const command = parseVoiceCommand(validTranscript);
        setLiveTranscript('');
        setVoicePhase('done');
        clearTimeout(doneTimerRef.current);
        doneTimerRef.current = setTimeout(() => {
          setVoicePhase(phase => phase === 'done' ? 'listening' : phase);
        }, 600);
        callbacksRef.current.onFinalTranscript?.(validTranscript, Boolean(command));
        if (command && !session.signal.aborted) callbacksRef.current.onCommand(command, validTranscript);
      },
      onError: message => {
        if (session.signal.aborted) return;
        stopListening();
        setLastError(message);
      },
    };

    listenInBrowser(browserRecognition, capture);
  }, [browserRecognition, stopListening]);

  return {
    isListening,
    isSupported,
    liveTranscript,
    lastError,
    voicePhase,
    startListening,
    stopListening,
  };
}
