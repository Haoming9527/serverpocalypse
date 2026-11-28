import type { GameState } from '../game/types';
import { WAVE_DEFS } from '../game/constants';
import { formatCompactCount } from '../formatCompactCount';

interface HUDProps {
  state: GameState;
  onStartWave: () => void;
  onPause: () => void;
  onResume: () => void;
  onSetSpeed: (speed: number) => void;
}

function CoreHealth({ label, hp, max, rival = false }: { label: string; hp: number; max: number; rival?: boolean }) {
  return (
    <div className={rival ? 'status-stat status-stat--rival' : 'status-stat status-stat--core'}>
      <span>{label}</span>
      <strong>{hp}<small> / {max}</small></strong>
      <meter min={0} max={max} value={hp} aria-label={label} />
    </div>
  );
}

export function HUD({ state, onStartWave, onPause, onResume, onSetSpeed }: HUDProps) {
  const preparing = state.phase === 'wave_complete';
  const playing = state.phase === 'playing';
  const paused = state.phase === 'paused';
  const wave = preparing ? state.wave + 1 : state.wave;
  const nextWave = preparing ? WAVE_DEFS[state.wave] : null;
  const incoming = nextWave?.enemies.reduce((total, group) => total + group.count, 0) ?? 0;
  const waveDetail = preparing
    ? `${incoming} enemies incoming`
    : playing || paused ? `${state.waveSpawned} of ${state.enemiesInWave.length} spawned` : 'Run ended';

  return (
    <section className="status-bar" aria-label="Match status">
      <div className="status-stats">
        <div className="status-stat status-stat--wave">
          <span>{preparing ? 'Next wave' : 'Wave'}</span>
          <strong>{wave}<small> / {state.maxWaves}</small></strong>
          <small>{waveDetail}</small>
        </div>
        <CoreHealth label="Your core" hp={state.playerBaseHp} max={state.maxPlayerBaseHp} />
        <div className="status-stat status-stat--gold">
          <span>Gold</span>
          <strong>{formatCompactCount(state.gold)}</strong>
        </div>
        <CoreHealth label="Rival core" hp={state.opponentBaseHp} max={state.maxOpponentBaseHp} rival />
      </div>
      <div className="wave-controls">
        <label className="speed-select">
          <span>Speed</span>
          <select aria-label="Game speed" value={state.gameSpeed} onChange={event => onSetSpeed(Number(event.target.value))} disabled={!preparing && !playing && !paused}>
            {[1, 2, 3].map(speed => <option key={speed} value={speed}>{speed}×</option>)}
          </select>
        </label>
        {preparing && <button className="button button--primary" type="button" onClick={onStartWave}>Start wave {wave} <span aria-hidden="true">▶</span></button>}
        {playing && <button className="button button--primary" type="button" onClick={onPause}>Pause wave <span aria-hidden="true">Ⅱ</span></button>}
        {paused && <button className="button button--primary" type="button" onClick={onResume}>Resume wave <span aria-hidden="true">▶</span></button>}
      </div>
    </section>
  );
}
