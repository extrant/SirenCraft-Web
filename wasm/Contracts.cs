using System.Text.Json.Serialization;
using SirenCraft.Core;
using SirenCraft.Solver;

namespace SirenCraft.Web;

// 请求用 set 而不是 init：源生成的反序列化会把没给出的 init 属性清成零，丢掉这里写的缺省值。

/// <summary>自定义配方：直接给出制作界面上看得到的数值。</summary>
public sealed record CustomRecipe
{
    public int Level { get; set; } = Resources.TopLevel;
    public int Difficulty { get; set; }
    public int Quality { get; set; }
    public int Durability { get; set; }
    public int ProgressDiv { get; set; }
    public int QualityDiv { get; set; }
    public int ProgressMod { get; set; } = 100;
    public int QualityMod { get; set; } = 100;
    /// <summary>会出现哪些球色，和游戏的 ConditionsFlag 一致；15 是普通配方</summary>
    public int Conditions { get; set; } = 15;
    public bool Expert { get; set; }
    public bool CanHq { get; set; } = true;
    public int RequiredQuality { get; set; }
    /// <summary>收藏价值三档，乘 10 是品质；没有就填 0</summary>
    public int[] Tiers { get; set; } = [0, 0, 0];
    public int MaterialMiracle { get; set; }
    public int SteadyHand { get; set; }
    /// <summary>各球色的概率（百分比），不给就按 <see cref="Conditions"/> 查表</summary>
    public double[]? Odds { get; set; }
}

/// <summary>一次制作的全部条件。属性是面板最终值，已含食药和专家。</summary>
public sealed record Setup
{
    public int Recipe { get; set; }
    public CustomRecipe? Custom { get; set; }
    public int Craftsmanship { get; set; }
    public int Control { get; set; }
    public int Cp { get; set; }
    public int Level { get; set; } = Resources.TopLevel;
    public bool Specialist { get; set; }
    public bool Manipulation { get; set; } = true;
    public bool EnhancedGood { get; set; }
    /// <summary>不许用的技能</summary>
    public CraftAction[] Banned { get; set; } = [];
    /// <summary>想达到的品质，0 表示按配方</summary>
    public int Target { get; set; }
    /// <summary>只冲目标，不退而求其次</summary>
    public bool TopOnly { get; set; }
    public int InitialQuality { get; set; }
    /// <summary>普通配方出高品质的概率（0～1），0 表示默认</summary>
    public double GoodChance { get; set; }
    /// <summary>用户调过的求解参数，没调过就没有</summary>
    public Tuning? Tuning { get; set; }
}

public sealed record CraftInfo
{
    public int MaxProgress { get; init; }
    public int MaxQuality { get; init; }
    public int MaxDurability { get; init; }
    public int MaxCp { get; init; }
    public int BaseProgress { get; init; }
    public int BaseQuality { get; init; }
    public int Goal { get; init; }
    public int MinimumQuality { get; init; }
    public int[] Tiers { get; init; } = [];
    public bool Expert { get; init; }
    public bool TrainedEye { get; init; }
    public double[] Odds { get; init; } = [];
    /// <summary>素材全放 HQ 时的初期品质</summary>
    public int FullHq { get; init; }
    public string[] Problems { get; init; } = [];
    public StateDto Start { get; init; } = new();
}

/// <summary>某个技能此刻的情况。</summary>
/// <param name="Error">不能用的原因，能用时为 null</param>
public sealed record Skill(CraftAction Action, string? Error, int Cp, int Durability, double Success, int Progress, int Quality, bool Keeps);

/// <summary>一个技能走下去的期望。<paramref name="Worth"/> 是各档一起算的平均收益，<paramref name="Win"/> 是最高档的把握。</summary>
public sealed record Eval(CraftAction Action, double Worth, double Win, double Seconds);

/// <summary>按建议用完、出现某种球色之后，接下来该用什么。</summary>
public sealed record Branch(bool Success, Condition Condition, double Odds, CraftAction Next, double Chance);

public sealed record Look
{
    public CraftAction Best { get; init; }
    public double Chance { get; init; }
    public double Seconds { get; init; }
    public int GoalQuality { get; init; }
    /// <summary>最高目标的把握</summary>
    public double Win { get; init; }
    /// <summary>至少做成的把握</summary>
    public double Made { get; init; }
    public TierDto[] Tiers { get; init; } = [];
    public LineDto[] Lines { get; init; } = [];
    public Skill[] Skills { get; init; } = [];
    /// <summary>所有能用的技能各自的期望，从高到低</summary>
    public Eval[] Evals { get; init; } = [];
    public double ThinkMs { get; init; }
}

public sealed record TierDto(int Quality, double Chance);
public sealed record LineDto(CraftAction[] Actions, double Chance, double Seconds, int Length, int Quality, bool Waits);

public sealed record Move(StateDto State, bool Success, double Odds, CraftOutcome Outcome, double SuccessRate, Skill Skill, double[] NextOdds);

public sealed record MacroReply
{
    public CraftAction[] Actions { get; init; } = [];
    public double Seconds { get; init; }
    /// <summary>全程通常球色时的品质</summary>
    public int Quality { get; init; }
    /// <summary>黑球出在最坏的位置时的品质</summary>
    public int Worst { get; init; }
    public bool Reached { get; init; }
    public StateDto[] States { get; init; } = [];
    public double ThinkMs { get; init; }
}

/// <summary>算宏算到哪了。<paramref name="Best"/> 只在换了更好的时候给。</summary>
public sealed record MacroNews(int Round, int Goal, int Step, int Width, long Seen, int Failed, MacroReply? Best, int Most, bool Exact);

/// <summary>一条宏或求解器自己，在真实的随机球色下重复很多局的结果。</summary>
public sealed record Trial
{
    public int Runs { get; init; }
    public int Reached { get; init; }
    public int Made { get; init; }
    public int Broken { get; init; }
    public int Stuck { get; init; }
    public double Quality { get; init; }
    public int Worst { get; init; }
    public double HqPercent { get; init; }
    public double Steps { get; init; }
    public double Seconds { get; init; }
    /// <summary>品质分布，十格</summary>
    public int[] Spread { get; init; } = [];
}

/// <summary>一种能放 HQ 的素材：一共要 <paramref name="Amount"/> 个，其中 <paramref name="Hq"/> 个放 HQ。</summary>
public sealed record HqItem(int Item, int Amount, int Hq);

public sealed record HqPlan
{
    public int Quality { get; init; }
    public int Full { get; init; }
    public HqItem[] Items { get; init; } = [];
}

/// <summary>作业精度、加工精度、制作力</summary>
public sealed record StatDto(int Craftsmanship, int Control, int Cp)
{
    public static StatDto From(Stats s) => new(s.Craftsmanship, s.Control, s.CP);
}

/// <summary>一套食药。<paramref name="Food"/> 和 <paramref name="Potion"/> 是“物品编号:是否 HQ”，不用就是空的。</summary>
public sealed record FoodDto(string Food, string Potion, StatDto Total, bool Enough, double Rate, int Games);

/// <summary>还差多少属性。加到 <see cref="To"/> 时实打 <see cref="Games"/> 局，达标率是 <see cref="Rate"/>。</summary>
public sealed record NeedReply
{
    public StatDto? From { get; init; }
    public StatDto? To { get; init; }
    public bool Enough { get; init; }
    public double Rate { get; init; }
    public int Games { get; init; }
    public FoodDto[] Foods { get; init; } = [];
    /// <summary>查过装备镶不镶得出，<see cref="To"/> 是镶得出的数</summary>
    public bool Checked { get; init; }
    /// <summary>再往上就镶不出来了</summary>
    public bool Capped { get; init; }
    /// <summary>光靠制作装到不了 <see cref="To"/>，还要这件品级更高的工具</summary>
    public string? Tool { get; init; }
}

/// <summary>反推算到哪了：正在试哪套属性，打了几局、达标几局。<paramref name="Sure"/> 表示已经在做最后确认。</summary>
public sealed record NeedNews(StatDto Trying, bool Sure, int Games, int Reached, long All);

/// <summary>一条宏在多大的属性范围里照样能用，都是不吃食药的面板。作业精度太高会提前搓完，所以有上限；没碰到上限时 <see cref="Most"/> 是 0。<see cref="Same"/> 是规格完全一样的配方有几个，含自己</summary>
public sealed record MacroRange(int Craftsmanship, int Most, int Control, int Cp, int Same);
/// <summary>一颗魔晶石和它的成功率</summary>
public sealed record MeldDto(int Item, string Name, string Stat, int Grade, int Value, double Chance);
/// <summary>能穿的一件。<see cref="Level"/> 是装备等级，<see cref="ItemLevel"/> 是品级</summary>
public sealed record WearDto(int Item, string Name, int Slot, int Level, int ItemLevel, int Sockets, bool Overmeld, bool Nq, StatDto Stats, StatDto Cap);
/// <summary>指定穿哪件：<see cref="Item"/> 是 0 就自动选，是 -1 就用填的数值</summary>
public sealed record PutDto(int Item, StatDto? Stats = null, StatDto? Cap = null, int ItemLevel = 0, int Sockets = 0, bool Overmeld = false, bool Nq = false);
public sealed record MeldPieceDto(int Item, string Name, int Level, StatDto Stats, StatDto Cap, MeldDto[] Melds);
/// <summary>一套配装，12 格按 <see cref="MeldPlan.Choices.Places"/> 排。配不出来时 <see cref="Pieces"/> 是空的，<see cref="Most"/> 是每项单独镶到头最多多少</summary>
public sealed record MeldSet(StatDto Stats, double Count, MeldPieceDto[] Pieces, StatDto? Most = null);

public sealed record Failure(string Error);

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase, PropertyNameCaseInsensitive = true, UseStringEnumConverter = true, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull)]
[JsonSerializable(typeof(Setup)), JsonSerializable(typeof(CraftInfo)), JsonSerializable(typeof(Look)), JsonSerializable(typeof(StateDto)), JsonSerializable(typeof(Move)), JsonSerializable(typeof(Branch[])),
 JsonSerializable(typeof(MacroReply)), JsonSerializable(typeof(MacroNews)), JsonSerializable(typeof(Trial)), JsonSerializable(typeof(HqPlan)), JsonSerializable(typeof(StatDto)), JsonSerializable(typeof(NeedReply)), JsonSerializable(typeof(StatDto[])), JsonSerializable(typeof(PutDto[])), JsonSerializable(typeof(int[])), JsonSerializable(typeof(MeldSet[])), JsonSerializable(typeof(WearDto[])), JsonSerializable(typeof(MacroRange)), JsonSerializable(typeof(NeedNews)), JsonSerializable(typeof(Failure)), JsonSerializable(typeof(Knob[])), JsonSerializable(typeof(CraftAction[])), JsonSerializable(typeof(StateDto[]))]
public sealed partial class Wire : JsonSerializerContext;
