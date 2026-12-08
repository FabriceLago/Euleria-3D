// Morceaux de dictionnaire produits au build par vite.config.ts (splitDictionaries)
declare module 'virtual:dict-*' {
  const dict: Record<string, string>;
  export default dict;
}
