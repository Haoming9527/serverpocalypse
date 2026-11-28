import { useCallback, useEffect, useRef, useState } from 'react';
import { ENGLISH_REPEAT, isLatinTranscript } from '../game/voiceCommands';

type Call = { name?: string; arguments?: string; call_id?: string };
type Turn = { number: number; itemId?: string; transcript: string };
type LiveEvent = {
  type?: string;
  delta?: string;
  item_id?: string;
  transcript?: string;
  response_id?: string;
  response?: { id?: string; status?: string };
  name?: string;
  arguments?: string;
  call_id?: string;
  error?: { code?: string };
};
type LiveResponse = { turn: Turn; calls: Call[]; spoken: string };

const ONE_PER_REQUEST = new Set(['start_wave', 'move_tower', 'build_tower', 'remove_tower', 'scroll_map']);

function gatherIce(peer: RTCPeerConnection, signal: AbortSignal) {
  if (peer.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      peer.removeEventListener('icegatheringstatechange', check);
    };
    const abort = () => { cleanup(); reject(signal.reason); };
    const check = () => {
      if (peer.iceGatheringState === 'complete') { cleanup(); resolve(); }
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('Timed out gathering microphone connection details. Try again.'));
    }, 10000);
    signal.addEventListener('abort', abort, { once: true });
    peer.addEventListener('icegatheringstatechange', check);
    if (signal.aborted) abort();
    else check();
  });
}

function toolMessage(output: unknown) {
  return output && typeof output === 'object' && 'message' in output && typeof output.message === 'string' ? output.message : null;
}

function createMicMeter(signal: AbortSignal, onLevel: (level: number | null) => void) {
  let context: AudioContext;
  try {
    context = new AudioContext();
  } catch {
    return;
  }

  let source: MediaStreamAudioSourceNode | undefined;
  let timer: number | undefined;
  signal.addEventListener('abort', () => {
    window.clearInterval(timer);
    source?.disconnect();
    void context.close().catch(() => {});
  }, { once: true });
  void context.resume().catch(() => {});

  return (stream: MediaStream) => {
    if (signal.aborted || stream.getAudioTracks().length === 0) return;
    try {
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      const samples = new Float32Array(analyser.fftSize);
      source = context.createMediaStreamSource(stream);
      source.connect(analyser);

      let envelope = 0;
      let lastLevel: number | null = null;
      timer = window.setInterval(() => {
        let level: number | null = null;
        if (context.state === 'running') {
          analyser.getFloatTimeDomainData(samples);
          let sum = 0;
          for (const sample of samples) sum += sample * sample;
          const decibels = 10 * Math.log10(sum / samples.length);
          const normalized = Math.max(0, Math.min(1, (decibels + 54) / 39));
          envelope = Math.max(normalized, envelope * 0.72);
          level = Math.round(envelope * 12) / 12;
        }
        if (level !== lastLevel) {
          lastLevel = level;
          onLevel(level);
        }
      }, 65);
    } catch {
      // Audio analysis is optional. The stream still goes to the live agent.
    }
  };
}

export function useLiveVoice(
  runTool: (name: string, input: unknown, referenceTranscript: string, referenceTurn?: number) => unknown,
  onTranscript: (text: string, turn: number) => void,
) {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'listening'>('idle');
  const [reply, setReply] = useState('');
  const [error, setError] = useState('');
  const [micLevel, setMicLevel] = useState<number | null>(null);
  const session = useRef<AbortController | null>(null);
  const callbacks = useRef({ runTool, onTranscript });
  callbacks.current = { runTool, onTranscript };

  const stop = useCallback(() => {
    session.current?.abort();
    session.current = null;
    setStatus('idle');
    setMicLevel(null);
  }, []);

  useEffect(() => () => { session.current?.abort(); }, []);

  const start = useCallback(async () => {
    if (session.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    session.current = controller;
    setError('');
    setReply('');
    setStatus('connecting');
    const fail = (message: string) => {
      if (signal.aborted) return;
      stop();
      setError(message);
    };

    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
        throw new Error('This browser cannot start live audio. Use a supported browser on localhost or HTTPS.');
      }
      const monitorMic = createMicMeter(signal, setMicLevel);
      const config = await fetch('/api/realtime', { signal });
      if (!config.ok) throw new Error(await config.text());
      const iceServers: RTCIceServer[] = await config.json();
      if (signal.aborted) return;
      const peer = new RTCPeerConnection({ iceServers });
      const audio = new Audio();
      signal.addEventListener('abort', () => {
        peer.close();
        audio.pause();
        audio.srcObject = null;
      }, { once: true });

      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } });
      if (signal.aborted) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      signal.addEventListener('abort', () => stream.getTracks().forEach(track => track.stop()), { once: true });
      stream.getAudioTracks().forEach(track => peer.addTrack(track, stream));
      monitorMic?.(stream);
      peer.ontrack = event => {
        audio.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void audio.play().catch(() => setError('The browser blocked audio playback. Agent replies are shown below.'));
      };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === 'failed') fail('Live voice disconnected. Try connecting again.');
      };

      const channel = peer.createDataChannel('oai-events');
      const responses = new Map<string, LiveResponse>();
      const completedCalls = new Set<string>();
      const handled = new Set<string>();
      let turn: Turn = { number: 0, transcript: '' };
      let needsClarification = false;
      let ready = false;
      const send = (event: object) => channel.send(JSON.stringify(event));
      const timeout = window.setTimeout(() => fail('Live voice took too long to connect. Try again.'), 25000);
      signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
      channel.onclose = () => fail('Live voice ended. Connect again to continue.');
      channel.onmessage = ({ data }) => {
        if (signal.aborted || typeof data !== 'string') return;
        let event: LiveEvent;
        try { event = JSON.parse(data); } catch { return; }

        if (event.type === 'session.created') {
          ready = true;
          clearTimeout(timeout);
          setStatus('listening');
          return;
        }
        if (event.type === 'error') {
          const code = event.error?.code;
          const detail = code && /^[a-z0-9_]{1,60}$/.test(code) ? ' (' + code + ')' : '';
          if (!ready || event.error?.code === 'token_expired') fail('Inworld live voice could not connect' + detail + '.');
          else setError('Live voice could not complete that request' + detail + '.');
          return;
        }
        if (event.type === 'input_audio_buffer.speech_started') {
          turn = { number: turn.number + 1, itemId: event.item_id, transcript: '' };
          handled.clear();
          needsClarification = false;
          setReply('');
          setError('');
          return;
        }
        if (event.type === 'conversation.item.input_audio_transcription.completed') {
          if (turn.itemId && event.item_id !== turn.itemId) return;
          turn.transcript = event.transcript?.trim() ?? '';
          callbacks.current.onTranscript(isLatinTranscript(turn.transcript) ? turn.transcript : '', turn.number);
          return;
        }
        if (event.type === 'response.created' && event.response?.id) {
          responses.set(event.response.id, { turn, calls: [], spoken: '' });
          return;
        }
        const responseId = event.response_id ?? event.response?.id;
        const response = responseId ? responses.get(responseId) : undefined;
        if (!response || !responseId) return;

        if (event.type === 'response.output_audio_transcript.delta' && event.delta && response.turn === turn) {
          response.spoken += event.delta;
          if (isLatinTranscript(response.spoken)) setReply(response.spoken.trim());
          return;
        }
        if (event.type === 'response.function_call_arguments.done' && event.call_id && event.name) {
          response.calls.push(event);
          return;
        }
        if (event.type !== 'response.done') return;
        responses.delete(responseId);
        if (event.response?.status !== 'completed') {
          if (event.response?.status === 'failed' && response.turn === turn) {
            setError('The game agent could not finish that request. Try again.');
          }
          return;
        }

        const stale = response.turn !== turn;
        const reference = response.turn.transcript;
        let answered = false;
        try {
          for (const call of response.calls) {
            if (!call.call_id || !call.name || completedCalls.has(call.call_id)) continue;
            completedCalls.add(call.call_id);
            let result: unknown;
            if (stale) {
              result = { ok: false, message: 'A newer utterance arrived. Discard the previous request.' };
            } else if (!reference || !isLatinTranscript(reference)) {
              result = { ok: false, message: ENGLISH_REPEAT };
            } else if (call.name === 'end_live_voice') {
              stop();
              setReply('Live voice ended.');
              return;
            } else if (needsClarification) {
              result = { ok: false, message: 'Wait for the player to answer the clarification question.' };
            } else if (handled.has(call.name)) {
              result = { ok: false, message: 'This action can run once per request.' };
            } else {
              try {
                if (ONE_PER_REQUEST.has(call.name)) handled.add(call.name);
                result = callbacks.current.runTool(call.name, JSON.parse(call.arguments ?? '{}'), reference, turn.number);
              } catch {
                result = { ok: false, message: 'Invalid tool arguments. Ask the player to clarify.' };
              }
            }
            send({
              type: 'conversation.item.create',
              item: { type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result) },
            });
            if (!stale && result && typeof result === 'object' && 'needs_clarification' in result && result.needs_clarification === true) {
              needsClarification = true;
            }
            const message = toolMessage(result);
            if (message && !stale) setReply(message);
            answered = true;
          }
          if (answered && !stale) send({ type: 'response.create' });
        } catch {
          fail('Could not return the game action to live voice. Connect again to continue.');
        }
      };

      await peer.setLocalDescription(await peer.createOffer());
      await gatherIce(peer, signal);
      const sdp = peer.localDescription?.sdp;
      if (!sdp) throw new Error('Could not create a microphone connection offer.');
      const response = await fetch('/api/realtime', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: sdp, signal });
      if (!response.ok) throw new Error(await response.text());
      await peer.setRemoteDescription({ type: 'answer', sdp: await response.text() });
    } catch (cause) {
      fail(cause instanceof DOMException && cause.name === 'NotAllowedError'
        ? 'Allow microphone access in your browser, then try again.'
        : cause instanceof Error && cause.message.length < 160 && !cause.message.includes('<') ? cause.message
        : 'Could not start live voice. Try again.');
    }
  }, [stop]);

  return { status, reply, error, micLevel, start, stop };
}

