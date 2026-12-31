import made from './skills.json';
import type { Condition } from './types';

export type Group = '推进展' | '加品质' | '增益' | '保耐久' | '其他';
export interface SkillMeta { id: string; name: string; level: number; wait: number; group: Group; kind?: 'specialist' | 'mission'; index: number; /** 游戏里已经没有了 */ gone?: boolean }
/** 由 tools/skills.mjs 从引擎和游戏数据生成。顺序和引擎的 CraftAction 一致，图标在雪碧图里的位置就是它 */
export const skills: SkillMeta[] = (made as Omit<SkillMeta, 'index'>[]).map((s, index) => ({ ...s, index }));
export const skill = new Map(skills.map(s => [s.id, s]));
/** 雪碧图有几行，和 tools/icons.py 一致 */
export const iconRows = Math.max(5, Math.ceil(skills.length / 8));
export const nameOf = (id: string) => skill.get(id)?.name ?? '';
const byName = new Map(skills.map(s => [s.name, s.id]));
export const idOf = (name: string) => byName.get(name.trim()) ?? (skill.has(name.trim()) ? name.trim() : undefined);
export const groups: Group[] = ['推进展', '加品质', '增益', '保耐久', '其他'];

export interface CondMeta { id: Condition; name: string; effect: string }
/** 顺序和游戏一致 */
export const conditions: CondMeta[] = [
  { id: 'Normal', name: '通常', effect: '没有加成' }, { id: 'Good', name: '高品质', effect: '加工效果 1.5 倍' }, { id: 'Excellent', name: '最高品质', effect: '加工效果 4 倍，下一次必为低品质' },
  { id: 'Poor', name: '低品质', effect: '加工效果减半' }, { id: 'Centered', name: '安定', effect: '成功率加 25%' }, { id: 'Sturdy', name: '结实', effect: '耐久消耗减半' },
  { id: 'Pliant', name: '高效', effect: '制作力消耗减半' }, { id: 'Malleable', name: '大进展', effect: '制作效果 1.5 倍' }, { id: 'Primed', name: '长持续', effect: '新增益多持续 2 次' },
  { id: 'GoodOmen', name: '好兆头', effect: '下一次必为高品质' }, { id: 'Robust', name: '强韧', effect: '耐久消耗减半，下一次必为结实' },
];
export const cond = new Map(conditions.map(c => [c.id, c]));

export const jobs = ['刻木匠', '锻铁匠', '铸甲匠', '雕金匠', '制革匠', '裁衣匠', '炼金术士', '烹调师'];
