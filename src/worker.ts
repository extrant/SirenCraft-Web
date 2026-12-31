/// <reference lib="webworker" />
// 引擎跑在这里，不卡页面
let engine: any;
const text = (v: unknown) => typeof v === 'object' && v ? JSON.stringify(v) : v;

// 不能写 self.onmessage：.NET 的加载器看到它就以为自己是多线程里的子线程，会一直等下去
self.addEventListener('message', async ({ data: { id, f, a } }: MessageEvent) => {
  try {
    if (f === 'start') {
      const { dotnet } = await import(/* @vite-ignore */ a[0]);
      const runtime = await dotnet.create();
      engine = (await runtime.getAssemblyExports('SirenCraft.Web')).Bridge;
      for (const [name, bytes] of Object.entries(a[1] as Record<string, ArrayBuffer>)) engine.Put(name === 'expert.net' ? 'solver/expert.net' : name, new Uint8Array(bytes));
      engine.Start();
      self.postMessage({ id, value: true });
      return;
    }
    const args = a.map(text);
    if (f === 'Macro' || f === 'Shorten' || f === 'Need') args.push((progress: string) => self.postMessage({ id, progress: JSON.parse(progress) }));
    const value = JSON.parse(engine[f](...args));
    self.postMessage(value?.error ? { id, error: value.error } : { id, value });
  } catch (e) {
    // 算到一半抛出来的是引擎自己垮了（多半是内存不够），这个 Worker 不能再用
    self.postMessage({ id, error: e instanceof Error ? e.message : String(e), dead: f !== 'start' });
  }
});
