import seedrandom from 'seedrandom';

export function createSeededRandom(seed: number | string): () => number {
  return seedrandom(String(seed));
}
