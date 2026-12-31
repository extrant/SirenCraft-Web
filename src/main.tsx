import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/barlow-semi-condensed/700.css';
import './style.css';
import { effect } from '@preact/signals';
import { render } from 'preact';
import { read } from './data';
import { boot, failed, loading } from './engine';
import { GearPage } from './gear';
import { live, LivePage, onReview, openLink } from './live';
import { MacroPage } from './macro';
import { NewsBar, NewsButton, NewsDialog } from './news';
import { PracticePage, review, table } from './practice';
import { ReviewPage } from './review';
import { SetupPage, Summary } from './setup';
import * as S from './store';
import { Choice } from './ui';

const tabs: [S.Mode, string, string][] = [
  ['live', '实时求解', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2'], ['macro', '算宏', 'M5 6h14M5 12h14M5 18h9'],
  ['practice', '操练台', 'M4 20l9-9M11 5l8 8M14 3l7 7-3 3-7-7z'], ['review', '复盘', 'M4 4v16h16M8 14l3-4 3 3 5-7'], ['gear', '配装', 'M12 3l7 4v5c0 4.5-3 7.5-7 9-4-1.500-7-4.500-7-9V7zM9 12l2 2 4-4'],
];
const go = (m: S.Mode) => { S.configuring.value = false; S.mode.value = m; window.scrollTo(0, 0); };

function Side() {
  const at = S.configuring.value ? -1 : tabs.findIndex(t => t[0] === S.mode.value);
  return <aside class="side">
    <a class="brand" href="./"><img src="./mark.svg" alt="" width="30" height="30" />SirenCraft</a>
    <nav aria-label="功能" style={{ '--at': String(Math.max(0, at)) }} class={at < 0 ? 'off' : undefined}>{tabs.map(([id, name, d]) =>
      <button key={id} aria-current={tabs[at]?.[0] === id ? 'page' : undefined} onClick={() => go(id)}><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d={d} /></svg>{name}</button>)}</nav>
    <div class="side-info"><Summary /></div>
    <button class="btn change" disabled={loading.value < 0.5} aria-pressed={S.configuring.value} onClick={() => { S.configuring.value = !S.configuring.value; window.scrollTo(0, 0); }}>改配方和属性</button>
    <div class="side-end"><NewsButton /><Choice name="theme" label="配色" value={S.theme.value} options={[['dark', '深色'], ['light', '浅色'], ['auto', '跟随']]} onChange={v => { S.theme.value = v; }} /></div>
  </aside>;
}

function App() {
  const view = S.configuring.value ? 'setup' : S.mode.value;
  return <>
    <a class="skip" href="#work">跳到主要内容</a>
    {failed.value ? <main class="fatal"><h1>求解引擎没能启动</h1><p>文件没下载完整，或者浏览器太旧。先刷新试试；还不行，就换较新的 Chrome、Edge、Firefox 或 Safari。</p><button class="btn primary" onClick={() => location.reload()}>刷新</button><p class="dim">{failed.value}</p></main>
      : <div class="shell"><Side />
        <main id="work" tabIndex={-1}>
          <NewsBar />
          {loading.value < 1 && <p class="boot" role="status">正在准备求解引擎<progress max="1" value={loading.value} /></p>}
          <div key={view} class="view">{view === 'setup' ? <SetupPage /> : view === 'macro' ? <MacroPage /> : view === 'live' ? <LivePage /> : view === 'practice' ? <PracticePage /> : view === 'gear' ? <GearPage /> : <ReviewPage />}</div>
          <footer>全部在你的浏览器里计算，配置只存在这台设备上。游戏图标和数据 © SQUARE ENIX。<NewsButton plain /><a href="./licenses.txt">第三方许可</a><a href="https://github.com/extrant/SirenCraft">GitHub</a></footer>
        </main>
      </div>}
    <NewsDialog />
    <div class="toast" role="status">{S.toast.value}</div>
  </>;
}

openLink();
onReview(async () => { const s = live.setup.value, i = live.info.value, st = live.start.value; if (s && i && st) { go('review'); await review(s, i, st, live.marks()); } });
read().then(boot, e => { failed.value = e.message; });
let resumed = false;
effect(() => { if (loading.value === 1 && !resumed) { resumed = true; void live.resume(); void table.resume(); } });
render(<App />, document.getElementById('app')!);
