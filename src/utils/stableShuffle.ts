/** Mélange déterministe : même liste + même graine → même ordre (pas de réordonnancement à chaque rendu). */
export function stableShuffle<T extends string>(items: readonly T[], seed: string): T[] {
  const hash = (s: string) => {
    let h = 2166136261; // FNV-1a 32 bits
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  };
  return items
    .map((item) => [hash(seed + '\u0000' + item), item] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, item]) => item);
}
