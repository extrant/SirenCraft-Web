using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using System.Text.Json;
using SirenCraft.Core;
using SirenCraft.Solver;
using SirenCraft.Web;

[assembly: SupportedOSPlatform("browser")]

/// <summary>JS 那边调用的入口，全部是 JSON 进、JSON 出；出错也返回 JSON。</summary>
public static partial class Bridge
{
    private static Engine? _engine;

    public static void Main() { }

    [JSExport]
    internal static void Put(string name, byte[] content)
    {
        var path = Path.Combine("/data", name);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path, content);
    }

    [JSExport] internal static void Start() => _engine = Engine.Load("/data");

    private static Setup Setup(string json) => JsonSerializer.Deserialize(json, Wire.Default.Setup) ?? throw new ArgumentException("内容为空");
    private static StateDto State(string json) => JsonSerializer.Deserialize(json, Wire.Default.StateDto) ?? throw new ArgumentException("内容为空");
    private static CraftAction Action(string name) => Enum.TryParse<CraftAction>(name, out var a) ? a : throw new ArgumentException($"不认识的技能 {name}");
    private static CraftAction[]? Actions(string json) => json.Length == 0 ? null : JsonSerializer.Deserialize(json, Wire.Default.CraftActionArray);

    private static string Safe(Func<Engine, string> f)
    {
        try { return f(_engine ?? throw new ArgumentException("引擎还没准备好")); }
        catch (Exception e) when (e is ArgumentException or NotSupportedException or JsonException) { return JsonSerializer.Serialize(new Failure(e.Message), Wire.Default.Failure); }
    }

    /// <summary>有哪些参数可以调：名字、范围、说明和档位</summary>
    [JSExport] internal static string Knobs() => JsonSerializer.Serialize([.. Knob.All], Wire.Default.KnobArray);
    [JSExport] internal static string Describe(string setup) => Safe(e => JsonSerializer.Serialize(e.Describe(Setup(setup)), Wire.Default.CraftInfo));
    [JSExport] internal static string Look(string setup, string state) => Safe(e => JsonSerializer.Serialize(e.Look(Setup(setup), State(state)), Wire.Default.Look));
    [JSExport] internal static string Branches(string setup, string state, string action) => Safe(e => JsonSerializer.Serialize(e.Branches(Setup(setup), State(state), Action(action)), Wire.Default.BranchArray));
    [JSExport] internal static string Play(string setup, string state, string action, bool success, string next, double successRoll, double conditionRoll)
        => Safe(e => JsonSerializer.Serialize(e.Play(Setup(setup), State(state), Action(action), success, Enum.Parse<Condition>(next), successRoll, conditionRoll), Wire.Default.Move));
    [JSExport] internal static string Macro(string setup, int width, int most, bool guard, [JSMarshalAs<JSType.Function<JSType.String>>] Action<string> progress)
        => Safe(e => JsonSerializer.Serialize(e.Macro(Setup(setup), width, most, guard, p => progress(JsonSerializer.Serialize(p, Wire.Default.MacroNews))), Wire.Default.MacroReply));
    [JSExport] internal static string Shorten(string setup, string macro, int width, bool guard, [JSMarshalAs<JSType.Function<JSType.String>>] Action<string> progress)
        => Safe(e => JsonSerializer.Serialize(e.Shorten(Setup(setup), Actions(macro) ?? [], width, guard, p => progress(JsonSerializer.Serialize(p, Wire.Default.MacroNews))), Wire.Default.MacroReply));
    [JSExport] internal static string Worst(string setup, string macro) => Safe(e => e.Worst(Setup(setup), Actions(macro) ?? []).ToString());
    [JSExport] internal static string Hq(string setup, int need) => Safe(e => JsonSerializer.Serialize(e.Hq(Setup(setup), need), Wire.Default.HqPlan));
    [JSExport] internal static string Need(string setup, double want, string part, string panel, string food, string potion, [JSMarshalAs<JSType.Function<JSType.String>>] Action<string> progress)
        => Safe(e => JsonSerializer.Serialize(e.Need(Setup(setup), want, part, JsonSerializer.Deserialize(panel, Wire.Default.StatDto) ?? throw new ArgumentException("内容为空"), food, potion, p => progress(JsonSerializer.Serialize(p, Wire.Default.NeedNews))), Wire.Default.NeedReply));
    [JSExport] internal static string Range(string setup, string macro, bool guard, string food, string potion)
        => Safe(e => e.Range(Setup(setup), Actions(macro) ?? [], guard, food, potion) is { } x ? JsonSerializer.Serialize(x, Wire.Default.MacroRange) : "null");
    [JSExport] internal static string Wear(int job) => Safe(e => JsonSerializer.Serialize(e.Wear(job), Wire.Default.WearDtoArray));
    [JSExport] internal static string Melds(int job, int level, string lines, string banned, string worn)
        => Safe(e => JsonSerializer.Serialize(e.Melds(job, level, JsonSerializer.Deserialize(lines, Wire.Default.StatDtoArray)!, JsonSerializer.Deserialize(banned, Wire.Default.Int32Array)!, JsonSerializer.Deserialize(worn, Wire.Default.PutDtoArray)!), Wire.Default.MeldSetArray));
    [JSExport] internal static string Try(string setup, string macro, string state, int runs, int seed)
        => Safe(e => JsonSerializer.Serialize(e.Try(Setup(setup), Actions(macro), state.Length == 0 ? null : State(state), runs, seed), Wire.Default.Trial));
}
