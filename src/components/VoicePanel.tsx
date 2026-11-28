import { useState } from 'react';
import type { useVoiceController } from '../hooks/useVoiceController';
import type { useLiveVoice } from '../hooks/useLiveVoice';

export type CommandFeedback = { message: string; ok: boolean };

interface VoicePanelProps {
  voice: ReturnType<typeof useVoiceController>;
  live: ReturnType<typeof useLiveVoice>;
  heard: string;
  feedback: CommandFeedback | null;
  onSubmit: (text: string) => void;
  disabled: boolean;
  compact?: boolean;
}

const examples = [
  ['Move tower 1 right', 'Moves your starting tower one tile'],
  ['Move tower 1 to H8', 'Sends your starting tower to H8'],
  ['Build laser at D7', 'Builds and selects a new tower'],
  ['Start wave', 'Starts the next enemy wave'],
];

export function VoicePanel({ voice, live, heard, feedback, onSubmit, disabled, compact = false }: VoicePanelProps) {
  const [text, setText] = useState('');
  const { isListening, isSupported, lastError, liveTranscript, voicePhase, startListening, stopListening } = voice;
  const transcript = (liveTranscript || heard).trim();
  const basicMicError = lastError || (!isSupported ? 'Speech recognition is unavailable here. You can type commands below.' : '');
  const liveActive = live.status !== 'idle';
  const microphoneState = live.status === 'connecting' ? 'Connecting microphone' : live.status === 'listening' ? 'Live agent listening' : !isSupported ? 'Mic off'
    : !isListening ? 'Mic off'
    : voicePhase === 'processing' ? 'Processing'
    : voicePhase === 'hearing' ? 'Hearing you'
    : 'Listening';
  const liveButton = (
    <button type="button" className="button mic-button" aria-pressed={liveActive} onClick={() => {
      if (liveActive) live.stop();
      else { stopListening(); void live.start(); }
    }}>
      <span className="mic-icon" aria-hidden="true" /> {live.status === 'connecting' ? 'Cancel connection' : liveActive ? 'End live voice' : 'Talk to live agent'}
    </button>
  );

  if (compact) return (
    <div className="launch-voice">
      {liveButton}
      {(live.reply || live.error || live.status === 'listening') && (
        <p className={live.error ? 'voice-error' : 'readout-result'} role="status">
          {live.error || live.reply || 'Listening. Say “Play demo.”'}
        </p>
      )}
    </div>
  );

  return (
    <aside className="voice-console" aria-labelledby="voice-heading">
      <div className="voice-heading">
        <div className="mic-tile"><span className="mic-icon" aria-hidden="true" /></div>
        <div>
          <h2 id="voice-heading">Voice controls</h2>
          <span className={isListening || live.status === 'listening' ? 'voice-state voice-state--active' : 'voice-state'} aria-live="polite"><i aria-hidden="true" /> {microphoneState}</span>
        </div>
      </div>

      {liveButton}
      <div className="readout-result" role="status">{live.reply || 'Try “Build a Laser at D7” or “Scroll right.”'}</div>
      {live.error && <p className="voice-error" role="status">{live.error}</p>}
      <button
        className={isListening ? 'button mic-button mic-button--active' : 'button mic-button'}
        type="button"
        aria-pressed={isListening}
        disabled={disabled || !isSupported || liveActive}
        onClick={isListening ? stopListening : startListening}
      >
        <span className="mic-icon" aria-hidden="true" />
        {isListening ? 'Stop listening' : 'Use basic voice commands'}
      </button>
      {(transcript || feedback || basicMicError) && (
        <div className="voice-readout">
          {transcript && (
            <>
              <span className="readout-label">Transcript (reference)</span>
              <div className="readout-transcript">“{transcript}”</div>
            </>
          )}
          {feedback && (
            <div className={feedback.ok ? 'readout-result' : 'readout-result readout-result--error'} role="status">
              {feedback.message}
            </div>
          )}
          {basicMicError && <p className="voice-error" role="status">{basicMicError}</p>}
        </div>
      )}

      <form
        className="voice-form"
        onSubmit={event => {
          event.preventDefault();
          const command = text.trim();
          if (command) {
            onSubmit(command);
            setText('');
          }
        }}
      >
        <label htmlFor="command-input">Type a command</label>
        <div>
          <input id="command-input" value={text} onChange={event => setText(event.target.value)} maxLength={120} placeholder="Move tower 1 right" disabled={disabled} />
          <button className="button" type="submit" disabled={disabled || !text.trim()}>Run</button>
        </div>
      </form>

      <div className="command-guide">
        <h3>Try these commands</h3>
        <ol>
          {examples.map(([phrase, effect]) => (
            <li key={phrase}>
              <button type="button" className="command-example" onClick={() => onSubmit(phrase)} disabled={disabled} title="Run this command">
                <span><strong>“{phrase}”</strong><small>{effect}</small></span>
                <span aria-hidden="true">↗</span>
              </button>
            </li>
          ))}
        </ol>
        <details>
          <summary>More voice commands</summary>
          <p>“Start round,” “Pause,” “Set speed to 2×,” “Upgrade tower 2,” “Remove tower 2,” “Send a Grunt Pack,” and “Scroll right.” Say a tile’s letter and number, like “V seven” for V7.</p>
        </details>
      </div>
    </aside>
  );
}
