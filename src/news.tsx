import { computed, signal } from '@preact/signals';
import { live } from './live';
import { mode, panels, saved } from './store';
import { Dialog } from './ui';

/** 更新公告，新的写在最上面。title 会出现在页面顶上的提示里，写用户能得到什么。旧的不要删，已读是按条数记的。 */
const news: { date: string; title: string; items: string[] }[] = [
  {
    date: '2027-01-01', title: '为 8.0 做好准备：新版本的数据能更快跟上', items: [
      '装备、魔晶石、技能表和配装攻略，现在能跟着游戏数据一起更新，不用再一样样手动改。国服 8.0 的数据出来以后才能开始更新。',
      '等级上限跟着版本走。引擎支持的新技能会自动出现在列表里，游戏删掉的会标“这个版本没有”。',
      '新满级的配方还没有开工门槛时，“配装”会先列上一个满级的，并写明原因；要做新配方，选“当前配方”就行。',
      '现在的求解和算宏没有变。',
    ],
  },
  {
    date: '2026-12-31', title: '可以配装了：穿什么、怎么镶，一次算好', items: [
      '左边多了“配装”。选好要做哪一批，就给出几条属性线，每条都写着穿什么、怎么镶、平均要多少颗魔晶石，还有配套的食药和宏。',
      '每个部位可以自己选装备，也可以自己填数值；属性线可以自己加。不想用的魔晶石点“不用”，就换一种镶法。',
      '低等级装备和 NQ 装备也能算。选“当前配方”，会算出手搓 95% 能做满要镶到多少，可以拿来看旧装备够不够搓新等级。',
      '算宏多了“什么属性都能用这条宏”：换一身差不多的装备，不用重算。',
      '“还差多少属性”现在只试装备真能镶出来的数。颗数是平均值，运气差时会多用不少。',
    ],
  },
  {
    date: '2026-12-31', title: '给建议更快，低等级配方更稳', items: [
      '每一步给建议的时间更短，高难配方大约快一倍，打法和之前一样。',
      '90 级以下的普通配方，求解时不再把高品质的概率想得太高。如果实际概率和 90 级以上一样低，装备一般时更容易出 HQ。',
      '收藏品自己填的目标品质低于最低档时，会自动做到最低档，不会白做。',
    ],
  },
  {
    date: '2026-12-31', title: '算宏更准，防黑球提升最大', items: [
      '防黑球时的保底品质明显变高。做不满的配方里，原来平均比能做到的最好结果低 8.7%，现在大多不到 1%。不防黑球的宏也更准。',
      '先给一条能用的，再在后台接着改进，随时可以停下用现在这条。',
      '“保底”是黑球出在最坏位置时还剩的品质，不是全程没撞上黑球时的品质。有的配方怎么做都保不满，这时给的是保底最高的一条。',
    ],
  },
  {
    date: '2026-12-31', title: '求解参数可以自己调了', items: [
      '“改配方和属性”里多了“求解参数”：节奏（稳还是快）、求稳时机、限时任务节奏、搜索层数。',
      '平时选档位就行，每档都写着实测效果；想细调可以拖滑块，也可以直接填数。没调过的一直用默认值。',
      '参数调整：改良重机燃料、开发特制炼金球、探究再生能源燃料这 3 个限时计分任务，默认改得更看重时间，同样的时间能多做一点。别的配方不变。',
    ],
  },
  {
    date: '2026-12-31', title: '算宏可以直接冲满品质', items: [
      '收藏品算宏多了“冲满品质”：够了最高档也不停，一直做到满。平时不开，步数更少。',
      '“防黑球”说清楚了：撞上黑球也要达标，所以通常会多几步。算完会写明保底是多少、够哪一档。',
    ],
  },
  {
    date: '2026-12-30', title: '算出还差多少属性，换什么食药才够', items: [
      '“改配方和属性”里多了“还差多少属性”：选好达标率，就告诉你加到多少才稳。',
      '先看换食药够不够，够的点一下就换上；再看三项一起提升，和只加其中一项。',
      '一般十几秒算完，中途点“停”，会留下当时的结果。',
      '鸟人族部落任务里要用制作设施的 312 个配方，数值已按客户端的说明补上，可以算了。',
    ],
  },
  {
    date: '2026-12-30', title: '7.x 难做的普通配方，更容易做满品质', items: [
      '以前把握一降到八成以下就开始求稳，放弃冲满太早。现在低于四成才求稳。',
      '宫廷爱人之剑、仪仗长刀这类最难的武器，满品质多了约 3～5 个百分点，出 HQ 的机会也没有变低。',
    ],
  },
  {
    date: '2026-12-30', title: '不用某些技能时，也能给出靠得住的建议', items: [
      '引擎专门练过禁用技能的局：禁掉比尔格、改革、阔步这类技能后，打法更好，成功率更高。',
      '禁了技能也照常显示把握；没什么希望的会直说，不再虚报。',
    ],
  },
  {
    date: '2026-12-30', title: '宏做不满时，告诉你最少放几个 HQ 素材', items: [
      '算宏够不到目标时，会算出最少放哪几个 HQ 素材就够，点一下填进初期品质。',
      '操练台里 90 级以上的普通配方，按实机记录的 12% 出高品质，手感更接近游戏。',
    ],
  },
  {
    date: '2026-12-30', title: '宏算好后，可以继续找步数更少的', items: [
      '算宏多了“继续优化至更少的步数”，品质不会降。',
      '收藏品标出每一档的位置，和离下一档还差多少收藏价值。',
      '修好网页更新后求解引擎可能启动不了的问题。',
    ],
  },
  { date: '2026-12-30', title: '网页版上线', items: ['算宏、实时求解、操练台、复盘，都在浏览器里计算，不用装插件。'] },
];

const seen = saved('news', 0);
// 第一次来的人没有“更新”可言，不提示。填过属性的才算来过
if (!seen.value && !Object.keys(panels.value).length) seen.value = news.length;
const unread = computed(() => Math.max(0, news.length - seen.value));
/** 打开时有几条没看过；null 是没打开 */
const reading = signal<number | null>(null);
const open = () => { reading.value = unread.value; seen.value = news.length; };

/** 有新内容时页面顶上的一条提示；正在搓的时候不打扰 */
export function NewsBar() {
  if (!unread.value || (mode.value === 'live' && live.start.value && !live.over.value)) return null;
  return <div class="news-bar" role="status"><p><b>有更新</b>{news[0].title}</p><button class="btn small" onClick={open}>看看</button><button class="btn quiet small" onClick={() => { seen.value = news.length; }}>知道了</button></div>;
}

export const NewsButton = ({ plain }: { plain?: boolean }) =>
  <button class={plain ? 'link' : 'btn quiet news-open'} onClick={open}>更新公告{!plain && unread.value > 0 && <i title={`${unread.value} 条没看过`} />}</button>;

export function NewsDialog() {
  const fresh = reading.value;
  if (fresh === null) return null;
  return <Dialog title="更新公告" onClose={() => { reading.value = null; }} big>
    <ol class="news">{news.map((n, i) => <li key={news.length - i}><h3>{n.title}{i < fresh && <b>新</b>}</h3><time dateTime={n.date}>{n.date.replace(/^(\d+)-0?(\d+)-0?(\d+)$/, '$1 年 $2 月 $3 日')}</time>
      <ul>{n.items.map(t => <li key={t}>{t}</li>)}</ul></li>)}</ol>
  </Dialog>;
}
