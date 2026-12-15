# 生图配置与调用

## 渠道配置

按中转站提供的接口信息设置环境变量。只使用生图专用密钥，不把它放进提示词、命令参数或文件。

| 默认渠道 | 含义 |
| --- | --- |
| `IMAGE_GEN_BASE_URL` | HTTPS API 根地址，包含所需版本或路径前缀，例如 `https://images.example.com/v1`，不含具体接口、查询参数或凭据 |
| `IMAGE_GEN_API_KEY` | 对应地址的 Bearer 密钥 |
| `IMAGE_GEN_MODEL` | 渠道实际模型 ID；也可调用时传 `--model` |
| `IMAGE_GEN_API` | `images`（默认）或 `chat`，可用 `--api` 指定 |

多渠道可将前缀换为 `IMAGE_GEN_<名称>_`。例如 `--profile studio` 只使用 `IMAGE_GEN_STUDIO_BASE_URL`、`IMAGE_GEN_STUDIO_API_KEY`、`IMAGE_GEN_STUDIO_MODEL`、`IMAGE_GEN_STUDIO_API`。名称使用字母、数字或下划线。不要只替换地址继续使用另一站的密钥。

每组变量放在同一层：按进程、Windows 用户、Windows 系统的顺序使用首个有配置的层，不跨组补齐。进程已继承旧值时，修改后重启应用。

## 调用

Python 3.11+，依赖见 `scripts/requirements.txt`。在任务目录执行，`$skillDir` 为本技能根目录。以下是独立示例，按任务选用：

```powershell
$script = Join-Path $skillDir 'scripts/image_gen.py'
python $script --prompt '清晨湖面，一叶白帆，横构图' --out ./lake.png
python $script --profile studio --image ./sketch.png --prompt-file ./brief.txt --out ./scene.png
```

- `images`：无图请求 `/images/generations`，有图请求 `/images/edits`，单图字段 `image`、多图 `image[]`。需要时指定 `--size` 和 `--quality`。返回一项 `data`，包含 `b64_json` 或 `url`。
- `chat`：请求非流式 `/chat/completions`，参考图作为 `image_url` 传入。比例写入提示词，不传尺寸和质量参数。返回单张 Markdown 图片、结构化 `image_url` 或 `message.images` 中的单图。

接口、模型和多图支持以所选站点为准。`wrong_endpoint_for_model` 时核对协议；401/403 核对渠道权限。`--timeout` 默认 300 秒；超时或下载失败先核对服务端记录。PNG 和同名 JSON 都不覆盖，JSON 含提示词和输入路径，分享前检查。

## 按需预览

```powershell
python (Join-Path $skillDir 'scripts/prepare_preview.py') ./scene.png --out ./preview.jpg
```

仅将长边不超过 1024px 的 JPEG 用于整体检查，精细文字需检查原图局部。预览失败仍交付已有原图。

## 本地透明处理

纯色背景且主体不含相近颜色时可用，只需 Python 和 Pillow。按实际底色替换示例值，或在四角无遮挡时用 `--auto-key corners` 替代 `--key-color`。

```powershell
python (Join-Path $skillDir 'scripts/remove_chroma_key.py') --input ./source.png --out ./cutout.png --key-color '#00ff00' --soft-matte --despill
```
