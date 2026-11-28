import type { ReactNode } from 'react';
import type { GameState } from '../game/types';

interface GameOverlayProps {
  state: GameState;
  onStart: () => void;
  onRestart: () => void;
  onResume: () => void;
  voiceControl?: ReactNode;
}

export function GameOverlay({ state, onStart, onRestart, onResume, voiceControl }: GameOverlayProps) {
  if (state.phase === 'menu') {
    return (
      <div className="launch-overlay">
        <div className="launch-copy">
          <h1>serverpocalypse</h1>
          <p>Defend your data center. Deploy defenses and move your starting tower by voice.</p>
          <div className="launch-actions">
            <button className="button button--primary launch-button" type="button" onClick={onStart}>Play demo</button>
            {voiceControl}
          </div>
        </div>
      </div>
    );
  }

  if (state.phase === 'paused') {
    return (
      <div className="match-overlay">
        <h2>Wave {state.wave} paused</h2>
        <p>Say “Resume” or use the button to continue.</p>
        <div className="overlay-actions">
          <button className="button button--primary" type="button" onClick={onResume}>Resume wave</button>
          <button className="button" type="button" onClick={onRestart}>Restart run</button>
        </div>
      </div>
    );
  }

  if (state.phase === 'victory' || state.phase === 'game_over') {
    const won = state.phase === 'victory';
    const title = won ? (state.opponentBaseHp <= 0 ? 'Rival core destroyed' : 'Data center defended') : 'Your core went offline';
    return (
      <div className="match-overlay">
        <h2>{title}</h2>
        <p>Wave {state.wave} of {state.maxWaves} · {state.totalKills} enemies defeated · {state.score} points</p>
        <button className="button button--primary" type="button" onClick={onRestart}>Play again</button>
      </div>
    );
  }
  return null;
}
