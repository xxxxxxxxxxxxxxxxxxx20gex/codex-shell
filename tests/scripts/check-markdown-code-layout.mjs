import { screenshot } from './screenshot.mjs';
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const module = await import(pathToFileURL(process.argv[2]).href);
const { chromium } = module.default ?? module;
const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });

try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/markdown-code-check", (route) => route.fulfill({ contentType: "text/html", body: `<!doctype html><html><head><meta charset="utf-8"><style>
    .fixture-column { width: min(760px, calc(100vw - 536px)); margin: 10vh 0 0 280px; background: var(--surface-reading); }
    @media (max-width: 1179px) { .fixture-column { width: calc(100vw - 312px); } }
  </style></head><body><div id="root"></div><script type="module">
    import RefreshRuntime from "/@react-refresh";
    RefreshRuntime.injectIntoGlobalHook(window);
    window.$RefreshReg$ = () => {};
    window.$RefreshSig$ = () => (type) => type;
    window.__vite_plugin_react_preamble_installed__ = true;
    await import("/@vite/client");
    const {default: React} = await import("/node_modules/.vite/deps/react.js");
    const {default: ReactDOM} = await import("/node_modules/.vite/deps/react-dom_client.js");
    await import("/src/styles/tokens.css");
    await import("/src/App.css");
    const {MarkdownContent} = await import("/src/features/threads/MarkdownContent.tsx");
    const fence = String.fromCharCode(96).repeat(3);
    const content = ["PowerShell 安装命令：",fence+"powershell","irm https://claude.ai/install.ps1 | iex",fence,"短命令：",fence+"bash","git status",fence,"长输出：",fence+"text","x".repeat(240),fence].join("\\n");
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.copiedTable=text;}}});
    const table="| 设置 | 内容 |\\n| --- | --- |\\n| 模型 | gpt-test |\\n| 长内容 | "+"x".repeat(180)+" |";
    const root=ReactDOM.createRoot(document.getElementById("root"));
    window.renderMarkdown=(markdown, className="agent-response", key=className)=>root.render(React.createElement("main",{className:"fixture-column"},React.createElement(MarkdownContent,{className,key},markdown)));
    window.renderMarkdown(content+"\\n\\n"+table,"agent-response","code");
  </script></body></html>` }));

  for (const [width, height] of [[1440, 900], [1280, 780], [1024, 720], [900, 700]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1435}/markdown-code-check`);
    const blocks = page.locator(".markdown-code-block");
    await blocks.first().waitFor();
    assert.equal(await blocks.count(), 3);
    const geometry = await page.evaluate(() => {
      const column = document.querySelector(".fixture-column");
      const blocks = [...document.querySelectorAll(".markdown-code-block")];
      return { column: column.getBoundingClientRect().width, widths: blocks.map((block) => block.getBoundingClientRect().width), longScrolls: blocks[2].querySelector("pre").scrollWidth > blocks[2].querySelector("pre").clientWidth, pageOverflows: document.documentElement.scrollWidth > innerWidth };
    });
    assert.equal(geometry.pageOverflows, false);
    assert.equal(geometry.widths[0], geometry.column);
    assert.equal(geometry.widths[1], geometry.column);
    assert(geometry.widths[2] <= geometry.column);
    assert.equal(geometry.longScrolls, true);
    const copy = blocks.first().getByRole("button", { name: "复制代码" });
    await copy.focus();
    assert.equal(await copy.evaluate((element) => getComputedStyle(element).outlineStyle), "solid");
    assert.equal(await blocks.first().locator("header").evaluate((element) => element.getBoundingClientRect().height), 32);
    assert.equal(await copy.evaluate((element) => element.getBoundingClientRect().width), 28);
    assert.equal(await copy.locator("svg").evaluate((element) => element.getBoundingClientRect().width), 16);
    assert.equal(await blocks.first().locator("header span").evaluate((element) => parseFloat(getComputedStyle(element).fontSize) >= 11), true);
    const wrap = blocks.nth(2).getByRole("button", { name: "自动换行" });
    await wrap.click();
    assert.equal(await wrap.getAttribute("aria-pressed"), "true");
    assert(await blocks.nth(2).locator("pre").evaluate(el => el.scrollWidth <= el.clientWidth));
    await wrap.click();
    await page.emulateMedia({ reducedMotion: "reduce" });
    const tableCopy = page.getByRole("button", {name:"复制表格"});
    await page.keyboard.press("Tab");
    await tableCopy.focus();
    assert.equal(await tableCopy.evaluate(el=>getComputedStyle(el).outlineStyle),"solid");
    assert.equal(await tableCopy.evaluate(el=>el.getBoundingClientRect().width),24);
    assert.equal((await tableCopy.locator('svg').boundingBox()).width,13);
    const initialBox = await tableCopy.boundingBox();
    await page.keyboard.press("Enter");
    await page.waitForFunction(()=>window.copiedTable?.startsWith("设置\t内容\r\n模型\tgpt-test"));
    await tableCopy.locator('.lucide-check').waitFor();
    assert.deepEqual(await tableCopy.boundingBox(),initialBox);
    assert.equal((await page.locator('th').first().boundingBox()).height,36);
    assert(await page.locator(".markdown-table-scroll").evaluate(el=>el.clientWidth<=el.closest('.fixture-column').clientWidth));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await screenshot(page, `markdown-code-${width}.png`);
    const sample = `### 核心功能

| 功能 | 作用 |
| --- | --- |
| 工作区 | 查看项目文件 |
| 侧边聊天 | 在主会话旁继续讨论其他问题 |
| 复制表格 | 将 Markdown 表头和数据复制为 TSV |`;
    const column = page.locator('.fixture-column');
    const block = page.locator('.markdown-table-block');
    const scroll = block.locator('.markdown-table-scroll');
    for (const theme of ['light','dark']) {
      await page.evaluate(({theme,sample})=>{
        document.documentElement.dataset.theme=theme;
        document.querySelector('.fixture-column').style.width='';
        window.renderMarkdown(sample);
      }, {theme,sample});
      await page.getByText('核心功能').waitFor();
      await page.mouse.move(0,0);
      const bounds = await block.boundingBox();
      assert.equal(bounds.width,(await column.boundingBox()).width);
      assert.equal(await block.locator('th').first().evaluate(el=>getComputedStyle(el).paddingLeft),'0px');
      assert.equal((await block.locator('tbody tr').first().boundingBox()).width,bounds.width);
      const action = await tableCopy.boundingBox();
      assert.equal(bounds.x + bounds.width - action.x - action.width,6);
      assert(Math.abs(action.y + action.height/2 - bounds.y - 18) <= 0.5);
      const contrast = await block.evaluate(el=>{
        const luminance = color => {
          const [r,g,b] = color.match(/\d+/g).map(Number).map(c=>c/255).map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
          return 0.2126*r + 0.7152*g + 0.0722*b;
        };
        const header = getComputedStyle(el.querySelector('th'));
        const bg = luminance(getComputedStyle(el.closest('.fixture-column')).backgroundColor);
        return [header.color,getComputedStyle(el.querySelector('button')).color].map(color=>{
          const fg = luminance(color);
          return (Math.max(fg,bg)+0.05)/(Math.min(fg,bg)+0.05);
        });
      });
      assert(contrast[0]>=4.5 && contrast[1]>=3,`${theme}: header and copy contrast ${contrast}`);
      await screenshot(column,`table-${theme}-${width}.png`);
      const row = block.locator('tbody tr').first();
      await row.hover();
      assert.notEqual(await row.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
      assert.deepEqual(await tableCopy.boundingBox(),action);
      const wide = '| 操作名称 | 工作区位置 | 当前进度 | 最后更新时间 |\n| --- | --- | --- | --- |\n| 同步 | 项目 A | 已完成 | 12:00 |';
      await page.evaluate(markdown=>{
        document.querySelector('.fixture-column').style.width='230px';
        window.renderMarkdown(markdown,'turn-commentary');
      },wide);
      await page.getByText('操作名称').waitFor();
      const button = await tableCopy.boundingBox();
      assert(button.x + button.width <= (await column.boundingBox()).x + 230);
      assert(await scroll.evaluate(el=>el.scrollWidth>el.clientWidth));
      await scroll.evaluate(el=>{el.scrollLeft=el.scrollWidth;});
      const left = await scroll.evaluate(el=>el.scrollLeft);
      assert(left>0);
      await page.evaluate(markdown=>window.renderMarkdown(markdown,'turn-commentary'),wide+'\n| 校验 | 项目 B | 等待 | 12:01 |');
      await page.getByText('校验').waitFor();
      assert.equal(await scroll.evaluate(el=>el.scrollLeft),left);
      const lastHeaderRight=await block.locator('th').last().evaluate(el=>{
        const range=document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().right;
      });
      assert(lastHeaderRight <= button.x - 6);
      assert.deepEqual(await tableCopy.boundingBox(),button);
      await screenshot(column,`table-narrow-${theme}-${width}.png`);
      await page.evaluate(()=>{window.copiedTable=null;});
      await tableCopy.click();
      await page.waitForFunction(()=>window.copiedTable?.startsWith('操作名称\t工作区位置\t当前进度\t最后更新时间'));
      assert.equal(await page.evaluate(()=>window.copiedTable),'操作名称\t工作区位置\t当前进度\t最后更新时间\r\n同步\t项目 A\t已完成\t12:00\r\n校验\t项目 B\t等待\t12:01');
    }
    assert.deepEqual(errors, []);
    console.log(`${width}x${height} passed`);
  }

} finally {
  await browser.close();
}
