// 配装攻略：每批配方分几档，每档能少垫几个 HQ 素材，做每种东西吃什么、垫什么、宏怎么写。
// 用法：dotnet run -c Release -- <data 目录> <解包的 Item.csv> <输出的 json> [线程数] [只算哪个品级]
using System.Collections.Concurrent;
using System.Text.Encodings.Web;
using System.Text.Json;
using SirenCraft.Core;
using SirenCraft.Solver;
using SirenCraft.Web;

Console.OutputEncoding = System.Text.Encoding.UTF8;
var data = new GameData(args[0]);
var net = ValueNet.Load(Path.Combine(args[0], "solver", "expert.net"));
var threads = args.Length > 3 ? int.Parse(args[3]) : 8;
var only = args.Length > 4 ? int.Parse(args[4]) : 0;
var (slotOf, materiaLevels) = Items(args[1]);
bool Batch(Recipe r) => !r.SpecialistOnly && !r.ExpertFlag && !r.Collectable && r.Mission == 0 && r.RequiredCraftsmanship > 0;
// 刚开新等级时，满级的配方都没有开工门槛，不用配装；这时算上一个有门槛的等级，人和装备也按那个等级
var top = data.Recipes.Values.Where(Batch).GroupBy(r => (data.RecipeLevels[r.RecipeLevel].Level, r.RequiredCraftsmanship, r.RequiredControl)).Where(g => g.Count() >= 20).Max(g => g.Key.Level);
if (top < GearRange.TopLevel(data)) Console.WriteLine($"{GearRange.TopLevel(data)} 级还没有带开工门槛的配方，先算 {top} 级的");
var made = data.Recipes.Values.Where(r => !r.Collectable && r.Mission == 0).GroupBy(r => r.Item).ToDictionary(g => g.Key, g => g.First());
// 食药都挑制作力最多的，一样多的看加工精度
Consumable Best(bool potion) => data.Consumables.Where(c => c.Hq && c.IsPotion == potion && c.CPMax > 0).OrderByDescending(c => c.CPMax).ThenByDescending(c => c.ControlMax).First();
Consumable food = Best(false), potion = Best(true), plain = data.Consumables.First(c => c.Item == food.Item && !c.Hq);
(Consumable? Food, Consumable? Potion)[] meals = [(null, null), (plain, null), (food, null), (food, potion)];
var crafted = GearRange.CraftedLevel(data, 0, top);
var gear = GearRange.Of(data, 0, crafted, top, materiaLevels);
var choices = new MeldPlan.Choices(data, 0, crafted, level: top, materiaLevels: materiaLevels);
var solved = new ConcurrentDictionary<(int, Stats, int), int>();

var lines = data.Recipes.Values.Where(r => data.RecipeLevels[r.RecipeLevel].Level == top && Batch(r))
    .GroupBy(r => (r.RequiredCraftsmanship, r.RequiredControl)).Where(g => g.Count() >= 20).OrderByDescending(g => g.Key.RequiredCraftsmanship).ToArray();
var all = lines.SelectMany(l => l.GroupBy(r => r.RecipeLevel).OrderByDescending(g => g.Key).Select(g => new Family(this_: g.Key, l.Key.RequiredCraftsmanship, l.Key.RequiredControl, g.ToArray(), made))).Where(f => f.Gear.Length > 0).ToArray();
var collect = data.Recipes.Values.Where(r => r.Collectable && r.Mission == 0 && !r.ExpertFlag && !r.SpecialistOnly && r.RequiredItem == 0 && r.RequiredStatus == 0 && data.RecipeLevels[r.RecipeLevel].Level == top && r.MaterialFactor > 0)
    .GroupBy(Shape).OrderByDescending(g => g.Count()).FirstOrDefault()?.ToArray() ?? [];

var output = new List<object>();
foreach (var f in all.Take(3).Where(f => only == 0 || f.Level == only))
{
    var started = DateTime.Now;
    var tiers = Tiers(f);
    var list = new List<object>();
    foreach (var t in tiers)
    {
        var uses = Uses(f, t.Line);
        list.Add(new { name = t.Name, craftsmanship = t.Line.Craftsmanship, control = t.Line.Control, cp = t.Line.CP, stones = Math.Round(t.Count), note = t.Note, uses });
        Console.WriteLine($"  {t.Name} {t.Line} {t.Count:0} 颗，{t.Note}");
        foreach (var u in uses) Console.WriteLine($"    {u.Title} {u.Meal} 垫 {u.Start} {string.Join('；', u.Pads.Select(p => $"{p.Slots} {string.Join('+', p.Items.Select(i => $"{i[0]}品×{i[1]}"))}"))} {u.Actions.Length} 步 {u.Quality} 作业到 {u.Most}{(u.Live == null ? "" : $" 手搓 {u.Live.Start} {u.Live.Rate:0.000} 少垫 {u.Live.Saves}")}");
    }
    output.Add(new { level = f.Level, craftsmanship = f.Craftsmanship, control = f.Control, gear = f.Gear.Length, example = f.Gear[0].Name, tiers = list });
    Console.WriteLine($"{f.Level} 用时 {(DateTime.Now - started).TotalSeconds:0} 秒");
    File.WriteAllText(args[2], JsonSerializer.Serialize(new { food = food.Name, potion = potion.Name, foodItem = food.Item, potionItem = potion.Item, wear = top, batches = output }, new JsonSerializerOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping, PropertyNamingPolicy = JsonNamingPolicy.CamelCase }));
}
return;

object Shape(Recipe r) => (r.RecipeLevel, r.DifficultyFactor, r.QualityFactor, r.DurabilityFactor, r.MaterialFactor, r.Tiers, r.TiersArePercent, r.RequiredQuality);

CraftSpec Spec(Recipe r, Stats line, int meal) => CraftFactory.Create(data, r, new Crafter { Gear = line, Food = meals[meal].Food, Potion = meals[meal].Potion, Level = top });

// 从零开始，宏最多能做到多少品质；差的就是要垫的
int Lack(Recipe r, Stats line, int meal) => solved.GetOrAdd((r.Id, line, meal), _ =>
{
    var s = Spec(r, line, meal);
    var p = new MacroSolver(new Planner(net), s, Simulator.Initial(s)).Solve(s.MaxQuality, 0);
    return p == null ? int.MaxValue : s.MaxQuality - p.End.Quality;
});

int MaxQuality(Recipe r) => Spec(r, new(r.RequiredCraftsmanship + 1000, r.RequiredControl + 1000, 500), 0).MaxQuality;

// 垫得够 need 的最少个数：便宜的低品级先垫；垫满也不够就是 null
(int Quality, int Count, (int Level, int N)[] Items)? Pad(Recipe r, int need)
{
    var max = MaxQuality(r);
    var order = r.Ingredients.Select((g, i) => (g, i)).Where(x => x.g.CanBeHq).OrderBy(x => x.g.ItemLevel).ToArray();
    var plan = new int[r.Ingredients.Length];
    int got = 0, n = 0;
    foreach (var (g, i) in order)
        for (var k = 0; k < g.Amount && got < need; k++) { plan[i]++; n++; got = CraftFactory.InitialQuality(r, max, plan); }
    return got < need ? null : (got, n, [.. order.Where(x => plan[x.i] > 0).GroupBy(x => x.g.ItemLevel).Select(g => (g.Key, g.Sum(x => plan[x.i])))]);
}

// 全批都够得着时，最低的那一格初期品质；还有一共要垫多少个
(int Start, int Items)? Step(Recipe[] list, int need)
{
    var pads = list.Select(r => Pad(r, need)).ToArray();
    return pads.Any(p => p == null) ? null : (pads.Min(p => p!.Value.Quality), pads.Sum(p => p!.Value.Count));
}

List<(string Name, Stats Line, double Count, string Note)> Tiers(Family f)
{
    var r = f.Gear[0];
    var own = f.Materials.Where(m => data.RecipeLevels[m.RecipeLevel].Level == top).GroupBy(Shape).Select(g => g.First()).ToArray();
    bool Self(int cp) => own.All(m => Lack(m, new(f.Craftsmanship, f.Control, cp), 3) <= 0);
    int low = MeldPlan.Find(choices, new(f.Craftsmanship, f.Control, 0))!.Stats.CP, high = gear.MostCP(f.Craftsmanship, f.Control);
    if (Self(high)) { var enough = high; while (low < enough) { var m = (low + enough) / 2; if (Self(m)) enough = m; else low = m + 1; } }
    var bare = MeldPlan.Find(choices, new(f.Craftsmanship, f.Control, low))!;
    var cps = Enumerable.Range(0, 8).Select(i => low + (high - low) * i / 7).Distinct().ToArray();
    // 每种制作力、每种加工精度要垫多少：先打一张表，中间的按直线估，选中了再核对
    var table = cps.SelectMany(cp => { int a = f.Control, b = gear.MostControl(f.Craftsmanship, cp); return Enumerable.Range(0, 5).Select(i => a + (b - a) * i / 4).Distinct().Select(k => (Cp: cp, K: k)); })
        .AsParallel().WithDegreeOfParallelism(threads).Select(x => (x.Cp, x.K, Lack: Lack(r, new(f.Craftsmanship, x.K, x.Cp), 3))).ToArray();
    Console.WriteLine($"  [表] {string.Join("  ", table.GroupBy(t => t.Cp).OrderBy(g => g.Key).Select(g => $"{g.Key}: {string.Join(' ', g.OrderBy(t => t.K).Select(t => t.Lack))}"))}");
    var first = Step(f.Gear, table.Where(t => t.Cp == low).Max(t => t.Lack));
    // 能少垫的每一格
    var (fewest, mostLack) = (table.Min(t => t.Lack), table.Max(t => t.Lack));
    var offers = f.Gear.SelectMany(Ladder).Distinct().Where(q => q >= fewest && q <= mostLack + 4000).Select(q => (Q: q, Step(f.Gear, q)?.Items)).Where(x => x.Items != null && (first == null || x.Items < first.Value.Items))
        .GroupBy(x => x.Items!.Value).Select(g => (Items: g.Key, Q: g.Max(x => x.Q))).ToArray();
    // 每一格最省的那条线：制作力和加工精度可以互相换
    int Needed(int cp, int q)
    {
        var row = table.Where(t => t.Cp == cp).OrderBy(t => t.K).ToArray();
        if (row[0].Lack <= q) return row[0].K;
        for (var i = 1; i < row.Length; i++)
            if (row[i].Lack <= q) return row[i].K - (int)((double)(q - row[i].Lack) / Math.Max(1, row[i - 1].Lack - row[i].Lack) * (row[i].K - row[i - 1].K));
        return -1;
    }
    var priced = offers.AsParallel().WithDegreeOfParallelism(threads).Select(o =>
    {
        foreach (var x in cps.Select(cp => (Cp: cp, K: Needed(cp, o.Q))).Where(x => x.K >= 0).Select(x => (Line: new Stats(f.Craftsmanship, x.K, x.Cp), Plan: MeldPlan.Find(choices, new(f.Craftsmanship, x.K, x.Cp)))).Where(x => x.Plan != null).OrderBy(x => x.Plan!.Count))
            for (var line = x.Line; line.Control <= x.Line.Control + 12; line = line with { Control = line.Control + 3 })
                if (Lack(r, line, 3) <= o.Q && MeldPlan.Find(choices, line) is { } p) return (o.Items, o.Q, Line: line, p.Count);
        return default;
    }).Where(x => x.Count > 0).OrderByDescending(x => x.Items).ToArray();
    // 又贵又不少垫的去掉
    priced = [.. priced.Where(p => !priced.Any(o => o.Items <= p.Items && o.Count <= p.Count && o != p))];
    foreach (var p in priced) Console.WriteLine($"  [少垫] {p.Q} 共 {p.Items} 个 {p.Line} {p.Count:0} 颗");
    var tiers = new List<(string Name, Stats Line, double Count, string Note)>();
    var poor = new Stats(f.Craftsmanship, f.Control, low);
    if (first != null) tiers.Add(("乞丐", poor, bare.Count, "开得了工，半成品能自己做 HQ"));
    var (from, had) = first == null ? (0.0, int.MaxValue) : (bare.Count, first.Value.Items);
    if (priced.Length > 0)
    {
        var last = priced[^1];
        // 中间那档挑拐点：垫料已经省下不少，石头还没开始变贵
        double top0 = Math.Min(had, priced[0].Items + 1), wide = Math.Max(1, top0 - last.Items), dear = Math.Max(1, last.Count - from);
        var middle = priced[..^1].Where(p => p.Items < top0).OrderByDescending(p => (top0 - p.Items) / wide - (p.Count - from) / dear).ToArray();
        if (middle.Length > 0) { tiers.Add(("中产", middle[0].Line, middle[0].Count, Fewer(had, middle[0].Items))); had = middle[0].Items; }
        tiers.Add(("豪华", last.Line, last.Count, Fewer(had, last.Items)));
        // 再往上不会少垫，只是手搓更稳、步数更少
        var cp = Math.Max(last.Line.CP, low + (int)((high - low) * 0.93));
        var rich = new Stats(f.Craftsmanship, Math.Max(last.Line.Control, f.Control + (int)((gear.MostControl(f.Craftsmanship, cp) - f.Control) * 0.85)), cp);
        if (MeldPlan.Find(choices, rich) is { } p && p.Count > last.Count * 1.15) tiers.Add(("超豪华", rich, p.Count, "不会再少垫，步数少一点，手搓更稳"));
    }
    return tiers;
    string Fewer(int from, int to) => from == int.MaxValue ? "垫得起的最低一档" : $"比上一档每 10 件少垫 {Math.Max(1, (int)Math.Round((from - to) * 10.0 / f.Gear.Length))} 个";
}

IEnumerable<int> Ladder(Recipe r)
{
    var max = MaxQuality(r);
    var need = 1;
    while (Pad(r, need) is { } p) { yield return p.Quality; need = p.Quality + 1; }
}

List<Use> Uses(Family f, Stats line)
{
    var jobs = new List<Func<Use?>>();
    var seen = new HashSet<object>();
    var at = Array.IndexOf(all, f);
    foreach (var (g, own) in all.Skip(at).Take(3).Select((g, i) => (g, i == 0)))
    {
        // 素材
        var under = g.Materials.Where(m => data.RecipeLevels[m.RecipeLevel].Level < top).GroupBy(m => data.RecipeLevels[m.RecipeLevel].Level).MaxBy(m => m.Key)?.GroupBy(Shape).MaxBy(m => m.Count());
        foreach (var m in g.Materials.GroupBy(Shape).Where(m => data.RecipeLevels[m.First().RecipeLevel].Level == top || under != null && m.Key.Equals(under.Key)).OrderBy(m => m.First().RecipeLevel))
        {
            if (!seen.Add(m.Key)) continue;
            Recipe r = m.First();
            var level = data.RecipeLevels[r.RecipeLevel].Level;
            var name = level < top ? $"{level}级半成品" : $"{r.RecipeLevel}半成品";
            jobs.Add(() => Lightest("material", $"{name} HQ", r, m.Count(), 0, line));
            if (own && level == top) jobs.Add(() => Quick($"{name} NQ", r, m.Count(), line));
        }
        jobs.Add(() => Padded($"{g.Level}成装 HQ", g.Gear, line));
        if (own && g.Cheap.Length > 0) jobs.Add(() => Lightest("cheap", "药和食物 HQ", g.Cheap[0], g.Cheap.Length, Full(g.Cheap[0]), line));
    }
    if (collect.Length > 0) jobs.Add(() => Lightest("collect", "橙票收藏品", collect[0], collect.Length, Full(collect[0]), line, true));
    return [.. jobs.AsParallel().AsOrdered().WithDegreeOfParallelism(threads).Select(j => j()).OfType<Use>()];
}

int Full(Recipe r) => CraftFactory.InitialQuality(r, MaxQuality(r), [.. r.Ingredients.Select(g => g.Amount)]);

// 吃得最少的
Use? Lightest(string kind, string title, Recipe r, int count, int start, Stats line, bool guard = false)
{
    for (var meal = 0; meal < meals.Length; meal++)
        if (Write(r, line, meal, start, guard) is { } p) return Done(kind, title, r, count, meal, start, [], p, line, guard);
    return null;
}

Use? Padded(string title, Recipe[] list, Stats line)
{
    var r = list[0];
    if (line.Craftsmanship < r.RequiredCraftsmanship || Step(list, Lack(r, line, 3)) is not { } step) return null;
    if (Write(r, line, 3, step.Start, false) is not { } p) return null;
    // 按部位写清楚垫什么：同一个部位有几种的，写最常见的；垫法一样的并在一起
    var high = list.Max(x => x.Ingredients.Where(g => g.CanBeHq).Max(g => g.ItemLevel));
    var pads = list.Select(x => (Name: SlotName(slotOf.GetValueOrDefault(x.Item, 0)), Slot: slotOf.GetValueOrDefault(x.Item, 0), Pad: Pad(x, step.Start)!.Value.Items)).Where(x => x.Slot != 2 || data.Gear.ContainsKey(list[0].Item))
        .Select(x => (x.Name, x.Slot, Low: x.Pad.Where(i => i.Level < high).Sum(i => i.N), LowLevel: x.Pad.Where(i => i.Level < high).Select(i => i.Level).FirstOrDefault(), High: x.Pad.Where(i => i.Level == high).Sum(i => i.N)))
        .GroupBy(x => x.Name).Select(g => g.GroupBy(x => (x.Low, x.High)).MaxBy(k => k.Count())!).Select(k => (k.First().Name, k.First().Slot, k.Key.Low, k.Key.High, Level: k.GroupBy(x => x.LowLevel).MaxBy(l => l.Count())!.Key))
        .GroupBy(x => (x.Low, x.High)).OrderByDescending(g => g.Key.Low + g.Key.High)
        .Select(g => new PadDto(string.Join('、', g.OrderBy(x => x.Slot is 1 or 13 or 14 ? 0 : x.Slot).Select(x => x.Name)), [.. new[] { new[] { g.First().Level, g.Key.Low }, [high, g.Key.High] }.Where(i => i[1] > 0)])).ToArray();
    return Done("gear", title, r, list.Length, 3, step.Start, pads, p, line, false) with { Live = Live(r, list, line, step.Start) };
}

// 跟着实时求解手搓：从宏要垫的那一格往下，还有九成五能做满的最少那一格
LiveDto Live(Recipe r, Recipe[] list, Stats line, int start)
{
    var spec = Spec(r, line, 3);
    CraftSpec think = spec.With(SolveService.WithGoodChance(spec.ConditionOdds, SolveService.UsualGoodChance)), real = spec.With(SolveService.WithGoodChance(spec.ConditionOdds, SolveService.RealGoodChance));
    double Rate(int from, int games) => (double)Enumerable.Range(0, games).GroupBy(g => g % 4).AsParallel().WithDegreeOfParallelism(4).Sum(part =>
    {
        var advisor = new Advisor(new Planner(net) { TimePrice = Planner.UsualTimePrice }, r, think, spec.MaxQuality);
        var full = 0;
        foreach (var g in part)
        {
            var rng = new Rng((ulong)(r.Id * 100003L + g));
            var st = Simulator.Initial(real) with { Quality = Math.Min(from, real.MaxQuality) };
            while (!Simulator.IsFinished(real, st) && st.Step < 120) { var a = advisor.Decide(st); if (a == CraftAction.None) break; st = Simulator.Step(real, st, a, ref rng); }
            if (st.Progress >= real.MaxProgress && st.Quality >= real.MaxQuality) full++;
        }
        return full;
    }) / games;
    var items = Step(list, start)!.Value.Items;
    var steps = list.SelectMany(Ladder).Distinct().Where(q => q < start).Select(q => (Q: q, Step(list, q)!.Value.Items)).GroupBy(x => x.Items).Select(g => (Q: g.Max(x => x.Q), Items: g.Key)).OrderByDescending(x => x.Q).ToList();
    // 垫得越少越难做满，所以能二分；定下来的那一格再多打几局，不够就退回上一格
    int a0 = -1, b0 = steps.Count;
    while (b0 - a0 > 1) { var m = (a0 + b0) / 2; if (Rate(steps[m].Q, 160) >= 0.95) a0 = m; else b0 = m; }
    var (at, rate, saved) = (start, 0.0, 0.0);
    for (; ; a0--)
    {
        (at, saved) = a0 < 0 ? (start, 0.0) : (steps[a0].Q, Math.Round((double)(items - steps[a0].Items) / list.Length, 1));
        rate = Rate(at, 400);
        if (a0 < 0 || rate >= 0.95) break;
    }
    return new(at, rate, saved);
}

// 只求做完，步数最少
Use? Quick(string title, Recipe r, int count, Stats line)
{
    var s = Spec(r, line, 0);
    for (var n = 1; n < 20; n++)
        if (new MacroSolver(new Planner(net), s, Simulator.Initial(s)).Reach(0, 400, n) is { } p) return Done("quick", title, r, count, 0, 0, [], p, line, false);
    return null;
}

MacroPlan? Write(Recipe r, Stats line, int meal, int start, bool guard)
{
    var s = Spec(r, line, meal);
    var from = Simulator.Initial(s) with { Quality = Math.Min(start, s.MaxQuality) };
    var goal = r.Collectable ? s.Goal(r) : s.MaxQuality;
    var solver = new MacroSolver(new Planner(net), s, from, guard);
    if (solver.Solve(goal, goal) is not { } p || solver.Counts(p) < goal) return null;
    // 步数越少越好：离线算，等得起，搜宽一点
    return !guard && !s.Expert && new Fewest(s).Find(from, goal, p.Actions.Length, 30000) is { } few && new MacroSolver(new Planner(net), s, from, guard).Run(few) is { } q && q.Actions.Length <= p.Actions.Length ? q
        : new MacroSolver(new Planner(net), s, from, guard).Shorten(p.Actions) ?? p;
}

Use Done(string kind, string title, Recipe r, int count, int meal, int start, PadDto[] pads, MacroPlan p, Stats line, bool guard)
{
    // 作业精度高到多少，这条宏就会提前搓完
    var most = line.Craftsmanship;
    for (var c = most + 1; c <= line.Craftsmanship + 600; c++)
    {
        var s = Spec(r, line with { Craftsmanship = c }, meal);
        var solver = new MacroSolver(new Planner(net), s, Simulator.Initial(s) with { Quality = Math.Min(start, s.MaxQuality) }, guard);
        if (solver.Run(p.Actions) is not { } run || run.End.Progress < s.MaxProgress || solver.Counts(run) < Math.Min(solver.Counts(p), r.Collectable ? s.Goal(r) : s.MaxQuality)) break;
        most = c;
    }
    return new(kind, title, r.Id, r.Name, count, meal, start, pads, [.. p.Actions.Select(a => a.ToString())], p.End.Quality, most);
}

static string SlotName(int slot) => slot switch { 1 or 13 or 14 => "主手", 2 => "副手", 3 => "头", 4 or 15 or 16 or 19 or 20 or 21 => "身", 5 => "手", 7 or 18 => "腿", 8 => "脚", 9 => "耳坠", 10 => "项链", 11 => "手镯", 12 => "戒指", _ => "其他" };

// 解包的物品表里，每件装备是哪个部位、每样东西的品级（魔晶石看它才知道镶不镶得上）
static (Dictionary<int, int> Slots, Dictionary<int, int> Levels) Items(string path)
{
    var (slots, levels) = (new Dictionary<int, int>(), new Dictionary<int, int>());
    var (column, level) = (-1, -1);
    foreach (var row in Rows(path))
    {
        if (column < 0) { (column, level) = (row.IndexOf("EquipSlotCategory"), row.IndexOf("Level{Item}")); continue; }
        if (int.TryParse(row[0], out var id) && column < row.Count && int.TryParse(row[column], out var slot) && slot > 0) slots[id] = slot;
        if (id > 0 && level < row.Count && int.TryParse(row[level], out var own)) levels[id] = own;
    }
    return (slots, levels);
}

static IEnumerable<List<string>> Rows(string path)
{
    using var reader = new StreamReader(path);
    var (row, cell, quoted) = (new List<string>(), new System.Text.StringBuilder(), false);
    for (int c; (c = reader.Read()) >= 0;)
    {
        if (quoted) { if (c == '"') { if (reader.Peek() == '"') { cell.Append('"'); reader.Read(); } else quoted = false; } else cell.Append((char)c); }
        else if (c == '"') quoted = true;
        else if (c == ',') { row.Add(cell.ToString()); cell.Clear(); }
        else if (c == '\n') { row.Add(cell.ToString()); cell.Clear(); yield return row; row = []; }
        else if (c != '\r') cell.Append((char)c);
    }
}

internal sealed record PadDto(string Slots, int[][] Items);
internal sealed record LiveDto(int Start, double Rate, double Saves);
internal sealed record Use(string Kind, string Title, int Recipe, string Example, int Count, int Meal, int Start, PadDto[] Pads, string[] Actions, int Quality, int Most)
{
    public LiveDto? Live { get; init; }
}

/// <summary>同一批、同一配方等级的：成装，成装用的能做的素材，还有材料不在这批里的食药</summary>
internal sealed class Family
{
    public int Level { get; }
    public int Craftsmanship { get; }
    public int Control { get; }
    public Recipe[] Gear { get; }
    public Recipe[] Materials { get; }
    public Recipe[] Cheap { get; }
    public Family(int this_, int craftsmanship, int control, Recipe[] list, Dictionary<int, Recipe> made)
    {
        (Level, Craftsmanship, Control) = (this_, craftsmanship, control);
        var padded = list.Where(r => r.MaterialFactor > 0).ToArray();
        bool Own(Recipe r) => r.Ingredients.Any(g => g.CanBeHq && made.TryGetValue(g.Item, out var m) && m.RequiredCraftsmanship == craftsmanship);
        Gear = [.. padded.Where(Own)];
        Cheap = [.. padded.Where(r => !Own(r) && r.Ingredients.Any(g => g.CanBeHq))];
        Materials = [.. Gear.SelectMany(r => r.Ingredients).Where(g => g.CanBeHq).Select(g => g.Item).Distinct().Where(made.ContainsKey).Select(i => made[i])];
    }
}
