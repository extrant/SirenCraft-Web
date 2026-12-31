import { computed, signal } from '@preact/signals';
import { load } from './engine';

export interface Recipe {
  id: number; name: string; job: number; rlvl: number; level: number; stars: number; expert: boolean; specialistOnly: boolean; collectable: boolean; canHq: boolean;
  requiredCraftsmanship: number; requiredControl: number; requiredQuality: number; materialFactor: number; mission: boolean; missionAction: number; missionCharges: number; patch: number; status: boolean; percentTiers: boolean; worth: [number, number];
}
export interface Level { level: number; stars: number; progressDiv: number; qualityDiv: number; progressMod: number; qualityMod: number; conditions: number }
export interface Food { key: string; name: string; hq: boolean; potion: boolean; ilvl: number; craft: [number, number]; control: [number, number]; cp: [number, number] }
export interface Stats { craftsmanship: number; control: number; cp: number }

export const recipes = signal(new Map<number, Recipe>());
export const recipeLevels = signal<Level[]>([]);
export const foods = signal(new Map<string, Food>());
/** 能放 HQ 的素材的名字 */
export const itemNames = signal(new Map<number, string>());
/** 每个等级大致的属性，不吃食药 */
export const levels = signal<[number, number, number][]>([]);
/** 现在的满级：有配方的最高等级 */
export const topLevel = computed(() => [...recipes.value.values()].reduce((m, r) => Math.max(m, r.level), 0) || 100);
/** 有概率数据的球色组合 */
export const knownOdds = signal(new Map<number, number[]>());

function* table(bytes: ArrayBuffer) {
  const lines = new TextDecoder().decode(bytes).split(/\r?\n/), head = new Map(lines[0].split('\t').map((n, i) => [n, i]));
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i] || lines[i][0] === '#') continue;
    const c = lines[i].split('\t');
    yield { s: (n: string) => c[head.get(n)!], n: (n: string) => +c[head.get(n)!], b: (n: string) => c[head.get(n)!] === '1' };
  }
}

export async function read() {
  const d = await load();
  const lv = [...table(d['rlvl.tsv'])].map(r => ({ level: r.n('level'), stars: r.n('stars'), progressDiv: r.n('progress_div'), qualityDiv: r.n('quality_div'), progressMod: r.n('progress_mod'), qualityMod: r.n('quality_mod'), conditions: r.n('conditions') }));
  recipeLevels.value = lv;
  recipes.value = new Map([...table(d['recipes.tsv'])].map(r => {
    const rl = r.n('rlvl');
    return [r.n('id'), {
      id: r.n('id'), name: r.s('name'), job: r.n('job'), rlvl: rl, level: lv[rl].level, stars: lv[rl].stars, expert: r.b('expert'), specialistOnly: r.b('specialist_only'), collectable: r.b('collectable'), canHq: r.b('can_hq'),
      requiredCraftsmanship: r.n('required_craftsmanship'), requiredControl: r.n('required_control'), requiredQuality: r.n('required_quality'), materialFactor: r.n('material_factor'), mission: r.n('mission') > 0, missionAction: r.n('mission_action'), missionCharges: r.n('mission_charges'), patch: r.n('patch'), status: r.n('required_status') > 0, percentTiers: r.b('tiers_are_percent'), worth: [r.n('tier2_worth'), r.n('tier1_worth')],
    }];
  }));
  itemNames.value = new Map([...table(d['items.tsv'])].map(r => [r.n('id'), r.s('name')]));
  foods.value = new Map([...table(d['consumables.tsv'])].map(r => {
    const f: Food = { key: r.s('item') + ':' + r.s('hq'), name: r.s('name') + (r.b('hq') ? ' HQ' : ''), hq: r.b('hq'), potion: r.s('kind') === 'potion', ilvl: r.n('ilvl'), craft: [r.n('craft_pct'), r.n('craft_max')], control: [r.n('control_pct'), r.n('control_max')], cp: [r.n('cp_pct'), r.n('cp_max')] };
    return [f.key, f];
  }));
  const names = ['Normal', 'Good', 'Excellent', 'Poor', 'Centered', 'Sturdy', 'Pliant', 'Malleable', 'Primed', 'GoodOmen', 'Robust'];
  knownOdds.value = new Map([...table(d['condition_odds.tsv'])].map(r => [r.n('flags'), names.map(n => r.n(n))]));
  fetch(new URL('./data/levels.json', document.baseURI)).then(r => r.json()).then(x => { levels.value = x; }).catch(() => { /* 没有就不显示那个按钮 */ });
}

/** 和游戏一样：百分比向下取整，再封顶 */
export function bonus(f: Food | undefined, s: Stats): Stats {
  const of = (v: number, [pct, max]: [number, number]) => Math.min(max, Math.floor(v * pct / 100));
  return f ? { craftsmanship: of(s.craftsmanship, f.craft), control: of(s.control, f.control), cp: of(s.cp, f.cp) } : { craftsmanship: 0, control: 0, cp: 0 };
}
export function foodText(f: Food) {
  const of = (n: string, [pct, max]: [number, number]) => max ? `${n} +${max}（${pct}%）` : '';
  return [of('作业', f.craft), of('加工', f.control), of('制作力', f.cp)].filter(Boolean).join('　');
}

/** 名字按顺序含有输入的每个字就算；完全连着的、等级高的排前面 */
export function search(text: string, filter: { job: number; kind: string }, most = 60): Recipe[] {
  const q = text.trim().toLowerCase(), id = /^\d+$/.test(q) ? +q : 0;
  const out: [Recipe, number][] = [];
  for (const r of recipes.value.values()) {
    if (filter.job >= 0 && r.job !== filter.job) continue;
    if (filter.kind === 'expert' && !r.expert || filter.kind === 'collect' && !r.collectable || filter.kind === 'space' && !r.mission || filter.kind === 'normal' && (r.expert || r.mission)) continue;
    let rank = 0;
    if (q && r.id !== id) {
      const at = r.name.indexOf(q);
      if (at >= 0) rank = at === 0 ? 1 : 2;
      else { let i = 0; for (const ch of r.name) if (ch === q[i]) i++; if (i < q.length) continue; rank = 3; }
    }
    out.push([r, rank]);
  }
  return out.sort((a, b) => a[1] - b[1] || b[0].rlvl - a[0].rlvl || b[0].id - a[0].id).slice(0, most).map(x => x[0]);
}

const hqTable = [1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12, 12, 13, 13, 13, 14, 14, 14, 15, 15, 15, 16, 16, 17, 17, 17, 18, 18, 18, 19, 19, 20, 20, 21, 22, 23, 24, 26, 28, 31, 34, 38, 42, 47, 52, 58, 64, 68, 71, 74, 76, 78, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 94, 96, 98, 100];
export const hqPercent = (quality: number, max: number) => max <= 0 ? 0 : hqTable[Math.min(100, Math.max(0, Math.floor(quality * 100 / max)))];
