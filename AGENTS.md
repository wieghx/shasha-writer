# 约定

Shasha Writer 是给长篇小说用的桌面软件。改代码时守住下面这些边界。窗口长什么样写在 `docs/architecture.md`，这条文件只写不能改坏的地方。

## 壳

窗口用 MyGo `v1.0.0-beta.13`。macOS、Windows 和 Linux 是同一份 Go 程序。模块是 `github.com/wieghx/shasha-writer`，Go 1.27.4。应用标识是 `app.shasha.writer`。`mygo.json` 的版本保持 `0.1.0`，改功能时不要顺手改它。

Eino 保持 `github.com/cloudwego/eino v0.9.24`。补全模型用 `eino-ext/components/model/openai v0.1.13`。升级时连 `go.mod` 和调用一起改。Claude 和 Gemini 走仓库里的 HTTP，不用官方 SDK。

窗口用 `mygo.TitleBarHidden`。交通灯还在。`TitleBar().Left` 大于 0 时，左边书单顶部留一条可拖动的空白；`Right` 大于 0 时，右边那一栏留。高度用 `TitleBar().Bottom`。`沙沙` 那一行和章节标题调用 `DragWindow`。测试和全屏里 `TitleBar()` 是零，顶部不留这条空白。

平时窗口是 960×720，最小 640×480。测试用 `ui.NewTester(d.view, 960, 720)`。左边书单宽 232。右边对话宽 240，收起后是 48 宽的「对话」按钮，默认展开。设置打开时盖住正文和对话。工具栏在 960 宽里要完整放下：保存、新章、改这一段、停下、采用、接着写。「大纲」是工具栏下面单独的按钮。

`ui.Current()` 只在界面线程上取。后台先拿到 host，再用 `host.Post` 回来改界面。在点击处理里读正文或选区时用 `ui.Untrack`。测试里 `Tester.Frame` 会把投递的函数跑完。

看界面用 `go tool mygo dev`。窗口标题是 Shasha Writer Dev。`build/` 里的安装包不会跟着这次构建更新。

## 书

书在应用数据目录的 `books/`，和 `electron` 分支同一份。macOS 上是 `~/Library/Application Support/shasha-writer/books`。`SHASHA_BOOKS_ROOT` 可以改这个目录。不要删用户的书，也不要删应用支持目录里的凭据。

一本书是 `index.json`、`book.json`、`outline.md`、`characters.json`，章节在 `chapters/{uuid}.md`，章纲在 `chapters/{uuid}.beat.md`。标识是 UUID。缺了 `index.json` 就是空书库。路径逃出书库的读会拒绝。缺了章节文件，正文是空的。至少留一章，否则是「至少留一章。」。没有 `book.json` 时，旧的 `manuscript.md` 会迁成第一章并写下 `book.json`。

正文用富文本编辑器写，`NoMarkdown: true`。存盘用 `Text.PlainText()`。`Markdown()` 会插空行。章节文件保持原来的纯文本，不加粗和标题标记。

`library.Save` 只写传入的字段。只改正文时写这一章的 `.md`，不改 `book.json`，也不改 `index.json`。总纲写 `outline.md`，章纲写 `.beat.md`。改了章标题才写 `book.json`。

人物在窗口里只读。展示用格式化后的句子。写回 `characters.json` 用原来的卡片。

## 设置

设置里是一条网关，加上最多八个角色。角色可以自带模型名，地址和密钥仍是这一条网关的。多条路由还没定。

`home/shasha-settings.json` 写协议、地址、模型和 `roles`。密钥写在 `home/.credentials.yaml`，键名 `MODEL_API_KEY`，文件权限 `0600`。`SHASHA_HOME` 可以改这个家目录，默认在书库目录旁边。界面只显示脱敏。空密钥表示保留原来的；`ClearKey` 才删。`Patch.Roles` 为 nil 时保留已有角色。记下模型时让 `Roles` 保持 nil。加上或去掉角色会马上保存。

空协议就是 `openai-completions`。四条协议是 `openai-completions`、`openai-responses`、`anthropic-messages`、`google-generative-ai`。地址用 https。http 只给 `localhost` 和 `127.0.0.1`，不放宽到局域网。地址里去掉用户名、密码、哈希、查询和末尾斜线。模型 ID 匹配 `^[A-Za-z0-9_.\-:/]{1,128}$`。

称呼匹配 `^[\p{L}\p{N}_-]{1,16}$`。交代超过 400 个字就截断。不合规范的角色 ID 换成新的 UUID。

官方目录和「读取本机模型」只填表单，记下之后才保存。目录按钮「Claude 官方」是一家网关。协议按钮「Claude」是协议。测试点「Claude」选的是协议。看图能力由 `ProviderForModel` 从模型 ID 推出来，不写进设置。`deepseek-flash` 是 `deepseek-official`，目录里标了看图的是 `catalog-vision`，目录里其余的是 `catalog-blind`，目录外的名字走宽松匹配。

本机列表默认问 `http://127.0.0.1:11434/v1`。本机地址才会再问 Ollama 的 `/api/tags`。列表只出前 24 个，不保存。

外观和语言两页还空着，文案是「壁纸以后从这里选。」和「界面语言以后从这里换。」。更多协议的位置写着「更多接口以后再接。」。这三处等决定后再做。

## 改稿

一次改稿走 Eino 的 ChatModel。补全用 `openai.NewChatModel`，`MaxTokens` 是 4096。另外三条协议在 `internal/chat/wire.go` 里组请求，`Open` 时不连网。密钥不放进 URL。`wireClient` 不跟随重定向。

流式块按增量拼接。`Generate` 把 `chunk.Content` 接在后面，再把全文交给界面。某一家如果在每个块里放累计全文，正文会重复。Gemini 的累计全文还没有吸收。

选中了文字，对话里的「发送」就是改这一段；没有选中就是接着写。接着写接在章末。改这一段只替换那一段，而且那一段必须还是原来的文字，否则提示「正文已经变了，这段没有换。」。采用后才进正文，保存后才落盘。停下时，已经到达的半截留在对照里。没有选中就点「改这一段」，提示「先在正文里选中要改的段落。」。

空的修改要求会变成「改得更顺一点。」。接着写时吩咐是空的，提示词仍是 `ContinuePrompt`，签名保持不变。吩咐不空时，在前面加上「用户说：」。吩咐通过检查之后才清空输入框。参考图只跟修改走。这个模型不能看图时，请求不会发出去，提示「这个角色不能读图。」。图只收 png、jpeg、webp、gif。base64 超过 2_000_000 个字符就是「这张图太大。」。

`@称呼` 取最先出现、而且对得上角色的那一个。同一位置取更长的称呼。称呼后面还是字母、数字、下划线或横线，就不算这个称呼。角色的交代附加在人物说明里。角色自己的模型只替换这一轮的模型名。

右边对话默认开着。来回留在这一栏。模型气泡在写完、而且不是报错时，可以复制、再写一次、采用。再写一次只出现在最后一条，而且当时没在写。复制走剪贴板。测试里不点「复制」，也不点「贴图」：测试进程还没 `App.Run`，剪贴板会 panic；文件对话框会挡住。测试直接设置 `desk.picture`。

这些还没做：插到光标处、回复的多个版本、接着改、改完再发。

换书或换章会先保存，再让进行中的这一轮作废。`show` 里 `dropTurn` 会把 `gen` 加一。

## 文案

界面上的报错是代码里的整句中文，测试用全等比较。改措辞要连测试一起改。密钥、`sk-` 开头的令牌和 `Bearer` 会先脱敏再给界面看。日志和测试输出里不打出密钥。桌面上的 `~/.dsh` 和 `~/.local/bin/dsh` 不是这个应用的家目录。

## 测试

用 `go test ./...`。GitHub Actions 在推送到 `main` 和拉取请求上跑 `gofmt`、`go vet`、`go test ./...`，并用 `CGO_ENABLED=0` 交叉编译 linux/amd64、windows/amd64、darwin/amd64 和 darwin/arm64。`ui.Tester` 的 `Click` 点节点上的整段文字，取树里先出现、而且点得到的那个。工具栏在对话栏前面，所以「采用」和「停下」会点到工具栏。`HasText` 是子串。「接着写。」这句话不会抢走按钮「接着写」。隐藏的 `ui.Show` 分支没有挂上。续写和修改是异步的，测试里用 `Frame` 再短等。

这些按钮和句子要还能点到或还能看见：保存、新章、接着写、改这一段、停下、采用、设置、新书、记下、Claude、外观、语言、模型、大纲、存大纲、角色、加上、目录、DeepSeek、火山方舟、读取本机模型、对话、发送、收起，以及「更多接口以后再接。」「壁纸以后从这里选。」「界面语言以后从这里换。」「已放进正文。」。

## 先不做

- 把加粗、标题写进章节文件。
- 壁纸、界面语言、更多协议。
- 多步 Agent、工具调用。
- 一键生成整本书。
- 工作流市场、蛙币、账号、云同步。
- 漫剧、视频、投稿、会员计费。

这个仓库和 agent-flow 无关。页面、文案、图片和提示词在这个仓库里写。

## 仓库

上一版 Electron 与 DeepSeek Harness 在 `electron` 分支。`main` 不再继续那一版。

`node_modules/`、`dist/`、`build/`、`.mygo/`、`kernel/var/` 留在 Git 之外。golang-skills 不装进这个仓库，也改不了这里的中文报错、短注释和密钥规则。本文件优先。

架构、书在磁盘上的放法、或路线变了，同一笔提交里更新 `docs/`。没有这类变化就别改文档。
