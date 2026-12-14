# 命令行说明

示例在任务目录执行，先把 `$skillDir` 设置为当前 `SKILL.md` 所在目录的绝对路径。仅在依赖缺失且已获授权时安装。

```powershell
$imageScript = Join-Path $skillDir 'scripts/image_gen.py'
python -m pip install -r (Join-Path $skillDir 'scripts/requirements.txt')
python $imageScript --model gpt-image-2.5 --prompt-file ./prompt.txt --out ./results/text.png
python $imageScript --model gpt-image-2.5 --image ./reference.png --prompt-file ./prompt.txt --out ./results/reference.png
```

--prompt 与 --prompt-file 必选其一。--image 读取实际本地图片。--api 默认 auto，gpt-image-2.5 和 gpt-image-2.5-vip 自动选择 Chat。多图未实测。
Chat 不接受 --size 或 --quality。Images 文生图与参考图编辑均发送这些参数，默认 1024x1024 和 low；服务是否接受需按型号核实，不能把脚本发送参数当成真实调用验证。
脚本默认型号为 gpt-image-2.5，不设置模型环境变量；--model 可指定其他型号。默认值不会自动追踪渠道最新型号。
--timeout 默认 300 秒，是网络操作超时，不是严格的总耗时上限。
--out 必须是新 PNG 路径，同名 JSON 也不能存在。不自动重试，不自动替换模型。
使用栖舟草图或聊天附件时，先确认附件的真实绝对路径存在并能读取，再将该路径作为 --image 参数；找不到原图应停止，不能省略 --image 改做文生图。生成后核对同名 JSON 的 input_images 是否包含该路径，以及 api/status、尺寸和输出文件；默认直接交付，不额外看图。

## 首次配置

脚本对每项配置依次读取进程环境变量、Windows 用户环境变量、Windows 系统环境变量，使用第一个非空值。无需在提示词或命令参数中重复指定：

| 变量 | 内容 |
| --- | --- |
| TUZI_API_KEY | 兔子渠道密钥 |
| TUZI_BASE_URL | 可选；默认 https://api.tu-zi.com/v1。自定义 HTTPS API 根地址需包含 /v1，不带具体接口后缀 |

只需在 Windows 用户或系统环境变量配置 TUZI_API_KEY，不要把密钥粘贴进对话。进程内缺失时脚本直接读取注册表，无需为新增变量重启栖舟；若进程已继承旧值，该值优先，更新后需重启栖舟或清除当前进程旧值。PowerShell 的 `$env:` 设置仅对当前进程和它后续启动的子进程生效，其他入口启动的栖舟不会继承。脚本不自动加载 .env。
缺密钥或地址格式非法时停止；未配置地址使用默认值。不回读凭据文档或借用聊天渠道。修改地址不代表其他渠道已验证兼容。

## 多张图片与文件命名

不同用途使用不同提示词文件和输出名，例如 product-kv1.png、product-scene.png。
同一主题的变体使用 product-kv1-v2.png 等新文件名，不覆盖原稿。
本脚本一次生成一张；没有 generate、generate-batch 子命令，也没有 --n、--concurrency、--force、--dry-run、--out-dir、--downscale-max-dim。
多张任务按已授权数量逐张调用，失败后不要自动重发。

## Images 文生图与编辑参数

```powershell
python $imageScript --model gpt-image-2 --size 1024x1024 --quality low --prompt-file ./product.txt --out ./results/product.png
```

low 可用于草稿；medium/high/auto 可在用户需要时指定，但本渠道实测范围见 image-api.md。不要把其他文档的 auto/medium 默认值套用到本脚本。
场景、风格、构图和约束都是提示词内容，不是 --style、--composition 等 CLI 参数。

对自动路由表中的 Images 编辑型号，传入参考图会使用 `POST /images/edits` 和 multipart 上传；单图字段为 `image`，多图为 `image[]`：

```powershell
python $imageScript --model gpt-image-2 --image ./reference.png --prompt-file ./edit.txt --out ./results/edit.png
```

上例说明脚本语法，未据此保证当前账号、型号或编辑效果可用；多图编辑尚无真实验收记录。`gpt-image-2.5-flare` 等只登记 Images 文生图的型号在自动路由下拒绝参考图；未知型号需先核实协议，不能自动切换路由试错。

不支持遮罩编辑。传入 `--mask` 会在读取输入文件和渠道配置前退出（退出码 2），不发请求、不创建 PNG 或 JSON。普通请求的 JSON 保留 `mask: null`。旧版记录即使有遮罩路径，也不代表服务端收到过遮罩。

## 保存与检查

输出 PNG 和同名 JSON，JSON 保存参数、提示词、输入路径、实际尺寸、耗时和可用的 usage。
保留原始生成图；若后续确需压缩或缩放，另存衍生文件并检查尺寸，不把缩放结果当作模型原生分辨率。
交付时给出图片路径，按用户要求提供提示词；不要向图片 CDN 发送密钥。网络问题见 [网络排查](codex-network.md)。

## 按需预览

仅在需要视觉检查时运行（不调用生图服务）：

```powershell
python (Join-Path $skillDir 'scripts/prepare_preview.py') ./results/scene.png --out ./results/scene-preview.jpg
```

输出目录必须已存在，目标必须为新的 .jpg/.jpeg 文件。预览使用长边最多 1024px、JPEG quality=80、白色透明背景和 EXIF 方向校正，不放大小图、不覆盖原图。将预览绝对路径传给 view_image；原始 PNG 用于最终展示。预览不保证网关兼容，检查失败不自动重复生图或回传大图。

## 本地透明处理

仅用于单一纯色背景且主体不含相近颜色的图片，需 Python 和 Pillow，不需要密钥。以绿色背景为例：

```powershell
python (Join-Path $skillDir 'scripts/remove_chroma_key.py') --input ./source.png --out ./cutout.png --key-color '#00ff00' --soft-matte --despill
```

按实际底色调整；背景干净且四角无遮挡时也可用 `--auto-key corners` 替换 `--key-color`。另存新文件，检查透明区域及主体边缘。复杂背景不套用此法，不自动重新生成图片。
