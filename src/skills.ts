import type { Condition } from './types';

/** 顺序和引擎的 CraftAction 一致，图标在雪碧图里的位置就是它 */
type Row = [id: string, name: string, level: number, wait: number, group: Group, kind?: 'specialist' | 'mission'];
export type Group = '推进展' | '加品质' | '增益' | '保耐久' | '其他';
const rows: Row[] = [
  ['BasicSynthesis', '制作', 1, 3, '推进展'], ['CarefulSynthesis', '模范制作', 62, 3, '推进展'], ['RapidSynthesis', '高速制作', 9, 3, '推进展'], ['Groundwork', '坯料制作', 72, 3, '推进展'],
  ['IntensiveSynthesis', '集中制作', 78, 3, '推进展'], ['PrudentSynthesis', '俭约制作', 88, 3, '推进展'], ['MuscleMemory', '坚信', 54, 3, '推进展'],
  ['BasicTouch', '加工', 5, 3, '加品质'], ['StandardTouch', '中级加工', 18, 3, '加品质'], ['AdvancedTouch', '上级加工', 68, 3, '加品质'], ['HastyTouch', '仓促', 9, 3, '加品质'], ['DaringTouch', '冒进', 96, 3, '加品质'],
  ['PreparatoryTouch', '坯料加工', 71, 3, '加品质'], ['PreciseTouch', '集中加工', 53, 3, '加品质'], ['PrudentTouch', '俭约加工', 66, 3, '加品质'], ['TrainedFinesse', '工匠的神技', 90, 3, '加品质'],
  ['RefinedTouch', '精炼加工', 92, 3, '加品质'], ['Reflect', '闲静', 69, 3, '加品质'], ['ByregotsBlessing', '比尔格的祝福', 50, 3, '加品质'], ['TrainedEye', '工匠的神速技巧', 80, 3, '加品质'],
  ['DelicateSynthesis', '精密制作', 76, 3, '推进展'], ['Veneration', '崇敬', 15, 2, '增益'], ['Innovation', '改革', 26, 2, '增益'], ['GreatStrides', '阔步', 21, 2, '增益'],
  ['WasteNot', '俭约', 15, 2, '保耐久'], ['WasteNot2', '长期俭约', 47, 2, '保耐久'], ['Manipulation', '掌握', 65, 2, '保耐久'], ['MastersMend', '精修', 7, 3, '保耐久'], ['ImmaculateMend', '巧夺天工', 98, 3, '保耐久'],
  ['TricksOfTheTrade', '秘诀', 13, 3, '其他'], ['Observe', '观察', 13, 3, '其他'], ['FinalAppraisal', '最终确认', 42, 2, '增益'], ['TrainedPerfection', '工匠的绝技', 100, 3, '保耐久'],
  ['CarefulObservation', '设计变动', 55, 3, '其他', 'specialist'], ['HeartAndSoul', '专心致志', 86, 3, '其他', 'specialist'], ['QuickInnovation', '快速改革', 96, 3, '增益', 'specialist'],
  ['MaterialMiracle', '奇迹之材', 0, 2, '其他', 'mission'], ['SteadyHand', '宇宙稳手', 0, 2, '其他', 'mission'],
];
export interface SkillMeta { id: string; name: string; level: number; wait: number; group: Group; kind?: 'specialist' | 'mission'; index: number }
export const skills: SkillMeta[] = rows.map(([id, name, level, wait, group, kind], index) => ({ id, name, level, wait, group, kind, index }));
export const skill = new Map(skills.map(s => [s.id, s]));
export const nameOf = (id: string) => skill.get(id)?.name ?? '';
const byName = new Map(skills.map(s => [s.name, s.id]));
export const idOf = (name: string) => byName.get(name.trim()) ?? (skill.has(name.trim()) ? name.trim() : undefined);
export const groups: Group[] = ['推进展', '加品质', '增益', '保耐久', '其他'];
/** 核心技能：不用它们时引擎的估计会偏乐观，要提醒去看实测 */
export const core = new Set(['ByregotsBlessing', 'Innovation', 'GreatStrides', 'HastyTouch', 'RapidSynthesis', 'ImmaculateMend']);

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
