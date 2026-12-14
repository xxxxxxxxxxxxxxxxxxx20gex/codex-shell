# 参数与验证边界

自动路由以 [image_gen.py](../scripts/image_gen.py) 中的型号集合为准，不据型号名称、目录可见性或后缀推断账户权限、价格和质量。调用见 [CLI](cli.md) 和 [协议](protocols.md)。

历史样本仅验证过 `gpt-image-2` 的 Images 文生图、`gpt-image-2.5` 的 Chat 文生图及其与 `gpt-image-2.5-vip` 的 Chat 单参考图。不能据此推断当前服务状态。请求尺寸可能与返回尺寸不同，以成图解码结果为准。

| 概念 | 当前脚本处理 | 使用边界 |
| --- | --- | --- |
| prompt | 文本或 UTF-8 文件 | Chat 转为 messages 中的 text |
| model | 原样传入 | 自动路由基于已整理的型号集合，未知型号报错 |
| size | Images 文生图与编辑请求均发送，默认1024x1024 | Chat拒绝此参数；实际支持与像素需按型号核实 |
| quality | Images 支持low/medium/high/auto，默认low | Chat不做推测性映射 |
| n | Images固定为1 | 不提供多张数量参数；Chat提示词也应要求一张 |
| 图片输入 | Chat image_url 中的真实文件Base64 | 单参考图已实测，多图未实测 |
| Images 编辑输入 | multipart 单图 `image`、多图 `image[]` | 请求路径已实现；真实编辑与多图效果未验收 |
| mask | [CLI 拒绝该参数](cli.md#images-文生图与编辑参数) | 不支持局部遮罩编辑 |
| 返回编码 | Images URL/Base64；Chat单个Markdown图片链接 | 不保证能解析所有服务商变体 |
| output_format / compression | 未暴露 | 当前验证并保存PNG，不宣称支持JPEG/WebP参数 |
| background / moderation等 | 未暴露 | 不从其他 API 推断本渠道参数 |

PNG 不一定有透明通道。纯色背景可做[离线抠图](cli.md#本地透明处理)，不代表渠道支持原生透明输出。
