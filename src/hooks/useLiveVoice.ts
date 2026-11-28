import { useCallback, useEffect, useRef, useState } from 'react';
import { ENGLISH_REPEAT, isLatinTranscript } from '../game/voiceCommands';

type Call = { type?: string; name?: string; arguments?: string; call_id?: string };
type Transcript = { text: string; startMs: number; endMs: number };
type LiveEvent = {
  type?: string;
  delta?: string;
  start_ms?: number;
  end_ms?: number;
  delegation_id?: string;
  delegation?: { id?: string; target?: string };
  error?: { code?: string };
  event?: { type?: string; item?: Call };
};
type Delegation = { input?: Transcript; calls: Call[]; handled: Set<string>; needsClarification?: boolean };

const ONE_PER_REQUEST = new Set(['start_wave', 'move_tower', 'build_tower', 'remove_tower', 'scroll_map']);

function appendTranscript(previous: Transcript | undefined, event: LiveEvent, delta: string): Transcript {
  const startMs = event.start_ms ?? previous?.endMs ?? 0;
  const endMs = event.end_ms ?? startMs;
  if (previous && startMs - previous.endMs < 900) {
    previous.text += delta;
    previous.endMs = endMs;
    return previous;
  }
  return { text: delta, startMs, endMs };
}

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
      const peer = new RTCPeerConnection();
      const audio = new Audio();
      signal.addEventListener('abort', () => {
        peer.close();
        audio.pause();
        audio.srcObject = null;
      }, { once: true });

      const monitorMic = createMicMeter(signal, setMicLevel);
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
      const delegations = new Map<string, Delegation>();
      const completedCalls = new Set<string>();
      let input: Transcript | undefined;
      let spoken: Transcript | undefined;
      let ready = false;
      const send = (event: object) => channel.send(JSON.stringify(event));
      const timeout = window.setTimeout(() => fail('Live voice took too long to connect. Try again.'), 25000);
      signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
      channel.onclose = () => fail('Live voice ended. Connect again to continue.');
      channel.onmessage = ({ data }) => {
        if (signal.aborted || typeof data !== 'string') return;
        let event: LiveEvent;
        try { event = JSON.parse(data); } catch { return; }

        if (event.type === 'session.started') {
          ready = true;
          clearTimeout(timeout);
          setStatus('listening');
          return;
        }
        if (event.type === 'session.closed') {
          stop();
          setReply('Live voice ended.');
          return;
        }
        if (event.type === 'error') {
          const code = event.error?.code;
          const detail = code && /^[a-z0-9_]{1,60}$/.test(code) ? ' (' + code + ')' : '';
          if (!ready || code === 'responses_validation_failed') {
            fail('Could not configure GPT-Live-1.1' + detail + '.');
          } else {
            setError('Live voice could not complete that request' + detail + '.');
          }
          return;
        }
        if (event.type === 'session.input_transcript.delta' && event.delta) {
          const next = appendTranscript(input, event, event.delta);
          if (next !== input) {
            spoken = undefined;
            setError('');
            setReply('');
          }
          input = next;
          callbacks.current.onTranscript(isLatinTranscript(next.text) ? next.text.trim() : '', next.startMs);
          return;
        }
        if (event.type === 'session.output_transcript.delta' && event.delta) {
          spoken = appendTranscript(spoken, event, event.delta);
          if (isLatinTranscript(spoken.text)) setReply(spoken.text.trim());
          return;
        }
        if (event.type === 'session.delegation.created' && event.delegation?.target === 'responses' && event.delegation.id) {
          delegations.set(event.delegation.id, { input, calls: [], handled: new Set() });
          return;
        }
        if (event.type !== 'response.event' || !event.delegation_id || !event.event) return;
        const delegation = delegations.get(event.delegation_id);
        if (!delegation) return;
        const backendEvent = event.event;
        const item = backendEvent.item;
        if (backendEvent.type === 'response.output_item.done' && item?.type === 'function_call' && item.call_id && item.name) {
          delegation.calls.push(item);
          return;
        }
        if (backendEvent.type === 'response.failed' || backendEvent.type === 'response.incomplete') {
          delegations.delete(event.delegation_id);
          setError('The game agent could not finish that request. Try again.');
          return;
        }
        if (backendEvent.type !== 'response.completed') return;

        const calls = delegation.calls.splice(0);
        if (calls.length === 0) {
          delegations.delete(event.delegation_id);
          return;
        }
        // Use the transcript only for local checks. The Live model decides when to delegate.
        const transcript = delegation.input ?? input;
        const reference = transcript?.text.trim() ?? '';
        const stale = delegation.input && input !== delegation.input;
        let answered = false;
        for (const call of calls) {
          if (!call.call_id || !call.name || completedCalls.has(call.call_id)) continue;
          completedCalls.add(call.call_id);
          let result: unknown;
          const endVoice = call.name === 'end_live_voice' && !stale && (!reference || isLatinTranscript(reference));
          try {
            if (stale) {
              result = { ok: false, message: 'A newer utterance arrived. Discard the previous request.' };
            } else if (reference && !isLatinTranscript(reference)) {
              result = { ok: false, message: ENGLISH_REPEAT };
            } else if (endVoice) {
              result = { ok: true, message: 'Live voice ended.' };
            } else if (delegation.needsClarification) {
              result = { ok: false, message: 'Wait for the player to answer the clarification question.' };
            } else if (delegation.handled.has(call.name)) {
              result = { ok: false, message: 'This action can run once per request.' };
            } else {
              if (ONE_PER_REQUEST.has(call.name)) delegation.handled.add(call.name);
              result = callbacks.current.runTool(call.name, JSON.parse(call.arguments ?? '{}'), reference, transcript?.startMs);
            }
          } catch {
            result = { ok: false, message: 'Invalid tool arguments. Ask the player to clarify.' };
          }
          try {
            send({
              type: 'response.item.create',
              item: { type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result) },
            });
            if (endVoice) send({ type: 'session.close' });
          } catch {
            if (!endVoice) fail('Could not return the game action to live voice. Connect again to continue.');
            return;
          } finally {
            if (endVoice) {
              stop();
              setReply('Live voice ended.');
            }
          }
          if (endVoice) return;
          if (result && typeof result === 'object' && 'needs_clarification' in result && result.needs_clarification === true) {
            delegation.needsClarification = true;
          }
          const message = toolMessage(result);
          if (message && !stale) setReply(message);
          answered = true;
        }
        if (answered) {
          try {
            send({ type: 'response.create' });
          } catch {
            fail('Live voice disconnected before it could finish the reply. Connect again to continue.');
          }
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

