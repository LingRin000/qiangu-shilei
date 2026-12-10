import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = join(ROOT, 'public', 'data');

const manifest = JSON.parse(readFileSync(join(DATA_DIR, 'manifest.json'), 'utf8'));
const presets = JSON.parse(readFileSync(join(DATA_DIR, 'presets.json'), 'utf8'));

const allWorks = [];
for (const s of manifest.shards) {
  const arr = JSON.parse(readFileSync(join(ROOT, 'public', s.path), 'utf8'));
  for (const w of arr) allWorks.push(w);
}
const byId = new Map(allWorks.map(w => [w.id, w]));

const STYLES = [
  '山水田园',
  '边塞行役',
  '羁旅思乡',
  '咏史怀古',
  '豪放壮阔',
  '婉约情致',
  '悲秋伤逝',
  '旷达咏怀'
];

const STYLE_RULES = [
  {
    style: '山水田园',
    patterns: ['山', '水', '溪', '泉', '松', '竹', '云', '烟', '鸥', '鹭', '梅', '荷', '村', '田', '林', '苔', '杏花', '春风', '明月', '渔舟', '青松', '桃花', '绿杨', '西湖'],
    authors: new Set(['王维', '孟浩然', '陶渊明', '韦应物', '杨万里', '储光羲', '常建'])
  },
  {
    style: '边塞行役',
    patterns: ['关', '塞', '沙', '胡', '虏', '征', '战', '铁', '甲', '剑', '戈', '烽', '单于', '玉门', '阴山', '楼兰', '军', '旗', '将军', '马', '笳', '戍', '长城', '剑阁', '旌', '阵'],
    authors: new Set(['王昌龄', '岑参', '高适', '王之涣', '王翰', '卢纶', '李益'])
  },
  {
    style: '羁旅思乡',
    patterns: ['乡', '客', '归', '别', '离', '舟', '帆', '驿', '渡', '行', '孤', '万里', '天涯', '故园', '故人', '家书', '孤城', '长亭', '送', '旅', '征蓬'],
    authors: new Set(['柳永', '张继', '王湾', '刘长卿', '温庭筠'])
  },
  {
    style: '咏史怀古',
    patterns: ['古', '前朝', '霸业', '六朝', '吴王', '秦', '汉', '唐', '周郎', '铜雀', '赤壁', '乌衣', '王谢', '项羽', '贾生', '孙仲谋', '千古', '兴亡', '潼关', '长安', '金陵', '石头城', '台城'],
    authors: new Set(['杜牧', '刘禹锡', '辛弃疾', '张养浩', '许浑'])
  },
  {
    style: '豪放壮阔',
    patterns: ['大江', '黄河', '海', '天', '风雷', '风云', '苍茫', '昆仑', '万里', '千尺', '银河', '惊涛', '壮', '英雄', '乾坤', '日月', '苍龙', '雄师', '千军', '扫', '狂', '高峡', '铁马', '鲲鹏'],
    authors: new Set(['李白', '苏轼', '辛弃疾', '岳飞', '毛泽东', '陈毅', '曹操', '陆游'])
  },
  {
    style: '婉约情致',
    patterns: ['眉', '泪', '妆', '钗', '袖', '罗', '帘', '枕', '梦', '相思', '柔情', '花影', '红豆', '鸳鸯', '画屏', '秋千', '细雨', '阑干', '纤云', '翠', '香', '钗头', '销魂', '娇', '春心'],
    authors: new Set(['李清照', '李商隐', '晏几道', '晏殊', '秦观', '柳永', '李煜', '纳兰性德', '温庭筠'])
  },
  {
    style: '悲秋伤逝',
    patterns: ['秋', '霜', '寒', '愁', '残', '落叶', '黄花', '黄叶', '孤', '老', '衰', '泣', '悲', '凋', '断魂', '白发', '梧桐', '凄凉', '凋伤', '暮', '寂寞', '萧瑟'],
    authors: new Set(['杜甫', '李清照', '李煜', '姜夔', '吴文英', '马致远', '柳永'])
  },
  {
    style: '旷达咏怀',
    patterns: ['酒', '醉', '笑', '闲', '自', '心远', '竹杖', '芒鞋', '归去', '任', '等闲', '笑谈', '何妨', '真意', '淡妆', '风波', '青山', '渔樵', '高洁', '从容', '无畏'],
    authors: new Set(['苏轼', '陶渊明', '白居易', '刘禹锡', '杨慎', '辛弃疾', '王安石', '毛泽东'])
  }
];

function normalizeCore(text) {
  return String(text ?? '').replace(/[\s\p{P}\p{S}]/gu, '');
}

const SOURCE_PRIORITY = new Map([
  ['原型百首七绝（没有逐篇底本）', 10],
  ['扩展精选·历代及近现代传世名篇', 9],
  ['《唐诗三百首》数字层', 9],
  ['《宋词三百首》数字层', 9],
  ['《南唐二主词》数字层', 8],
  ['《诗经》数字层', 8],
  ['《楚辞》数字层', 8],
  ['《曹操诗集》数字层', 8],
  ['纳兰性德词作数字层', 7],
  ['《花间集》数字层', 7]
]);

function sourceScore(w) {
  const name = typeof w.source === 'string' ? w.source : (w.source?.name ?? '');
  return SOURCE_PRIORITY.get(name) ?? 2;
}

function inferTags(w) {
  const hay = `${w.title ?? ''}\n${w.text ?? ''}`;
  const scored = [];
  for (const rule of STYLE_RULES) {
    let score = 0;
    for (const pat of rule.patterns) {
      if (hay.includes(pat)) score += pat.length >= 2 ? 2 : 1;
    }
    if (rule.authors.has(w.author)) score += 1.5;
    if (score >= 2) scored.push({ style: rule.style, score });
  }
  scored.sort((a, b) => b.score - a.score || a.style.localeCompare(b.style));
  let chosen = scored.slice(0, 3).map(x => x.style);
  if (!chosen.length && w.genres?.includes('诗经')) chosen = ['山水田园'];
  if (!chosen.length && w.genres?.includes('词')) chosen = ['婉约情致'];
  return chosen;
}

// 为传天下 + 镇国全部核心作品打标
const coreIds = new Set([
  ...(presets.strata?.[0]?.ids ?? []),
  ...(presets.strata?.[1]?.ids ?? [])
]);

const workTags = Object.create(null);
for (const id of coreIds) {
  const w = byId.get(id);
  if (!w) continue;
  const tags = inferTags(w);
  if (tags.length) workTags[id] = tags;
}

const poetProfiles = [
  { author: '苏轼', title: '东坡居士 · 旷达豪放', tagline: '一蓑烟雨任平生，兼得词境壮阔与人生豁达。', tags: ['旷达咏怀', '豪放壮阔', '山水田园'], genres: ['词', '七言绝句'] },
  { author: '辛弃疾', title: '稼轩居士 · 沉郁豪情', tagline: '把吴钩看了，栏杆拍遍，既有金戈铁马亦藏幽微心事。', tags: ['豪放壮阔', '咏史怀古', '边塞行役'], genres: ['词'] },
  { author: '李白', title: '青莲居士 · 飘逸奇绝', tagline: '清水出芙蓉，落笔挟风雷仙气与万里江山。', tags: ['豪放壮阔', '山水田园', '羁旅思乡'], genres: ['七言绝句', '乐府', '五言绝句'] },
  { author: '杜甫', title: '少陵野老 · 沉郁顿挫', tagline: '穷年忧黎元，于悲秋感时之中见万里气象。', tags: ['悲秋伤逝', '羁旅思乡', '边塞行役'], genres: ['七言律诗', '五言律诗'] },
  { author: '王维', title: '摩诘居士 · 诗中有画', tagline: '空山新雨、大漠孤烟，静穆清澄里见天地禅心。', tags: ['山水田园', '羁旅思乡', '旷达咏怀'], genres: ['五言律诗', '五言绝句'] },
  { author: '李清照', title: '易安居士 · 婉约深挚', tagline: '寻寻觅觅处字字珠玑，亦能发出「生当作人杰」的清刚之音。', tags: ['婉约情致', '悲秋伤逝'], genres: ['词', '五言绝句'] },
  { author: '李商隐', title: '玉溪生 · 幽微绮丽', tagline: '锦瑟无端、巴山夜雨，用典绵密而情致深婉迷离。', tags: ['婉约情致', '悲秋伤逝', '咏史怀古'], genres: ['七言律诗', '七言绝句'] },
  { author: '杜牧', title: '樊川居士 · 俊爽怀古', tagline: '十年扬州梦醒，兼擅烟水风流与咏史沉思。', tags: ['咏史怀古', '婉约情致', '羁旅思乡'], genres: ['七言绝句'] },
  { author: '柳永', title: '柳屯田 · 羁旅长调', tagline: '执手相看泪眼，最擅以铺叙白描写入骨的离愁与都市风物。', tags: ['羁旅思乡', '婉约情致', '悲秋伤逝'], genres: ['词'] },
  { author: '李煜', title: '南唐后主 · 血泪真情', tagline: '一江春水向东流，亡国之痛化作千古最直白痛切的哀歌。', tags: ['悲秋伤逝', '婉约情致'], genres: ['词'] },
  { author: '陆游', title: '放翁居士 · 铁马冰河', tagline: '尚思为国戍轮台，铁骨丹心与烟村闲情并行。', tags: ['豪放壮阔', '边塞行役', '山水田园'], genres: ['七言绝句', '七言律诗', '词'] },
  { author: '毛泽东', title: '当代浪漫豪情 · 苍茫雄阔', tagline: '指点江山、风雷激荡，将古典格律熔铸出宏阔磅礴的时代气象。', tags: ['豪放壮阔', '旷达咏怀', '咏史怀古'], genres: ['词', '七言律诗'] }
];

// 首批 55 首精编名篇赏析
const RAW_NOTES = [
  {
    author: '王昌龄', needle: '秦时明月汉时关', genres: ['七言绝句'],
    highlight: '秦时明月汉时关，万里长征人未还。',
    gloss: [
      { term: '秦时明月汉时关', note: '互文修辞，意为秦汉以来的明月依旧照着秦汉以来的边关。' },
      { term: '龙城飞将', note: '指汉代名将李广（飞将军），兼融卫青奇袭龙城的典故，喻指良将。' }
    ],
    appreciation: '起笔不写战事喧嚣，先以「秦」「汉」跨越千年的时空纵深笼罩全篇，把古往今来无数戍卒的苦辛融为一叹。三四句笔锋陡转，痛切呼吁「但使龙城飞将在」，沉雄悲壮，被明人推为唐人七绝压卷之作。'
  },
  {
    author: '王之涣', needle: '黄河远上白云间', genres: ['七言绝句'],
    highlight: '羌笛何须怨杨柳，春风不度玉门关。',
    gloss: [
      { term: '杨柳', note: '双关语，既指边塞植物，也指古乐府送别名曲《折杨柳》。' },
      { term: '春风不度', note: '语带双关，既写关外苦寒，也隐微叹息朝廷恩泽难及戍边士卒。' }
    ],
    appreciation: '前两句以仰视与俯察拉出万里壮阔背景——黄河如带直上白云，孤城一点嵌于万仞群山之中；后两句借「羌笛」「杨柳」化实为虚，将戍卒怨而不怒的乡愁藏在宽慰之语中，气象雄浑而不流于悲哭。'
  },
  {
    author: '王之涣', needle: '白日依山尽', genres: ['五言绝句'],
    highlight: '欲穷千里目，更上一层楼。',
    gloss: [
      { term: '穷', note: '尽，穷尽视力所及之处。' },
      { term: '鹳雀楼', note: '故址在今山西永济，因常有鹳雀栖息得名，为唐代登临名胜。' }
    ],
    appreciation: '全诗仅二十字，却写出无限开阔的空间感。前两句一落一奔，以「尽」「流」构成极宏大的山水动势；后两句不作景语直抒胸臆，借登高望远点出「站得高方能看得远」的哲理，语言质朴而力透千古。'
  },
  {
    author: '王维', needle: '渭城朝雨浥轻尘', genres: ['七言绝句'],
    highlight: '劝君更尽一杯酒，西出阳关无故人。',
    gloss: [
      { term: '浥', note: '沾湿。微雨压住尘土，反衬空气清澈爽洁。' },
      { term: '阳关', note: '汉武帝所置边关（今甘肃敦煌西南），出阳关即入大漠西域。' }
    ],
    appreciation: '前两句绝不着「愁」字，只写朝雨、青柳、客舍，清丽如洗的春景反而反衬出此去西域的荒凉未知；结句顺手劝酒，「西出阳关无故人」把满腔不舍浓缩在一声平淡的嘱咐里，后来演化为名曲《阳关三叠》。'
  },
  {
    author: '王维', needle: '空山新雨后', genres: ['五言律诗'],
    highlight: '明月松间照，清泉石上流。',
    gloss: [
      { term: '秋暝', note: '秋天的傍晚。' },
      { term: '王孙自可留', note: '反用《楚辞·招隐士》「王孙兮归来，山中兮不可以久留」，表达归隐自适之意。' }
    ],
    appreciation: '颔联一静一动、一光一色，明月清辉与松石泉声交织出「诗中有画」的极致境界；颈联由静入喧，以竹喧莲动写出山民质朴的欢欣，反而更显山居之幽清，尾联反用典故点明归隐志趣。'
  },
  {
    author: '王维', needle: '单车欲问边', genres: ['五言律诗'],
    highlight: '大漠孤烟直，长河落日圆。',
    gloss: [
      { term: '征蓬', note: '随风飘飞的蓬草，诗人自喻奉命出塞、孤身远行之貌。' },
      { term: '燕然', note: '燕然山（今蒙古国杭爱山），借东汉窦宪勒石燕然典故赞颂边将功勋。' }
    ],
    appreciation: '颈联「直」「圆」二字千古奇绝：苍茫大漠上一缕烽烟笔直冲天，浑圆落日低悬长河尽头，以近乎几何线条的纯粹质感写尽塞外苍凉壮美，王国维盛赞为「千古壮观」。'
  },
  {
    author: '李白', needle: '朝辞白帝彩云间', genres: ['七言绝句'],
    highlight: '两岸猿声啼不住，轻舟已过万重山。',
    gloss: [
      { term: '白帝', note: '白帝城，在今重庆奉节。李白流放夜郎途中遇赦，自此顺流东下。' },
      { term: '轻舟', note: '既写三峡水急船快，更写诗人遇赦后如释重负的轻快心境。' }
    ],
    appreciation: '通篇写江行之快，全用主观感官放大欢欣：「彩云间」拔高起点，「千里」「一日」拉开速度，结尾却用连绵不断的「猿声」反衬「轻舟」掠山而过的一瞬——声音未落、万山已过，喜悦喷薄而出。'
  },
  {
    author: '李白', needle: '疑是地上霜', genres: ['五言绝句'],
    highlight: '举头望山月，低头思故乡。',
    gloss: [
      { term: '疑是地上霜', note: '月光清冷素白，客居孤眠中恍惚错认成秋霜。' }
    ],
    appreciation: '全诗用字浅白如口语，无一典故雕琢，全靠「举头—低头」两个极自然的动作完成情感折返：先由地上月色引出抬头望月，再由天下共此一轮明月触发低头思乡，千百年来成华人共通的文化记忆。'
  },
  {
    author: '李白', needle: '故人西辞黄鹤楼', genres: ['七言绝句'],
    highlight: '孤帆远影碧空尽，唯见长江天际流。',
    gloss: [
      { term: '烟花三月', note: '形容暮春江南草木繁茂、柳絮如烟的明媚春色。' }
    ],
    appreciation: '诗题是送别，却在最明丽绚烂的「烟花三月」写赴繁华「扬州」，一反送别常套的凄苦。三四句化为凝望剪影：帆影渐渐融尽于碧空，唯留一江春水滚滚东流，把无尽惜别全化入江天渺远之中。'
  },
  {
    author: '李白', needle: '君不见黄河之水天上来',
    highlight: '天生我材必有用，千金散尽还复来。',
    gloss: [
      { term: '将进酒', note: '汉乐府旧题，本义为劝酒歌，李白借旧题自抒怀才不遇之愤与狂放。' },
      { term: '岑夫子、丹丘生', note: '指李白的两位好友岑勋与元丹丘。' }
    ],
    appreciation: '开篇「天上来」「不复回」以黄河落差喻人生盛衰之急，继而「千金散尽」爆发出自信狂歌，末段借陈王宴饮将愁绪推至高潮又瞬间以「万古愁」收束。全篇大开大合、声情跌宕，堪称盛唐浪漫主义巅峰。'
  },
  {
    author: '杜甫', needle: '风急天高', genres: ['七言律诗'],
    highlight: '无边落木萧萧下，不尽长江滚滚来。',
    gloss: [
      { term: '落木', note: '落叶。用「木」字更显枝干疏朗萧条之感。' },
      { term: '百年', note: '犹言一生，晚年自伤之语。' }
    ],
    appreciation: '八句皆对仗，却毫无板滞之弊。前四句从听觉与视觉写尽三峡秋色之凄清阔大，尤以「无边」「不尽」照彻时空浩茫；后四句收归自身万里飘泊、百病登台与家国艰难，悲情郁勃而气势磅礴，杨伦推为「杜集七言律第一」。'
  },
  {
    author: '杜甫', needle: '国破山河在', genres: ['五言律诗'],
    highlight: '感时花溅泪，恨别鸟惊心。',
    gloss: [
      { term: '家书抵万金', note: '安史之乱陷落长安时音信断绝，一封平安家信珍贵无比。' },
      { term: '不胜簪', note: '白发稀疏得连发簪都插不住了，写尽忧思伤神。' }
    ],
    appreciation: '首联「破」与「在」、「深」与「春」形成刺目对比：人事凋残而草木无情自绿。颔联拟人移情，原本赏心悦目的春花啼鸟此刻反令人溅泪惊心；尾联以搔首白发的细微动作收束家国深痛。'
  },
  {
    author: '杜甫', needle: '剑外忽传收蓟北', genres: ['七言律诗'],
    highlight: '即从巴峡穿巫峡，便下襄阳向洛阳。',
    gloss: [
      { term: '剑外', note: '剑阁以南，指当时杜甫流寓的四川梓州。' },
      { term: '蓟北', note: '指河北北部叛军老巢，安史之乱平定即由此宣告。' }
    ],
    appreciation: '这是杜甫生平「第一快诗」。听闻捷报瞬间「涕泪满衣裳」，随即放歌纵酒、卷书欲狂；尾联连用四个地名如舟车飞驰，把长期压抑后的归心似箭写得节奏飞扬，读来令人拍案。'
  },
  {
    author: '杜甫', needle: '两个黄鹂鸣翠柳', genres: ['七言绝句'],
    highlight: '窗含西岭千秋雪，门泊东吴万里船。',
    gloss: [
      { term: '西岭', note: '成都西面的岷山雪岭。' },
      { term: '含', note: '如画框般把远景雪山衔入窗中，炼字精绝。' }
    ],
    appreciation: '四句写四景而各自独立成对，黄、翠、白、青四色明快鲜艳。「窗含」写时间之久远（千秋雪），「门泊」写空间之辽阔（万里船），在兵荒马乱间隙展现出难得的成都草堂明朗生机。'
  },
  {
    author: '张继', needle: '月落乌啼霜满天', genres: ['七言绝句'],
    highlight: '姑苏城外寒山寺，夜半钟声到客船。',
    gloss: [
      { term: '江枫渔火', note: '江边枫树与渔船灯火，清冷夜色中一暗一明。' },
      { term: '夜半钟声', note: '江南寺院半夜鸣钟的「分夜钟」习俗。' }
    ],
    appreciation: '全诗只写旅夜「愁眠」一刻的所见所闻。月落、乌啼、霜气、江枫、渔火层层铺出寒夜孤寂，最后以清越悠远的半夜钟声划破沉寂，「到客船」三字将客愁推向无边回响。'
  },
  {
    author: '杜牧', needle: '烟笼寒水月笼沙', genres: ['七言绝句'],
    highlight: '商女不知亡国恨，隔江犹唱后庭花。',
    gloss: [
      { term: '后庭花', note: '即《玉树后庭花》，南朝陈后主所作亡国之音。' },
      { term: '秦淮', note: '穿流南京城的十里秦淮河，六朝遗迹所在。' }
    ],
    appreciation: '首句两个「笼」字把夜烟、寒水、月色与江沙融为迷离冷画，极富画面感。后两句借批评歌女实则讽刺沉溺声色、忘却国耻的晚唐达官，讽喻深沉冷峻。'
  },
  {
    author: '杜牧', needle: '远上寒山石径斜', genres: ['七言绝句'],
    highlight: '停车坐爱枫林晚，霜叶红于二月花。',
    gloss: [
      { term: '坐', note: '因为。' },
      { term: '霜叶', note: '经秋霜染红的枫叶。' }
    ],
    appreciation: '寒山、石径、白云、人家原本是一派清冷高远的深秋山景；第三句「停车」一顿，转出绚烂如火的晚霞枫林，以「红于二月花」一反自古悲秋老调，赞美历经霜寒后的生命炽热。'
  },
  {
    author: '杜牧', needle: '清明时节雨纷纷', genres: ['七言绝句'],
    highlight: '借问酒家何处有？牧童遥指杏花村。',
    gloss: [
      { term: '欲断魂', note: '形容旅途逢清明祭扫时节，心中愁绪沉重恍惚。' }
    ],
    appreciation: '如一幅水墨淡彩的风俗画：细雨迷蒙、行人孤行、路旁询问、牧童遥指，字字平易却音韵流转自然，把行旅遇雨的惆怅瞬间化入杏花微雨的江南诗意中。'
  },
  {
    author: '李商隐', needle: '锦瑟无端五十弦', genres: ['七言律诗'],
    highlight: '此情可待成追忆，只是当时已惘然。',
    gloss: [
      { term: '庄生、望帝、沧海、蓝田', note: '四联连续化用庄周梦蝶、望帝啼鹃、鲛人泣珠、良玉生烟四典，各写一层追怀。' }
    ],
    appreciation: '古今诗话最著名也最难索解的朦胧名篇。全诗不直说所悼何人何事，只用四组瑰丽凄迷的典故拼合出华年已逝的幽微哀伤，尾联收归「当时已惘然」，道尽人生怅惘本质。'
  },
  {
    author: '李商隐', needle: '君问归期未有期', genres: ['七言绝句'],
    highlight: '何当共剪西窗烛，却话巴山夜雨时。',
    gloss: [
      { term: '剪西窗烛', note: '古时蜡烛烛芯烧长需剪除灯花，剪烛夜谈遂成亲密团聚的代称。' }
    ],
    appreciation: '全诗仅二十八字却完成两次时空叠影：身处秋雨涨池的巴山孤馆，先答今日「未有期」，转而畅想他日团聚「共剪西窗烛」时再回头细数今晚听雨的思念，把眼前的苦涩化作温润的期盼。'
  },
  {
    author: '李商隐', needle: '相见时难别亦难', genres: ['七言律诗'],
    highlight: '春蚕到死丝方尽，蜡炬成灰泪始干。',
    gloss: [
      { term: '丝方尽', note: '「丝」谐音「思」，以春蚕吐丝喻绵绵不绝的相思。' },
      { term: '青鸟', note: '神话中西王母的信使，喻指传递音信之人。' }
    ],
    appreciation: '起笔连用两个「难」字定下凄婉基调，颔联以春蚕与蜡烛两枚常见意象托出至死不渝的深情；颈联对镜愁老、夜吟月冷，尾联托青鸟探看蓬山，哀感顽艳，历代传诵。'
  },
  {
    author: '崔颢', needle: '昔人已乘白云去', genres: ['七言律诗'],
    highlight: '日暮乡关何处是？烟波江上使人愁。',
    gloss: [
      { term: '黄鹤', note: '神话中仙人乘黄鹤离去，独留空楼。' }
    ],
    appreciation: '前半连用三声「黄鹤」，打破律诗格套而一气呵成，由神话古今直入「晴川历历汉阳树」的明丽阔大江景；尾联暮色降临，乡愁漫上烟波江面，沧桑苍茫，相传李白登楼亦叹「眼前有景道不得」。'
  },
  {
    author: '白居易', needle: '汉皇重色思倾国',
    highlight: '在天愿作比翼鸟，在地愿为连理枝。天长地久有时尽，此恨绵绵无绝期。',
    gloss: [
      { term: '长恨歌', note: '白居易最长且最具影响力的叙事诗，借唐玄宗与杨贵妃兴亡爱情写「长恨」。' }
    ],
    appreciation: '全诗以严谨而富韵律的七言歌行铺陈开元盛世、渔阳鼙鼓、马嵬坡死别与蓬莱寻魂。既有对帝王沉溺倾国的微讽，更有对生死相隔之痛的深切同情，结句千古绝唱。'
  },
  {
    author: '白居易', needle: '孤山寺北贾亭西', genres: ['七言律诗'],
    highlight: '乱花渐欲迷人眼，浅草才能没马蹄。',
    gloss: [
      { term: '白沙堤', note: '西湖白沙堤，即今杭州白堤（早于白居易筑堤已有此名，后因诗得名）。' }
    ],
    appreciation: '通篇写早春西湖游踪：水面初平、早莺争树、新燕啄泥、浅草刚没马蹄，处处紧扣一个「早春」之「早」，笔触轻快喜悦，毫无滞重感。'
  },
  {
    author: '刘禹锡', needle: '朱雀桥边野草花', genres: ['七言绝句'],
    highlight: '旧时王谢堂前燕，飞入寻常百姓家。',
    gloss: [
      { term: '王谢', note: '东晋南朝最显赫的王导、谢安两大家族。' }
    ],
    appreciation: '不着一句历史兴衰议论，只用夕阳、野草、旧燕三个寻常物象对比昔日豪门与今日平民庭院。全靠客观画面自然流露盛衰无常的沧桑叹息，含蓄至极。'
  },
  {
    author: '刘禹锡', needle: '巴山楚水凄凉地', genres: ['七言律诗'],
    highlight: '沉舟侧畔千帆过，病树前头万木春。',
    gloss: [
      { term: '闻笛赋、烂柯人', note: '分别借向秀《思旧赋》与王质观棋烂柯典故，感叹二十三年贬谪归来故人零落。' }
    ],
    appreciation: '前半沉郁顿挫写尽二十三年贬谪辛酸，颈联却猛然翻出一句昂扬绝伦的警句——「沉舟侧畔千帆过，病树前头万木春」，超越一己得失而看见时代生机，兼有哲思与风骨。'
  },
  {
    author: '孟浩然', needle: '春眠不觉晓', genres: ['五言绝句'],
    highlight: '夜来风雨声，花落知多少。',
    gloss: [
      { term: '不觉晓', note: '春夜贪睡不知天色已亮。' }
    ],
    appreciation: '从枕上听觉下笔：先闻处处鸟鸣而知天晓，再回想昨夜风雨声，由听觉推想满院落花，全诗未见一字正面绘春花，却觉春意盎然、惜春幽情自然流淌。'
  },
  {
    author: '柳宗元', needle: '千山鸟飞绝', genres: ['五言绝句'],
    highlight: '孤舟蓑笠翁，独钓寒江雪。',
    gloss: [
      { term: '蓑笠翁', note: '披蓑衣、戴斗笠的老渔翁。' }
    ],
    appreciation: '先以「千山」「万径」极写绝境的空寂与严寒，再把镜头聚焦到江面「一舟」「一翁」，形成极强烈的空间压迫与精神孤傲，蕴藏诗人贬谪永州后不肯屈服的冷峻傲骨。'
  },
  {
    author: '王勃', needle: '城阙辅三秦', genres: ['五言律诗'],
    highlight: '海内存知己，天涯若比邻。',
    gloss: [
      { term: '无为在歧路', note: '不要在分别的岔路口像小儿女一样哭泣沾巾。' }
    ],
    appreciation: '破题雄浑壮阔，一扫六朝以来送别诗哀哀欲绝的萎靡气象；颈联「海内存知己，天涯若比邻」千古传诵，以高朗豁达的胸襟超越千里别离，开创初唐盛音。'
  },
  {
    author: '苏轼', needle: '明月几时有', genres: ['词'],
    highlight: '但愿人长久，千里共婵娟。',
    gloss: [
      { term: '琼楼玉宇', note: '指月亮中的仙宫，也双关朝廷清要之位。' },
      { term: '婵娟', note: '美好的样子，这里代指明月。' }
    ],
    appreciation: '中秋怀弟之作，开篇即直问青天，融出世之想（乘风归去）与入世之爱（又恐琼楼玉宇高处不胜寒）于一体。下片由人月悲欢昇华至哲理宽慰与深情祝福，被胡仔赞为「中秋词自东坡《水调歌头》一出，余词尽废」。'
  },
  {
    author: '苏轼', needle: '大江东去', genres: ['词'],
    highlight: '乱石穿空，惊涛拍岸，卷起千堆雪。',
    gloss: [
      { term: '羽扇纶巾', note: '儒将风度装束，指周瑜而非诸葛亮。' },
      { term: '早生华发', note: '过早生出花白头发，自伤功业未就。' }
    ],
    appreciation: '以大江波涛开路，正面绘出赤壁惊涛裂岸之奇观，再以小乔初嫁反衬周瑜少年英姿，最后收归「一尊还酹江月」的旷达自解。全篇将山川气象、历史风云与身世感慨熔为一炉，奠定宋词豪放派高峰。'
  },
  {
    author: '苏轼', needle: '莫听穿林打叶声', genres: ['词'],
    highlight: '竹杖芒鞋轻胜马，谁怕？一蓑烟雨任平生。',
    gloss: [
      { term: '料峭春风', note: '早春微寒的风。' },
      { term: '归去', note: '回归精神家园或安然应对平生风雨之意。' }
    ],
    appreciation: '沙湖道中遇雨实境信手拈来，却写出大人生境界：「一蓑烟雨任平生」见坦然自若，「也无风雨也无晴」见风雨过后的超脱澄明，最能慰藉逆境中人。'
  },
  {
    author: '苏轼', needle: '横看成岭侧成峰', genres: ['七言绝句'],
    highlight: '不识庐山真面目，只缘身在此山中。',
    gloss: [
      { term: '横看', note: '从正面看；「侧」指从侧面看。' }
    ],
    appreciation: '前两句以白描极简之笔写出庐山千变万化的峰峦轮廓，后两句顺势点破「当局者迷」的认识论哲理，寓理于景而毫无说教枯燥感，为宋代哲理诗代表作。'
  },
  {
    author: '辛弃疾', needle: '东风夜放花千树', genres: ['词'],
    highlight: '众里寻他千百度，蓦然回首，那人却在，灯火阑珊处。',
    gloss: [
      { term: '宝马雕车', note: '权贵游赏的华丽车马。' },
      { term: '灯火阑珊', note: '灯火零落稀疏之处。' }
    ],
    appreciation: '通篇铺写元夕灯火如昼、舞乐喧闹的极盛繁华，却只在结尾处反手一转：弃一切热闹而不顾，在寂寞冷落的「灯火阑珊处」看见独守孤高的「那人」，被王国维定为治学成大事的第三重最高境界。'
  },
  {
    author: '辛弃疾', needle: '千古江山', genres: ['词'],
    highlight: '凭谁问：廉颇老矣，尚能饭否？',
    gloss: [
      { term: '斜阳草树、寻常巷陌', note: '当年刘裕起兵旧居所在，今已化作荒凉草树。' },
      { term: '封狼居胥', note: '借霍去病北伐大功暗讽韩侂胄轻率北伐无备（仓皇北顾）。' }
    ],
    appreciation: '全词密集驱遣孙权、刘裕、宋文帝、拓跋焘、廉颇五大历史典故，层层叠叠如历史钟鼓压来，直指北伐与抗金大局；结句自比廉颇老而弥坚，悲愤激越，堪称稼轩用典与气势极境。'
  },
  {
    author: '辛弃疾', needle: '醉里挑灯看剑', genres: ['词'],
    highlight: '了却君王天下事，赢得生前身后名。可怜白发生！',
    gloss: [
      { term: '的卢', note: '三国名马，以喻沙场战马之疾驰。' }
    ],
    appreciation: '全词前九句极尽雄豪——醉看宝剑、梦回军营、八百里分炙、沙场点兵、万马奔腾收复失地；直到最后一句「可怜白发生！」骤然跌落残酷现实，九分豪壮与一分绝望相撞，震撼力惊人。'
  },
  {
    author: '李清照', needle: '寻寻觅觅', genres: ['词'],
    highlight: '这次第，怎一个愁字了得！',
    gloss: [
      { term: '叠字七组', note: '开篇连用十四字叠词「寻寻觅觅，冷冷清清，凄凄惨惨戚戚」，由动作到环境再到心境，千古绝唱。' }
    ],
    appreciation: '经历靖康之难与夫亡家破后晚年所作。全词不避口语、尽用寻常物象——淡酒、急风、过雁、黄花、梧桐细雨，却声声泣血，将国破家亡的孤寂铺陈到无以复加。'
  },
  {
    author: '李清照', needle: '昨夜雨疏风骤', genres: ['词'],
    highlight: '知否，知否？应是绿肥红瘦。',
    gloss: [
      { term: '绿肥红瘦', note: '叶色翠茂、花瓣凋零，极精炼地写出风雨过后暮春凋零景象。' }
    ],
    appreciation: '全篇不过三十余字，以主仆对话展开：先写醉卧初醒，再问卷帘侍女海棠如何，最后自答「绿肥红瘦」。惜花更兼惜青春流逝，短小而风神摇曳。'
  },
  {
    author: '李清照', needle: '生当作人杰', genres: ['五言绝句'],
    highlight: '生当作人杰，死亦为鬼雄。',
    gloss: [
      { term: '项羽', note: '西楚霸王败于垓下，自刎乌江而不肯渡江苟活。' }
    ],
    appreciation: '南渡初年针对宋室南逃风气所作。绝不似一般闺阁词作缠绵，起笔便以铮铮铁骨立下生死准则，末句颂项羽而刺偏安，巾帼不让须眉。'
  },
  {
    author: '李煜', needle: '春花秋月何时了', genres: ['词'],
    highlight: '问君能有几多愁？恰似一江春水向东流。',
    gloss: [
      { term: '雕栏玉砌', note: '借指故国金陵昔日宫殿。' },
      { term: '朱颜改', note: '既指宫人红颜衰老，亦暗伤江山易主。' }
    ],
    appreciation: '后主绝笔之作。开篇却诅咒「春花秋月」何时结束，因为良辰美景对亡国囚徒反成折磨；结尾把无形的哀愁化为浩荡不息、汹涌东流的「一江春水」，情真意切而动人心魄。'
  },
  {
    author: '李煜', needle: '无言独上西楼', genres: ['词'],
    highlight: '剪不断，理还乱，是离愁。别是一般滋味在心头。',
    gloss: [
      { term: '月如钩', note: '新月弯如铁钩，烘托寂寞清冷。' }
    ],
    appreciation: '上片仅十八字即画出清秋深夜独登高楼的孤寂剪影；下片用丝缕「剪不断，理还乱」比喻难言的亡国离愁，通俗平白却道出人类共同的心理体验。'
  },
  {
    author: '岳飞', needle: '怒发冲冠', genres: ['词'],
    highlight: '莫等闲、白了少年头，空悲切！',
    gloss: [
      { term: '靖康耻', note: '北宋靖康二年（1127 年）徽宗、钦宗二帝被金人掳走之国耻。' },
      { term: '贺兰山', note: '泛指西北边疆失地。' }
    ],
    appreciation: '词风慷慨激烈如金石之声。从凭栏仰天长啸写起，中间自勉惜时建功，下片誓师直捣黄龙、饥餐胡虏，将爱国孤忠与壮怀激烈推至词史巅峰。'
  },
  {
    author: '柳永', needle: '寒蝉凄切', genres: ['词'],
    highlight: '执手相看泪眼，竟无语凝噎。',
    gloss: [
      { term: '帐饮', note: '在城外设帐摆酒饯行。' },
      { term: '杨柳岸，晓风残月', note: '借冷月微风杨柳岸绘出酒醒后的凄清孤境。' }
    ],
    appreciation: '开篇连用寒蝉、长亭、骤雨三层凄清景物渲染离别氛围，「执手相看泪眼」不饰雕琢却直击人心；下片设想离别后「今宵酒醒何处」，把时空拉入长久的孤独余韵。'
  },
  {
    author: '秦观', needle: '纤云弄巧', genres: ['词'],
    highlight: '两情若是久长时，又岂在朝朝暮暮。',
    gloss: [
      { term: '金风玉露', note: '秋风与白露，代指七夕秋夜。' }
    ],
    appreciation: '历来七夕词多写牛郎织女相逢短暂的哀怨，秦观独出机杼，在写完「忍顾鹊桥归路」的缠绵之后，以议论点睛翻出「两情若是久长时，又岂在朝朝暮暮」，清雅超俗、立意高远。'
  },
  {
    author: '晏殊', needle: '一曲新词酒一杯', genres: ['词'],
    highlight: '无可奈何花落去，似曾相识燕归来。',
    gloss: [
      { term: '小园香径', note: '落花铺满、暗香浮动的花园小路。' }
    ],
    appreciation: '富贵闲雅之笔中透出淡淡的时间流逝之叹。「无可奈何花落去，似曾相识燕归来」一联工整至极而纯出自然：去者不可挽留，来者又似旧相识，把人生怅惘写得温润从容。'
  },
  {
    author: '陆游', needle: '死去元知万事空', genres: ['七言绝句'],
    highlight: '王师北定中原日，家祭无忘告乃翁。',
    gloss: [
      { term: '乃翁', note: '你们的父亲，陆游临终遗嘱诸子之语。' }
    ],
    appreciation: '陆游绝笔诗，无一句凄凉诀别儿女私情，弥留之际唯念「但悲不见九州同」，并殷殷叮嘱北定中原时家祭相告。真挚赤诚，如见老人临终犹炯炯的双目。'
  },
  {
    author: '文天祥', needle: '人生自古谁无死', genres: ['七言律诗'],
    highlight: '人生自古谁无死？留取丹心照汗青。',
    gloss: [
      { term: '惶恐滩、零丁洋', note: '实有地理名（今赣江惶恐滩与广东珠江口伶仃洋），巧用为双关表达忠臣忧国零丁之境。' },
      { term: '汗青', note: '古代以火烤青竹简防虫书写史册，后代指史书。' }
    ],
    appreciation: '被俘过零丁洋时作，拒降之决心见于字里行间。中间两联巧借地名双关与「风飘絮」「雨打萍」写尽家国身世剧痛，尾联挺身而出，发出震彻青史的千古誓言。'
  },
  {
    author: '纳兰性德', needle: '人生若只如初见', genres: ['词'],
    highlight: '人生若只如初见，何事秋风悲画扇。',
    gloss: [
      { term: '画扇', note: '汉代班婕妤《怨歌行》以秋扇见捐比喻失宠弃置。' },
      { term: '骊山语罢', note: '指唐明皇与杨贵妃长生殿七夕盟誓。' }
    ],
    appreciation: '起首「人生若只如初见」以极浅极真的感慨击中无数人心底隐痛——世间一切情谊，若能永远停在初遇时的温柔惊艳，何至于经历后来的凉薄与疏离？全词凄婉深沉，清词之冠。'
  },
  {
    author: '曹操', needle: '对酒当歌', genres: ['乐府'],
    highlight: '月明星稀，乌鹊南飞。绕树三匝，何枝可依？',
    gloss: [
      { term: '契阔谈䜩', note: '久别重逢而聚会饮宴。' },
      { term: '周公吐哺', note: '借周公一饭三吐哺招揽贤才典故，表自己求贤若渴之心。' }
    ],
    appreciation: '慷慨悲凉，全诗围绕「忧」字反复咏叹：忧人生苦短如朝露，忧贤才飘零无枝可依，最后归于「山不厌高，海不厌深」的雄才大略，是建安风骨的最高代表。'
  },
  {
    author: '陶渊明', needle: '结庐在人境', genres: ['五言古诗'],
    highlight: '采菊东篱下，悠然见南山。',
    gloss: [
      { term: '心远地自偏', note: '只要心灵远离尘俗，即便住在闹市也如隐居深山。' },
      { term: '见', note: '无意间抬眼撞见南山，比「望」字更显物我两忘的悠然。' }
    ],
    appreciation: '不靠逃入深山来求清净，而修「心远」于人境之中；采菊抬眼间与南山、飞鸟默契相照，结尾「欲辨已忘言」臻于平淡自然、冲澹深远的最高诗境。'
  },
  {
    author: '屈原', needle: '帝高阳之苗裔兮', genres: ['楚辞'],
    highlight: '路漫漫其修远兮，吾将上下而求索。',
    gloss: [
      { term: '香草美人', note: '《离骚》开创的比兴传统，以芳草喻高洁品格，以美人喻君王或理想。' }
    ],
    appreciation: '中国古代最长、最具想象力的浪漫抒情长诗。屈原驾飞龙、乘云霓遍求理想而不得，宁愿投身清流也不与浊世同流合污，「上下求索」的精神早已融入中华士人脊梁。'
  },
  {
    author: '', needle: '关关雎鸠，在河之洲', genres: ['诗经'],
    highlight: '窈窕淑女，君子好逑。',
    gloss: [
      { term: '雎鸠', note: '相传雌雄形影不离的水鸟，以此起兴赞美忠贞爱情。' },
      { term: '寤寐', note: '醒着与睡着。' }
    ],
    appreciation: '《诗经》开篇第一首。以河洲水鸟和鸣起兴，写出君子由初见思慕、辗转难眠到幻想琴瑟钟鼓迎娶的纯真爱恋，正如孔子所评「乐而不淫，哀而不伤」。'
  },
  {
    author: '', needle: '蒹葭苍苍', genres: ['诗经'],
    highlight: '所谓伊人，在水一方。',
    gloss: [
      { term: '蒹葭', note: '芦苇。' },
      { term: '伊人', note: '那个人，可指恋人，亦象征一切可望而不可即的美好理想。' }
    ],
    appreciation: '全诗三章重章叠唱，只换几个韵脚字便推进时间（白露为霜→未晞→未已）与距离感（一方→之湄→之涘），在深秋清露芦苇的迷蒙画境里，写尽永恒的追寻与咫尺天涯。'
  },
  {
    author: '马致远', needle: '枯藤老树昏鸦', genres: ['散曲'],
    highlight: '夕阳西下，断肠人在天涯。',
    gloss: [
      { term: '天净沙', note: '元代著名小令曲牌名。' }
    ],
    appreciation: '前二十二字连缀九种冷清意象——枯藤、老树、昏鸦、小桥、流水、人家、古道、西风、瘦马，居然不用一个动词却勾勒出浓重秋意；结句五字如点睛之笔，被推为「秋思之祖」。'
  },
  {
    author: '毛泽东', needle: '北国风光，千里冰封', genres: ['词'],
    highlight: '俱往矣，数风流人物，还看今朝。',
    gloss: [
      { term: '蜡象', note: '覆盖白雪的丘陵高原绵延如奔跑的白蜡大象。' },
      { term: '风骚', note: '原指《诗经·国风》与《楚辞·离骚》，后泛指文采才情。' }
    ],
    appreciation: '上片纵笔万里北国雪景，化静为动（「山舞银蛇，原驰蜡象」），极尽雄浑壮丽；下片以大历史眼光横扫秦皇汉武、唐宗宋祖，落归「还看今朝」的历史豪情，气吞山河。'
  },
  {
    author: '毛泽东', needle: '独立寒秋，湘江北去', genres: ['词'],
    highlight: '恰同学少年，风华正茂；书生意气，挥斥方遒。',
    gloss: [
      { term: '击水', note: '在急流中游泳搏击。' },
      { term: '沉浮', note: '盛衰主宰，这里指谁来决定国家命运。' }
    ],
    appreciation: '全词一扫传统「悲秋」伤感：寒秋下却见万山红遍、百舸争流、鹰击鱼翔的勃勃生机，顺势发出「问苍茫大地，谁主沉浮」之问，下片以青春热血遥相呼应，昂扬清刚。'
  },
  {
    author: '毛泽东', needle: '红军不怕远征难', genres: ['七言律诗'],
    highlight: '五岭逶迤腾细浪，乌蒙磅礴走泥丸。',
    gloss: [
      { term: '大渡桥横铁索寒', note: '指强渡大渡河、飞夺泸定桥的惊险血战。' }
    ],
    appreciation: '首联统摄全篇「不怕」「只等闲」，颔联大胆以极度夸张将万里五岭、乌蒙化作「细浪」「泥丸」，颈联水火冷暖对比写出艰险，尾联「尽开颜」收束，是极富英雄乐观主义的七律名篇。'
  },
  {
    author: '陈毅', needle: '断头今日意如何', genres: ['七言绝句'],
    highlight: '此去泉台招旧部，旌旗十万斩阎罗。',
    gloss: [
      { term: '泉台', note: '黄泉之下。1936 年冬陈毅于梅岭被围二十余日、几近绝境时作此绝命组诗。' }
    ],
    appreciation: '全诗起句直面生死毫不退缩，三四句奇峰突起，用浪漫主义神话想象写出即便赴死亦要地下挥师斩阎罗的凌云正气，慷慨悲壮、字字如雷。'
  },
  {
    author: '陈毅', needle: '大雪压青松', genres: ['五言绝句'],
    highlight: '大雪压青松，青松挺且直。',
    gloss: [
      { term: '冬夜杂咏', note: '1960 年底经济困难时期陈毅所作托物言志组诗。' }
    ],
    appreciation: '二十字全用大白话直写，不避重字（「青松」连用），反而凭着铁画银钩般的刚直句法，刻画出越是重压越见脊梁坚贞的风骨，格调质朴而力重千钧。'
  }
];

function pickBestMatch(author, needle, genreFilter) {
  const cleanNeedle = normalizeCore(needle);
  const candidates = allWorks.filter(w => {
    if (author && w.author !== author) return false;
    if (genreFilter && !genreFilter.some(g => w.genres?.includes(g))) return false;
    const textCore = normalizeCore(w.text);
    const titleCore = normalizeCore(w.title);
    return textCore.includes(cleanNeedle) || titleCore.includes(cleanNeedle);
  });
  if (!candidates.length) return null;
  candidates.sort((a, b) => sourceScore(b) - sourceScore(a) || a.id.localeCompare(b.id));
  return candidates[0];
}

const notes = Object.create(null);
const missedNotes = [];
for (const item of RAW_NOTES) {
  const match = pickBestMatch(item.author, item.needle, item.genres);
  if (!match) {
    missedNotes.push(`${item.author || '*'}:${item.needle}`);
    continue;
  }
  notes[match.id] = {
    gloss: item.gloss,
    appreciation: item.appreciation,
    highlight: item.highlight,
    attribution: '编者细读札记'
  };
  // 确保带有赏析的诗也在 workTags 中有标签
  if (!workTags[match.id]) {
    const t = inferTags(match);
    if (t.length) workTags[match.id] = t;
  }
}

const tagsOut = {
  version: manifest.version,
  styles: STYLES,
  poetProfiles,
  workTags
};

const notesOut = {
  version: manifest.version,
  method: '名篇字词简注与结构化细读札记；仅代表编者赏析参考，盲评期间不主动展示。',
  notes
};

writeFileSync(join(DATA_DIR, 'tags.json'), JSON.stringify(tagsOut), 'utf8');
writeFileSync(join(DATA_DIR, 'notes.json'), JSON.stringify(notesOut), 'utf8');

const tagsBytes = Buffer.byteLength(JSON.stringify(tagsOut), 'utf8');
const notesBytes = Buffer.byteLength(JSON.stringify(notesOut), 'utf8');

console.log('Missed notes:', missedNotes.length, missedNotes);
console.log('tags.json count:', Object.keys(workTags).length, 'bytes:', tagsBytes);
console.log('notes.json count:', Object.keys(notes).length, 'bytes:', notesBytes);
console.log('Total v0.2 data bytes:', tagsBytes + notesBytes);
