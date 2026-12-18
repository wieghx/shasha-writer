# Shasha Writer

放在自己电脑上的长篇写作台。这一支用 MyGo 做窗口，用 Eino 做模型调用。

```shell
go test ./...
go tool mygo dev
```

推送到 `main` 时，GitHub Actions 跑同样的测试，并交叉编译 macOS、Windows 和 Linux。

窗口能改原来的书。正文用富文本写，存下来仍是原来的纯文本。可以接着写，也可以选中一段再改，写的时候可以停下。新文字按 Markdown 对照，采用、再保存，才落盘。可以改总纲和章纲，贴一张参考图，用 `@称呼` 叫角色。最右边是对话。设置里能记下四种协议，也都能发出去：OpenAI 补全、OpenAI 响应、Claude、Gemini。上一版 Electron 和 DeepSeek Harness 在 [`electron`](https://github.com/wieghx/shasha-writer/tree/electron) 分支。
