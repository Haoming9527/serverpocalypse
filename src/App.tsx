import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { GameOverlay } from './components/GameOverlay';
import { HUD } from './components/HUD';
import { AttackShop, TowerInspector, TowerShop } from './components/TowerShop';
import { VoicePanel, type CommandFeedback } from './components/VoicePanel';
import {
  ATTACK_PACKAGE_DEFS, CANVAS_H, CANVAS_W, CELL_SIZE, GRID_COLS, GRID_ROWS, MAP_W,
  RULER_H, RULER_W, STARTER_TOWER_NUMBER, TOWER_DEFS, VIEWPORT_COLS, VIEWPORT_W, isPlayerBuildableCell,
} from './game/constants';
import {
  commandHeroMove, createInitialState, deployAttackPackage, moveTower, placeTower,
  relocateTower, sellTower, startWave, upgradeTower,
} from './game/engine';
import { renderGame } from './game/renderer';
import { PLAYER_TOWER_TYPES, type GameState, type TowerMoveDirection, type PlayerTowerType } from './game/types';
import { useGameLoop } from './hooks/useGameLoop';
import { colIndexToLetter, parseVoiceCommand, type VoiceCommand, useVoiceController } from './hooks/useVoiceController';
import { useLiveVoice } from './hooks/useLiveVoice';
import { colLetterToIndex, liveTileIssue } from './game/voiceCommands';

const MAX_CAM_X = MAP_W - VIEWPORT_W;
const MAP_SCROLL_STEP = CELL_SIZE * 8;
type MapScrollDirection = 'left' | 'right' | 'start' | 'end';
const ARROWS: Record<string, TowerMoveDirection> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
};

const coordinate = (x: number, y: number) => `${colIndexToLetter(x)}${y + 1}`;
const parseToolTile = (tile: unknown) => {
  const match = typeof tile === 'string' ? tile.trim().match(/^([a-z]{1,2})\s*(\d{1,2})$/i) : null;
  return match ? { x: colLetterToIndex(match[1]), y: Number(match[2]) - 1 } : null;
};
const canGiveOrders = (state: GameState) => state.phase === 'wave_complete' || state.phase === 'playing';
const clampCamera = (x: number) => Math.max(0, Math.min(MAX_CAM_X, x));
const cameraForCell = (cameraX: number, col: number) => {
  const left = col * CELL_SIZE;
  if (left >= cameraX && left + CELL_SIZE <= cameraX + VIEWPORT_W) return cameraX;
  return clampCamera(left - Math.floor(VIEWPORT_COLS / 2) * CELL_SIZE);
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [snapshot, setSnapshot] = useState(createInitialState);
  const stateRef = useRef(snapshot);
  const lastSnapshotRef = useRef(0);
  const hoveredCellRef = useRef<{ x: number; y: number } | null>(null);
  const [feedback, setFeedback] = useState<CommandFeedback | null>(null);
  const [heard, setHeard] = useState('');

  const commit = useCallback((next: GameState) => {
    if (stateRef.current === next) return;
    stateRef.current = next;
    setSnapshot(next);
  }, []);

  const publishFrame = useCallback((next: GameState) => {
    const now = performance.now();
    if (now - lastSnapshotRef.current >= 75) {
      lastSnapshotRef.current = now;
      setSnapshot(next);
    }
  }, []);

  const renderFrame = useCallback((ctx: CanvasRenderingContext2D, state: GameState, time: number) => {
    renderGame(ctx, state, hoveredCellRef.current, time);
  }, []);

  const { start, stop } = useGameLoop(stateRef, publishFrame, canvasRef, renderFrame);
  useEffect(() => {
    start();
    return stop;
  }, [start, stop]);

  const panMap = useCallback((delta: number) => {
    const state = stateRef.current;
    const cameraX = clampCamera(state.cameraX + delta);
    if (cameraX !== state.cameraX) commit({ ...state, cameraX });
    return cameraX;
  }, [commit]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      if (!canGiveOrders(stateRef.current) || event.ctrlKey) return;
      const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
      if (!delta) return;
      event.preventDefault();
      panMap(delta);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [panMap]);

  const report = useCallback((message: string, ok = true) => {
    setFeedback({ message, ok });
    return { ok, message };
  }, []);

  const scrollMap = useCallback((direction: MapScrollDirection, steps = 1) => {
    const state = stateRef.current;
    if (!canGiveOrders(state)) {
      return { ok: false, message: 'Open or resume the battlefield to scroll the map.' };
    }

    const before = state.cameraX;
    const delta = direction === 'start' ? -MAX_CAM_X : direction === 'end' ? MAX_CAM_X
      : (direction === 'left' ? -1 : 1) * MAP_SCROLL_STEP * steps;
    const after = panMap(delta);
    const atStart = after === 0;
    const atEnd = after === MAX_CAM_X;
    const moved = after !== before;
    const message = atStart ? 'Showing your base.' : atEnd ? 'Showing the enemy base.'
      : `Map scrolled ${direction}.`;
    report(message);
    return { ok: true, moved, atStart, atEnd, message };
  }, [panMap, report]);

  const clearSelection = useCallback(() => {
    const state = stateRef.current;
    commit({ ...state, selectedTowerId: null, selectedTowerType: null });
  }, [commit]);

  const restartPending = useRef(false);
  const latestLiveWords = useRef('');

  const selectBuild = useCallback((type: PlayerTowerType) => {
    const state = stateRef.current;
    if (!canGiveOrders(state) || state.gold < TOWER_DEFS[type].cost) return;
    const selectedTowerType = state.selectedTowerType === type ? null : type;
    commit({ ...state, selectedTowerType, selectedTowerId: null });
    if (selectedTowerType) report(`Choose an empty tile on your side to build a ${TOWER_DEFS[type].name}.`);
  }, [commit, report]);

  const build = useCallback((type: PlayerTowerType, x: number, y: number) => {
    const state = stateRef.current;
    const def = TOWER_DEFS[type];
    const cell = coordinate(x, y);
    const fail = (message: string) => {
      report(message, false);
      return { ok: false as const, message };
    };
    if (!canGiveOrders(state)) return fail('Open or resume the battlefield to build.');
    if (!isPlayerBuildableCell(x) || !state.grid[y]?.[x]) {
      return fail('Build on an empty tile on your side of the battlefield.');
    }
    if (state.grid[y][x] !== 'empty') {
      return fail(`${cell} is occupied. Pick an empty tile.`);
    }
    if (state.gold < def.cost) {
      return fail(`${def.name} costs ${def.cost} gold. You have ${state.gold} gold.`);
    }

    const next = placeTower(state, x, y, type);
    const tower = next.towers.find(item => item.owner === 'player' && item.gridX === x && item.gridY === y);
    if (next === state || !tower) {
      return fail(`Couldn't build at ${cell}.`);
    }
    commit({ ...next, selectedTowerId: tower.id, cameraX: cameraForCell(next.cameraX, x) });
    const message = `${def.name} #${tower.number} built at ${cell}.`;
    report(message);
    return { ok: true as const, message, number: tower.number, tile: cell };
  }, [commit, report]);

  const selectPlacedTower = useCallback((x: number, y: number) => {
    const state = stateRef.current;
    const tower = state.towers.find(item => item.owner === 'player' && item.gridX === x && item.gridY === y);
    if (!tower) {
      report(`You have no tower at ${coordinate(x, y)}.`, false);
      return;
    }
    commit({
      ...state,
      selectedTowerId: tower.id,
      selectedTowerType: null,
      cameraX: cameraForCell(state.cameraX, x),
    });
    report(`${TOWER_DEFS[tower.type].name} selected at ${coordinate(x, y)}.`);
  }, [commit, report]);

  const moveSelected = useCallback((destination: TowerMoveDirection | { x: number; y: number }, towerId?: string) => {
    const state = stateRef.current;
    const id = towerId ?? state.selectedTowerId;
    if (!id) {
      const message = 'Select one of your towers first. Try “Select tower at D7.”';
      report(message, false);
      return { ok: false, message };
    }

    const result = typeof destination === 'string'
      ? moveTower(state, id, destination)
      : relocateTower(state, id, destination.x, destination.y);
    if (!result.moved) {
      report(result.reason, false);
      return { ok: false, message: result.reason };
    }

    const tower = result.state.towers.find(item => item.id === id)!;
    commit({ ...result.state, cameraX: cameraForCell(result.state.cameraX, tower.gridX) });
    const tile = coordinate(tower.gridX, tower.gridY);
    report(`Tower #${tower.number} moved to ${tile}.`);
    return { ok: true, number: tower.number, tile };
  }, [commit, report]);

  const orderMecha = useCallback((x: number, y: number) => {
    const state = stateRef.current;
    const next = commandHeroMove(state, x, y);
    if (next === state) {
      const message = 'Tower #1 is respawning.';
      report(message, false);
      return { ok: false, message };
    }
    commit(next);
    const tile = coordinate(Math.floor(next.hero.targetX / CELL_SIZE), Math.floor(next.hero.targetY / CELL_SIZE));
    report(`Tower #1 moving to ${tile}.`);
    return { ok: true, number: STARTER_TOWER_NUMBER, tile, moving: true };
  }, [commit, report]);

  const moveNumbered = useCallback((number: number, destination: TowerMoveDirection | { x: number; y: number }) => {
    const state = stateRef.current;
    const fail = (message: string) => {
      report(message, false);
      return { ok: false, message };
    };
    if (!canGiveOrders(state)) return fail('Tower orders are available during an active or preparing wave.');
    if (number !== STARTER_TOWER_NUMBER) {
      const tower = state.towers.find(item => item.owner === 'player' && item.number === number);
      return tower ? moveSelected(destination, tower.id) : fail('No player tower has that number.');
    }

    let { x, y } = typeof destination === 'string'
      ? { x: Math.floor(state.hero.targetX / CELL_SIZE), y: Math.floor(state.hero.targetY / CELL_SIZE) }
      : destination;
    if (destination === 'right') x++;
    if (destination === 'left') x--;
    if (destination === 'down') y++;
    if (destination === 'up') y--;
    if (x < 0 || x >= GRID_COLS || y < 0 || y >= GRID_ROWS) return fail('Choose a tile inside the battlefield.');
    return orderMecha((x + 0.5) * CELL_SIZE, (y + 0.5) * CELL_SIZE);
  }, [moveSelected, orderMecha, report]);

  const startDemo = useCallback(() => {
    if (stateRef.current.phase !== 'menu') return;
    commit({ ...stateRef.current, phase: 'wave_complete' });
  }, [commit]);

  const restart = useCallback(() => {
    restartPending.current = false;
    latestLiveWords.current = '';
    setHeard('');
    setFeedback(null);
    hoveredCellRef.current = null;
    commit({ ...createInitialState(), phase: 'wave_complete' });
  }, [commit]);

  const startNextWave = useCallback(() => {
    const state = stateRef.current;
    if (state.phase === 'playing') return report(`Wave ${state.wave} is already running.`, false);
    if (state.phase === 'paused') return report('The wave is paused. Say “Resume” to continue it.', false);
    if (state.phase !== 'wave_complete') return report('Start a new run before starting a wave.', false);
    commit(startWave(state));
    return report(`Wave ${state.wave + 1} started.`);
  }, [commit, report]);

  const pause = useCallback(() => {
    const state = stateRef.current;
    if (state.phase !== 'playing') {
      return report(state.phase === 'paused' ? 'Wave is already paused.' : 'Start a wave before pausing.', false);
    }
    commit({ ...state, phase: 'paused' });
    return report('Wave paused.');
  }, [commit, report]);

  const resume = useCallback(() => {
    const state = stateRef.current;
    if (state.phase !== 'paused') {
      return report('There is no paused wave to resume.', false);
    }
    commit({ ...state, phase: 'playing' });
    return report('Wave resumed.');
  }, [commit, report]);

  const setSpeed = useCallback((gameSpeed: number) => {
    const state = stateRef.current;
    if (![1, 2, 3].includes(gameSpeed)) return report('Choose 1×, 2×, or 3× speed.', false);
    if (!canGiveOrders(state) && state.phase !== 'paused') return report('Start a run before changing its speed.', false);
    commit({ ...state, gameSpeed });
    return report(`Game speed set to ${gameSpeed}×.`);
  }, [commit, report]);

  const upgrade = useCallback((id: string) => {
    const state = stateRef.current;
    if (!canGiveOrders(state)) return report('Resume the battlefield before upgrading a tower.', false);
    const next = upgradeTower(state, id);
    commit(next);
    return next === state ? report('Upgrade unavailable. Check your gold and the tower level.', false) : report('Tower upgraded.');
  }, [commit, report]);

  const sell = useCallback((id: string) => {
    const state = stateRef.current;
    if (!canGiveOrders(state)) return report('Resume the battlefield before selling a tower.', false);
    const next = sellTower(state, id);
    commit(next);
    return next !== state ? report(`Tower sold for ${next.gold - state.gold} gold.`) : report('That tower could not be sold.', false);
  }, [commit, report]);

  const deploy = useCallback((id: Parameters<typeof deployAttackPackage>[1]) => {
    const state = stateRef.current;
    if (!canGiveOrders(state)) return report('Resume the battlefield before sending a counterattack.', false);
    const next = deployAttackPackage(state, id);
    commit(next);
    return report(next === state ? 'Attack unavailable. Check energy and cooldown.' : 'Attack units sent toward the rival core.', next !== state);
  }, [commit, report]);

  const handleCommand = useCallback((command: VoiceCommand) => {
    const state = stateRef.current;
    if (command.type === 'pause') return pause();
    if (command.type === 'resume') return resume();
    if (!canGiveOrders(state)) {
      report('Resume the wave to give orders.', false);
      return;
    }
    switch (command.type) {
      case 'build':
        return build(command.tower, command.gridX, command.gridY);
      case 'selectTower':
        return selectPlacedTower(command.gridX, command.gridY);
      case 'towerNudge':
        return command.towerNumber === undefined ? moveSelected(command.direction) : moveNumbered(command.towerNumber, command.direction);
      case 'towerMove': {
        const destination = { x: command.gridX, y: command.gridY };
        return command.towerNumber === undefined ? moveSelected(destination) : moveNumbered(command.towerNumber, destination);
      }
      case 'heroMove':
        return orderMecha((command.gridX + 0.5) * CELL_SIZE, (command.gridY + 0.5) * CELL_SIZE);
      case 'heroNudge':
        return orderMecha(state.hero.targetX + command.dx * CELL_SIZE, state.hero.targetY + command.dy * CELL_SIZE);
      case 'startWave':
        return startNextWave();
      case 'attack':
        return deploy(command.package);
      case 'upgrade': {
        const tower = state.towers.find(item =>
          item.owner === 'player' && item.gridX === command.gridX && item.gridY === command.gridY &&
          (!command.tower || command.tower === item.type),
        );
        if (tower) return upgrade(tower.id);
        report(`No matching tower at ${coordinate(command.gridX, command.gridY)}.`, false);
        return;
      }
      case 'scroll':
        return scrollMap(command.direction, command.steps);
      case 'scrollTo':
        return scrollMap(command.edge);
      case 'cancel':
        clearSelection();
        return report('Tower selection cleared.');
    }
  }, [build, clearSelection, deploy, moveNumbered, moveSelected, orderMecha, pause, report, resume, scrollMap, selectPlacedTower, startNextWave, upgrade]);

  const onTranscript = useCallback((transcript: string, matched: boolean) => {
    setHeard(transcript);
    if (!matched) report('Command not recognized. Try “Move tower right.”', false);
  }, [report]);

  const voice = useVoiceController(handleCommand, onTranscript);
  const recordLiveWords = (text: string) => {
    latestLiveWords.current = text.trim().toLowerCase().replace(/[.!?]+$/, '');
    if (restartPending.current && latestLiveWords.current !== 'confirm restart') restartPending.current = false;
    setHeard(text);
    setFeedback(null);
  };
  const runLiveTool = (name: string, input: unknown, spokenTiles: readonly string[]) => {
    const state = stateRef.current;
    const args = input && typeof input === 'object' ? input as Record<string, unknown> : {};
    if (name === 'get_game_status') return {
      phase: state.phase, wave: state.wave, speed: state.gameSpeed, gold: state.gold, attack_energy: state.offenseResource,
      your_core_health: state.playerBaseHp, rival_core_health: state.opponentBaseHp,
      counterattacks: Object.values(ATTACK_PACKAGE_DEFS).map(pack => ({
        id: pack.id, name: pack.name, cost: pack.cost, cooldown_ms: state.attackCooldowns[pack.id],
      })),
    };
    if (name === 'control_match') {
      switch (args.action) {
        case 'start': return startNextWave();
        case 'pause': return pause();
        case 'resume': return resume();
        case 'speed': return setSpeed(typeof args.speed === 'number' ? args.speed : 0);
        case 'restart':
          if (restartPending.current && latestLiveWords.current === 'confirm restart') {
            restart();
            return report('New run ready. Wave 1 is ready to start.');
          }
          restartPending.current = true;
          latestLiveWords.current = '';
          return report('Restarting discards your current progress. Say “Confirm restart” to continue.');
        default: return report('Choose start, pause, resume, speed, or restart.', false);
      }
    }
    if (name === 'deploy_counterattack') {
      const pack = Object.values(ATTACK_PACKAGE_DEFS).find(item => item.id === args.package_id);
      return pack ? deploy(pack.id) : report('Ask which counterattack to send.', false);
    }
    if (name === 'manage_tower') {
      if (!canGiveOrders(state)) return report('Resume the battlefield before managing towers.', false);
      if (args.action === 'clear') {
        clearSelection();
        return report('Tower selection cleared.');
      }
      const cell = parseToolTile(args.tile);
      const tower = state.towers.find(item => item.owner === 'player' && (typeof args.number === 'number'
        ? item.number === args.number : cell && item.gridX === cell.x && item.gridY === cell.y));
      if (!tower) return report('No built tower matches that number or tile.', false);
      const issue = liveTileIssue(coordinate(tower.gridX, tower.gridY), spokenTiles, cell !== null);
      if (issue) return report(issue, false);
      if (args.action === 'upgrade') return upgrade(tower.id);
      if (args.action === 'sell') return sell(tower.id);
      if (args.action === 'select') {
        selectPlacedTower(tower.gridX, tower.gridY);
        return { ok: true, message: `Selected tower #${tower.number} at ${coordinate(tower.gridX, tower.gridY)}.` };
      }
      return report('Choose select, upgrade, or sell.', false);
    }
    if (name === 'build_tower') {
      if (!input || typeof input !== 'object') return { ok: false, message: 'Ask for a tower type and a tile.' };
      const { tower_type, tile } = input as Record<string, unknown>;
      const requested = typeof tower_type === 'string' ? tower_type.trim().toLowerCase() : '';
      const type = PLAYER_TOWER_TYPES.find(id => TOWER_DEFS[id].name.toLowerCase() === requested);
      if (!type) return { ok: false, message: 'Ask the player to choose Laser, Frost, or Lightning.' };
      const cell = parseToolTile(tile);
      if (!cell) return { ok: false, message: 'Ask for a tile such as D7.' };
      const issue = liveTileIssue(coordinate(cell.x, cell.y), spokenTiles, true);
      if (issue) return report(issue, false);
      return build(type, cell.x, cell.y);
    }
    if (name === 'scroll_map') {
      if (!input || typeof input !== 'object') return { ok: false, message: 'Ask which way to scroll.' };
      const { direction, steps = 1 } = input as Record<string, unknown>;
      if (direction === 'start' || direction === 'end') return scrollMap(direction);
      if (direction !== 'left' && direction !== 'right') return { ok: false, message: 'Ask whether to scroll left or right, or which base to show.' };
      if (typeof steps !== 'number' || !Number.isInteger(steps) || steps < 1 || steps > 5) {
        return { ok: false, message: 'Scroll steps must be a whole number from 1 to 5.' };
      }
      return scrollMap(direction, steps);
    }
    if (name === 'list_towers') return {
      towers: [
        {
          number: STARTER_TOWER_NUMBER,
          type: 'mobile defense',
          tile: coordinate(Math.floor(state.hero.x / CELL_SIZE), Math.floor(state.hero.y / CELL_SIZE)),
          available: state.hero.isAlive,
        },
        ...state.towers.filter(tower => tower.owner === 'player')
          .map(tower => ({ number: tower.number, type: TOWER_DEFS[tower.type].name, tile: coordinate(tower.gridX, tower.gridY) })),
      ],
    };
    if (name !== 'move_tower' || !input || typeof input !== 'object') return { ok: false, message: 'Unknown tool or invalid arguments.' };
    const { number, destination } = input as Record<string, unknown>;
    if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 1) return { ok: false, message: 'Ask for a tower number.' };
    if (typeof destination !== 'string') return { ok: false, message: 'Ask for a direction or grid coordinate.' };
    const target = destination.trim().toLowerCase();
    if (target === 'up' || target === 'down' || target === 'left' || target === 'right') {
      const issue = liveTileIssue(null, spokenTiles, false);
      return issue ? report(issue, false) : moveNumbered(number, target);
    }
    const cell = parseToolTile(target);
    if (!cell) return { ok: false, message: 'Ask for a direction or grid coordinate such as E9.' };
    const issue = liveTileIssue(coordinate(cell.x, cell.y), spokenTiles, true);
    if (issue) return report(issue, false);
    return moveNumbered(number, cell);
  };
  const live = useLiveVoice(runLiveTool, recordLiveWords);
  const { isListening, stopListening } = voice;
  const matchEnded = snapshot.phase === 'game_over' || snapshot.phase === 'victory';
  useEffect(() => {
    if (matchEnded && isListening) stopListening();
    if (live.status === 'idle') restartPending.current = false;
  }, [isListening, live.status, matchEnded, stopListening]);

  const runTypedCommand = useCallback((text: string) => {
    const command = parseVoiceCommand(text);
    onTranscript(text, command !== null);
    if (command) handleCommand(command);
  }, [handleCommand, onTranscript]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const state = stateRef.current;
      const key = event.key.toLowerCase();

      if (key === ' ' || key === 'enter') {
        if (target?.closest('button, summary, a')) return;
        if (state.phase !== 'menu' && state.phase !== 'wave_complete') return;
        event.preventDefault();
        if (event.repeat) return;
        if (state.phase === 'menu') startDemo();
        else startNextWave();
        return;
      }
      if (key === 'p' && !event.repeat) {
        if (state.phase === 'playing') pause();
        if (state.phase === 'paused') resume();
        return;
      }
      if (!canGiveOrders(state)) return;
      if (event.key === 'Escape') return clearSelection();
      if (/^[1-3]$/.test(key) && !event.repeat) return selectBuild(PLAYER_TOWER_TYPES[Number(key) - 1]);

      const direction = ARROWS[event.key];
      if (direction && state.selectedTowerId) {
        event.preventDefault();
        if (!event.repeat) moveSelected(direction);
      } else if (key === 'a' || key === 'd' || direction === 'left' || direction === 'right') {
        event.preventDefault();
        panMap((key === 'a' || direction === 'left' ? -1 : 1) * CELL_SIZE * 3);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [clearSelection, moveSelected, panMap, pause, resume, selectBuild, startDemo, startNextWave]);

  const worldPoint = (event: MouseEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) * CANVAS_W / rect.width - RULER_W;
    const y = (event.clientY - rect.top) * CANVAS_H / rect.height - RULER_H;
    if (x < 0 || x >= VIEWPORT_W || y < 0 || y >= GRID_ROWS * CELL_SIZE) return null;
    return { x: x + stateRef.current.cameraX, y };
  };

  const handleBoardClick = (event: MouseEvent<HTMLCanvasElement>) => {
    const state = stateRef.current;
    const point = worldPoint(event);
    if (!point || !canGiveOrders(state)) return;
    const x = Math.floor(point.x / CELL_SIZE);
    const y = Math.floor(point.y / CELL_SIZE);
    if (state.towers.some(item => item.owner === 'player' && item.gridX === x && item.gridY === y)) return selectPlacedTower(x, y);
    if (state.selectedTowerType) return build(state.selectedTowerType, x, y);

    const selected = state.towers.find(item => item.id === state.selectedTowerId);
    if (selected && Math.abs(selected.gridX - x) + Math.abs(selected.gridY - y) === 1) return moveSelected({ x, y });
    orderMecha(point.x, point.y);
  };

  const menu = snapshot.phase === 'menu';
  const ordersEnabled = canGiveOrders(snapshot);
  const firstCol = Math.floor(snapshot.cameraX / CELL_SIZE);

  return (
    <main className={menu ? 'game-shell game-shell--menu' : 'game-shell'}>
      <header className="brand-bar">
        <div className="brand">
          <img src="/serverpocalypse-logo.png" alt="" width="38" height="38" />
          {menu ? <span>serverpocalypse</span> : <h1>serverpocalypse</h1>}
        </div>
        <span className="mode-label"><i aria-hidden="true" /> Solo defense</span>
      </header>

      {!menu && (
        <HUD
          state={snapshot}
          onStartWave={startNextWave}
          onPause={pause}
          onResume={resume}
          onSetSpeed={setSpeed}
        />
      )}

      <div className="playfield">
        <div className="battlefield-column">
          {!menu && <TowerShop state={snapshot} enabled={ordersEnabled} onSelect={selectBuild} onCancel={clearSelection} />}
          <section className="battlefield" aria-label="Battlefield">
            {!menu && (
              <div className="battlefield-header">
                <div>
                  <h2>Battlefield</h2>
                  <span className="map-range" title="Visible columns">{colIndexToLetter(firstCol)}–{colIndexToLetter(Math.min(GRID_COLS - 1, firstCol + VIEWPORT_COLS - 1))}</span>
                </div>
                <div className="map-controls" aria-label="Pan battlefield">
                  <button type="button" aria-label="Pan map left" onClick={() => panMap(-MAP_SCROLL_STEP)} disabled={!ordersEnabled || snapshot.cameraX <= 0}>←</button>
                  <button type="button" aria-label="Pan map right" onClick={() => panMap(MAP_SCROLL_STEP)} disabled={!ordersEnabled || snapshot.cameraX >= MAX_CAM_X}>→</button>
                </div>
              </div>
            )}
            <div className="board-stage">
              <canvas
                ref={canvasRef}
                width={CANVAS_W}
                height={CANVAS_H}
                aria-hidden={menu}
                aria-label="Battlefield map with column letters and row numbers"
                className={snapshot.selectedTowerType ? 'board-canvas board-canvas--build' : 'board-canvas'}
                onClick={handleBoardClick}
                onMouseMove={event => {
                  const point = worldPoint(event);
                  hoveredCellRef.current = point ? { x: Math.floor(point.x / CELL_SIZE), y: Math.floor(point.y / CELL_SIZE) } : null;
                }}
                onMouseLeave={() => { hoveredCellRef.current = null; }}
                onContextMenu={event => {
                  event.preventDefault();
                  const point = worldPoint(event);
                  if (point && ordersEnabled) orderMecha(point.x, point.y);
                }}
              />
              <GameOverlay state={snapshot} onStart={startDemo} onRestart={restart} onResume={resume} />
            </div>
            {!menu && (
              <div className="map-legend">
                <span><i aria-hidden="true" /> Your side</span>
                <span><i aria-hidden="true" /> Enemy route</span>
                <span><i aria-hidden="true" /> Your attack route</span>
                <span className="map-input-hint">A / D to pan · right-click to move tower #1</span>
              </div>
            )}
          </section>
        </div>

        {!menu && (
          <div className="command-column">
            <VoicePanel voice={voice} live={live} heard={heard} feedback={feedback} onSubmit={runTypedCommand} disabled={matchEnded} />
            <TowerInspector
              state={snapshot}
              enabled={ordersEnabled}
              onMove={moveSelected}
              onUpgrade={upgrade}
              onSell={sell}
              onCancel={clearSelection}
            />
          </div>
        )}
      </div>

      {!menu && (
        <div className="secondary-deck">
          <AttackShop state={snapshot} enabled={ordersEnabled} onDeploy={deploy} />
          <details className="utility-panel">
            <summary>Mobile tower and keyboard controls</summary>
            <div className="utility-content">
              <p>{snapshot.hero.isAlive ? `Tower #1 health ${Math.ceil(snapshot.hero.hp)} / ${snapshot.hero.maxHp}` : `Tower #1 respawns in ${Math.ceil(snapshot.hero.respawnTimer / 1000)}s`}. Your mobile tower fires automatically. Right-click a tile or say “Move tower 1 to H8.”</p>
              <p><kbd>1</kbd>–<kbd>3</kbd> choose a tower. <kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd> move the selected tower. <kbd>A</kbd> / <kbd>D</kbd> pan. <kbd>Space</kbd> starts a wave. <kbd>P</kbd> pauses or resumes.</p>
            </div>
          </details>
        </div>
      )}
    </main>
  );
}
