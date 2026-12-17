import { role, roleCount } from "./companion";
import { groupOf } from "./petCatalog";

// Only the editable base is stored in the PNG. Runtime row numbers are local
// to this build; choreography refers to stable action keys, not page offsets.
export const baseSources = ["待机/坐起_19弹", "开心/完成_3弹", "倾听/盯_19弹", "开心/好的_17弹", "害羞/不了不了_7弹", "打招呼/挥手_17弹", "睡觉/困_28弹"];
type Actor = "小白" | "小黄" | "双狗";
type Anchor = [tag: string, x: number, floor: number, scale: number, label?: string, settle?: boolean];

// Fixed registration in the original 240px frame. A whole clip shares one
// transform, including punctuation, props, jumps and off-stage entrances.
const layout = {
  seated: {
    eager: ["小白/开心/期待_12弹", 120, 197, 1.18],
    question: ["小白/倾听/疑问_15弹", 111, 213, 1.06],
    surprise: ["小白/倾听/惊讶_17弹", 119, 213, .96],
    startle: ["小白/倾听/惊讶_24弹", 113, 184, 1.25, "吓一跳"],
  },
  lying: {
    curious: ["小白/倾听/什么_3弹", 106, 186, 1.2, "睡眼惺忪"],
    listening: ["小白/倾听/我在听_2弹", 105, 187, 1.1, "趴着听"],
  },
  whiteRest: {
    cushion: ["小白/待机/晃脚脚_12弹", 120, 200, 1.19],
    ears: ["小白/待机/甩耳朵_9弹", 119, 210, 1.17],
  },
  whiteStudy: {
    read: ["小白/工作/看书_特辑", 117, 198, 1.18],
    note: ["小白/工作/记下_13弹", 129, 208, 1.14],
    letter: ["小白/倾听/收到_22弹", 121, 189, 1.17],
    support: ["小白/开心/加油_10弹", 117, 211, 1.2],
  },
  whiteBed: {
    blanket: ["小白/待机/躺下_15弹", 112, 215, 1.13, "盖被子", true],
    mat: ["小白/待机/躺好_4弹", 121, 178, 1.19, "躺好", true],
    sleep: ["小白/睡觉/睡觉_10弹", 122, 183, 1.2],
  },
  whiteMeal: {
    cake: ["小白/干饭/吃蛋糕_15弹", 117, 183, 1.24],
    dinner: ["小白/干饭/吃饭_12弹", 120, 206, 1.16],
    drink: ["小白/干饭/喝饮料_19弹", 120, 198, 1.12],
  },
  yellowWatch: {
    alert: ["小金毛/倾听/惊讶_18弹", 116, 213, .96],
    why: ["小金毛/倾听/疑问_16弹", 119, 214, 1.05],
    tumble: ["小金毛/倾听/疑问_21弹", 117, 209, 1.13, "打滚"],
    wonder: ["小金毛/倾听/疑问_9弹", 115, 183, 1.22, "歪头"],
    watch: ["小金毛/倾听/盯_20弹", 120, 203, 1.2, "盯", true],
    look: ["小金毛/倾听/看看_20弹", 119, 206, 1.24],
  },
  yellowStudy: {
    mail: ["小金毛/倾听/收到_23弹", 121, 186, 1.19],
    volunteer: ["小金毛/工作/交给我_27弹", 130, 191, 1.21],
    write: ["小金毛/工作/写_9弹", 115, 212, 1.19, "写字"],
    record: ["小金毛/工作/记下_14弹", 124, 210, 1.13],
  },
  yellowHello: {
    here: ["小金毛/打招呼/在_10弹", 115, 187, 1.24],
    wave: ["小金毛/打招呼/挥手_18弹", 122, 212, 1.14],
    yes: ["小金毛/开心/好的_18弹", 118, 213, 1.12],
  },
  yellowJoy: {
    idea: ["小金毛/开心/有了_21弹", 114, 213, 1.04],
    excited: ["小金毛/开心/期待_23弹", 112, 179, 1.23],
    clap: ["小金毛/开心/拍手_6弹", 120, 210, .98],
  },
  yellowRest: {
    ready: ["小金毛/待机/准备_6弹", 121, 192, 1.19],
    legs: ["小金毛/待机/晃脚脚_6弹", 124, 201, 1.16],
    lounge: ["小金毛/待机/翘脚脚_11弹", 116, 203, 1.24],
    sleepy: ["小金毛/睡觉/困_29弹", 117, 176, 1.24],
  },
  yellowBed: {
    wake: ["小金毛/待机/醒来_16弹", 121, 213, 1.18],
    bed: ["小金毛/睡觉/睡了_6弹", 114, 196, 1.16, "钻被窝", true],
    phone: ["小金毛/睡觉/睡觉_21弹", 119, 193, 1.16, "放下手机", true],
  },
  yellowMeal: {
    snack: ["小金毛/干饭/吃蛋糕_16弹", 116, 183, 1.24],
    sip: ["小金毛/干饭/喝饮料_20弹", 119, 206, 1.14],
  },
  meeting: {
    peek: ["双狗/待机/盯_33弹", 113, 178, 1.52, "探出头", true],
    hug: ["双狗/爱心/抱抱_15弹", 118, 196, 1.02, "跑来抱抱"],
    reassure: ["双狗/开心/会好的_15弹", 114, 202, 1.06],
  },
  together: {
    pairWork: ["小白/待机/趴趴_11弹", 122, 184, 1.18, "一起读书"],
    pairRest: ["小金毛/待机/趴趴_9弹", 124, 180, 1.18, "一起趴趴"],
    nap: ["双狗/待机/躺躺_特辑", 120, 202, 1.18],
    poke: ["双狗/打闹/戳戳_7弹", 121, 187, 1.14],
    handshake: ["双狗/打招呼/握手_32弹", 125, 180, 1.19],
  },
  celebration: {
    lift: ["双狗/开心/举高高_32弹", 132, 233, .88],
    highFive: ["双狗/开心/击掌_21弹", 117, 230, .99],
    applause: ["双狗/打招呼/拍手_21弹", 126, 199, 1.15],
  },
  comfort: {
    hooray: ["双狗/开心/欢呼_8弹", 120, 190, 1.02],
    friends: ["双狗/爱心/好朋友_4弹", 120, 178, 1.05],
    cuddle: ["双狗/爱心/抱抱_17弹", 116, 199, 1.04, "抱紧"],
    sleepyHug: ["双狗/爱心/抱抱_30弹", 112, 181, 1.08, "抱一抱"],
  },
  affection: {
    pat: ["双狗/爱心/摸摸头_14弹", 127, 198, 1.18],
    close: ["双狗/爱心/贴贴_18弹", 121, 214, 1.14, "靠在一起"],
    cheek: ["双狗/爱心/贴贴_5弹", 118, 184, 1.18],
    rub: ["双狗/爱心/蹭蹭_19弹", 118, 195, 1.2],
    wipe: ["双狗/打闹/擦擦头_特辑", 115, 214, 1.15],
  },
  packing: {
    wrap: ["双狗/打闹/包起来_特辑", 127, 196, 1.11],
    pack: ["双狗/打闹/打包带走_22弹", 120, 200, 1],
  },
  travel: {
    walk: ["双狗/爱心/一起走_30弹", 115, 184, 1.16],
    carry: ["双狗/爱心/背背_15弹", 116, 193, 1.2],
    drag: ["双狗/跑动/拖走_12弹", 124, 213, 1.09],
  },
} satisfies Record<string, Record<string, Anchor>>;

type Page = keyof typeof layout;
type Key = { [P in Page]: keyof typeof layout[P] }[Page];
type Pose = { row: number; tag: string; label: string; actor: Actor; x: number; y: number; scale: number; settle?: boolean };
export const dog = {} as Record<Key, number>;
export const pages = {} as Record<Page, Pose[]>;
const index: Pose[][] = [];
export const atlasClips: { row: number; name: string; tag: string; label: string }[] = [];
for (const page of Object.keys(layout) as Page[]) {
  const poses: Pose[] = [];
  pages[page] = poses;
  for (const [id, [tag, x, y, scale, title, settle]] of Object.entries<Anchor>(layout[page])) {
    const row = roleCount + atlasClips.length;
    const cast = groupOf({ name: tag, tag })[0];
    const actor = cast === "小金毛" ? "小黄" : cast === "小白" ? "小白" : "双狗";
    const label = title ?? tag.split("/")[2].split("_")[0];
    poses.push({ row, tag, actor, label, x, y, scale, settle });
    dog[id as Key] = row;
    index[row] = poses;
    atlasClips.push({ row, name: `sprite:${row}`, tag, label });
  }
}

export function pageFor(row: number): Pose[] | undefined { return index[row]; }
export function actorOf(row: number): Actor { return index[row]?.[0].actor ?? "小白"; }

// Choose the entrance on the side the white dog occupies in the pair.
export const whiteOnLeft = new Set([dog.pairWork, dog.pairRest, dog.poke, dog.highFive, dog.hooray,
  dog.applause, dog.wrap, dog.reassure, dog.cuddle, dog.close, dog.cheek, dog.rub, dog.friends]);

// White moves over as yellow peeks out. The hug already enters at the
// right edge of the original artwork, so keep its full width unobstructed.
export function frameLeft(pose: Pose, frame: number) {
  const shift = pose.row === dog.peek ? -30 * Math.max(0, 1 - frame / 4) : 0;
  return 128 + shift - pose.x * pose.scale;
}

export const whiteClips = atlasClips.filter(c => pageFor(c.row) === pages.seated || pageFor(c.row) === pages.lying || pageFor(c.row) === pages.whiteRest);
export const linkedPreview = { name: "联动", steps: [
  [role.work, 960], [role.sleep, 900], [dog.curious, 0], [dog.listening, 0], [role.idle, 420],
  [dog.ears, 0], [dog.cushion, 0], [dog.eager, 0], [dog.question, 0], [dog.surprise, 0], [dog.startle, 0], [role.work, 960],
] };
