using System.Runtime.InteropServices;
using SirenCraft.Core;

namespace SirenCraft.Web;

/// <summary>一件装备选了哪件、怎么镶。<see cref="Count"/> 是平均要用掉多少颗，碎掉的也算</summary>
public sealed record MeldPiece(GearItem Item, IReadOnlyList<(Materia Materia, double Chance)> Melds, Stats Stats)
{
    public double Count => Melds.Sum(m => 1 / m.Chance);
}

/// <summary>
/// 三项属性都不低于要求时，平均用掉的魔晶石最少的一套装备和镶法。
/// 每件先列出所有划算的镶法；再给三项属性各定一个“价”（拉格朗日乘子），算出总数的下界，跟着它一件件往下拼，只留最有希望的那些。
/// </summary>
public sealed class MeldPlan
{
    private const int MaxMelds = 5, Width = 6000;
    public required Stats Stats { get; init; }
    public required MeldPiece[] Pieces { get; init; }
    public double Count => Pieces.Sum(p => p.Count);
    /// <summary>不可能比这更少</summary>
    public required double AtLeast { get; init; }

    /// <summary>保底孔之后第 <paramref name="extra"/> 个孔（从 0 数）的成功率，NQ 装备低一些。游戏里的表只列到 10 级，再高的按单双数和前面一样，和玩家实测一致</summary>
    public static double Chance(int grade, int extra, bool hq = true) => (hq ? grade : -grade) switch
    {
        -1 => (double[])[0.80, 0.40, 0.20, 0.10], -2 => [0.72, 0.36, 0.18, 0.10], -3 => [0.60, 0.30, 0.16, 0.08], -4 => [0.48, 0.24, 0.12, 0.06],
        < 0 when grade % 2 == 0 => [0.12, 0, 0, 0], < 0 => [0.12, 0.06, 0.03, 0.02],
        1 => [0.90, 0.48, 0.28, 0.16], 2 => [0.82, 0.44, 0.26, 0.16], 3 => [0.70, 0.38, 0.22, 0.14], 4 => [0.58, 0.32, 0.20, 0.12],
        _ when grade % 2 == 0 => [0.17, 0, 0, 0],
        _ => [0.17, 0.10, 0.07, 0.05],
    } is var row && extra < row.Length ? row[extra] : 0;

    /// <summary>一件装备的一种镶法。<see cref="Melds"/> 每 6 位记一颗，从第一个孔起</summary>
    public readonly record struct Way(Stats Stats, float Cost, uint Melds, GearItem Item);

    /// <summary>同样多的颗数，用低一级的更便宜，所以级数也算一点点进去</summary>
    private static float Cost(Materia m, double chance) => (float)((1 + m.Grade * 0.004) / chance);

    /// <summary>某个职业每个部位划算的镶法。和要求无关，换一件装备只重算那一格</summary>
    public sealed class Choices
    {
        /// <summary>要配的 12 格，戒指有两格</summary>
        public static readonly int[] Places = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 12];
        public static int Place(GearItem g) => g.Slot == 13 ? 1 : g.Slot;

        internal readonly Materia[] Materia;
        internal readonly Way[][] Slots;
        /// <summary>每项单独镶到头最多多少，三项不能同时到</summary>
        public Stats Most => Slots.Aggregate(new Stats(0, 0, GearSet.BaseCP), (s, w) => s + new Stats(w.Max(x => x.Stats.Craftsmanship), w.Max(x => x.Stats.Control), w.Max(x => x.Stats.CP)));

        /// <param name="itemLevel">自己挑装备时，只挑不高于这个品级的</param>
        /// <param name="banned">不想用的魔晶石，记物品编号</param>
        /// <param name="worn">每一格指定穿哪件，顺序同 <see cref="Places"/>；没有就自己挑</param>
        /// <param name="materiaLevels">魔晶石的品级，装备品级不低于它才镶得上；没有就不管</param>
        /// <param name="level">自己挑装备时，只挑这个等级穿得上的；0 是满级</param>
        public Choices(GameData data, int job, int itemLevel, IReadOnlySet<int>? banned = null, GearItem?[]? worn = null, Dictionary<string, Way[]>? known = null, int level = 0, IReadOnlyDictionary<int, int>? materiaLevels = null)
        {
            Materia = data.Materia.Where(m => banned?.Contains(m.Item) != true).ToArray();
            // 成功率一样的，只看镶得上的里最好的两种：最好的够用，次好的省钱
            int[] Fits(GearItem gear) => [.. Enumerable.Range(0, Materia.Length).Where(i => (materiaLevels?.GetValueOrDefault(Materia[i].Item) ?? 0) <= gear.ItemLevel)
                .GroupBy(i => (Materia[i].Stat, Materia[i].Grade < 5 ? Materia[i].Grade : 5 + Materia[i].Grade % 2)).SelectMany(g => g.OrderByDescending(i => Materia[i].Value).Take(2))];
            known ??= [];
            if (known.Count > 200) known.Clear();
            // 满级只看满级装；没满级时新旧两批差不多，每个部位看品级最高的几件
            var all = (level == 0 || level >= GearRange.TopLevel(data) ? GearRange.Wearable(data, job) : data.Gear.Values.Where(g => g.Level <= level && g.ItemLevel >= g.Level && (g.Jobs >> job & 1) == 1)
                .Where(g => g.ItemLevel <= itemLevel).GroupBy(g => (Place(g), g.Overmeld)).SelectMany(g => g.OrderByDescending(x => x.ItemLevel).Take(3))).ToLookup(Place);
            var no = string.Join(',', banned?.Order() ?? Enumerable.Empty<int>());
            Slots = [.. Places.Select((place, i) =>
            {
                var own = worn != null && i < worn.Length ? worn[i] : null;
                var key = own != null ? $"{own} {no}" : $"{job} {level} {itemLevel} {place} {no}";
                return known.TryGetValue(key, out var ways) ? ways : known[key] = Best((own != null ? [own] : all[place].Where(g => g.ItemLevel <= itemLevel)).SelectMany(g => Ways(g, Materia, Fits(g))));
            })];
        }
    }

    /// <returns>怎么都配不出来时是 null</returns>
    public static MeldPlan? Find(Choices from, Stats need)
    {
        var (materia, slots) = (from.Materia, from.Slots);
        need = new(need.Craftsmanship, need.Control, need.CP - GearSet.BaseCP);
        var (price, low) = Price(slots, need);
        if (Pick(slots, need, price) is not { } picked) return null;
        var pieces = picked.Select(w => new MeldPiece(w.Item, [.. Read(w.Melds).Select((m, i) => (materia[m], i < w.Item.Sockets ? 1 : Chance(materia[m].Grade, i - w.Item.Sockets, w.Item.Hq)))], w.Stats)).ToArray();
        return new() { Stats = picked.Aggregate(new Stats(0, 0, GearSet.BaseCP), (s, w) => s + w.Stats), Pieces = pieces, AtLeast = low };
    }

    private static IEnumerable<int> Read(uint melds) { for (; melds != 0; melds >>= 6) yield return (int)(melds & 63) - 1; }

    private static IEnumerable<Way> Ways(GearItem g, Materia[] materia, int[] fits)
    {
        var all = new Dictionary<Stats, (float Cost, uint Melds)> { [g.Stats] = (0, 0) };
        var last = all;
        for (var i = 0; i < (g.Overmeld ? MaxMelds : g.Sockets); i++)
        {
            var next = new Dictionary<Stats, (float Cost, uint Melds)>();
            foreach (var k in fits)
            {
                var m = materia[k];
                var chance = i < g.Sockets ? 1 : Chance(m.Grade, i - g.Sockets, g.Hq);
                if (chance == 0) continue;
                var cost = Cost(m, chance);
                foreach (var (s, had) in last)
                {
                    var to = m.Stat switch
                    {
                        "craft" => s with { Craftsmanship = Math.Max(s.Craftsmanship, Math.Min(g.Cap.Craftsmanship, s.Craftsmanship + m.Value)) },
                        "control" => s with { Control = Math.Max(s.Control, Math.Min(g.Cap.Control, s.Control + m.Value)) },
                        _ => s with { CP = Math.Max(s.CP, Math.Min(g.Cap.CP, s.CP + m.Value)) },
                    };
                    if (to == s) continue;
                    ref var at = ref CollectionsMarshal.GetValueRefOrAddDefault(next, to, out var found);
                    if (!found || had.Cost + cost < at.Cost) at = (had.Cost + cost, had.Melds | (uint)(k + 1) << 6 * i);
                }
            }
            foreach (var (s, w) in next)
            {
                ref var at = ref CollectionsMarshal.GetValueRefOrAddDefault(all, s, out var found);
                if (!found || w.Cost < at.Cost) at = w;
            }
            last = next;
        }
        return all.Select(w => new Way(w.Key, w.Value.Cost, w.Value.Melds, g));
    }

    /// <summary>去掉又贵又不更好的</summary>
    private static Way[] Best(IEnumerable<Way> all)
    {
        // [作业精度, 制作力] → 目前为止加工精度最多多少；从便宜的看起，被盖住的就不要
        var list = all.OrderBy(w => w.Cost).ThenByDescending(w => w.Item.Overmeld).ToArray();
        int c0 = list.Min(w => w.Stats.Craftsmanship), p0 = list.Min(w => w.Stats.CP), c = list.Max(w => w.Stats.Craftsmanship) - c0 + 1, p = list.Max(w => w.Stats.CP) - p0 + 1;
        var top = new int[c * p];
        Array.Fill(top, -1);
        var keep = new List<Way>();
        foreach (var w in list)
        {
            int x = w.Stats.Craftsmanship - c0, z = w.Stats.CP - p0;
            if (top[x * p + z] >= w.Stats.Control) continue;
            keep.Add(w);
            for (var i = 0; i <= x; i++) for (var j = 0; j <= z; j++) if (top[i * p + j] < w.Stats.Control) top[i * p + j] = w.Stats.Control;
        }
        return [.. keep];
    }

    private readonly record struct Three(double Craftsmanship, double Control, double CP)
    {
        public double Of(Stats s) => Craftsmanship * s.Craftsmanship + Control * s.Control + CP * s.CP;
    }

    private static (Three Price, double Low) Price(Way[][] slots, Stats need)
    {
        var (at, best, low) = (new Three(0.05, 0.05, 0.2), new Three(), 0.0);
        for (var n = 0; n < 400; n++)
        {
            var (sum, value) = (new Stats(), at.Of(need));
            foreach (var s in slots)
            {
                var (least, stats) = (double.MaxValue, default(Stats));
                foreach (var w in s) if (w.Cost - at.Of(w.Stats) is var v && v < least) (least, stats) = (v, w.Stats);
                value += least; sum += stats;
            }
            if (value > low) (low, best) = (value, at);
            // 缺的提价，多的降价；制作力一点顶几点作业，步子跟着放大
            double a = need.Craftsmanship - sum.Craftsmanship, b = need.Control - sum.Control, c = (need.CP - sum.CP) * 4, size = Math.Sqrt(a * a + b * b + c * c);
            if (size == 0) break;
            var step = 0.4 / (1 + n * 0.12) / size;
            at = new(Math.Max(0, at.Craftsmanship + a * step), Math.Max(0, at.Control + b * step), Math.Max(0, at.CP + c * 4 * step));
        }
        return (best, low);
    }

    private readonly record struct Node(Stats Stats, float Cost, float Over, int Parent, int Way);

    private static Way[]? Pick(Way[][] slots, Stats need, Three price)
    {
        // 后面几件每项最多还能给多少
        var rest = new Stats[slots.Length + 1];
        for (var i = slots.Length - 1; i >= 0; i--) rest[i] = rest[i + 1] + new Stats(slots[i].Max(w => w.Stats.Craftsmanship), slots[i].Max(w => w.Stats.Control), slots[i].Max(w => w.Stats.CP));
        var steps = new List<Node[]> { new[] { new Node(new(), 0, 0, -1, -1) } };
        for (var i = 0; i < slots.Length; i++)
        {
            var ways = slots[i].Select((w, k) => (w.Stats, w.Cost, Over: (float)(w.Cost - price.Of(w.Stats)), Way: k)).OrderBy(w => w.Over).ToArray();
            var (from, floor, left) = (steps[^1], ways[0].Over, rest[i + 1]);
            // 离下界太远的不看，先估一条线
            var line = Line(from, ways, floor);
            var next = new Dictionary<Stats, Node>();
            for (var f = 0; f < from.Length; f++)
                foreach (var w in ways)
                {
                    var over = from[f].Over + w.Over - floor;
                    if (over > line) break;
                    var s = from[f].Stats + w.Stats;
                    if (s.Craftsmanship + left.Craftsmanship < need.Craftsmanship || s.Control + left.Control < need.Control || s.CP + left.CP < need.CP) continue;
                    ref var at = ref CollectionsMarshal.GetValueRefOrAddDefault(next, s, out var found);
                    if (!found || from[f].Cost + w.Cost < at.Cost) at = new(s, from[f].Cost + w.Cost, over, f, w.Way);
                }
            if (next.Count == 0) return null;
            steps.Add([.. next.Values.OrderBy(n => n.Over).Take(Width)]);
        }
        var end = steps[^1].MinBy(n => n.Cost);
        var picked = new Way[slots.Length];
        for (var i = slots.Length; i > 0; i--) { picked[i - 1] = slots[i - 1][end.Way]; end = steps[i - 1][end.Parent]; }
        return picked;
    }

    /// <summary>大约能放进 <see cref="Width"/> 三十倍那么多的线</summary>
    private static float Line(Node[] from, (Stats Stats, float Cost, float Over, int Way)[] ways, float floor)
    {
        if ((long)from.Length * ways.Length <= Width * 30L) return float.MaxValue;
        var all = new List<float>();
        int a = Math.Max(1, from.Length / 200), b = Math.Max(1, ways.Length / 200);
        for (var i = 0; i < from.Length; i += a) for (var j = 0; j < ways.Length; j += b) all.Add(from[i].Over + ways[j].Over - floor);
        all.Sort();
        return all[(int)Math.Min(all.Count - 1, all.Count * (Width * 30.0 / ((double)from.Length * ways.Length)))];
    }
}
