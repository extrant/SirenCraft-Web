using System.Runtime.Intrinsics;
using SirenCraft.Core;
using SirenCraft.Solver;

/// <summary>
/// 给定目标，找步数最少的宏。先算一张表：剩 n 步、处在某种增益下，品质加上按单价折算的进展、制作力和耐久最多有多少；
/// 单价怎么定都只会高估，取八组里最紧的。再一步一步往前搜，够不到目标的扔掉，每一步留最宽裕的那些。
/// 只在离线生成攻略时用，不保证一定最短。
/// </summary>
internal sealed class Fewest
{
    private const int Lanes = 8, Waste = 9;
    private readonly record struct Move(int To, float Progress, float Quality, float CP, float Durability);

    private readonly CraftSpec _s;
    private readonly int _states = MacroBound.Shapes * Waste * 2;
    private readonly int[] _from;
    private readonly Move[] _moves;
    private readonly CraftAction[] _usable;

    public Fewest(CraftSpec s)
    {
        _s = s;
        _usable = [.. ActionInfo.All.ToArray().Where(a => !a.Has(ActionTraits.Specialist) && !a.Has(ActionTraits.Mission) && !a.Has(ActionTraits.Free) && s.Level >= a.Level).Select(a => a.Action)];
        _from = new int[_states + 1];
        var moves = new List<Move>();
        for (var i = 0; i < _states; i++)
        {
            var (perfect, waste, shape) = (i % 2, i / 2 % Waste, i / 2 / Waste);
            var st = MacroBound.Unpack(shape) with { Progress = -1_000_000, Durability = 1000, CP = 5000, Step = 2, TrainedPerfectionReady = perfect == 1, WasteNot = (byte)waste };
            foreach (var a in _usable)
            {
                if (!MacroSolver.Certain(s, st, a)) continue;
                var to = Simulator.Apply(s, st, a, true, Condition.Normal);
                float wear = ActionInfo.Of(a).Durability;
                if (waste > 0) wear = MathF.Ceiling(wear / 2);
                wear -= a switch { CraftAction.Manipulation => 40, CraftAction.MastersMend => 30, CraftAction.ImmaculateMend => s.MaxDurability - 5, CraftAction.TrainedPerfection => 20, _ => 0 };
                moves.Add(new(Index(to), Simulator.ProgressGain(s, st, a), Simulator.QualityGain(s, st, a), Simulator.CPCost(st, a), wear));
            }
            _from[i + 1] = moves.Count;
        }
        _moves = [.. moves];
    }

    private static int Index(in CraftState st) => (MacroBound.Shape(st) * Waste + st.WasteNot) * 2 + (st.TrainedPerfectionReady ? 1 : 0);

    /// <summary>八组单价：进展、制作力、耐久各值多少品质</summary>
    private sealed record Rates(float[] Progress, float[] CP, float[] Durability);

    private float[][] Table(Rates r, int steps)
    {
        var all = new float[steps + 1][];
        all[0] = new float[_states * Lanes];
        Vector256<float> p = Vector256.Create(r.Progress), c = Vector256.Create(r.CP), d = Vector256.Create(r.Durability);
        var gain = new Vector256<float>[_moves.Length];
        for (var i = 0; i < gain.Length; i++) { var m = _moves[i]; gain[i] = Vector256.Create(m.Quality) + p * m.Progress - c * m.CP - d * m.Durability; }
        for (var n = 1; n <= steps; n++)
        {
            var (was, now) = (all[n - 1], all[n] = new float[_states * Lanes]);
            for (var i = 0; i < _states; i++)
            {
                var top = Vector256<float>.Zero;
                for (var k = _from[i]; k < _from[i + 1]; k++) top = Vector256.Max(top, gain[k] + Vector256.LoadUnsafe(ref was[_moves[k].To * Lanes]));
                top.StoreUnsafe(ref now[i * Lanes]);
            }
        }
        return all;
    }

    /// <summary>还能做到比目标多多少品质，负的就是够不到</summary>
    private float Spare(in CraftState st, Vector256<float>[] rates, float[] table, int goal)
    {
        // 最后一下可以把耐久用穿；坚信最多让一次制作多加一份
        var left = _s.MaxProgress - st.Progress - (st.MuscleMemory > 0 ? _s.BaseProgress * 3.6f : 0);
        var have = st.Durability + 10 + 5 * st.Manipulation + (st.TrainedPerfectionActive ? 20 : 0);
        var v = Vector256.LoadUnsafe(ref table[Index(st) * Lanes]) + rates[1] * st.CP + rates[2] * have - rates[0] * left;
        var least = float.MaxValue;
        for (var i = 0; i < Lanes; i++) least = Math.Min(least, v[i]);
        return least - (goal - st.Quality);
    }

    public CraftAction[]? Find(CraftState start, int goal, int atMost, int width)
    {
        // 先把单价调到开局最紧：每轮围着现在这组往各个方向试一点
        double q = _s.BaseQuality, b = _s.BaseProgress; var centre = new[] { q / b, q / 25, q / 10 };
        Rates Around(double[] at, double by)
        {
            var lanes = Enumerable.Range(0, Lanes).Select(i => at.Select((x, k) => (float)(x * (i == 2 * k + 1 ? by : i == 2 * k + 2 ? 1 / by : i == 7 ? (k == 0 ? by : 1 / by) : 1))).ToArray()).ToArray();
            return new([.. lanes.Select(x => x[0])], [.. lanes.Select(x => x[1])], [.. lanes.Select(x => x[2])]);
        }
        static Vector256<float>[] Pack(Rates r) => [Vector256.Create(r.Progress), Vector256.Create(r.CP), Vector256.Create(r.Durability)];
        var by = 1.6;
        for (var round = 0; round < 14 && by > 1.02; round++)
        {
            var r = Around(centre, by); var t = Table(r, atMost)[atMost]; var i0 = Index(start) * Lanes;
            var best = Enumerable.Range(0, Lanes).MinBy(i => t[i0 + i] + r.CP[i] * start.CP + r.Durability[i] * (start.Durability + 10) - r.Progress[i] * (_s.MaxProgress - start.Progress));
            if (best == 0) by = Math.Sqrt(by); else centre = [r.Progress[best], r.CP[best], r.Durability[best]];
        }
        var rates = Around(centre, 1.25); var table = Table(rates, atMost); var pack = Pack(rates);
        // 坚信、闲静和直接开工各搜各的，不让一种起手把别的挤掉
        CraftAction[]? found = null;
        for (var most = atMost; most > 0; most = found!.Length - 1)
        {
            var hit = Search(start, goal, most, width, pack, table, CraftAction.MuscleMemory) ?? Search(start, goal, most, width, pack, table, CraftAction.Reflect) ?? Search(start, goal, most, width, pack, table, CraftAction.None);
            if (hit == null) break;
            found = hit;
        }
        return found;
    }

    private CraftAction[]? Search(CraftState start, int goal, int most, int width, Vector256<float>[] rates, float[][] table, CraftAction first)
    {
        var layer = new List<(CraftState St, int Parent, CraftAction Action, float Spare)> { (start, -1, CraftAction.None, 0) };
        var past = new List<(int Parent, CraftAction Action)[]>();
        for (var n = 1; n <= most && layer.Count > 0; n++)
        {
            var next = new Dictionary<CraftState, (int Parent, CraftAction Action, float Spare)>();
            for (var i = 0; i < layer.Count; i++)
                foreach (var a in _usable)
                {
                    var st = layer[i].St;
                    if (n == 1 && (first == CraftAction.None ? a is CraftAction.MuscleMemory or CraftAction.Reflect : a != first) || !MacroSolver.Certain(_s, st, a)) continue;
                    var to = Simulator.Apply(_s, st, a, true, Condition.Normal);
                    if (to.Progress >= _s.MaxProgress)
                    {
                        if (to.Quality < goal) continue;
                        var path = new List<CraftAction> { a };
                        for (var (at, k) = (i, n - 2); k >= 0; at = past[k][at].Parent, k--) path.Add(past[k][at].Action);
                        path.Reverse();
                        return [.. path];
                    }
                    if (to.Durability <= 0) continue;
                    var spare = Spare(to, rates, table[most - n], goal);
                    if (spare < 0) continue;
                    var key = to with { Step = 2 };
                    if (!next.TryGetValue(key, out var had) || had.Spare < spare) next[key] = (i, a, spare);
                }
            // 还没花耐久的总显得宽裕，所以按剩下的资源分堆，每堆各留最好的那些
            var kept = next.GroupBy(x => (x.Key.CP + 12 * (x.Key.Durability / 5 + x.Key.Manipulation + (x.Key.TrainedPerfectionReady || x.Key.TrainedPerfectionActive ? 4 : 0)) + 6 * x.Key.WasteNot) / 24)
                .SelectMany(g => g.OrderByDescending(x => x.Value.Spare).Take(width).Select((x, k) => (x, k))).OrderBy(x => x.k).Take(width).Select(x => x.x);
            layer = [.. kept.Select(x => (x.Key with { Step = (short)(n + 1) }, x.Value.Parent, x.Value.Action, x.Value.Spare))];
            past.Add([.. layer.Select(x => (x.Parent, x.Action))]);
        }
        return null;
    }
}
