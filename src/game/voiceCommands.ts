import type { AttackPackageId, PlayerTowerType, TowerMoveDirection } from './types';
import { GRID_COLS, GRID_ROWS } from './constants';

type GridPosition = { gridX: number; gridY: number };

export const ENGLISH_REPEAT = 'Please repeat your command in English.';

export function isLatinTranscript(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text)
    && !/(?!\p{Script=Latin}|\p{Script=Common}|\p{Script=Inherited})[\p{L}\p{M}\p{N}]/u.test(text);
}

export type VoiceCommand =
  | ({ type: 'build'; tower: PlayerTowerType } & GridPosition)
  | ({ type: 'selectTower' } & GridPosition)
  | ({ type: 'towerMove'; towerNumber?: number } & GridPosition)
  | { type: 'towerNudge'; direction: TowerMoveDirection; towerNumber?: number }
  | { type: 'towerRemove'; target: { number: number } | GridPosition }
  | ({ type: 'heroMove' } & GridPosition)
  | { type: 'heroNudge'; dx: number; dy: number }
  | ({ type: 'upgrade'; tower?: PlayerTowerType } & GridPosition)
  | { type: 'scroll'; direction: 'left' | 'right'; steps: number }
  | { type: 'scrollTo'; edge: 'start' | 'end' }
  | { type: 'attack'; package: AttackPackageId }
  | { type: 'startWave' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'cancel' };

const towerWords: Readonly<Partial<Record<string, PlayerTowerType>>> = {
  laser: 'laser', lazer: 'laser', lazar: 'laser', lasers: 'laser',
  blazer: 'laser', razer: 'laser', fraser: 'laser', glazer: 'laser', gazer: 'laser',
  'lay zer': 'laser', 'lay ser': 'laser',
  frost: 'frost', frosty: 'frost',
  lightning: 'tesla', lightening: 'tesla', tesla: 'tesla',
};

const numberWords: Readonly<Partial<Record<string, number>>> = {
  one: 1, won: 1, wan: 1, two: 2, too: 2, to: 2, tu: 2,
  three: 3, tree: 3, free: 3, through: 3, four: 4, for: 4, fore: 4,
  five: 5, fife: 5, six: 6, sikh: 6, seven: 7, eight: 8, ate: 8,
  nine: 9, nein: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20,
};

const directions: Readonly<Record<string, TowerMoveDirection>> = {
  up: 'up', north: 'up', down: 'down', south: 'down',
  left: 'left', west: 'left', right: 'right', east: 'right',
};

const heroOffsets: Readonly<Record<TowerMoveDirection, { dx: number; dy: number }>> = {
  up: { dx: 0, dy: -1 }, down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 }, right: { dx: 1, dy: 0 },
};

const attackPackages: ReadonlyArray<[RegExp, AttackPackageId]> = [
  [/(?:grunts?|grunt pack|grant pack|prints? pack|basic attack|foot soldiers?)/, 'grunt_pack'],
  [/(?:speeders?|speeder rush|spider rush|speed(?:ster)? rush|fast attack|runners?)/, 'speeder_rush'],
  [/(?:tanks?|tank push|heavy attack|armou?red? attack)/, 'tank_push'],
  [/(?:swarms?|swarm burst|bug swarm|swarm attack)/, 'swarm_burst'],
  [/(?:boss|boss signal|big guy|boss attack)/, 'boss_signal'],
];

const number = `(?:\\d+|${Object.keys(numberWords).join('|')})`;
const coordinate = `([a-z](?: ?[a-z])?)[ -]*(${number})`;
const towerName = `(${Object.keys(towerWords).join('|')})`;
const buildVerb = '(?:build|place|add|put|set|drop|create|make|spawn|install)';
const upgradeVerb = '(?:upgrade|level ?up|power ?up|boost|improve|enhance)';
const tower = '(?:(?:the |my )?(?:selected )?tower)';
const hero = '(?:(?:the |my )?(?:hero|mech|mecha|character|unit))';
const towerMove = `(?:(?:move|shift|nudge|reposition) ${tower}|${tower}(?: move| shift)?)`;
const heroMove = `(?:(?:move|send|walk|shift|nudge|reposition) ${hero}|${hero}(?: move| go| walk| run| teleport| send)?)`;
const direction = `(?:to the )?(?:(?:one|1) (?:tile|cell|square) )?(${Object.keys(directions).join('|')})(?: (?:by )?(?:one|1) (?:tile|cell|square))?`;
const destination = `(?:to |at )?(?:cell )?${coordinate}`;

const buildPattern = new RegExp(`^${buildVerb} (?:(?:a|the) )?${towerName}(?: tower)? (?:at |on |in |to )?${coordinate}$`);
const selectPattern = new RegExp(`^(?:select|choose) (?:${tower} )?(?:at |on )?${coordinate}$`);
const towerMovePattern = new RegExp(`^${towerMove} ${destination}$`);
const towerNudgePattern = new RegExp(`^${towerMove} ${direction}$`);
const heroMovePattern = new RegExp(`^${heroMove} ${destination}$`);
const heroNudgePattern = new RegExp(`^${heroMove} ${direction}$`);
const towerNumberWords = Object.keys(numberWords).filter(word => !['to', 'for', 'through'].includes(word));
const towerIdentifier = ` *(?:number |# *)?(\\d+|${towerNumberWords.join('|')})`;
const numberedTower = `${towerMove}${towerIdentifier}`;
const removeTower = `(?:remove|sell|dismantle|delete) ${tower}`;
const numberedRemovePattern = new RegExp(`^${removeTower}${towerIdentifier}$`);
const tileRemovePattern = new RegExp(`^${removeTower} ${destination}$`);
const numberedMovePattern = new RegExp(`^${numberedTower} ${destination}$`);
const numberedNudgePattern = new RegExp(`^${numberedTower} ${direction}$`);
const upgradePattern = new RegExp(`^${upgradeVerb} (?:(?:the )?(?:${towerName}(?: tower)?|tower) )?(?:at |on )?${coordinate}$`);
const upgradeCoordinateFirstPattern = new RegExp(`^${coordinate}(?: ${towerName})? ${upgradeVerb}$`);
const cameraPattern = new RegExp(`^(?:(?:scroll|skroll|scrawl|school|troll|stroll|pan)(?: (?:the )?(?:map|camera|view))?|move (?:camera|view|screen)|camera|look|slide|view|go|move|shift) (?:to the )?(right|east|forward|left|west|back|backward)(?: (?:x|times|by|\\*) ?(${number}))?$`);
const attackPatterns = attackPackages.map(([pattern, packageId]) => [
  new RegExp(`^(?:(?:deploy|send|launch|activate|release|dispatch|attack with) )?(?:(?:a|an|the) )?${pattern.source}$`),
  packageId,
] as const);

/** A is column 0, Z is column 25, and AA is column 26. */
export function colLetterToIndex(letter: string): number {
  let index = 0;
  for (const char of letter.toUpperCase().replace(/\s/g, '')) {
    index = index * 26 + char.charCodeAt(0) - 64;
  }
  return index - 1;
}

export function colIndexToLetter(index: number): string {
  let remaining = index + 1;
  let column = '';
  while (remaining > 0) {
    remaining--;
    column = String.fromCharCode(65 + (remaining % 26)) + column;
    remaining = Math.floor(remaining / 26);
  }
  return column;
}

const spokenRow = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen';
const phoneticColumns = 'alfa bravo charlie delta echo foxtrot golf hotel india juliett kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray yankee zulu'.split(' ');
const spokenTilePattern = new RegExp(`\\b([a-z](?:[\\s-]?[a-z])?)(?:\\s*-?\\s*(\\d{1,2})|[\\s-]+(${spokenRow}))\\b`, 'g');
const spelledColumnPattern = new RegExp(`\\b(?:vee|bee)(?=[\\s-]+(?:\\d{1,2}|${spokenRow})\\b)`, 'g');
const phoneticTilePattern = new RegExp(`\\b(?:([a-z]) (?:as in|for) )?(${phoneticColumns.join('|')}) (\\d{1,2}|${spokenRow})\\b`, 'g');
const commonColumnWords = new Set(['ah', 'am', 'an', 'as', 'at', 'be']);

function normalizeSpokenColumns(text: string): string {
  return text.replace(spelledColumnPattern, word => word[0]);
}

export function readSpokenTiles(transcript: string): string[] {
  if (!isLatinTranscript(transcript)) return [];
  const text = normalizeSpokenColumns(transcript.toLowerCase().replace(/\balpha\b/g, 'alfa').replace(/\bjuliet\b/g, 'juliett')
    .replace(/\bx[ -]ray\b/g, 'xray').replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' '));
  const tiles = new Set<string>();
  const add = (column: string, rowText: string) => {
    const x = colLetterToIndex(column);
    const row = parseNumber(rowText);
    if (x >= 0 && x < GRID_COLS && row >= 1 && row <= GRID_ROWS) tiles.add(colIndexToLetter(x) + row);
  };
  const plainText = text.replace(phoneticTilePattern, (_match, letter: string | undefined, word: string, row: string) => {
    add(word[0], row);
    if (letter) add(letter, row);
    return ' ';
  });
  for (const match of plainText.matchAll(spokenTilePattern)) {
    const [literal, column, digits, word] = match;
    const prefix = plainText.slice(0, match.index);
    if (commonColumnWords.has(column) && /\s/.test(literal) && !/\b(?:to|at|on|tile|cell|from)\s*$/.test(prefix)) continue;
    add(column.replace(/[ -]/g, ''), digits ?? word);
  }
  return [...tiles];
}

export function liveTileIssue(proposed: string | null, referenceTiles: readonly string[]): string | null {
  if (referenceTiles.length > 1) return 'Which tile should I use? Say its letter and number.';
  const [reference] = referenceTiles;
  if (!reference || proposed === reference) return null;
  return proposed ? `Did you mean ${proposed} or ${reference}?` : `Did you mean tile ${reference} or a direction?`;
}

function parseNumber(value: string): number {
  return numberWords[value] ?? Number(value);
}

function parsePosition(column: string, row: string): GridPosition | null {
  const gridY = parseNumber(row) - 1;
  return Number.isSafeInteger(gridY) && gridY >= 0 ? { gridX: colLetterToIndex(column), gridY } : null;
}

function parseCoordinateCommand(phrase: string): VoiceCommand | null {
  const build = phrase.match(buildPattern);
  if (build) {
    const position = parsePosition(build[2], build[3]);
    const towerType = towerWords[build[1]];
    return position && towerType ? { type: 'build', tower: towerType, ...position } : null;
  }

  const upgrade = phrase.match(upgradePattern);
  if (upgrade) {
    const position = parsePosition(upgrade[2], upgrade[3]);
    return position ? { type: 'upgrade', tower: towerWords[upgrade[1]], ...position } : null;
  }

  const upgradeCoordinateFirst = phrase.match(upgradeCoordinateFirstPattern);
  if (upgradeCoordinateFirst) {
    const position = parsePosition(upgradeCoordinateFirst[1], upgradeCoordinateFirst[2]);
    return position ? { type: 'upgrade', tower: towerWords[upgradeCoordinateFirst[3]], ...position } : null;
  }

  const coordinateCommands = [
    [selectPattern, 'selectTower'],
    [towerMovePattern, 'towerMove'],
    [heroMovePattern, 'heroMove'],
  ] as const;

  for (const [pattern, type] of coordinateCommands) {
    const match = phrase.match(pattern);
    if (match) {
      const position = parsePosition(match[1], match[2]);
      return position ? { type, ...position } : null;
    }
  }
  return null;
}

export function parseVoiceCommand(text: string): VoiceCommand | null {
  if (!isLatinTranscript(text)) return null;
  const phrase = normalizeSpokenColumns(text.toLowerCase().replace(/[.,!?:;]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:can|could|would) you )?(?:please )?/, '').replace(/ please$/, ''));
  const numberedRemoval = phrase.match(numberedRemovePattern);
  if (numberedRemoval) return { type: 'towerRemove', target: { number: parseNumber(numberedRemoval[1]) } };
  const tileRemoval = phrase.match(tileRemovePattern);
  if (tileRemoval) {
    const position = parsePosition(tileRemoval[1], tileRemoval[2]);
    return position ? { type: 'towerRemove', target: position } : null;
  }
  const numberedMove = phrase.match(numberedMovePattern);
  if (numberedMove) {
    const position = parsePosition(numberedMove[2], numberedMove[3]);
    return position ? { type: 'towerMove', towerNumber: parseNumber(numberedMove[1]), ...position } : null;
  }
  const numberedNudge = phrase.match(numberedNudgePattern);
  if (numberedNudge) return { type: 'towerNudge', towerNumber: parseNumber(numberedNudge[1]), direction: directions[numberedNudge[2]] };

  const coordinateCommand = parseCoordinateCommand(phrase);
  if (coordinateCommand) return coordinateCommand;

  const towerNudge = phrase.match(towerNudgePattern);
  if (towerNudge) return { type: 'towerNudge', direction: directions[towerNudge[1]] };

  const heroNudge = phrase.match(heroNudgePattern);
  if (heroNudge) return { type: 'heroNudge', ...heroOffsets[directions[heroNudge[1]]] };

  const camera = phrase.match(cameraPattern);
  if (camera) {
    const direction = /^(?:left|west|back|backward)$/.test(camera[1]) ? 'left' : 'right';
    return { type: 'scroll', direction, steps: parseNumber(camera[2] ?? '1') || 1 };
  }

  if (/^(?:scroll|go|jump|move|pan) to (?:the )?(?:start|beginning|left end|far left|leftmost)$/.test(phrase)) return { type: 'scrollTo', edge: 'start' };
  if (/^(?:scroll|go|jump|move|pan) to (?:the )?(?:end|right end|far right|rightmost|finish)$/.test(phrase)) return { type: 'scrollTo', edge: 'end' };
  if (/^show (?:me )?(?:my|our|your) (?:base|core)$/.test(phrase)) return { type: 'scrollTo', edge: 'start' };
  if (/^show (?:me )?(?:the )?(?:enemy|rival|opponent(?:'s)?) (?:base|core)$/.test(phrase)) return { type: 'scrollTo', edge: 'end' };

  if (/^(?:start|launch|begin|send) (?:the )?(?:next )?(?:wave|match|game|round)$/.test(phrase) || phrase === 'next wave') return { type: 'startWave' };
  if (/^pause(?: (?:the )?(?:game|wave|match))?$/.test(phrase)) return { type: 'pause' };
  if (/^(?:resume|unpause)(?: (?:the )?(?:game|wave|match))?$/.test(phrase)) return { type: 'resume' };
  if (/^(?:cancel|clear|deselect|nevermind|never mind|abort|stop)(?: (?:the )?(?:selection|tower))?$/.test(phrase)) return { type: 'cancel' };

  for (const [pattern, packageId] of attackPatterns) {
    if (pattern.test(phrase)) return { type: 'attack', package: packageId };
  }
  return null;
}
