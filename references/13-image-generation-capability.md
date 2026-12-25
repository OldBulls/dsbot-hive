# 13 · 生图前先探测，再选通道

做封面、照片、正文插图前，先看现有工具，再决定怎么画。下列命令在技能根目录运行，适用于三个桌面系统。

## 一、先做两级探测

1. 运行 `node scripts/probe-image-gen.mjs --json`，看本机已配置的接口、命令行工具和本地服务。
2. 由视觉设计助手检查自己能调用哪些工具。确认工具能**生成图片**，只会看图或描述图片不算。
3. 调用 `list_bots` 读取视觉设计助手当前的模型标识。保留模型标识的宿主前缀，例如 `local-codex-cli/gpt`。只传标识，不传完整配置。读取不到就省略模型参数，脚本会提示「未读取到视觉 Bot 当前模型」。
4. 运行路由，把候选来源、预计质量、选择理由和备选方案告诉用户。脚本只给建议，不切换模型、不试生成图片、不安装服务。

```sh
node scripts/imagegen-route.mjs --assigned-model "DeepSeek" --task cover
node scripts/imagegen-route.mjs --assigned-model "Codex" --task photo --json
node scripts/imagegen-route.mjs --task general --json
```

把示例名换成实际模型。若由程序调用，按参数数组传入，禁止把模型名拼成命令执行。
只有在助手自检确认工具可用后，才能附加下表的参数，可重复使用，同一工具只列一次。

| 已确认的能力 | 追加参数 |
|---|---|
| Gemini 内置生图工具 | `--agent-tool gemini` |
| Codex 内置生图工具 | `--agent-tool codex` |
| 其他生图工具或图像 MCP | `--agent-tool mcp` |

## 二、按顺序选通道

| 条件或例子 | 首选 | 给用户的说明 |
|---|---|---|
| 当前模型能用 Gemini 或 Codex 原生通道 | 沿用当前通道 | 同时可用时优先选当前模型对应的原生工具 |
| 当前模型不匹配，但助手已确认内置 Gemini 或 Codex 生图工具 | 沿用已确认的工具 | 已确认的内置工具排在待核实的订阅和接口之前。无需换模型 |
| 没有已确认的内置工具，有 Gemini 订阅线索或接口 | Gemini 订阅或图像接口 | 已用同厂模型时先核对权益。其他情况建议优先把视觉设计 Bot 切到 Gemini 模型，也可先按脚本建议调用 |
| 只有 Codex 或 OpenAI 图像接口 | Codex 或 OpenAI | 其次可选 Codex 模型。已用同厂模型时，先核对现有接口 |
| 上述都没有，当前是通义千问并已配置百炼 | 同厂商的图像接口 | 核对图像模型、权限和额度。文本模型本身可能不会画图 |
| 当前厂商没有对应配置 | 其他接口、助手图像工具或本地服务 | 先确认来源和数据去向 |
| 所有来源都不可用 | 代码配图 | 明确说明采用模板或代码排版，不能承诺生成写实照片 |

- `qualityCeiling` 只估算本机来源的上限，`qualityTarget` 是本次制作目标。两项都不保证成图效果。
- `channels` 按优先级列出候选和核对方法，`recommended` 给出首选标识，`reason` 说明原因。`agentConfirmed` 只表示助手已确认可调用该工具。
- 用 `switchGuidance` 提示可选切换。用户不想换模型时照常给备选，不替用户改配置。
- `fallback` 是首选失败后的顺序，`fallbackToCode: true` 表示直接做代码配图。另看 `warnings` 和 `steps`。
- 若当前有接口但没有原生工具，仍按表选择。接口密钥只说明已配置，不能反推当前模型，也不保证有权限。

## 三、如何看探测结果

脚本自身不写文件、不调用外部接口，只检查本机命令和回环端口。第三方命令可能自行维护日志或缓存。

- `codex` 分开报告命令、`image_generation` 特性和登录状态。用 `codex features list` 核对开关。登录检测仅取状态，未知或未登录时跳过该命令行通道。不要粘贴登录输出。
- `agy --version` 只提供 Gemini 订阅线索，先确认会员权益、版本与生图工具。批量出图前核对版本是否最新，必要时提醒用户更新。仅装了 `gemini` 命令不能确认生图。
- 本地检查 ComfyUI、A1111 和 Ollama 默认端口 8188、7860 和 11434。端口开放后还要确认服务和模型。仅安装、仅有 Ollama 端口或模型名带 `image` 都不够。
- 接口按下表检查是否配置，绝不打印密钥。新增凭据只走安全录入，不贴聊天，不写进命令或文件示例。

| 来源 | 环境变量名 |
|---|---|
| 谷歌 | `GEMINI_API_KEY`、`GOOGLE_API_KEY` |
| OpenAI、微软云 | `OPENAI_API_KEY`、`AZURE_OPENAI_API_KEY` |
| 阿里百炼、火山方舟 | `DASHSCOPE_API_KEY`、`ARK_API_KEY` |
| Replicate、Stability、fal | `REPLICATE_API_TOKEN`、`STABILITY_API_KEY`、`FAL_KEY` |
| Hugging Face | `HUGGINGFACE_TOKEN`、`HF_TOKEN` |

## 四、质量与验收

- 本机分级是粗估上限。L0 表示未找到来源，L1 表示入门或仅有安装线索，L2 表示常规候选，L3 表示有高档潜力。合并助手自检再决定，不能拿分级当成功凭证。
- 普通配图先用中档。封面、首图、精准中文大字、对外重点图用高档，先画底图，再排字。写实照片核对光线、材质和人物细节。任务类型只影响制作建议。
- 先在原来源内升档，订阅可细化提示词并分步生成，接口可改用更高质量的图像模型，本地可调整步数与分辨率。五张以上先做低档试版，只精修选中的构图。
- **测试生图前先问用户**，说清费用、额度和外发内容。用户同意后先试一张，确认文件能打开、大小和尺寸正确，放大核对文字和细节。换来源重新确认，未验通前不批量出图。

## 五、没有可用通道时

复制 `templates/poster-starter/` 到自己的项目，修改标题、数字和结论，再在副本目录运行下列命令。网页检查与截图优先用 ego-lite。离线批量出图只接受独立 chrome-headless-shell，用 WB_CHROME_PATH 或 --chrome 指定可信安装的绝对路径。缺失时保留模板，禁止回退到桌面浏览器。

```sh
node render-2x.mjs --input card-3x4.html --output card.png --width 1080 --height 1440
node render-2x.mjs --input cover-16x9.html --output cover.png --width 1920 --height 1080
```

若需要智能生图，优先核对已有订阅或助手工具，其次启用已有本地工作流。确有需要再评估接口，无需先购买服务。如需先确定构图配色或受控提示词，按需查阅[分册 43](43-visual-inspiration.md)（仅输出订阅制生图需求对象，不绕过本分册会员核验）。
