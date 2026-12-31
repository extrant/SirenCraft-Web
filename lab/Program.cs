using System.Diagnostics;
using SirenCraft.Core;
using SirenCraft.Solver;

var root = args[1];
var service = SolveService.Load(root);
var data = service.Data;
var planner = new Planner(ValueNet.Load(Path.Combine(root, "solver", "expert.net"))) { TimePrice = Planner.UsualTimePrice };
Console.OutputEncoding = System.Text.Encoding.UTF8;
if (args[0] == "macro")
{
    // macro 数据 宽度 防黑球(0/1) [配方,配方]：代表配方，几档装备
    var width = int.Parse(args[2]); var guard = args[3] == "1";
    var ids = args.Length > 4 ? [.. args[4].Split(',').Select(int.Parse)] : data.Suite.Where(x => !data.Recipes[x.Recipe].ExpertFlag).Select(x => x.Recipe).ToArray();
    foreach (var (name, stats, expert) in new[] { ("bare", new Stats(5404, 4923, 677), false), ("high", new Stats(5811, 5576, 776), false), ("spec", new Stats(5831, 5596, 791), true), ("spec+", new Stats(5851, 5616, 806), true) }.Where(x => args.Length < 6 || x.Item1.StartsWith(args[5])))
        foreach (var id in ids)
        {
            var r = data.Recipes[id];
            var s = CraftFactory.Create(data, r, Crafter.FromTotal(stats, 100, expert));
            var t = Stopwatch.StartNew(); long seen = 0; double first = 0;
            var solver = new MacroSolver(planner, s, guard: guard);
            var m = solver.Solve(s.MaxQuality, 0, width, 60, p => { seen = p.Seen; if (first == 0 && p.Best != null) first = t.Elapsed.TotalSeconds; });
            // 真的去撞：两万局里最差的品质不能低于算出来的保底
            int worst = int.MaxValue, ok = 0, bad = 0; const int runs = 20000;
            if (m != null) for (var i = 0; i < runs; i++)
            {
                var rng = new Rng((ulong)i * 7919 + 1); var st = Simulator.Initial(s);
                foreach (var a in m.Actions) { if (Simulator.IsFinished(s, st)) break; if (Simulator.Check(s, st, a) != ActionError.None) { bad++; break; } st = Simulator.Step(s, st, a, ref rng); }
                worst = Math.Min(worst, st.Quality); if (st.Progress < s.MaxProgress) bad++; if (st.Quality >= s.MaxQuality) ok++;
            }
            Console.WriteLine($"{name} {id} {r.Name} 通常 {m?.End.Quality} 保底 {m?.Worst} / {s.MaxQuality}  {m?.Actions.Length} 步 {m?.Seconds}s  实测最差 {worst} 满 {100.0 * ok / runs:0.0}% 出错 {bad}{(worst < m?.Worst ? "  !!保底错了" : "")}  算了 {t.Elapsed.TotalSeconds:0.00}s 首条 {first:0.00}s {seen / 1000}k 局面");
        }
}
else if (args[0] == "short")
{
    // short 数据 配方,配方 防黑球(0/1)：先算宏，再往更少的步数找，核对品质没降
    var guard = args[3] == "1";
    foreach (var (name, stats, expert) in new[] { ("bare", new Stats(5404, 4923, 677), false), ("high", new Stats(5811, 5576, 776), false), ("spec", new Stats(5831, 5596, 791), true) })
        foreach (var id in args[2].Split(',').Select(int.Parse))
        {
            var r = data.Recipes[id]; var s = CraftFactory.Create(data, r, Crafter.FromTotal(stats, 100, expert));
            var one = new MacroSolver(planner, s, guard: guard);
            if (one.Solve(s.Goal(r), s.MinimumQuality) is not { } m) { Console.WriteLine($"{name} {id} 没有宏"); continue; }
            var t = Stopwatch.StartNew(); var two = new MacroSolver(planner, s, guard: guard); var x = two.Shorten(m.Actions); var time = t.Elapsed.TotalSeconds;
            var again = x == null ? null : two.Run(x.Actions);
            var ok = x == null || again!.End.Progress >= s.MaxProgress && two.Counts(again) >= two.Counts(m) && x.Actions.Length < m.Actions.Length;
            Console.WriteLine($"{name} {id} {r.Name} {m.Actions.Length} 步 {m.Seconds}s 品质 {two.Counts(m)} -> {(x == null ? "没有更短的" : $"{x.Actions.Length} 步 {x.Seconds}s 品质 {two.Counts(x)}")}  用了 {time:0.0}s {(ok ? "" : "!!不对")}");
        }
}
else if (args[0] == "hq")
{
    // hq 数据 [配方,配方]：宏做不满的配方，按算出的最少 HQ 素材填初期品质，原来的宏和重新算的宏都要达标；少放任何一个就不够
    var ids = args.Length > 2 ? [.. args[2].Split(',').Select(int.Parse)] : data.Suite.Where(x => !data.Recipes[x.Recipe].ExpertFlag).Select(x => x.Recipe).Distinct().ToArray();
    int shortOf = 0, fixedUp = 0, hopeless = 0, bad = 0;
    foreach (var (name, stats, expert) in new[] { ("bare", new Stats(5404, 4923, 677), false), ("high", new Stats(5811, 5576, 776), false), ("spec", new Stats(5831, 5596, 791), true) })
        foreach (var id in ids)
        {
            var r = data.Recipes[id]; var s = CraftFactory.Create(data, r, Crafter.FromTotal(stats, 100, expert)); var goal = s.Goal(r);
            var m = new MacroSolver(planner, s).Solve(goal, Math.Min(goal, s.MinimumQuality));
            if (m == null || m.End.Quality >= goal) continue;
            shortOf++;
            var need = goal - m.End.Quality;
            if (CraftFactory.FewestHq(r, s.MaxQuality, need) is not { } plan) { hopeless++; Console.WriteLine($"{name} {id} {r.Name} 宏 {m.End.Quality} / {goal}，素材全 HQ 也不够（{CraftFactory.InitialQuality(r, s.MaxQuality, [.. r.Ingredients.Select(g => g.Amount)])}）"); continue; }
            var q = CraftFactory.InitialQuality(r, s.MaxQuality, plan);
            var start = Simulator.Initial(s) with { Quality = q };
            var same = new MacroSolver(planner, s, start).Run(m.Actions);
            var again = new MacroSolver(planner, s, start).Solve(goal, Math.Min(goal, s.MinimumQuality));
            var less = Enumerable.Range(0, plan.Length).Where(i => plan[i] > 0).Select(i => { var x = (int[])plan.Clone(); x[i]--; return CraftFactory.InitialQuality(r, s.MaxQuality, x); }).Max();
            var ok = same != null && same.End.Progress >= s.MaxProgress && same.End.Quality >= goal && again != null && again.End.Quality >= goal && less < need;
            if (ok) fixedUp++; else bad++;
            Console.WriteLine($"{name} {id} {r.Name} 宏 {m.End.Quality} / {goal} 差 {need}，放 {string.Join("、", plan.Select((n, i) => (n, i)).Where(x => x.n > 0).Select(x => $"{r.Ingredients[x.i].Item}×{x.n}"))} 得 {q}：原宏 {same?.End.Quality}，重算 {again?.End.Quality}（{m.Actions.Length} → {again?.Actions.Length} 步），少放一个最多 {less}{(ok ? "" : "  !!不对")}");
        }
    Console.WriteLine($"做不满 {shortOf}，放 HQ 后达标 {fixedUp}，全 HQ 也不够 {hopeless}，不对 {bad}");
}
else if (args[0] == "ban")
{
    var n = int.Parse(args[2]);
    var bans = new (string, CraftAction[])[] {
        ("无", []), ("掌握", [CraftAction.Manipulation]), ("比尔格", [CraftAction.ByregotsBlessing]), ("阔步", [CraftAction.GreatStrides]), ("坯料加工", [CraftAction.PreparatoryTouch]),
        ("俭约两种", [CraftAction.WasteNot, CraftAction.WasteNot2]), ("仓促冒进高速", [CraftAction.HastyTouch, CraftAction.DaringTouch, CraftAction.RapidSynthesis]), ("绝技", [CraftAction.TrainedPerfection]), ("改革", [CraftAction.Innovation]), ("巧夺天工", [CraftAction.ImmaculateMend]) };
    foreach (var id in args[3].Split(',').Select(int.Parse))
        foreach (var (name, ban) in bans)
        {
            var r = data.Recipes[id];
            var s = CraftFactory.Create(data, r, Crafter.FromTotal(new(5811, 5576, 776), 100, false)).With(banned: ban.Aggregate(0UL, (m, a) => m | 1UL << (int)a));
            var adv = new Advisor(planner, r, s, s.Goal(r));
            int ok = 0, made = 0; double claim = adv.Advise(Simulator.Initial(s)).Chance; long steps = 0;
            Parallel.For(0, n, i =>
            {
                var rng = new Rng((ulong)i * 7919 + 1); var st = Simulator.Initial(s); var k = 0;
                while (!Simulator.IsFinished(s, st) && k++ < 100) { var a = adv.Decide(st); if (Simulator.Check(s, st, a) != ActionError.None) break; st = Simulator.Step(s, st, a, ref rng); }
                if (st.Progress >= s.MaxProgress) { Interlocked.Increment(ref made); if (st.Quality >= s.Goal(r)) Interlocked.Increment(ref ok); }
                Interlocked.Add(ref steps, st.Step);
            });
            Console.WriteLine($"{id} 禁{name}: 开局估 {claim:P1}  实际满档 {100.0 * ok / n:0.0}%  做成 {100.0 * made / n:0.0}%  {1.0 * steps / n:0.0} 步");
        }
}
else if (args[0] == "levels")
{
    // 每个等级大致的属性：混搭、不镶嵌、不吃食药。各职业取平均，10 级以下没有装备数据
    var rows = Enumerable.Range(1, Resources.TopLevel).Select(l => { var x = Enumerable.Range(0, 8).Select(j => LevelGear.Mixed(data, j, l)).ToArray(); return $"[{x.Average(v => v.Craftsmanship):0},{x.Average(v => v.Control):0},{x.Average(v => v.CP):0}]"; });
    File.WriteAllText(args[2], "[" + string.Join(",", rows) + "]");
}
