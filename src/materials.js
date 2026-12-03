/** Material reactions used by cuts and debris. */
export const MATERIALS = {
  concrete: { label: '混凝土', dust: 0xbba98f, spark: 0xffd19a, cap: 0x958c7f, rubble: 0x8e8375, chunks: 6, scale: 1.0 },
  stone: { label: '石材', dust: 0xb9b4aa, spark: 0xffe3b0, cap: 0x8d8a83, rubble: 0x7f7c75, chunks: 5, scale: 1.1 },
  wood: { label: '木材', dust: 0xa9794b, spark: 0xffb35e, cap: 0x8b5a32, rubble: 0x76502f, chunks: 4, scale: 1.2 },
  glass: { label: '玻璃', dust: 0xcdf7ff, spark: 0xffffff, cap: 0xbfeaf2, rubble: 0x9fd6e0, chunks: 10, scale: 0.55 },
  metal: { label: '金屬', dust: 0x9aa0a6, spark: 0xfff0a8, cap: 0x8f969d, rubble: 0x72787e, chunks: 7, scale: 0.8 },
  flesh: { label: '血肉', dust: 0xb14a4a, spark: 0xff7070, cap: 0x8a3535, rubble: 0x7d3030, chunks: 5, scale: 0.5 },
};

export function materialOf(name) {
  return MATERIALS[name] || MATERIALS.concrete;
}
