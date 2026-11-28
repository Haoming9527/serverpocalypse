import type { GameState } from '../game/types';

interface GameOverlayProps {
  state: GameState;
  onStart: () => void;
  onRestart: () => void;
  onResume: () => void;
}

export function GameOverlay({ state, onStart, onRestart, onResume }: GameOverlayProps) {
  if (state.phase === 'menu') {
    return (
      <div className="launch-overlay">
        <div className="launch-copy">
          <h1>serverpocalypse</h1>
          <p>Defend your data center from incoming waves.<br className="launch-break" /> Build and move towers with your voice.</p>
          <button className="button button--primary launch-button" type="button" onClick={onStart}>Play demo <span aria-hidden="true">→</span></button>
        </div>
        <div className="launch-example">
          <span className="mic-icon" aria-hidden="true" />
          <div>
            <p>Move your starting tower by voice</p>
            <strong>“Move tower 1 right”</strong>
            <strong>“Move tower 1 to H8”</strong>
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
