import type { ReactNode } from 'react';
import { PLAYER_TOWER_TYPES, type AttackPackageId, type GameState, type PlayerTowerType, type TowerMoveDirection } from '../game/types';
import { ATTACK_PACKAGE_DEFS, CELL_SIZE, SELL_REFUND_RATE, TOWER_DEFS } from '../game/constants';
import { colIndexToLetter } from '../game/voiceCommands';

const towerRoles: Record<PlayerTowerType, string> = {
  laser: 'Sustained beam damage',
  frost: 'Slows enemies',
  tesla: 'Chains between enemies',
};

interface TowerShopProps {
  state: GameState;
  enabled: boolean;
  onSelect: (type: PlayerTowerType) => void;
  onCancel: () => void;
}

export function TowerShop({ state, enabled, onSelect, onCancel }: TowerShopProps) {
  const selected = state.selectedTowerType;
  return (
    <section className="deck-panel unit-roster" aria-labelledby="tower-shop-heading">
      <div className="deck-heading">
        <div>
          <h2 id="tower-shop-heading">Deploy units</h2>
          <p role="status">{selected
            ? `${TOWER_DEFS[selected].name} selected. Click an empty tile in your build zone to deploy it.`
            : 'Choose a unit, then place it on an empty tile in your build zone.'}</p>
        </div>
        {selected && <button type="button" className="button button--quiet" onClick={onCancel} disabled={!enabled}>Cancel placement</button>}
      </div>
      <div className="tower-options">
        {PLAYER_TOWER_TYPES.map(type => {
          const def = TOWER_DEFS[type];
          return (
            <button
              className="tower-option"
              key={type}
              type="button"
              aria-label={`${def.name}, ${towerRoles[type]}, ${def.cost} gold`}
              aria-pressed={selected === type}
              onClick={() => onSelect(type)}
              disabled={!enabled || (selected !== type && state.gold < def.cost)}
              title={def.description}
            >
              <span className="tower-option-icon" style={{ color: def.accentColor }}>
                <TowerSvgIcon type={type} color={def.accentColor} />
              </span>
              <strong>{def.name}</strong>
              <span className="tower-role">{towerRoles[type]}</span>
              <span className="gold">{def.cost} gold</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

const moveDirections: { direction: TowerMoveDirection; arrow: string }[] = [
  { direction: 'left', arrow: '←' },
  { direction: 'up', arrow: '↑' },
  { direction: 'down', arrow: '↓' },
  { direction: 'right', arrow: '→' },
];

interface TowerInspectorProps {
  state: GameState;
  enabled: boolean;
  onMove: (direction: TowerMoveDirection) => void;
  onUpgrade: (id: string) => void;
  onSell: (id: string) => void;
  onCancel: () => void;
}

export function TowerInspector({ state, enabled, onMove, onUpgrade, onSell, onCancel }: TowerInspectorProps) {
  const tower = state.towers.find(item => item.id === state.selectedTowerId);
  const def = tower ? TOWER_DEFS[tower.type] : null;
  const upgradeCost = tower && def ? def.upgradeCost[tower.level - 1] : undefined;
  const position = tower ? `${colIndexToLetter(tower.gridX)}${tower.gridY + 1}` : '';
  const sellValue = tower && def
    ? Math.floor(def.cost * SELL_REFUND_RATE) + def.upgradeCost.slice(0, tower.level - 1).reduce((sum, cost) => sum + Math.floor(cost * SELL_REFUND_RATE), 0)
    : 0;

  return (
    <section className="deck-panel tower-inspector" aria-labelledby="tower-inspector-heading">
      <div className="deck-heading">
        <div>
          <h2 id="tower-inspector-heading">Move a tower</h2>
          {tower && def
            ? <p><strong>#{tower.number} {def.name} at {position}</strong> · Level {tower.level} · {(tower.range / CELL_SIZE).toFixed(1)} tile range</p>
            : <p>Click a placed tower or say “Select tower at D7.”</p>}
        </div>
        {tower && <button type="button" className="button button--quiet" onClick={onCancel} disabled={!enabled} aria-label="Clear tower selection">Clear</button>}
      </div>
      <div className="tower-move-group" role="group" aria-label="Move selected tower one tile">
        {moveDirections.map(({ direction, arrow }) => (
          <button key={direction} type="button" className="button direction-button" onClick={() => onMove(direction)} aria-label={`Move tower ${direction}`} disabled={!enabled || !tower}>{arrow}</button>
        ))}
        <span className="move-hint">{tower ? <>Say “Move tower right” or click a highlighted tile.</> : <>Build or select a tower to move it.</>}</span>
      </div>
      {tower && (
        <div className="tower-management">
          <button className="button button--quiet" type="button" onClick={() => onUpgrade(tower.id)} disabled={!enabled || upgradeCost === undefined || state.gold < upgradeCost}>
            {upgradeCost === undefined ? 'Max level' : `Upgrade · ${upgradeCost} gold`}
          </button>
          <button className="button button--quiet" type="button" onClick={() => onSell(tower.id)} disabled={!enabled}>Sell · {sellValue} gold</button>
        </div>
      )}
    </section>
  );
}

export function AttackShop({ state, enabled, onDeploy }: { state: GameState; enabled: boolean; onDeploy: (id: AttackPackageId) => void }) {
  return (
    <details className="utility-panel">
      <summary>Send counterattack units <span className="summary-detail">{Math.floor(state.offenseResource)} / {state.maxOffenseResource} energy</span></summary>
      <div className="utility-content">
        <p>Spend energy to send units down the upper route and damage the rival core.</p>
        <div className="attack-options">
          {(Object.keys(ATTACK_PACKAGE_DEFS) as AttackPackageId[]).map(id => {
            const def = ATTACK_PACKAGE_DEFS[id];
            const cooldown = Math.ceil(state.attackCooldowns[id] / 1000);

            return (
              <button className="button attack-option" type="button" key={id} onClick={() => onDeploy(id)} disabled={!enabled || cooldown > 0 || state.offenseResource < def.cost} title={def.description}>
                <strong>{def.name}</strong>
                <small>{cooldown > 0 ? `Ready in ${cooldown}s` : `${def.cost} energy`}</small>
              </button>
            );
          })}
        </div>
      </div>
    </details>
  );
}

function TowerSvgIcon({ type, color }: { type: PlayerTowerType; color: string }) {
  const icons: Record<PlayerTowerType, ReactNode> = {
    laser: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 18 18" fill="none">
        <polygon points="9,1 12,7 9,5 6,7" fill={color} />
        <rect x="8" y="5" width="2" height="12" rx="1" fill={color} opacity="0.7" />
        <circle cx="9" cy="17" r="2" fill={color} opacity="0.5" />
      </svg>
    ),
    frost: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 18 18" fill="none">
        <line x1="9" y1="1" x2="9" y2="17" stroke={color} strokeWidth="2" strokeLinecap="round" />
        <line x1="1" y1="9" x2="17" y2="9" stroke={color} strokeWidth="2" strokeLinecap="round" />
        <line x1="3" y1="3" x2="15" y2="15" stroke={color} strokeWidth="2" strokeLinecap="round" />
        <line x1="15" y1="3" x2="3" y2="15" stroke={color} strokeWidth="2" strokeLinecap="round" />
        <circle cx="9" cy="9" r="2.5" fill={color} />
      </svg>
    ),
    tesla: (
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 18 18" fill="none">
        <polygon points="9,1 13,9 10,9 11,17 5,8 9,8" fill={color} />
      </svg>
    ),
  };
  return <>{icons[type]}</>;
}
