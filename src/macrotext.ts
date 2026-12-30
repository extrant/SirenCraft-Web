import { idOf, skill } from './skills';

export interface MacroOptions { lock: boolean; sound: number; extra: number; quote: boolean; split: 'even' | 'fill'; done: boolean }
export const macroDefaults: MacroOptions = { lock: true, sound: 1, extra: 0, quote: false, split: 'even', done: true };

/** 一个宏最多 15 行；返回每段的内容 */
export function toMacros(actions: string[], o: MacroOptions): string[] {
  if (!actions.length) return [];
  const lines = actions.map(a => {
    // 良机期间游戏把“仓促”的按钮换成冒进，宏里写仓促，两种情况都按得出来
    const s = skill.get(a === 'DaringTouch' ? 'HastyTouch' : a)!, name = o.quote ? `"${s.name}"` : s.name;
    return `/ac ${name} <wait.${s.wait + o.extra}>`;
  });
  const room = 15 - (o.lock ? 1 : 0) - (o.done ? 1 : 0);
  const n = Math.ceil(lines.length / room);
  const size = o.split === 'even' ? Math.ceil(lines.length / n) : room;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const part = lines.slice(i * size, (i + 1) * size);
    if (o.lock) part.unshift('/mlock');
    if (o.done) part.push(n === 1 || i === n - 1 ? `/e 做完了 <se.${o.sound}>` : `/e 第 ${i + 1} 段完，接第 ${i + 2} 段 <se.${o.sound}>`);
    out.push(part.join('\n'));
  }
  return out;
}

/** 从贴进来的文字里认出技能：游戏宏、技能名列表都行 */
export function fromText(text: string): { actions: string[]; unknown: string[] } {
  const actions: string[] = [], unknown: string[] = [];
  const add = (name: string) => { const id = idOf(name.replace(/["“”]/g, '')); if (id) actions.push(id); else if (name.trim()) unknown.push(name.trim()); };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const m = /^\/(?:ac|action|技能)\s+(?:"([^"]+)"|“([^”]+)”|(\S+))/i.exec(line);
    if (m) add(m[1] ?? m[2] ?? m[3]);
    else if (line && !line.startsWith('/')) line.replace(/<[^>]*>/g, '').split(/[,，、>\s→]+/).forEach(add);
  }
  return { actions, unknown };
}
export const secondsOf = (actions: string[], extra = 0) => actions.reduce((n, a) => n + skill.get(a)!.wait + extra, 0);
