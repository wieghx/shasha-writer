# 架构

Shasha Writer 是一本放在自己电脑上的长篇写作台。窗口负责看和改，内核负责存书和问模型。密钥不进渲染进程。

## 三层

```text
React 写作台
    │  window.shasha
    ▼
Electron 主进程          electron/main.cjs、preload.cjs
    │  一行一条 JSON
    ▼
常驻内核                 node kernel/src/cli.js serve
    ├─ 书库               kernel/src/library.js
    └─ 一次改稿            kernel/src/write.js → DeepSeek Harness
```

开发时 `scripts/dev.mjs` 先起 Vite（端口 1420），再打开 Electron。主进程只留一个内核子进程。请求是 `{"id","command","payload"}`，回应是 `{"id","ok",...}`。内核一次处理一条。超时先拒绝这次调用，再把子进程杀掉重开。

渲染进程可以换掉。存盘格式和模型请求留在内核里。

Harness 版本钉在两处，要一起改：`kernel/package.json` 和 `kernel/src/harness.js` 的 `PIN`。当前是 `0.2.2-rc.5`。家目录是 `kernel/var/home`。桌面上的 `~/.dsh` 和 `~/.local/bin/dsh` 不参与这个应用。

## 窗口

写作台是三栏。

- 左栏：书、章、章纲、总纲、人物卡。右栏是对话框。选中正文后用 @称呼 点设置里的角色，它按角色改这一段；没有选中就写在光标处。稿纸上先对照旧文和新文，采用后才换上；找不到原文就复制或插到光标处。等待时可以停下。可以贴一张参考图。两边都可以单独收起，也可以拖边改宽度。宽度和收起记在本机 `localStorage` 的 `shasha-writer.rails`。拖到很窄会收起，双击边线回到默认宽度。
- 中间：这一章的正文。文字模式是源文，Markdown 模式用 cm-live-markdown 预览。
- 顶上的「沉浸」，或 `⌘\` / `Ctrl+\`，把两边和编辑方式收起，只留书名、字数和稿纸。写的时候，正在写的那一行留在稿纸上段。再按一次回来。
- 设置里的外观有纸、灯、墨，以及跟随系统。选择记在本机 `localStorage` 的 `shasha-writer.theme`，并写一份到应用数据目录的 `appearance.json`，下次打开时窗口底色和系统对话框已经对上。纸、灯、墨是三套完整颜色；跟随系统在白天用纸、夜里用墨，原生主题留在 `system`，系统切换时还能跟上。页面在画出第一帧之前就套上颜色。编辑器和滚动条走同一组变量。

正文和光标放在编辑器里。打字不把整篇文稿抬进 React，也不为了算字数扫全篇。停顿约 400 毫秒后，字数和存盘一起做。换章、换模式、发送对话和关窗口之前会先把当前正文记下。

光标按「书 + 章」记在本机 `localStorage` 的 `shasha-writer.place`。

## 书库

书在应用数据目录的 `books/` 下。目录本身不进 Git。

```text
books/
  index.json                         书名列表和当前这本书
  {bookId}/
    book.json                        章节列表和当前章
    outline.md                       总纲
    characters.json                  人物卡
    chapters/{chapterId}.md          正文
    chapters/{chapterId}.beat.md     章纲
```

旧书只有 `manuscript.md` 时，第一次打开会迁成「第一章」。原来的 `manuscript.md` 留在原地，之后不再写它。`characters.md` 会变成一张名叫「人物」的卡。

存盘只写脏了的那一块。只改正文时，写这一章的 `.md`，不改 `book.json`，也不改 `index.json`。改书名才重写目录。章名和换章才重写 `book.json`。至少留一章。

人物卡有名字、身份、动机、口气。对话时，勾上「本章」的人带上这些字段；没勾的只报名。一张都没勾时，只送名字。

## 模型

设置写在内核家目录里。界面拿到的是脱敏结果，配置里只留凭据引用。

四条路由：

| 路由 | 接哪里 |
| --- | --- |
| DeepSeek | 官方，`deepseek-v4-pro` 或 `deepseek-flash` |
| 目录 | 内核自带的提供商，如小米、千问、Kimi、智谱 |
| 自定义接口 | 多家。每家一个小写 ID、一个地址、一种协议、一把密钥、至少一个模型。协议是 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Gemini。公网必须是 https。可以读取对方的模型列表，读不到就手填 ID |
| 本地 | 本机或局域网，默认 `http://127.0.0.1:11434/v1`，给 Ollama 用 |

本地路由不要求用户自己的密钥。地址只能是回环或局域网。

自定义接口写在 `shasha-settings.json` 的 `gateways` 里。密钥按接口分开放进凭据文件，补丁 `shasha-gateway.patch.yml` 只留引用。一家接口只用一种协议；`max_tokens` 这个兼容项只写在 Chat Completions 上。以前只有一条 `gatewayBaseURL` 的设置，读出来时收成一家 ID 为 `shasha-gateway` 的接口。

一次改稿可以停下。模型若在结束前交出可见的正文，气泡里就显示这段；停在半截会标成未写完，不会自动写进稿纸。一次只附一张参考图，这个角色不能看图就不送，回答仍然只是文字。只有「接着改」会带上上一轮的问答。提示词在 `kernel/src/prompt.js`，带上角色、用户的话、总纲、章纲、人物，以及光标前后的正文。角色记在设置里：称呼、职责，以及已经接好的一路模型。自定义接口可以指定哪一家、哪一个模型。

## 检查

`npm run check` 跑类型检查、ESLint 和测试。测试盯住密钥不进补丁、本地地址限制、旧书迁移，以及正文保存不改目录。界面点击还没有自动化测试。
