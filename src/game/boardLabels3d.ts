import {
  CANVAS_H, CANVAS_W, CELL_SIZE, ENEMY_DEFS, GRID_COLS, GRID_ROWS,
  MAP_H, MAP_W, STARTER_TOWER_NUMBER, VIEWPORT_W, isPlayerBuildableCell,
} from './constants';
import type { Enemy, GameState, Hero, Tower, Vec2 } from './types';

type Project = (x: number, height: number, z: number) => Vec2;
type Cell = { x: number; y: number };
type Frame = { topLeft: Vec2; topRight: Vec2; bottomLeft: Vec2 };

const CYAN = '#7cf3ff';
const CORAL = '#ff8f94';
const AMBER = '#ffc67f';
const NAVY = '#071322';
const AXIS_TEXT = '#abbdd8';
const CORE_OFFSET = 48;
const MOVE_OFFSETS = [[0, -1], [-1, 0], [0, 1], [1, 0]] as const;

function columnName(column: number): string {
  const letter = String.fromCharCode(65 + column % 26);
  return column < 26 ? letter : columnName(Math.floor(column / 26) - 1) + letter;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function inView(worldX: number, cameraX: number) {
  return worldX >= cameraX && worldX < cameraX + VIEWPORT_W;
}

function pointInCanvas(point: Vec2) {
  return point.x >= 0 && point.x <= CANVAS_W && point.y >= 0 && point.y <= CANVAS_H;
}

function along(start: Vec2, end: Vec2, amount: number): Vec2 {
  return { x: start.x + (end.x - start.x) * amount, y: start.y + (end.y - start.y) * amount };
}

function topAt(frame: Frame, x: number) {
  return along(frame.topLeft, frame.topRight, clamp((x - frame.topLeft.x) / (frame.topRight.x - frame.topLeft.x), 0, 1)).y;
}

function outlineText(ctx: CanvasRenderingContext2D, text: string, position: Vec2, tint: string) {
  ctx.lineWidth = 3;
  ctx.strokeStyle = NAVY;
  ctx.strokeText(text, position.x, position.y);
  ctx.fillStyle = tint;
  ctx.fillText(text, position.x, position.y);
}

function fillHealth(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, health: number, max: number, tint: string) {
  if (max <= 0) return;
  const ratio = clamp(health / max, 0, 1);
  ctx.fillStyle = '#263c55';
  ctx.fillRect(x, y, width, height);
  if (ratio > 0) {
    ctx.fillStyle = ratio > 0.5 ? tint : ratio > 0.25 ? AMBER : CORAL;
    ctx.fillRect(x, y, Math.max(1, width * ratio), height);
  }
}

type LabelHealth = { current: number; max: number };

function tag(
  ctx: CanvasRenderingContext2D,
  anchor: Vec2,
  text: string,
  tint: string,
  options: { frame?: Frame; primary?: boolean; health?: LabelHealth } = {},
) {
  if (!pointInCanvas(anchor)) return;
  const { frame, primary, health } = options;
  ctx.font = `${primary ? 700 : 600} ${primary ? 12 : 11}px "JetBrains Mono", monospace`;
  const width = Math.ceil(ctx.measureText(text).width) + (primary ? 16 : 12);
  const height = health ? 20 : 16;
  const left = Math.round(clamp(anchor.x - width / 2, 2, CANVAS_W - width - 2));
  let top = anchor.y - height - 5;
  if (frame && top < topAt(frame, anchor.x) + 3) top = anchor.y + 6;
  top = Math.round(clamp(top, 3, CANVAS_H - height - 3));
  const right = left + width;
  const center = left + width / 2;

  if (frame) {
    ctx.strokeStyle = tint;
    ctx.globalAlpha = primary ? 0.76 : 0.5;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(center, top >= anchor.y ? top : top + height);
    ctx.lineTo(anchor.x, anchor.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = primary ? '#0a293c' : '#071322eb';
  ctx.strokeStyle = tint;
  ctx.lineWidth = primary ? 1.25 : 0.75;
  ctx.beginPath();
  ctx.moveTo(left + 3, top + 0.5);
  ctx.lineTo(right - 0.5, top + 0.5);
  ctx.lineTo(right - 0.5, top + height - 3);
  ctx.lineTo(right - 3, top + height - 0.5);
  ctx.lineTo(left + 0.5, top + height - 0.5);
  ctx.lineTo(left + 0.5, top + 3);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = primary ? 0.95 : 0.55;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = tint;
  ctx.fillText(text, center, top + (health ? 8.5 : height / 2 + 0.5));
  if (health) fillHealth(ctx, left + 4, top + height - 4, width - 8, 2, health.current, health.max, tint);
}

function healthPin(ctx: CanvasRenderingContext2D, position: Vec2, width: number, health: number, max: number, tint: string, height = 2) {
  const x = Math.round(position.x - width / 2);
  const y = Math.round(position.y);
  ctx.fillStyle = NAVY;
  ctx.fillRect(x - 1, y - 1, width + 2, height + 2);
  fillHealth(ctx, x, y, width, height, health, max, tint);
}

function enemyReadout(ctx: CanvasRenderingContext2D, enemy: Enemy, project: Project, frame: Frame) {
  const size = ENEMY_DEFS[enemy.type].size;
  const anchor = project(enemy.x, size * 1.8 + 9, enemy.y);
  if (!pointInCanvas(anchor)) return;
  anchor.y = Math.max(anchor.y, topAt(frame, anchor.x) + 7);
  const faction = enemy.owner === 'player' ? CYAN : CORAL;
  const width = Math.max(13, Math.round(size * 1.55));
  healthPin(ctx, anchor, width, enemy.hp, enemy.maxHp, faction, enemy.isBoss ? 3 : 2);

  const statusColors = [
    enemy.frozenTimer > 0 ? '#dffaff' : enemy.slowFactor < 1 ? '#65bcff' : null,
    enemy.armorBreakTimer > 0 ? AMBER : null,
    enemy.exposedTimer > 0 ? '#ccadff' : null,
  ].filter((status): status is string => status !== null);
  for (let index = 0; index < statusColors.length; index++) {
    const x = Math.round(anchor.x - statusColors.length * 5 / 2) + index * 5;
    const y = Math.round(anchor.y) - 5;
    ctx.fillStyle = NAVY;
    ctx.fillRect(x - 1, y - 1, 5, 5);
    ctx.fillStyle = statusColors[index];
    ctx.fillRect(x, y, 3, 3);
  }
}

function towerReadout(ctx: CanvasRenderingContext2D, tower: Tower, selected: boolean, project: Project, frame: Frame) {
  const anchor = project(tower.x, 43 + (tower.level - 1) * 3, tower.y);
  const tint = tower.owner === 'player' ? CYAN : CORAL;

  if (tower.number !== undefined || tower.level > 1) {
    const number = tower.number === undefined ? '' : `#${tower.number}`;
    const level = tower.level > 1 ? `${number ? ' · ' : ''}L${tower.level}` : '';
    tag(ctx, anchor, number + level, tint, {
      frame,
      primary: selected,
      health: selected || tower.hp < tower.maxHp ? { current: tower.hp, max: tower.maxHp } : undefined,
    });
  } else if (tower.hp < tower.maxHp && pointInCanvas(anchor)) {
    healthPin(ctx, anchor, 18, tower.hp, tower.maxHp, tint);
  }
}

function mobileReadout(ctx: CanvasRenderingContext2D, hero: Hero, friendly: boolean, project: Project, frame: Frame, cameraX: number) {
  const x = hero.isAlive ? hero.x : hero.targetX;
  const z = hero.isAlive ? hero.y : hero.targetY;
  if (!inView(x, cameraX)) return;
  const anchor = project(x, hero.isAlive ? 47 : 9, z);
  const number = `#${STARTER_TOWER_NUMBER}`;
  if (hero.isAlive && friendly) {
    tag(ctx, anchor, number, CYAN, { frame, primary: true, health: { current: hero.hp, max: hero.maxHp } });
  } else if (hero.isAlive && pointInCanvas(anchor)) {
    healthPin(ctx, anchor, 21, hero.hp, hero.maxHp, CORAL);
  } else if (!hero.isAlive) {
    const remaining = `${Math.ceil(hero.respawnTimer / 1000)}s`;
    tag(ctx, anchor, friendly ? `${number} · ${remaining}` : remaining, AMBER, { frame, primary: friendly });
  }
}

function markCell(ctx: CanvasRenderingContext2D, project: Project, cell: Cell, tint: string, primary: boolean) {
  const x = cell.x * CELL_SIZE;
  const z = cell.y * CELL_SIZE;
  const inset = 2.5;
  const corners = [
    project(x + inset, 0.8, z + inset),
    project(x + CELL_SIZE - inset, 0.8, z + inset),
    project(x + CELL_SIZE - inset, 0.8, z + CELL_SIZE - inset),
    project(x + inset, 0.8, z + CELL_SIZE - inset),
  ];
  ctx.globalAlpha = primary ? 1 : 0.65;
  ctx.strokeStyle = tint;
  ctx.lineWidth = primary ? 1.6 : 1.15;
  ctx.beginPath();
  for (let index = 0; index < corners.length; index++) {
    const point = corners[index];
    const before = along(point, corners[(index + 3) % 4], 0.24);
    const after = along(point, corners[(index + 1) % 4], 0.24);
    ctx.moveTo(before.x, before.y);
    ctx.lineTo(point.x, point.y);
    ctx.lineTo(after.x, after.y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawCellHints(ctx: CanvasRenderingContext2D, state: GameState, project: Project, cameraX: number, hovered: Cell | null) {
  const selected = state.towers.find(tower => tower.id === state.selectedTowerId);
  const isOpen = (x: number, y: number) => isPlayerBuildableCell(x) && state.grid[y]?.[x] === 'empty';
  const sameCell = (a: Cell, b: Cell | null) => a.x === b?.x && a.y === b.y;

  if (selected) {
    for (const [dx, dy] of MOVE_OFFSETS) {
      const cell = { x: selected.gridX + dx, y: selected.gridY + dy };
      if (isOpen(cell.x, cell.y) && inView((cell.x + 0.5) * CELL_SIZE, cameraX)) {
        markCell(ctx, project, cell, CYAN, sameCell(cell, hovered));
      }
    }
  }

  if (hovered && state.selectedTowerType && isPlayerBuildableCell(hovered.x)) {
    markCell(ctx, project, hovered, isOpen(hovered.x, hovered.y) ? CYAN : CORAL, true);
  }
}

function axisMark(ctx: CanvasRenderingContext2D, anchor: Vec2, nx: number, ny: number, text: string, active: boolean) {
  const position = { x: clamp(anchor.x + nx * 13, 8, CANVAS_W - 8), y: clamp(anchor.y + ny * 13, 8, CANVAS_H - 8) };
  ctx.strokeStyle = active ? CYAN : '#5d789e';
  ctx.lineWidth = active ? 1.7 : 1;
  ctx.beginPath();
  ctx.moveTo(anchor.x, anchor.y);
  ctx.lineTo(anchor.x + nx * 5, anchor.y + ny * 5);
  ctx.stroke();
  outlineText(ctx, text, position, active ? CYAN : AXIS_TEXT);
}

function drawRulers(ctx: CanvasRenderingContext2D, frame: Frame, cameraX: number, project: Project, hovered: Cell | null) {
  const viewRight = cameraX + VIEWPORT_W;
  const { topLeft, topRight, bottomLeft } = frame;
  const topEdge = { x: topRight.x - topLeft.x, y: topRight.y - topLeft.y };
  const sideEdge = { x: bottomLeft.x - topLeft.x, y: bottomLeft.y - topLeft.y };
  const topLength = Math.hypot(topEdge.x, topEdge.y);
  const sideLength = Math.hypot(sideEdge.x, sideEdge.y);

  ctx.strokeStyle = '#6080aa88';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(topRight.x, topRight.y);
  ctx.lineTo(topLeft.x, topLeft.y);
  ctx.lineTo(bottomLeft.x, bottomLeft.y);
  ctx.stroke();
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const first = Math.max(0, Math.floor(cameraX / CELL_SIZE));
  const last = Math.min(GRID_COLS, Math.ceil(viewRight / CELL_SIZE));
  for (let column = first; column < last; column++) {
    const x = (column + 0.5) * CELL_SIZE;
    if (x < cameraX + 6 || x > viewRight - 6) continue;
    const anchor = project(x, 0, 0);
    axisMark(ctx, anchor, topEdge.y / topLength, -topEdge.x / topLength, columnName(column), hovered?.x === column);
  }

  for (let row = 0; row < GRID_ROWS; row++) {
    const anchor = project(cameraX, 0, (row + 0.5) * CELL_SIZE);
    axisMark(ctx, anchor, -sideEdge.y / sideLength, sideEdge.x / sideLength, String(row + 1), hovered?.y === row);
  }

  if (hovered && hovered.x >= 0 && hovered.x < GRID_COLS && hovered.y >= 0 && hovered.y < GRID_ROWS) {
    const bottomRight = project(viewRight, 0, MAP_H);
    const position = { x: clamp(bottomRight.x - 5, 0, CANVAS_W), y: clamp(bottomRight.y + 40, 0, CANVAS_H) };
    tag(ctx, position, `${columnName(hovered.x)}${hovered.y + 1}`, CYAN);
  }
}

export function drawBoardLabels(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  cameraX: number,
  project: Project,
  hovered: Cell | null,
): void {
  if (state.phase === 'menu') return;

  const frame = {
    topLeft: project(cameraX, 0, 0),
    topRight: project(cameraX + VIEWPORT_W, 0, 0),
    bottomLeft: project(cameraX, 0, MAP_H),
  };
  ctx.save();
  drawCellHints(ctx, state, project, cameraX, hovered);
  for (const enemy of state.enemies) {
    if (enemy.isAlive && inView(enemy.x, cameraX)) enemyReadout(ctx, enemy, project, frame);
  }
  for (const tower of state.towers) {
    if (inView(tower.x, cameraX)) towerReadout(ctx, tower, tower.id === state.selectedTowerId, project, frame);
  }
  mobileReadout(ctx, state.opponentHero, false, project, frame, cameraX);
  mobileReadout(ctx, state.hero, true, project, frame, cameraX);

  const coreZ = MAP_H / 2;
  if (inView(CORE_OFFSET, cameraX)) {
    const core = project(CORE_OFFSET, 108, coreZ);
    const text = state.playerBaseHp < state.maxPlayerBaseHp ? `CORE ${state.playerBaseHp}/${state.maxPlayerBaseHp}` : 'YOUR CORE';
    tag(ctx, core, text, CYAN, { frame });
  }
  const rivalX = MAP_W - CORE_OFFSET;
  if (inView(rivalX, cameraX)) {
    const core = project(rivalX, 108, coreZ);
    const text = state.opponentBaseHp < state.maxOpponentBaseHp ? `RIVAL ${state.opponentBaseHp}/${state.maxOpponentBaseHp}` : 'RIVAL CORE';
    tag(ctx, core, text, CORAL, { frame });
  }
  drawRulers(ctx, frame, cameraX, project, hovered);
  ctx.restore();
}

