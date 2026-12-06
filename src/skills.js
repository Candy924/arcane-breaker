export const SKILLS = [
  { id: 'spatial', need: 10, name: '空間斬', gesture: '長直斬', desc: '沿直線切穿前方 620m 內的所有建築' },
  { id: 'rift', need: 100, name: '崩界斬', gesture: '畫 Z', desc: '厚重空間刃撕裂邊界，命中點崩解成環形碎晶' },
  { id: 'finale', need: 1000, name: '終焉 · 無相', gesture: '連續畫兩圈', desc: '多方向切碎半徑 80m 的整個街區' },
];

export function unlockedSkills(kills) {
  return SKILLS.filter((s) => kills >= s.need).map((s) => s.id);
}
