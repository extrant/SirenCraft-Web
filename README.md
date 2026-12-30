# SirenCraft 在线求解

最终幻想14 国服生产求解的网页版，引擎和 [SirenCraft](https://github.com/extrant/SirenCraft) 插件是同一套。

- **算宏**：给普通配方找一条固定宏，全程按通常球色算，只用必定成功的技能；可以打开“防黑球”，撞上低品质也要达标。也可以贴自己的宏进来看。
- **实时求解**：边搓边问下一步。点一下新出现的球色就行，每个球色旁边已经写着接下来按什么。可以弹成置顶小窗，也可以扫码放到手机上按。
- **操练台**：球色和成败按真实概率抽，自己搓；提示可以关掉，也可以给每个技能标上期望。
- **复盘**：看哪几步选亏了、哪些只是运气，可以从某一步重做。插件记下的真实对局也能导进来。

全部在浏览器里计算，没有服务器，不上传任何东西。

## 自己编译

需要 .NET 10 SDK（装好 `wasm-tools` 工作负载）、Node 24，并把 SirenCraft 仓库的 `web` 分支放到 `engine/`。

```
npm install
npm run engine
npm run dev
```

## 许可

代码以 MIT 许可发布。游戏图标和数据 © SQUARE ENIX，字体等第三方内容见 [public/licenses.txt](public/licenses.txt)。
