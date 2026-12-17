# 架构

Shasha Writer 是一本放在自己电脑上的长篇写作台。

这一支从空历史重写。窗口是 MyGo 自己画的。改稿用 Eino 的 ChatModel，密钥留在本机，界面只看到脱敏结果。

```text
MyGo 窗口          main.go
    ├─ 书库         internal/library    读、写、迁旧稿
    ├─ 设置         internal/settings   协议和密钥分开
    └─ 一次改稿     internal/chat       四条协议、停下、看图、脱敏
```

书仍在应用数据目录的 `books/` 里，和 `electron` 分支同一份。macOS 上是 `~/Library/Application Support/shasha-writer/books`。`SHASHA_BOOKS_ROOT` 可以改这个目录。只改正文时，写这一章的 `.md`，不改 `book.json`，也不改 `index.json`。

模型地址、协议和模型名写在旁边的 `home/shasha-settings.json`。角色也写在这个文件的 `roles` 里。密钥写在 `home/.credentials.yaml`，窗口只看到脱敏结果。`SHASHA_HOME` 可以改这个目录。四条协议都会按各自的格式发出去：OpenAI 补全、OpenAI 响应、Claude、Gemini。官方目录只负责把协议、地址和模型填进表单，记下之后才保存。本机模型列表同样只填表单。

窗口左边是书和章节，中间写正文，最右边是对话。设置打开时盖住正文和对话。正文是富文本编辑器，章节文件仍是原来的纯文本，不加标记。设置分成模型、目录、角色、外观和语言。外观和语言还空着。总纲写入 `outline.md`，章纲写入这一章的 `.beat.md`。只改正文、总纲或章纲时，不改 `index.json`。人物在窗口里只读。改选中的文字时可以带一张参考图；这个模型不能看图时，这一轮不会发出去。对话里写 `@称呼`，就用角色的交代，也可以改用这个角色自己的模型。说的话和回复留在右边这一栏，采用后才进正文。

接着写接在章末。选中一段再改，采用时只换那一段；这段如果已经变了，就不换。停下之后，已经到达的半截留在下面对照，并按 Markdown 显示。采用后才进正文，保存后才落盘。

上一版是 Electron 窗口加 DeepSeek Harness，代码在 `electron` 分支。
