# Shasha Writer

给长篇小说用的桌面软件。和 agent-flow 无关，不引用那个仓库。

内核是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)。窗口里先放写作。

## 壳

Electron，前端是 React。同一套界面在 Windows 和 macOS 上都用 Electron 自带的 Chromium，不跟系统 Safari 或 Edge 走。安装包会大一截。画面以后可以整页换掉，内核不用跟着改。

内核自检仍由系统 Node 启动 `kernel/src/cli.js`。Harness 的原生模块按系统 Node 编译，不放进 Chromium 里跑。

## 内核

`kernel/` 用官方客户端驱动 `dsh` 子进程，版本钉在 `0.2.2-rc.5`：

- `@deepseek-ai/dsh`
- `@deepseek-ai/dsh-sdk-client`

自检只用项目里安装的这份命令，不用 `~/.local/bin/dsh`，也不读桌面版的 `~/.dsh`。Harness 的家目录在 `kernel/var/`。

`kernel/src/harness.js` 里的 `openNovelHarness` 负责以后对一本书开一个会话。当前窗口不会向模型发请求。

## 写

编辑器按 Obsidian 的实时预览来：正文是 Markdown，光标不在那一行时，井号、星号这些标记收起来，字还是原来的字。源码模式把标记摊开。引擎是 CodeMirror 6，配的是 [cm-live-markdown](https://github.com/Jason1258t/cm-live-markdown)，没有搬 Obsidian 的代码。

`Cmd/Ctrl + B` 加粗，`I` 斜体，`F` 查找。草稿记在本机 `localStorage`，键是 `shasha-writer.draft`。

## 开发

需要 Node.js 24.9 或更新。

```bash
npm install
npm --prefix kernel install
npm run kernel:doctor
npm run dev
```

`npm run dev` 打开开发窗口。`npm run build` 之后，`npm start` 打开打好的页面。Windows 安装包和 macOS 安装包还没打。
