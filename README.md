# Shasha Writer

给长篇小说用的桌面软件。和 agent-flow 无关，不引用那个仓库。

架构和路线在 [docs](docs/README.md)。

内核是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)。窗口里先放写作。

## 壳

Electron，前端是 React。同一套界面在 Windows 和 macOS 上都用 Electron 自带的 Chromium，不跟系统 Safari 或 Edge 走。安装包会大一截。画面以后可以整页换掉，内核不用跟着改。

内核自检仍由系统 Node 启动 `kernel/src/cli.js`。Harness 的原生模块按系统 Node 编译，不放进 Chromium 里跑。

## 内核

`kernel/` 用官方客户端驱动 `dsh` 子进程，版本钉在 `0.2.2-rc.5`：

- `@deepseek-ai/dsh`
- `@deepseek-ai/dsh-sdk-client`

自检只用项目里安装的这份命令，不用 `~/.local/bin/dsh`，也不读桌面版的 `~/.dsh`。Harness 的家目录在 `kernel/var/`。

`kernel/src/harness.js` 里的 `openNovelHarness` 按角色选中的提供商和模型，对一本书开一个会话。右边的对话框从主进程进内核。窗口保存密钥之后只显示脱敏结果。

## 写

正文默认是普通文字。需要时可以切到 Markdown，那一档用 [cm-live-markdown](https://github.com/Jason1258t/cm-live-markdown) 做实时预览，没有搬 Obsidian 的代码。引擎是 CodeMirror 6。

`Cmd/Ctrl + B` 加粗，`I` 斜体，`F` 查找。每一本书是应用数据目录里的一个文件夹，正文、大纲、人物分开存放。右边是对话框：选中一段文字，@ 设置里的角色，让它改这段。角色可以绑 DeepSeek 官方、目录里的小米、千问、Kimi、智谱等提供商、自己添加的接口（四种常见协议，可以加多家），或本机模型。保存之后窗口只显示脱敏结果。

## 开发

需要 Node.js 24.9 或更新。

```bash
npm install
npm --prefix kernel install
npm run kernel:doctor
npm run dev
```

`npm run dev` 打开开发窗口。`npm run build` 之后，`npm start` 打开打好的页面。Windows 安装包和 macOS 安装包还没打。

`npm run check` 跑类型检查、ESLint 和测试。推到 GitHub 之后，`.github/workflows/check.yml` 用同样的命令再跑一遍。
