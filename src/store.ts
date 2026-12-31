import { batch, computed, effect, signal, type Signal } from '@preact/signals';
import { describe, loading } from './engine';
import type { Custom, Info, Setup, Tuning } from './types';
import { bonus, foods, recipes, recipeLevels, topLevel, type Recipe } from './data';

/** 存在本机的设置；坏掉的内容当作没有 */
export function saved<T>(key: string, init: T): Signal<T> {
  let v = init;
  try { const x = localStorage.getItem('sc.' + key); if (x) { const y = JSON.parse(x); v = init && typeof init === 'object' && !Array.isArray(init) ? { ...init, ...y } : y; } } catch { /* 用默认值 */ }
  const s = signal(v);
  effect(() => { const x = JSON.stringify(s.value); try { localStorage.setItem('sc.' + key, x); } catch { /* 存不下就不存 */ } });
  return s;
}

export type Mode = 'live' | 'macro' | 'practice' | 'review' | 'gear';
/** 正在改配方和属性 */
export const configuring = signal(false);
export const mode = saved<Mode>('mode', 'macro');
export const theme = saved<'auto' | 'light' | 'dark'>('theme', 'auto');
effect(() => { if (theme.value === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme.value; });

/** 面板：不吃食药时游戏里看到的数值，专家加成已经在里面 */
export interface Panel { craftsmanship: number; control: number; cp: number; level: number; specialist: boolean; manipulation: boolean; enhancedGood: boolean }
export const starter: Panel = { craftsmanship: 5811, control: 5461, cp: 649, level: 100, specialist: false, manipulation: true, enhancedGood: false };
export const specialistBonus = { craftsmanship: 20, control: 20, cp: 15 };
/** 每个职业一套；没单独填过的用第一次填的那套 */
export const panels = saved<Record<string, Panel>>('panels', {});
export const recipeId = saved('recipe', 35829);
export const custom = saved<Custom | null>('custom', null);
export const useCustom = saved('useCustom', false);
export const customJob = saved('customJob', 0);

export const recipe = computed<Recipe | undefined>(() => recipes.value.get(recipeId.value));
export const job = computed(() => useCustom.value ? customJob.value : recipe.value?.job ?? 0);
export const panel = computed<Panel>(() => ({ ...starter, ...(panels.value[job.value] ?? panels.value.any) }));
export function setPanel(p: Partial<Panel>) {
  const next = { ...panel.value, ...p };
  panels.value = { ...panels.value, [job.value]: next, any: panels.value.any ?? next };
}
export const copyPanel = () => { panels.value = { any: panel.value }; };
export const samePanel = computed(() => Object.keys(panels.value).every(k => k === 'any'));

/** 食药各记一份，值是“物品编号:是否 HQ” */
export const food = saved('food', '');
export const potion = saved('potion', '');
/** 这个面板吃完食药是多少 */
export function fed(base: { craftsmanship: number; control: number; cp: number }) {
  const a = bonus(foods.value.get(food.value), base), b = bonus(foods.value.get(potion.value), base);
  return { craftsmanship: base.craftsmanship + a.craftsmanship + b.craftsmanship, control: base.control + a.control + b.control, cp: base.cp + a.cp + b.cp };
}
export const total = computed(() => { const { craftsmanship, control, cp } = panel.value; return fed({ craftsmanship, control, cp }); });

export const banned = saved<string[]>('banned', []);
/** 调过的求解参数，不随配方变 */
export const tuning = saved<Tuning>('tuning', {});
/** 随配方走的几项，换配方就清掉 */
export const target = saved('target', 0);
export const initialQuality = saved('initialQuality', 0);
export const goodChance = saved('goodChance', 0);

export const setup = computed<Setup>(() => {
  const p = panel.value, c = useCustom.value ? custom.value ?? undefined : undefined;
  return {
    recipe: c ? 0 : recipeId.value, custom: c, ...total.value, level: p.level, specialist: p.specialist, manipulation: p.manipulation, enhancedGood: p.enhancedGood,
    banned: [...banned.value].sort(), target: target.value, topOnly: false, initialQuality: initialQuality.value, goodChance: goodChance.value, tuning: Object.keys(tuning.value).length ? tuning.value : undefined,
  };
});
export const title = computed(() => useCustom.value ? '自定义配方' : recipe.value?.name ?? '还没选配方');

export function pick(id: number) { recipeId.value = id; useCustom.value = false; target.value = 0; initialQuality.value = 0; }
/** 从选中的配方带出数值，改成自定义 */
export function customize(info?: Info) {
  const r = recipe.value, lv = r && recipeLevels.value[r.rlvl];
  if (!custom.value || r) {
    customJob.value = r?.job ?? 0;
    custom.value = {
      level: lv?.level ?? topLevel.value, difficulty: info?.maxProgress ?? 6600, quality: info?.maxQuality ?? 12000, durability: info?.maxDurability ?? 80,
      progressDiv: lv?.progressDiv ?? 180, qualityDiv: lv?.qualityDiv ?? 180, progressMod: lv?.progressMod ?? 100, qualityMod: lv?.qualityMod ?? 100,
      conditions: lv?.conditions ?? 15, expert: !!r?.expert, canHq: r?.canHq ?? true, requiredQuality: r?.requiredQuality ?? 0, tiers: (info?.tiers ?? [0, 0, 0]).map(x => x / 10),
      materialMiracle: r?.missionAction === 41269 ? r.missionCharges : 0, steadyHand: r?.missionAction === 46843 ? r.missionCharges : 0,
    };
  }
  target.value = 0; initialQuality.value = 0; useCustom.value = true;
}

/** 配方在当前人物手里的数值；算不出时看 problem */
export const info = signal<Info | null>(null);
export const problem = signal('');
/** 和 info 配套的那份设置：两者一起换，别处才不会拿新设置配旧数值 */
export const ready = signal<Setup | null>(null);
let turn = 0;
effect(() => {
  const s = setup.value;
  if (loading.value < 1) return;
  const mine = ++turn;
  describe(s).then(x => { if (mine === turn) { info.value = x; ready.value = s; problem.value = ''; } }, e => { if (mine === turn) { info.value = null; ready.value = null; problem.value = e.message; } });
});

export const toast = signal('');
let timer = 0;
export function say(text: string) { toast.value = text; clearTimeout(timer); timer = window.setTimeout(() => { toast.value = ''; }, 2600); }

/** 改配方之前记一份，点“取消”时原样放回去 */
export function keep() {
  const all: Signal<unknown>[] = [recipeId, useCustom, custom, customJob, panels, food, potion, banned, target, initialQuality, goodChance, tuning] as Signal<unknown>[], old = all.map(s => s.value);
  return () => batch(() => all.forEach((s, i) => { s.value = old[i]; }));
}
