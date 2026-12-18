import { actionKeys, type Action, type PetRules } from "./petRules";
import { extras, role, roleCount } from "./companion";
import { dog, whiteClips } from "./dogAtlas";
import { frameOffset, maxTimingBytes, pngTiming, withTiming, type SpritePack, type Timing } from "./spriteTiming";

// Row order is the portable PNG format. Each pose is [x, y, degrees, scaleX, scaleY]
// in a 256px cell, pivoting at the character's feet.
type Pose = [number, number, number, number, number];
const rest: Pose = [0, 0, 0, 1, 1];
export const rows = [
  { label: "待机", duration: 1920, cue: "放松呼吸、眨眼", poses: [
    rest, [0,0,-.5,1.005,.99], [0,0,-1,1.01,.98], [0,0,-1,1.005,.99],
    [0,0,-.5,1,1], [0,0,0,.995,1.01], [0,0,.5,.99,1.02], [0,0,.5,.995,1.01],
  ] },
  { label: "工作", duration: 640, cue: "专注交替敲键盘", poses: [
    [-3,0,-3,1,.97], [-2,0,-2,1,.99], rest, [2,0,2,1,.98],
    [3,0,3,1,.97], [2,0,2,1,.99], [0,0,0,1,1.01], [-2,0,-2,1,.98],
  ] },
  { label: "等待", duration: 1520, cue: "抬头好奇地侧耳倾听", poses: [
    rest, [0,0,2,1,1], [0,0,5,1,1], [0,0,7,1,1.01],
    [0,0,7,1,1.02], [0,0,6,1,1.02], [0,0,4,1,1.01], [0,0,1,1,1],
  ] },
  { label: "完成", duration: 720, cue: "蓄力、跳起庆祝、落地", poses: [
    rest, [0,0,0,1.08,.9], [0,-12,-3,.97,1.04], [0,-22,-2,.99,1.01],
    [0,-24,1,1,1], [0,-15,3,.98,1.02], [0,0,0,1.05,.93], [0,0,0,.99,1.02],
  ] },
  { label: "失落", duration: 1200, cue: "垂头、耷拉下来再轻轻摇头", poses: [
    rest, [0,0,0,1.02,.96], [0,0,0,1.04,.92], [-2,0,-2,1.05,.9],
    [-3,0,-4,1.06,.89], [0,0,0,1.06,.9], [3,0,3,1.05,.92], [1,0,1,1.02,.96],
  ] },
  { label: "招呼", duration: 960, cue: "微笑挥手、左右摇摆", poses: [
    [0,0,-7,1,1], [0,-2,-5,1,1], [0,-4,0,1,1], [0,-2,5,1,1],
    [0,0,7,1,1], [0,0,5,1,.99], rest, [0,0,-5,1,.99],
  ] },
] satisfies { label: string; duration: number; cue: string; poses: Pose[] }[];

const mapping: Record<Action, number> = {
  working: 1, messageAccepted: 1, longRunning: 1, typing: 2, waitingOnApproval: 2, waitingOnUserInput: 2,
  turnCompleted: 3, turnFailed: 4, turnInterrupted: 0, newConversation: 5, threadArchived: 5, threadDeleted: 0,
  undo: 2, opening: 5, hover: 2, stroke: 5, hold: 2, repeatedClick: 3, drag: 5, doze: 0, wake: 5,
};
const clips = rows.map(({ label }, index) => ({ name: `sprite:${index}`, label, row: index }));
const rules: PetRules = {
  automatic: true, initial: clips[0].name, intervalSeconds: 60, windows: [], scopes: {}, role: "",
  bindings: Object.fromEntries(actionKeys.map(key => [key, [clips[mapping[key]].name]])),
};
export const spritePack = { clips, rules };
export const sleepRow = rows.length;
export const spriteLabels = [...rows.map(r => r.label), "睡觉", ...extras.map(([label]) => label)];
export const sleepPack = {
  clips: [...clips, { name: `sprite:${sleepRow}`, label: spriteLabels[sleepRow], row: sleepRow }],
  rules: { ...rules, bindings: { ...rules.bindings, doze: [`sprite:${sleepRow}`] } },
};
export const companionPack = {
  clips: spriteLabels.map((label, row) => ({ name: `sprite:${row}`, label, row })),
  rules: { ...rules, bindings: { ...sleepPack.rules.bindings,
    longRunning: [`sprite:${role.think}`], turnCompleted: [`sprite:${role.cheer}`],
    waitingOnApproval: [`sprite:${role.look}`], waitingOnUserInput: [`sprite:${role.look}`],
  } },
};
const whiteBindings = { ...companionPack.rules.bindings,
  hold: [`sprite:${dog.question}`], wake: [`sprite:${dog.curious}`], undo: [`sprite:${dog.question}`],
};
// These slots use the same curated gesture pools as GIF playback.
for (const key of ["stroke", "repeatedClick", "drag"] as const) delete whiteBindings[key];
export const whitePack = {
  clips: [...companionPack.clips, ...whiteClips],
  rules: { ...companionPack.rules, bindings: whiteBindings },
};
export const columns = 8;
export const cell = 256;
export const sheetSize = `${columns * cell}×${rows.length * cell}`;
export const packSize = `${columns * cell}×${roleCount * cell}`;
const maxBytes = 8 * 1024 * 1024;
const maxSheetBytes = 32 * 1024 * 1024;

const cues = [...rows.map(r => r.cue), "躺下后闭眼，轻轻呼吸", ...extras.map(([, cue]) => cue)];

export function spritePrompt(description: string, sheet: boolean, pack = false) {
  const count = pack ? roleCount : rows.length;
  const layout = sheet ? `制作 ${pack ? packSize : sheetSize} 透明 PNG 精灵图，严格 ${columns} 列 ${count} 行，每格 ${cell}×${cell}，无外边框、间隔、网格线或文字。每格仅一位同一角色，比例、视角和脚底基线一致，四周留出 10% 透明安全区。每行从左到右画 ${columns} 个连续不同的姿势，首尾可循环。按行：${cues.slice(0, count).map((cue,i)=>`${i+1}. ${cue}`).join("；")}。${pack ? "第 2 行前两格打开电脑，后两格合上电脑，仅中间四格循环打字；第 7 行前两格躺下，后两格起身；第 8–11 行沿用第 2 行的电脑位置。" : ""}按格检查非空、透明和越界，必要时本地切分、对齐后拼回。`
    : "制作一张 1024×1024 透明 PNG 单人立绘。只画一个完整角色，正面站立，居中，主体占画面约 75%，无道具背景、文字和投影。由栖舟本地生成六组动作，无需画分镜。";
  return `请用 image-gen 为栖舟制作原创桌宠。角色描述：${JSON.stringify(description.trim())}。轮廓简洁，小尺寸清晰。${layout}只生成一张；若渠道不支持透明，请用与角色反差明显的纯色底，生成后本地去底。核验 PNG 尺寸与透明通道，交付可打开的本地文件路径。失败不要自动重试。`;
}

export function actionPrompt(row: number, description: string) {
  return `请用 image-gen 按我随附的角色参考图制作栖舟桌宠「${spriteLabels[row]}」的循环段：${cues[row]}。${description.trim() ? `角色描述：${JSON.stringify(description.trim())}。` : ""}无参考图时先向我索取。仅制作这一个动作，保持原角色、道具、比例和脚底位置，首尾衔接，无入退场。输出 2048×256 透明 PNG，横排 8 格，每格 256×256，四周留白 10%，无边框、文字或分隔线。必要时本地切分对齐后拼回，检查透明和空格，交付本地文件路径。只生成一次，失败不自动重试。`;
}

async function checkPng(blob: Blob, sheet: boolean, strip = false) {
  if (blob.size > (sheet ? maxSheetBytes : maxBytes)) throw new Error(`请选择不超过 ${sheet ? 32 : 8} MiB 的 PNG`);
  const view = new DataView(await blob.arrayBuffer());
  if (view.byteLength < 33 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a || view.getUint32(12) !== 0x49484452) {
    throw new Error("请选择 PNG 图片");
  }
  const width = view.getUint32(16), height = view.getUint32(20);
  const { tracks, png, pack } = pngTiming(view, rows.length, blob);
  if (strip && (tracks || width !== columns * cell || height !== cell)) throw new Error("请选择 2048×256 透明 PNG 动作条");
  if (!sheet && (!width || !height || width > 2048 || height > 2048)) throw new Error("立绘宽高须在 1–2048 像素内");
  const cols = sheet ? width / cell : columns;
  const total = tracks && frameOffset(tracks, tracks.length);
  const full = sheet && !tracks && cols === columns && height === roleCount * cell;
  if (sheet && !full && (![4, columns].includes(cols) || height !== cell * (total ? Math.ceil(total / cols) : rows.length))) {
    throw new Error(`请选择栖舟导出的精灵图、${packSize}、${sheetSize} 或旧版 1024×1536。单张立绘请选「从立绘生成」。`);
  }
  return { columns: cols, height: sheet ? height : rows.length * cell, png, pack,
    tracks: sheet && tracks ? tracks : full ? packTracks() : rows.map(({ duration }) => ({ duration, delays: Array<number>(cols).fill(duration / cols) })) };
}

function packTracks(): Timing[] {
  return [...rows.map(r => r.duration), 2240, 1200, 960, 800, 1200, 1300, 1800].map((duration, row) => {
    const staged = row === role.work || row === role.sleep;
    const delays = Array<number>(columns).fill(Math.round(duration / (staged ? 4 : columns)));
    if (staged) delays[0] = delays[1] = delays[6] = delays[7] = 110;
    return { delays, duration, ...(staged && { enter: 2, exit: 2 }), ...(row === role.work && { shared: 2 }) };
  });
}

export async function readStrip(file: Blob) {
  await checkPng(file, false, true);
  const image = await createImageBitmap(file);
  if (image.width !== columns * cell || image.height !== cell) {
    image.close();
    throw new Error("请先校正动作条方向");
  }
  return image;
}

function bounds(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, label: string) {
  const { data } = ctx.getImageData(x, y, w, h);
  let left = w, top = h, right = -1, bottom = -1, transparent = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (data[(j*w+i)*4+3] < 16) { transparent++; continue; }
    left = Math.min(left, i); right = Math.max(right, i);
    top = Math.min(top, j); bottom = Math.max(bottom, j);
  }
  if (right < 0) throw new Error(`${label}为空，请补齐角色`);
  if (transparent < w*h*.05) throw new Error(`${label}缺少透明背景，请先去底`);
  return { left, top, width: right-left+1, height: bottom-top+1 };
}

function drawPoses(ctx: CanvasRenderingContext2D, source: ImageBitmap) {
  const temp = document.createElement("canvas");
  temp.width = source.width; temp.height = source.height;
  const src = temp.getContext("2d");
  if (!src) throw new Error("无法读取立绘");
  src.drawImage(source, 0, 0);
  const {left, top, width, height} = bounds(src, 0, 0, source.width, source.height, "立绘");
  const scale = 192 / Math.max(width, height);
  const w = width * scale, h = height * scale;
  ctx.imageSmoothingQuality = "high";
  rows.forEach(({poses}, row) => poses.forEach(([dx, dy, degrees, sx, sy], col) => {
    ctx.save();
    ctx.translate((col+.5)*cell + dx, (row+.5)*cell + h/2 + 8 + dy);
    ctx.rotate(degrees*Math.PI/180);
    ctx.scale(sx, sy);
    ctx.drawImage(source, left, top, width, height, -w/2, -h, w, h);
    ctx.restore();
  }));
}

export type Sprite = { canvas: HTMLCanvasElement; png: Blob; columns: number; tracks: Timing[]; pack?: SpritePack };

export function spriteFile({ png, tracks, pack }: Sprite) {
  return withTiming(png, tracks, pack);
}

export async function encodeSprite(canvas: HTMLCanvasElement, tracks: Timing[]): Promise<Sprite> {
  // Main-thread toBlob can wait seconds for idle time while both players animate.
  const bitmap = await createImageBitmap(canvas);
  let worker: Worker | undefined;
  let timer: number | undefined;
  try {
    const png = await new Promise<Blob>((resolve, reject) => {
      worker = new Worker(new URL("./spritePng.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<Blob | string>) => {
        if (data instanceof Blob) resolve(data);
        else reject(new Error(`无法生成 PNG：${data}`));
      };
      worker.onerror = event => {
        event.preventDefault();
        reject(new Error("无法启动精灵图编码，请重试"));
      };
      timer = window.setTimeout(() => reject(new Error("精灵图编码超时，请重试")), 15_000);
      worker.postMessage(bitmap, [bitmap]);
    });
    if (png.size + maxTimingBytes > maxSheetBytes) throw new Error("精灵图超过 32 MiB，请减少帧数或简化画面");
    return { canvas, png, columns: canvas.width / cell, tracks };
  } finally {
    window.clearTimeout(timer);
    worker?.terminate();
    bitmap.close();
  }
}

export async function prepareSprite(blob: Blob, kind: "portrait" | "sheet" | "stored"): Promise<Sprite> {
  const sheet = kind !== "portrait";
  const { columns, height, tracks, png, pack } = await checkPng(blob, sheet);
  const canvas = document.createElement("canvas");
  canvas.width = cell * columns; canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("无法创建精灵图画布");
  const source = await createImageBitmap(blob);
  try {
    if (sheet) {
      if (source.width !== canvas.width || source.height !== canvas.height) throw new Error("请先校正图片方向");
      ctx.drawImage(source, 0, 0);
    } else drawPoses(ctx, source);
  } finally { source.close(); }
  validateFrames(ctx, tracks);
  // Saved PNGs are already normalized.
  return kind === "stored" ? { canvas, png, columns, tracks, pack } : { ...await encodeSprite(canvas, tracks), pack: sheet ? pack : undefined };
}

export function validateFrames(ctx: CanvasRenderingContext2D, tracks: Timing[]) {
  const cols = ctx.canvas.width / cell;
  tracks.forEach(({ delays, useIdle }, r) => {
    if (useIdle) return;
    const offset = frameOffset(tracks, r);
    delays.forEach((_, c) => {
      const index = offset + c;
      bounds(ctx, (index % cols)*cell, Math.floor(index / cols)*cell, cell, cell, `第 ${r+1} 行第 ${c+1} 格`);
    });
  });
}
