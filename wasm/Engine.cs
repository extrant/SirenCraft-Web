using System.Diagnostics;
using SirenCraft.Core;
using SirenCraft.Solver;

namespace SirenCraft.Web;

/// <summary>网页要的全部计算。不碰浏览器，所以本机也能测。</summary>
public sealed class Engine(GameData data, ValueNet net)
{
    /// <param name="Spec">求解用的</param>
    /// <param name="Real">抽球色用的：普通配方出高品质的概率按实机记录，其余和 <paramref name="Spec"/> 一样</param>
    private sealed record Job(Recipe Recipe, CraftSpec Spec, Advisor Advisor, int Goal, CraftSpec Real)
    {
        public void Deconstruct(out Recipe recipe, out CraftSpec spec, out Advisor advisor, out int goal) => (recipe, spec, advisor, goal) = (Recipe, Spec, Advisor, Goal);
    }

    private readonly Planner _planner = new(net) { TimePrice = Planner.UsualTimePrice };
    private readonly Dictionary<string, Job> _jobs = [];

    public static Engine Load(string directory) => new(new GameData(directory), ValueNet.Load(Path.Combine(directory, "solver", "expert.net")));

    private Job Get(Setup q)
    {
        var key = System.Text.Json.JsonSerializer.Serialize(q, Wire.Default.Setup);
        if (_jobs.TryGetValue(key, out var hit)) return hit;
        var job = Make(q);
        if (_jobs.Count > 64) _jobs.Clear();
        return _jobs[key] = job;
    }

    private Job Make(Setup q)
    {
        if (q.Level is < 1 or > 100) throw new ArgumentException("等级应在 1 到 100 之间");
        if (q.Craftsmanship < 1 || q.Control < 1 || q.Cp < 1) throw new ArgumentException("作业精度、加工精度和制作力都要填");
        if (q.Cp > 2000 || q.Craftsmanship > 20000 || q.Control > 20000) throw new ArgumentException("人物属性太大，检查一下有没有多打一位");
        var crafter = Crafter.FromTotal(new(q.Craftsmanship, q.Control, q.Cp), q.Level, q.Specialist, q.Manipulation, q.EnhancedGood);
        var (r, s) = q.Custom is { } c ? Build(c, q) : Known(q, crafter);
        // 制作是收尾的最后手段，不许禁
        s = s.With(banned: q.Banned.Where(a => a is not (CraftAction.None or CraftAction.BasicSynthesis)).Aggregate(0UL, (m, a) => m | 1UL << (int)a));
        // 用户自己填了概率，求解和抽球色都用填的；没填时求解按 18%，抽球色 90 级以上按实机的 12%，以下没有实机记录，仍按配方表
        var high = (q.Custom?.Level ?? data.LevelRow(r, q.Level).Level) >= 90;
        var real = s;
        if (!s.Expert && q.Custom?.Odds == null && s.ConditionOdds[(int)Condition.Good] > 0)
        {
            if (q.GoodChance > 0 || high) real = s.With(SolveService.WithGoodChance(s.ConditionOdds, q.GoodChance > 0 ? q.GoodChance : SolveService.RealGoodChance));
            s = s.With(SolveService.WithGoodChance(s.ConditionOdds, q.GoodChance > 0 ? q.GoodChance : SolveService.UsualGoodChance));
        }
        var goal = q.Target > 0 ? Math.Clamp(q.Target, Math.Min(s.MinimumQuality, s.MaxQuality), s.MaxQuality) : s.Goal(r);
        return new(r, s, new Advisor(_planner, r, s, goal, topOnly: q.TopOnly, tuning: q.Tuning), goal, real);
    }

    private (Recipe, CraftSpec) Known(Setup q, Crafter crafter)
    {
        if (!data.Recipes.TryGetValue(q.Recipe, out var r)) throw new ArgumentException($"没有编号为 {q.Recipe} 的配方");
        return (r, CraftFactory.Create(data, r, crafter));
    }

    private (Recipe, CraftSpec) Build(CustomRecipe c, Setup q)
    {
        if (c.Difficulty < 1 || c.Quality < 0 || c.Durability < 5) throw new ArgumentException("难度、品质和耐久都要填");
        if (c.Difficulty > 100000 || c.Quality > 200000 || c.Durability > 200) throw new ArgumentException("配方数值太大，检查一下有没有多打一位");
        if (c.ProgressDiv < 1 || c.QualityDiv < 1) throw new ArgumentException("难度系数要大于 0");
        double[] odds;
        if (c.Odds is { Length: 11 } given && given.Sum() > 0) odds = [.. given.Select(p => Math.Max(0, p) / given.Sum(x => Math.Max(0, x)))];
        else if (!c.Expert || c.Conditions == 15) { var good = q.Level >= 63 ? 0.25 : 0.20; odds = [0.96 - good, good, 0.04, 0, 0, 0, 0, 0, 0, 0, 0]; }
        else odds = data.ConditionOdds.TryGetValue(c.Conditions, out var known) ? known : throw new ArgumentException("没有这种球色组合的概率数据，请改成自己填概率");
        // 归一后的误差压进通常球色
        odds = (double[])odds.Clone();
        odds[0] = Math.Max(0, 1 - odds.Skip(1).Sum());
        var expert = c.Expert && c.Conditions != 15;
        var tiers = (c.Tiers.ElementAtOrDefault(0) * 10, c.Tiers.ElementAtOrDefault(1) * 10, c.Tiers.ElementAtOrDefault(2) * 10);
        var low = c.Level >= q.Level;
        var r = data.Recipes.Values.First() with
        {
            Id = 0, Name = "自定义配方", RequiredQuality = Math.Min(c.RequiredQuality, c.Quality), Collectable = tiers.Item3 > 0, TiersArePercent = false, CanHq = c.CanHq, ExpertFlag = c.Expert, SpecialistOnly = false,
            Tiers = (tiers.Item1 / 10, tiers.Item2 / 10, tiers.Item3 / 10), Mission = 0, TierWorth = (0, 0), RequiredCraftsmanship = 0, RequiredControl = 0, RequiredStatus = 0,
        };
        return (r, new CraftSpec
        {
            MaxProgress = c.Difficulty, MaxQuality = c.Quality, MaxDurability = c.Durability, MaxCP = q.Cp, Level = q.Level,
            BaseProgress = CraftFactory.BaseValue(q.Craftsmanship, 2, c.ProgressDiv, c.ProgressMod, low), BaseQuality = CraftFactory.BaseValue(q.Control, 35, c.QualityDiv, c.QualityMod, low),
            MinimumQuality = Math.Max(r.RequiredQuality, r.Collectable ? tiers.Item1 : 0), Tiers = tiers, Expert = expert, Specialist = q.Specialist, ManipulationUnlocked = q.Manipulation,
            TrainedEyeAllowed = !c.Expert && q.Level >= c.Level + 10, GoodMultiplier = q.EnhancedGood ? 1.75f : 1.5f, MaterialMiracleCharges = c.MaterialMiracle, SteadyHandCharges = c.SteadyHand,
            ConditionOdds = odds, GoodReturnsToNormal = !expert,
        });
    }

    private static CraftState Begin(Setup q, CraftSpec s) => Simulator.Initial(s) with { Quality = Math.Clamp(q.InitialQuality, 0, s.MaxQuality) };

    public CraftInfo Describe(Setup q)
    {
        var job = Get(q);
        var (r, s, _, goal) = job;
        var problems = new List<string>();
        if (q.Craftsmanship < r.RequiredCraftsmanship) problems.Add($"作业精度不够开工：需要 {r.RequiredCraftsmanship}，现在 {q.Craftsmanship}");
        if (q.Control < r.RequiredControl) problems.Add($"加工精度不够开工：需要 {r.RequiredControl}，现在 {q.Control}");
        if (r.SpecialistOnly && !q.Specialist) problems.Add("这个配方只有专家能做");
        if (r.RequiredStatus != 0) problems.Add("这个配方要在部落的制作设施里做，还要装备指定的护手");
        return new()
        {
            MaxProgress = s.MaxProgress, MaxQuality = s.MaxQuality, MaxDurability = s.MaxDurability, MaxCp = s.MaxCP, BaseProgress = s.BaseProgress, BaseQuality = s.BaseQuality, Goal = goal, MinimumQuality = s.MinimumQuality,
            Tiers = [s.Tiers.Low, s.Tiers.Mid, s.Tiers.High], Expert = s.Expert, TrainedEye = s.TrainedEyeAllowed, Odds = job.Real.ConditionOdds,
            FullHq = q.Custom == null ? CraftFactory.InitialQuality(r, s.MaxQuality, [.. r.Ingredients.Select(g => g.Amount)]) : 0, Problems = [.. problems], Start = StateDto.From(Begin(q, s)),
        };
    }

    private static CraftState Read(StateDto d, CraftSpec s)
    {
        var st = d.ToState();
        if (!Enum.IsDefined(st.Condition) || st.CP < 0 || st.CP > s.MaxCP || st.Durability > s.MaxDurability || st.Quality < 0 || st.Quality > s.MaxQuality || st.Progress < 0 || st.InnerQuiet > Simulator.MaxInnerQuiet || st.Step < 1)
            throw new ArgumentException("制作状态超出了这个配方的范围");
        // 界面上可能填出的次数上限；再大网络的输入就越界了
        if (st.WasteNot > 10 || st.Manipulation > 10 || st.GreatStrides > 5 || st.Innovation > 6 || st.Veneration > 6 || st.MuscleMemory > 7 || st.FinalAppraisal > 7 || st.SteadyHand > 5) throw new ArgumentException("增益的剩余次数太大");
        return st;
    }

    private static Skill SkillOf(CraftSpec s, in CraftState st, CraftAction a)
    {
        var e = Simulator.Check(s, st, a);
        // 良机时仓促变成冒进
        if (e == ActionError.None && a == CraftAction.HastyTouch && st.Expedience > 0 && !s.IsBanned(CraftAction.DaringTouch)) return new(a, "工匠的良机期间会变成冒进", 0, Simulator.DurabilityCost(st, a), Simulator.SuccessRate(st, a), 0, 0, false);
        return new(a, e == ActionError.None ? null : Text.Of(e), Simulator.CPCost(st, a), Simulator.DurabilityCost(st, a), Simulator.SuccessRate(st, a), Simulator.ProgressGain(s, st, a), Simulator.QualityGain(s, st, a), Planner.KeepsCondition(s, a));
    }

    public Look Look(Setup q, StateDto at)
    {
        var t = Stopwatch.GetTimestamp();
        var (_, s, advisor, _) = Get(q);
        var st = Read(at, s);
        var skills = ActionInfo.All.ToArray().Select(i => SkillOf(s, st, i.Action)).ToArray();
        if (Simulator.IsFinished(s, st)) return new() { Skills = skills };
        var advice = advisor.Advise(st);
        var look = advisor.Look(st, advice);
        var evals = skills.Where(k => k.Error == null).Select(k => { var e = advisor.Judge(st, k.Action); return new Eval(k.Action, e.Worth, e.Win, e.Seconds); }).OrderByDescending(e => e.Worth).ThenBy(e => e.Seconds).ToArray();
        return new()
        {
            Best = advice.Action, Chance = advice.Chance, Seconds = advice.Seconds, GoalQuality = advice.GoalQuality, Win = look.Win, Made = look.Made, Tiers = [.. look.Tiers.Select(x => new TierDto(x.Quality, x.Chance))],
            Lines = [.. look.Lines.Select(l => new LineDto(l.Actions, l.Chance, l.Seconds, l.Length, l.Quality, l.Waits))], Skills = skills, Evals = evals, ThinkMs = Stopwatch.GetElapsedTime(t).TotalMilliseconds,
        };
    }

    /// <summary>用一个技能。成败和下一球色由调用处给出，或者给两个 0～1 的随机数代它抽。</summary>
    public Move Play(Setup q, StateDto at, CraftAction a, bool success, Condition next, double successRoll, double conditionRoll)
    {
        // 这里是真的在做（或者替游戏抽），球色概率用真实的
        var s = Get(q).Real;
        var st = Read(at, s);
        if (Simulator.Check(s, st, a) is var e && e != ActionError.None) throw new ArgumentException($"{ActionInfo.Of(a).Name}：{Text.Of(e)}");
        var skill = SkillOf(s, st, a);
        var odds = Simulator.NextConditionOdds(s, st, a).ToArray();
        CraftState to;
        if (successRoll >= 0) to = Simulator.Step(s, st, a, successRoll, conditionRoll, out success);
        else to = Simulator.Apply(s, st, a, success, next);
        return new(StateDto.From(to), success, odds[(int)to.Condition], Simulator.Outcome(s, to), Simulator.SuccessRate(st, a), skill, odds);
    }

    /// <summary>用完 <paramref name="a"/> 之后，每种成败、每种球色下该用什么。用户不用先告诉我们球色，照着表就能接着按。</summary>
    public Branch[] Branches(Setup q, StateDto at, CraftAction a)
    {
        var (_, s, advisor, _) = Get(q);
        var st = Read(at, s);
        if (Simulator.Check(s, st, a) != ActionError.None) return [];
        var odds = Simulator.NextConditionOdds(s, st, a).ToArray();
        var rate = Simulator.SuccessRate(st, a);
        var list = new List<Branch>();
        foreach (var ok in rate < 1 ? new[] { true, false } : [true])
            for (var c = 0; c < odds.Length; c++)
            {
                if (odds[c] <= 0) continue;
                var to = Simulator.Apply(s, st, a, ok, (Condition)c);
                if (Simulator.IsFinished(s, to)) { list.Add(new(ok, (Condition)c, odds[c] * (ok ? rate : 1 - rate), CraftAction.None, Simulator.Outcome(s, to) == CraftOutcome.Completed ? 1 : 0)); continue; }
                var next = advisor.Decide(to);
                list.Add(new(ok, (Condition)c, odds[c] * (ok ? rate : 1 - rate), next, next == CraftAction.None ? 0 : advisor.Judge(to, next).Win));
            }
        return [.. list];
    }

    public MacroReply Macro(Setup q, int width, int most, bool guard, Action<MacroNews>? progress = null)
        => Search(q, guard, progress, (solver, s, goal, tell) => solver.Solve(goal, Math.Min(goal, s.MinimumQuality), width, most, tell));

    /// <summary>在不降品质的前提下找步数更少的；没有就返回空的。</summary>
    public MacroReply Shorten(Setup q, CraftAction[] macro, int width, bool guard, Action<MacroNews>? progress = null)
        => Search(q, guard, progress, (solver, _, _, tell) => solver.Shorten(macro, width, tell));

    private MacroReply Search(Setup q, bool guard, Action<MacroNews>? progress, Func<MacroSolver, CraftSpec, int, Action<MacroProgress>?, MacroPlan?> find)
    {
        var t = Stopwatch.GetTimestamp();
        var (_, s, _, goal) = Get(q);
        var start = Begin(q, s);
        var solver = new MacroSolver(_planner, s, start, guard);
        MacroPlan? told = null;
        var plan = find(solver, s, goal, progress == null ? null : p =>
        {
            var fresh = p.Best != null && !ReferenceEquals(p.Best, told);
            if (fresh) told = p.Best;
            progress(new(p.Round, p.Goal, p.Step, p.Width, p.Seen, p.Failed, fresh ? Reply(p.Best!) : null, p.Most, p.Exact));
        });
        return plan == null ? new() { ThinkMs = Stopwatch.GetElapsedTime(t).TotalMilliseconds } : Reply(plan);

        MacroReply Reply(MacroPlan plan)
        {
            var states = new List<StateDto>();
            var st = start;
            foreach (var a in plan.Actions) { st = Simulator.Apply(s, st, a, true, Condition.Normal); states.Add(StateDto.From(st)); }
            return new() { Actions = plan.Actions, Seconds = plan.Seconds, Quality = plan.End.Quality, Worst = plan.Worst, Reached = solver.Counts(plan) >= goal, States = [.. states], ThinkMs = Stopwatch.GetElapsedTime(t).TotalMilliseconds };
        }
    }

    /// <summary>黑球出在最坏的位置时，这条宏还剩多少品质；走不完返回 -1。</summary>
    public int Worst(Setup q, CraftAction[] macro)
    {
        var (_, s, _, _) = Get(q);
        return new MacroSolver(_planner, s, Begin(q, s)).Run(macro)?.Worst ?? -1;
    }

    /// <summary>
    /// 初期品质至少要 <paramref name="need"/> 时，最少放哪几个 HQ 素材。凑不够时 <see cref="HqPlan.Quality"/> 是 0，
    /// <see cref="HqPlan.Full"/> 是全放 HQ 能有多少；没有能放 HQ 的素材时两个都是 0。
    /// </summary>
    public HqPlan Hq(Setup q, int need)
    {
        var (r, s, _, _) = Get(q);
        if (q.Custom != null) return new();
        var g = r.Ingredients;
        var full = CraftFactory.InitialQuality(r, s.MaxQuality, [.. g.Select(x => x.Amount)]);
        if (CraftFactory.FewestHq(r, s.MaxQuality, need) is not { } plan) return new() { Full = full };
        return new() { Full = full, Quality = CraftFactory.InitialQuality(r, s.MaxQuality, plan), Items = [.. g.Select((x, i) => new HqItem(x.Item, x.Amount, plan[i])).Where((_, i) => g[i].CanBeHq)] };
    }

    /// <summary>
    /// 达标率要到 <paramref name="want"/>，还差多少属性。<paramref name="part"/> 是 Now（先看现在够不够）、<see cref="StatKind"/> 之一或 Food，
    /// 分开算是为了能同时开几个线程。属性都是吃完食药之后的；不够开工要求时从开工要求算起。
    /// </summary>
    /// <param name="panel">不吃食药的面板，只有换食药要用</param>
    public NeedReply Need(Setup q, double want, string part, StatDto panel, string food, string potion, Action<NeedNews>? progress = null)
    {
        if (want is < 0.5 or > 0.999) throw new ArgumentException("达标率应在 50% 到 99.9% 之间");
        var r = Get(q).Recipe;
        StatTrial? Build(Stats s)
        {
            if (s.Craftsmanship < r.RequiredCraftsmanship || s.Control < r.RequiredControl) return null;
            // 要打很多局，一律搜 2 层：3 层慢十倍，结果几乎一样
            var x = q with { Craftsmanship = s.Craftsmanship, Control = s.Control, Cp = s.CP, Tuning = q.Tuning == null ? null : q.Tuning with { Depth = null } };
            var j = Make(x);
            return new(j.Spec, j.Real, j.Advisor, new Advisor(_planner, j.Recipe, j.Spec, j.Goal, depth: 1, topOnly: x.TopOnly, tuning: x.Tuning), Begin(x, j.Spec), j.Goal);
        }
        var from = new Stats(Math.Max(q.Craftsmanship, r.RequiredCraftsmanship), Math.Max(q.Control, r.RequiredControl), q.Cp);
        var finder = new StatFinder(Build, want, progress == null ? null : n => progress(new(StatDto.From(n.Trying), n.Sure, n.Games, n.Reached, n.All)));
        if (part == "Now")
        {
            var (rate, games) = finder.Measure(from);
            return new() { From = StatDto.From(from), To = StatDto.From(from), Enough = rate >= want, Rate = rate, Games = games };
        }
        if (part == "Food")
        {
            string Key(Consumable? c) => c == null ? "" : $"{c.Item}:{(c.Hq ? 1 : 0)}";
            Consumable? Find(string key) => data.Consumables.FirstOrDefault(c => Key(c) == key);
            var foods = finder.Foods(data.Consumables, new(panel.Craftsmanship, panel.Control, panel.Cp), Find(food), Find(potion));
            return new() { From = StatDto.From(from), Foods = [.. foods.Select(f => new FoodDto(Key(f.Food), Key(f.Potion), StatDto.From(f.Total), f.Enough, f.Rate, f.Games))] };
        }
        if (!Enum.TryParse<StatKind>(part, out var kind)) throw new ArgumentException($"不认识的属性 {part}");
        var n = finder.Find(kind, from);
        return new() { From = StatDto.From(from), To = StatDto.From(n.To), Enough = n.Enough, Rate = n.Rate, Games = n.Games };
    }

    /// <summary>重复很多局。<paramref name="macro"/> 为 null 时由求解器每步现算。</summary>
    public Trial Try(Setup q, CraftAction[]? macro, StateDto? from, int runs, int seed)
    {
        var (_, _, advisor, goal) = Get(q);
        var s = Get(q).Real;
        var start = from == null ? Begin(q, s) : Read(from, s);
        int reached = 0, made = 0, broken = 0, stuck = 0, worst = int.MaxValue; double quality = 0, hq = 0, steps = 0, seconds = 0;
        var spread = new int[10];
        for (var i = 0; i < runs; i++)
        {
            var rng = new Rng((ulong)seed * 1_000_003 + (ulong)i * 0x9E3779B1);
            var st = start;
            for (var k = 0; k < (macro?.Length ?? 120) && !Simulator.IsFinished(s, st); k++)
            {
                var a = macro != null ? macro[k] : advisor.Decide(st);
                // 宏里用不出来的一步，游戏会跳过它接着往下
                if (Simulator.Check(s, st, a) != ActionError.None) { if (macro != null) continue; break; }
                st = Simulator.Step(s, st, a, ref rng);
                steps++; seconds += ActionInfo.Of(a).Seconds;
            }
            var o = Simulator.Outcome(s, st);
            if (o == CraftOutcome.InProgress) stuck++;
            else if (o != CraftOutcome.Completed) broken++;
            else
            {
                made++; quality += st.Quality; worst = Math.Min(worst, st.Quality); hq += CraftFactory.HqPercent(st.Quality, s.MaxQuality);
                if (st.Quality >= goal) reached++;
                spread[s.MaxQuality == 0 ? 9 : Math.Min(9, st.Quality * 10 / s.MaxQuality)]++;
            }
        }
        return new() { Runs = runs, Reached = reached, Made = made, Broken = broken, Stuck = stuck, Quality = made > 0 ? quality / made : 0, Worst = made > 0 ? worst : 0, HqPercent = made > 0 ? hq / made : 0, Steps = steps / runs, Seconds = seconds / runs, Spread = spread };
    }
}
