export type Condition = 'Normal' | 'Good' | 'Excellent' | 'Poor' | 'Centered' | 'Sturdy' | 'Pliant' | 'Malleable' | 'Primed' | 'GoodOmen' | 'Robust';
export type Outcome = 'InProgress' | 'Broken' | 'BelowRequirement' | 'Completed';

export interface Custom {
  level: number; difficulty: number; quality: number; durability: number;
  progressDiv: number; qualityDiv: number; progressMod: number; qualityMod: number;
  conditions: number; expert: boolean; canHq: boolean; requiredQuality: number; tiers: number[];
  materialMiracle: number; steadyHand: number; odds?: number[];
}

export interface Setup {
  recipe: number; custom?: Custom;
  craftsmanship: number; control: number; cp: number; level: number;
  specialist: boolean; manipulation: boolean; enhancedGood: boolean;
  banned: string[]; target: number; topOnly: boolean; initialQuality: number; goodChance: number; tuning?: Tuning;
}

/** 调过的求解参数，没调过的不写 */
export interface Tuning { pace?: number; safeBelow?: number; timedPace?: number; depth?: number }
/** 一个可调的参数，内容都在引擎的 Tuning.cs 里 */
export interface Knob { id: keyof Tuning; name: string; unit: string; min: number; max: number; step: number; digits: number; default: number; about: string; presets: { name: string; value: number; note: string }[] }

export interface State {
  progress: number; quality: number; durability: number; cp: number; step: number; condition: Condition; combo: 'None' | 'BasicTouch' | 'StandardTouch' | 'Observe';
  innerQuiet: number; wasteNot: number; manipulation: number; greatStrides: number; innovation: number; veneration: number; muscleMemory: number; finalAppraisal: number;
  steadyHand: number; expedience: number; trainedPerfectionReady: boolean; trainedPerfectionActive: boolean; heartAndSoulReady: boolean; heartAndSoulActive: boolean;
  quickInnovationLeft: number; carefulObservationLeft: number; materialMiracleLeft: number; steadyHandLeft: number; materialMiracleMs: number;
}

export interface Info {
  maxProgress: number; maxQuality: number; maxDurability: number; maxCp: number; baseProgress: number; baseQuality: number; goal: number; minimumQuality: number;
  tiers: number[]; expert: boolean; trainedEye: boolean; odds: number[]; fullHq: number; problems: string[]; start: State;
}

export interface Skill { action: string; error?: string; cp: number; durability: number; success: number; progress: number; quality: number; keeps: boolean }
export interface Eval { action: string; worth: number; win: number; seconds: number }
export interface Branch { success: boolean; condition: Condition; odds: number; next: string; chance: number }
export interface Line { actions: string[]; chance: number; seconds: number; length: number; quality: number; waits: boolean }
export interface Look {
  best: string; chance: number; seconds: number; goalQuality: number; win: number; made: number;
  tiers: { quality: number; chance: number }[]; lines: Line[]; skills: Skill[]; evals: Eval[]; thinkMs: number;
}
export interface Move { state: State; success: boolean; odds: number; outcome: Outcome; successRate: number; skill: Skill; nextOdds: number[] }
export interface MacroReply { actions: string[]; seconds: number; quality: number; worst: number; reached: boolean; states: State[]; thinkMs: number }
export interface MacroNews { round: number; goal: number; step: number; width: number; seen: number; failed: number; best?: MacroReply; most: number; /** 在做精确搜索，step 是算完了百分之几 */ exact?: boolean }
/** 最少放几个 HQ 素材。quality 是这样放得到的初期品质，凑不够时是 0；full 是全放 HQ 的初期品质 */
export interface HqPlan { quality: number; full: number; items: { item: number; amount: number; hq: number }[] }
export interface Stat { craftsmanship: number; control: number; cp: number }
/** 先看现在够不够，再分别看加哪一项、换什么食药 */
export type NeedPart = 'Now' | 'All' | 'Craftsmanship' | 'Control' | 'CP' | 'Food';
export interface NeedReply { from?: Stat; to?: Stat; enough: boolean; rate: number; games: number; foods: { food: string; potion: string; total: Stat; enough: boolean; rate: number; games: number }[] }
export interface NeedNews { trying: Stat; sure: boolean; games: number; reached: number; all: number }
export interface Trial { runs: number; reached: number; made: number; broken: number; stuck: number; quality: number; worst: number; hqPercent: number; steps: number; seconds: number; spread: number[] }
