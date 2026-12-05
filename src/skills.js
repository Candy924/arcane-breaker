export const SKILLS = [
  { id: 'spatial', need: 10, name: '空間斬', gesture: '畫圓', desc: '把面前半徑 42m 的一切水平腰斬' },
  { id: 'rift', need: 100, name: '崩界斬', gesture: '畫 Z', desc: '三道平行裂縫同時切開街區' },
  { id: 'finale', need: 1000, name: '終焉 · 無相', gesture: '連續畫兩圈', desc: '多方向切碎半徑 80m 的整個街區' },
];

export function unlockedSkills(kills) {
  return SKILLS.filter((s) => kills >= s.need).map((s) => s.id);
}
