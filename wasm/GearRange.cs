using SirenCraft.Core;
using SirenCraft.Solver;

namespace SirenCraft.Web;

/// <summary>
/// 某个职业满级时，装备加镶嵌最多能到多少。三项互相抢孔，所以记的是“作业精度和制作力都不低于某数时，加工精度最多多少”。
/// 每件的名义上限经常镶不到，这里按真能镶上的算。属性都不含食药和专家。
/// </summary>
public sealed class GearRange
{
    private const int MaxMelds = 5;
    private readonly int _craft, _cp;
    /// <summary>[作业精度多出多少, 制作力多出多少] → 加工精度最多多少，配不出来是负的</summary>
    private readonly int[,] _best;

    private GearRange(int craft, int cp, int[,] best) => (_craft, _cp, _best) = (craft, cp, best);

    /// <summary>最新的、可以禁断的制作装有多高品级。比它还高的只有任务里养出来的工具。</summary>
    public static int CraftedLevel(GameData data) => Wearable(data, 0).Where(g => g.Overmeld).Max(g => g.ItemLevel);
    /// <summary>装备表里最高的等级。没到这个等级的装备换得快、很少有人禁断，不查</summary>
    public static int TopLevel(GameData data) => data.Gear.Values.Max(g => g.Level);

    /// <summary>某个等级穿得上的制作装里最高的品级</summary>
    public static int CraftedLevel(GameData data, int job, int level) => data.Gear.Values.Where(g => g.Overmeld && g.Level <= level && (g.Jobs >> job & 1) == 1).Select(g => g.ItemLevel).DefaultIfEmpty(0).Max();

    /// <param name="level">几级的装备，0 是最高的</param>
    public static IEnumerable<GearItem> Wearable(GameData data, int job, int level = 0) { var top = level == 0 ? TopLevel(data) : level; return data.Gear.Values.Where(g => g.Level == top && (g.Jobs >> job & 1) == 1); }

    /// <param name="itemLevel">只用不高于这个品级的装备</param>
    /// <param name="level">几级的装备，0 是最高的</param>
    /// <param name="materiaLevels">魔晶石的品级，装备品级不低于它才镶得上；没有就不管</param>
    public static GearRange Of(GameData data, int job, int itemLevel, int level = 0, IReadOnlyDictionary<int, int>? materiaLevels = null)
    {
        // 高级的魔晶石不会比低级的差，溢出的又会截掉，所以每项只看最好的。6 级以上双数的只能镶在保底孔和它后面的第一个孔
        Stats[] Best(GearItem g, bool first) => [.. data.Materia.Where(m => (first || m.Grade < 6 || m.Grade % 2 == 1) && (materiaLevels?.GetValueOrDefault(m.Item) ?? 0) <= g.ItemLevel).GroupBy(m => m.Stat).Select(g => g.MaxBy(m => m.Value)!).Select(m => m.Stat switch { "craft" => new Stats(m.Value, 0, 0), "control" => new(0, m.Value, 0), _ => new(0, 0, m.Value) })];

        var (craft, cp, best) = (0, GearSet.BaseCP, new int[1, 1]);
        foreach (var slot in Wearable(data, job, level).Where(g => g.ItemLevel <= itemLevel).GroupBy(g => g.Slot == 13 ? 1 : g.Slot))
        {
            var ways = Undominated(slot.SelectMany(g => Ways(g, Best(g, true), Best(g, false))));
            int lowCraft = ways.Min(w => w.Craftsmanship), lowCp = ways.Min(w => w.CP), moreCraft = ways.Max(w => w.Craftsmanship) - lowCraft, moreCp = ways.Max(w => w.CP) - lowCp;
            for (var n = slot.Key == 12 ? 2 : 1; n > 0; n--)
            {
                int a = best.GetLength(0), b = best.GetLength(1);
                var next = new int[a + moreCraft, b + moreCp];
                System.Runtime.InteropServices.MemoryMarshal.CreateSpan(ref next[0, 0], next.Length).Fill(-1);
                for (var x = 0; x < a; x++)
                    for (var z = 0; z < b; z++)
                        if (best[x, z] is var had and >= 0)
                            foreach (var w in ways)
                            {
                                ref var to = ref next[x + w.Craftsmanship - lowCraft, z + w.CP - lowCp];
                                to = Math.Max(to, had + w.Control);
                            }
                (craft, cp, best) = (craft + lowCraft, cp + lowCp, next);
            }
        }
        // 多出来的也算够
        for (var x = best.GetLength(0) - 1; x >= 0; x--)
            for (var z = best.GetLength(1) - 1; z >= 0; z--)
                best[x, z] = Math.Max(best[x, z], Math.Max(x + 1 < best.GetLength(0) ? best[x + 1, z] : -1, z + 1 < best.GetLength(1) ? best[x, z + 1] : -1));
        return new(craft, cp, best);
    }

    /// <summary>配得出三项都不低于它的一套</summary>
    public bool Reaches(Stats s)
    {
        int x = Math.Max(0, s.Craftsmanship - _craft), z = Math.Max(0, s.CP - _cp);
        return x < _best.GetLength(0) && z < _best.GetLength(1) && _best[x, z] >= s.Control;
    }

    /// <summary>作业精度和制作力都不低于它时，加工精度最多多少；配不出来是负的</summary>
    public int MostControl(int craftsmanship, int cp)
    {
        int x = Math.Max(0, craftsmanship - _craft), z = Math.Max(0, cp - _cp);
        return x < _best.GetLength(0) && z < _best.GetLength(1) ? _best[x, z] : -1;
    }
    /// <summary>另外两项都不低于它时，制作力最多多少</summary>
    public int MostCP(int craftsmanship, int control)
    {
        var cp = _cp + _best.GetLength(1) - 1;
        while (cp > _cp && MostControl(craftsmanship, cp) < control) cp--;
        return cp;
    }

    /// <summary>一件装备的各种镶法</summary>
    private static IEnumerable<Stats> Ways(GearItem g, Stats[] any, Stats[] deep)
    {
        Stats Cap(Stats s) => new(Math.Max(g.Stats.Craftsmanship, Math.Min(g.Cap.Craftsmanship, s.Craftsmanship)), Math.Max(g.Stats.Control, Math.Min(g.Cap.Control, s.Control)), Math.Max(g.Stats.CP, Math.Min(g.Cap.CP, s.CP)));
        HashSet<Stats> ways = [g.Stats];
        for (var i = 0; i < (g.Overmeld ? MaxMelds : g.Sockets); i++) ways = [.. ways.SelectMany(w => (i <= g.Sockets ? any : deep).Select(m => Cap(w + m)))];
        return ways;
    }

    private static Stats[] Undominated(IEnumerable<Stats> all)
    {
        var list = all.Distinct().ToArray();
        return [.. list.Where(a => !list.Any(b => b != a && b.Craftsmanship >= a.Craftsmanship && b.Control >= a.Control && b.CP >= a.CP))];
    }

    /// <summary>不吃食药的面板至少要多少，吃完才有 <paramref name="total"/></summary>
    public static Stats Panel(Stats total, Consumable? food, Consumable? potion)
    {
        // 面板越高，食药加得越多，所以先按最多的扣，不够再往上加
        var b = StatFinder.Total(total, food, potion);
        var p = new Stats(2 * total.Craftsmanship - b.Craftsmanship, 2 * total.Control - b.Control, 2 * total.CP - b.CP);
        while (true)
        {
            var t = StatFinder.Total(p, food, potion);
            var next = new Stats(p.Craftsmanship + (t.Craftsmanship < total.Craftsmanship ? 1 : 0), p.Control + (t.Control < total.Control ? 1 : 0), p.CP + (t.CP < total.CP ? 1 : 0));
            if (next == p) return p;
            p = next;
        }
    }
}
