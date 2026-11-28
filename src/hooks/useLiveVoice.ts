
import { useCallback, useEffect, useRef, useState } from 'react';
import { ENGLISH_REPEAT, isLatinTranscript, readSpokenTiles } from '../game/voiceCommands';

type Call = { type?: string; name?: string; arguments?: string; call_id?: string };
type RealtimeError = { code?: string; event_id?: string };
type RealtimeEvent = {
  type?: string;
  item_id?: string;
  transcript?: string;
  error?: RealtimeError;
  response?: { status?: string; output?: Call[]; status_details?: { error?: RealtimeError } };
};
type Reply = { instructions: string; tool_choice: 'none'; input?: [] };
type PendingReply = { turn: number; reply?: Reply; retried?: boolean };
const TRANSCRIPT_WAIT_MS = 3500;
const SINGLE_CALL_TOOLS = new Set(['move_tower', 'build_tower', 'remove_tower', 'scroll_map']);

function toolMessage(output: unknown) {
  return output && typeof output === 'object' && 'message' in output && typeof output.message === 'string' ? output.message : null;
}

export function useLiveVoice(runTool: (name: string, input: unknown, referenceTiles: readonly string[]) => unknown, onTranscript: (text: string) => void) {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'listening'>('idle');
  const [reply, setReply] = useState('');
  const [error, setError] = useState('');
  const session = useRef<AbortController | null>(null);
  const callbacks = useRef({ runTool, onTranscript });
  callbacks.current = { runTool, onTranscript };

  const stop = useCallback(() => {
    session.current?.abort();
    session.current = null;
    setStatus('idle');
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
      const calls = new Set<string>();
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
      peer.ontrack = event => {
        audio.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void audio.play().catch(() => setError('The browser blocked audio playback. Agent replies are shown below.'));
      };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === 'failed') fail('Live voice disconnected. Try connecting again.');
      };

      const channel = peer.createDataChannel('oai-events');
      let audioItem: string | undefined;
      let referenceTiles: readonly string[] = [];
      let transcriptTimer: number | undefined;
      let turn = 0;
      let acceptedTurn: number | undefined;
      let speaking = false;
      let nextEventId = 0;
      let activeReply: PendingReply | undefined;
      let submitted: (PendingReply & { eventId: string }) | undefined;
      let queued: PendingReply | undefined;
      const calledThisTurn = new Set<string>();
      let retryTimer: number | undefined;
      const sendQueuedReply = () => {
        if (!queued || speaking || submitted || activeReply || channel.readyState !== 'open') return;
        const request = queued;
        queued = undefined;
        if (request.turn !== turn) return;
        const eventId = 'game_reply_' + ++nextEventId;
        submitted = { ...request, eventId };
        channel.send(JSON.stringify({ type: 'response.create', event_id: eventId, response: request.reply }));
      };
      const requestReply = (reply?: Reply) => {
        queued = { turn, reply };
        sendQueuedReply();
      };
      const reportReplyError = (code?: string) => {
        const detail = code && /^[a-z0-9_]{1,60}$/.test(code) ? ' (' + code + ')' : '';
        setError('Live voice could not complete that reply' + detail + '. The microphone is still on.');
      };
      const stopWaitingForTranscript = () => {
        clearTimeout(transcriptTimer);
        transcriptTimer = undefined;
      };
      const discardPendingAudio = () => {
        stopWaitingForTranscript();
        if (audioItem && channel.readyState === 'open') {
          channel.send(JSON.stringify({ type: 'conversation.item.delete', item_id: audioItem }));
        }
        audioItem = undefined;
      };
      const answerAudioTurn = (transcript = '') => {
        if (signal.aborted || transcriptTimer === undefined || channel.readyState !== 'open') return;
        if (transcript && !isLatinTranscript(transcript)) {
          discardPendingAudio();
          callbacks.current.onTranscript('');
          setReply(ENGLISH_REPEAT);
          requestReply({ input: [], tool_choice: 'none', instructions: 'Say exactly this in English: ' + ENGLISH_REPEAT });
          return;
        }
        stopWaitingForTranscript();
        audioItem = undefined;
        acceptedTurn = turn;
        referenceTiles = readSpokenTiles(transcript);
        callbacks.current.onTranscript(transcript);
        requestReply();
      };
      signal.addEventListener('abort', () => {
        stopWaitingForTranscript();
        clearTimeout(retryTimer);
      }, { once: true });
      const timeout = window.setTimeout(() => fail('Live voice took too long to connect. Try again.'), 20000);
      signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
      channel.onopen = () => { clearTimeout(timeout); setStatus('listening'); };
      channel.onclose = () => fail('Live voice ended. Connect again to continue.');
      channel.onmessage = ({ data }) => {
        if (signal.aborted || typeof data !== 'string') return;
        let event: RealtimeEvent;
        try { event = JSON.parse(data); } catch { return; }
        if (event.type === 'input_audio_buffer.speech_started') {
          turn++;
          speaking = true;
          discardPendingAudio();
          acceptedTurn = undefined;
          referenceTiles = [];
          queued = undefined;
          setError('');
          setReply('');
        }
        if (event.type === 'input_audio_buffer.committed') {
          speaking = false;
          calledThisTurn.clear();
          referenceTiles = [];
          acceptedTurn = undefined;
          discardPendingAudio();
          audioItem = event.item_id;
          transcriptTimer = window.setTimeout(answerAudioTurn, TRANSCRIPT_WAIT_MS);
        }
        if (audioItem && event.item_id === audioItem) {
          if (event.type === 'conversation.item.input_audio_transcription.completed') {
            answerAudioTurn(event.transcript?.trim());
          }
          if (event.type === 'conversation.item.input_audio_transcription.failed') answerAudioTurn();
        }
        if (event.type === 'response.output_audio_transcript.done' && event.transcript && activeReply?.turn === turn && !speaking) {
          setReply(isLatinTranscript(event.transcript) ? event.transcript : ENGLISH_REPEAT);
        }
        if (event.type === 'response.created') {
          activeReply = submitted;
          submitted = undefined;
          return;
        }
        if (event.type === 'error') {
          const code = event.error?.code;
          const rejected = submitted && event.error?.event_id === submitted.eventId ? submitted : undefined;
          if (rejected) submitted = undefined;
          if (code === 'conversation_already_has_active_response' && rejected && !rejected.retried && rejected.turn === turn && !queued) {
            queued = { ...rejected, retried: true };
            clearTimeout(retryTimer);
            retryTimer = window.setTimeout(sendQueuedReply, 400);
          } else if (code !== 'response_cancel_not_active') {
            reportReplyError(code);
            sendQueuedReply();
          }
          return;
        }
        if (event.type !== 'response.done') return;
        const finishedReply = activeReply;
        activeReply = undefined;
        if (event.response?.status === 'failed') reportReplyError(event.response.status_details?.error?.code);
        if (event.response?.status !== 'completed' || !finishedReply || finishedReply.turn !== turn || finishedReply.turn !== acceptedTurn || speaking) {
          sendQueuedReply();
          return;
        }

        let replied = false;
        let clarification: string | undefined;
        for (const item of event.response.output ?? []) {
          if (item.type !== 'function_call' || !item.call_id || !item.name || calls.has(item.call_id)) continue;
          calls.add(item.call_id);
          let output: unknown;
          try {
            const args = JSON.parse(item.arguments ?? '{}');
            if (finishedReply.reply?.tool_choice === 'none' || clarification) {
              output = { ok: false, message: 'Game actions are unavailable during an acknowledgement.' };
            } else if (calledThisTurn.has(item.name)) {
              output = { ok: false, message: 'This action can run once per request.' };
            } else {
              if (SINGLE_CALL_TOOLS.has(item.name)) calledThisTurn.add(item.name);
              output = callbacks.current.runTool(item.name, args, referenceTiles);
            }
          } catch { output = { ok: false, message: 'Invalid tool arguments. Ask the player to clarify.' }; }
          const message = toolMessage(output);
          if (message) {
            if (output && typeof output === 'object' && 'needs_clarification' in output && output.needs_clarification === true) {
              clarification = message;
            }
            setReply(clarification ?? message);
          }
          channel.send(JSON.stringify({
            type: 'conversation.item.create',
            item: { type: 'function_call_output', call_id: item.call_id, output: JSON.stringify(output) },
          }));
          replied = true;
        }
        if (replied && !queued && finishedReply.reply?.tool_choice !== 'none') {
          requestReply(clarification ? {
            tool_choice: 'none',
            instructions: 'Ask the player this question in English and wait for their answer: ' + clarification,
          } : undefined);
        } else sendQueuedReply();
      };

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      const response = await fetch('/api/realtime', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: offer.sdp, signal });
      if (!response.ok) throw new Error(await response.text());
      await peer.setRemoteDescription({ type: 'answer', sdp: await response.text() });
    } catch (cause) {
      fail(cause instanceof DOMException && cause.name === 'NotAllowedError'
        ? 'Allow microphone access in your browser, then try again.'
        : cause instanceof Error && cause.message.length < 160 && !cause.message.includes('<') ? cause.message
        : 'Could not start live voice. Try again.');
    }
  }, [stop]);

  return { status, reply, error, start, stop };
}

