/**
 * PRNG deterministe (mulberry32) : la meme graine produit toujours la meme
 * suite de nombres, donc le meme jeu de donnees (exigence E7).
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRandom(seed) {
  const next = mulberry32(seed);

  const int = (min, max) => min + Math.floor(next() * (max - min + 1));

  const pick = (items) => items[Math.floor(next() * items.length)];

  const bool = (probability = 0.5) => next() < probability;

  const shuffle = (items) => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(next() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  /** Loi normale tronquee (Box-Muller) : notes plausibles autour de mu. */
  const normal = (mu = 10.5, sigma = 3.2, min = 0, max = 20) => {
    const u = Math.max(next(), Number.EPSILON);
    const v = Math.max(next(), Number.EPSILON);
    const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    return Math.min(max, Math.max(min, mu + z * sigma));
  };

  return { next, int, pick, bool, shuffle, normal };
}

export default createRandom;
