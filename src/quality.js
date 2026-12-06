export function qualityLevel() {
  return (typeof window !== 'undefined' && window.__ARCANE_QUALITY) || 'medium';
}

export function qualityRank() {
  const q = qualityLevel();
  return q === 'ultra' ? 3 : q === 'high' ? 2 : q === 'low' ? 0 : 1;
}
