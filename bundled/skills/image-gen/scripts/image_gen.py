"""Generate or edit one image using a configured Images or Chat endpoint."""

import argparse
import base64
import io
import json
import math
import os
import re
from pathlib import Path
import sys
import time
from contextlib import ExitStack

import httpx
from PIL import Image


def legacy_api(model, editing):
    # Preserve automatic routing only for installations using the original key.
    if model in {"gpt-image-2.5", "gpt-image-2.5-vip", "chatgpt-image-latest", "gpt-image-2-count", "gpt-image-2-exact", "gpt-image-2.5-prism", "gpt-image2", "gpt-image-2-free"}:
        return "chat"
    if model in {"gpt-image-1", "gpt-image-1-vip", "gpt-image-1.5", "gpt-image-2", "gpt-image-2-1k", "gpt-image-2.5-1k"}:
        return "images"
    if model in {"gpt-image-2-vip", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst"}:
        if editing:
            raise ValueError("该模型未配置参考图编辑接口。")
        return "images"
    raise ValueError("请核对模型协议后指定 --api images 或 --api chat。")


MARKDOWN_IMAGE = re.compile(r"!\[[^\]\r\n]*\]\(((?:https://|data:image/)[^\s<>()]+(?:\([^\s<>()]*\)[^\s<>()]*)*)\)")


def chat_image_url(message):
    invalid = "未收到单张可识别的 Chat 图片。"
    if not isinstance(message, dict):
        raise ValueError(invalid)
    images = message.get("images") or []
    if not isinstance(images, list):
        raise ValueError(invalid)
    content = message.get("content")
    parts = list(images)
    texts = []
    if isinstance(content, str):
        texts.append(content)
    elif isinstance(content, list):
        for part in content:
            if not isinstance(part, dict):
                raise ValueError(invalid)
            if part.get("type") == "image_url":
                parts.append(part)
            elif isinstance(part.get("text"), str):
                texts.append(part["text"])

    urls = set()
    for part in parts:
        image = part.get("image_url") if isinstance(part, dict) else None
        url = image.get("url") if isinstance(image, dict) else image
        if not isinstance(url, str) or not url.strip():
            raise ValueError(invalid)
        urls.add(url.strip())
    for text in texts:
        urls.update(MARKDOWN_IMAGE.findall(text))
        if not parts and MARKDOWN_IMAGE.sub("", text).strip():
            raise ValueError(invalid)
    if len(urls) != 1:
        raise ValueError(invalid)
    return urls.pop()


def image_item(result, api):
    if not isinstance(result, dict):
        raise ValueError("生图响应不是 JSON 对象。")
    if api == "chat":
        choices = result.get("choices", [])
        if (not isinstance(choices, list) or len(choices) != 1 or not isinstance(choices[0], dict)
                or choices[0].get("finish_reason") in ("length", "content_filter")):
            raise ValueError("Expected one complete Chat image response.")
        return {"url": chat_image_url(choices[0].get("message"))}
    items = result.get("data")
    if not isinstance(items, list) or len(items) != 1 or not isinstance(items[0], dict):
        raise ValueError("Expected exactly one image in response.data.")
    return items[0]


def read_group(prefix, fields):
    # Read credentials and their destination together, never from separate layers.
    values = {field: os.environ.get(prefix + field, "").strip() for field in fields}
    if any(values.values()) or sys.platform != "win32":
        return values
    import winreg

    # Existing desktop processes may not inherit subsequently configured values.
    for hive, path in (
        (winreg.HKEY_CURRENT_USER, r"Environment"),
        (winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
    ):
        try:
            with winreg.OpenKey(hive, path) as registry_key:
                for field in fields:
                    try:
                        value, kind = winreg.QueryValueEx(registry_key, prefix + field)
                    except FileNotFoundError:
                        continue
                    if kind in (winreg.REG_SZ, winreg.REG_EXPAND_SZ) and isinstance(value, str):
                        if kind == winreg.REG_EXPAND_SZ:
                            value = winreg.ExpandEnvironmentStrings(value)
                        values[field] = value.strip()
        except FileNotFoundError:
            continue
        except OSError:
            raise ValueError(f"无法读取 Windows 环境变量 {prefix}*；请检查注册表读取权限。") from None
        if any(values.values()):
            break
    return values


def load_connection(profile=None, model=None, api="auto", editing=False):
    if profile is not None and not re.fullmatch(r"[a-zA-Z0-9_]{1,40}", profile):
        raise ValueError("渠道名限 1–40 个字母、数字或下划线。")
    prefix = f"IMAGE_GEN_{profile.upper()}_" if profile else "IMAGE_GEN_"
    config = read_group(prefix, ("API_KEY", "BASE_URL", "MODEL", "API"))
    legacy = not profile and not any(config.values())
    if legacy:
        # Original installations could set a custom URL separately from the key.
        config = read_group("TUZI_", ("API_KEY",))
        config["BASE_URL"] = read_group("TUZI_", ("BASE_URL",))["BASE_URL"] or "https://api.tu-zi.com/v1"
        config["MODEL"] = "gpt-image-2.5"
    key, base_url = config["API_KEY"], config["BASE_URL"].rstrip("/")
    if not key or not base_url:
        raise ValueError(f"请在同一组环境变量中配置 {prefix}API_KEY 和 {prefix}BASE_URL。")
    if not re.fullmatch(r"[!-~]+", key):
        raise ValueError("生图密钥格式无效。")
    try:
        url = httpx.URL(base_url)
    except httpx.InvalidURL:
        raise ValueError("生图地址无效。") from None
    if (url.scheme != "https" or not url.host or url.userinfo or "?" in base_url or "#" in base_url
            or url.path.endswith(("/images/generations", "/images/edits", "/chat/completions"))):
        raise ValueError("请填写 HTTPS API 根地址，不含账号密码、查询参数、片段或具体接口。")
    model = (config["MODEL"] if model is None else model).strip()
    if not model:
        raise ValueError(f"请配置 {prefix}MODEL 或指定 --model。")
    if api == "auto":
        api = legacy_api(model, editing) if legacy else (config["API"].lower() or "images")
    if api not in ("images", "chat"):
        raise ValueError(f"{prefix}API 只支持 images 或 chat。")
    return key, base_url, model, api, legacy


def check_response(response):
    if response.is_success:
        return
    # Never persist arbitrary gateway error bodies, which can echo credentials and images.
    detail = ""
    if b"wrong_endpoint_for_model" in response.content:
        detail = "：wrong_endpoint_for_model，请核对 Images/Chat 协议，不是环境变量缺失。"
    elif response.status_code in (401, 403):
        detail = "：请核对渠道密钥和模型权限。"
    elif response.status_code == 429:
        detail = "：请检查渠道限流或额度。"
    raise ValueError(f"HTTP {response.status_code}{detail}")


def image_bytes(client, item):
    if item.get("b64_json"):
        return base64.b64decode(item["b64_json"], validate=True), "b64_json"
    value = item.get("url")
    if not isinstance(value, str) or not value:
        raise ValueError("响应缺少图片数据或下载地址。")
    if value.startswith("data:image/"):
        header, _, data = value.partition(",")
        if not header.endswith(";base64"):
            raise ValueError("不支持的图片编码。")
        return base64.b64decode(data, validate=True), "data_url"
    url = httpx.URL(value)
    for _ in range(4):
        if url.scheme != "https" or not url.host or url.userinfo:
            raise ValueError("图片下载地址必须使用 HTTPS 且不含凭据。")
        response = client.get(url, follow_redirects=False)
        if response.has_redirect_location:
            url = url.join(response.headers["location"])
            continue
        check_response(response)
        return response.content, "url"
    raise ValueError("图片下载重定向次数过多。")


def record_json(record, key):
    def redact(value):
        if isinstance(value, str):
            return value.replace(key, "[REDACTED]")
        if isinstance(value, dict):
            return {name: redact(item) for name, item in value.items()}
        if isinstance(value, list):
            return [redact(item) for item in value]
        return value

    return json.dumps(redact(record), ensure_ascii=False, indent=2)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--prompt")
    source.add_argument("--prompt-file", type=Path)
    parser.add_argument("--image", type=Path, action="append", default=[], help="Repeat for multiple reference images.")
    parser.add_argument("--mask", help=argparse.SUPPRESS)
    parser.add_argument("--profile", help="Use IMAGE_GEN_<PROFILE>_* instead of the default image channel.")
    parser.add_argument("--model", help="Override the channel's model ID.")
    parser.add_argument("--api", choices=["auto", "images", "chat"], default="auto")
    parser.add_argument("--size", help="Images only; omitted unless requested.")
    parser.add_argument("--quality", help="Images only; use the channel's supported quality value.")
    parser.add_argument("--out", type=Path, required=True, help="New PNG output path; never overwritten.")
    parser.add_argument("--timeout", type=float, default=300)
    args = parser.parse_args()
    if args.mask is not None:
        parser.error("暂不支持 --mask 遮罩编辑，未发送请求。")
    prompt = args.prompt if args.prompt is not None else args.prompt_file.read_text(encoding="utf-8-sig")
    if not prompt.strip():
        raise ValueError("Prompt must not be empty.")
    if not math.isfinite(args.timeout) or args.timeout <= 0:
        raise ValueError("Timeout must be positive.")
    if args.out.suffix.lower() != ".png":
        raise ValueError("Output must use the .png extension.")
    record_path = args.out.with_suffix(".json")
    if args.out.exists() or record_path.exists():
        raise ValueError("Output image or record already exists; choose a new --out path.")
    key, base_url, model, api, legacy = load_connection(args.profile, args.model, args.api, bool(args.image))
    if api == "chat" and (args.size is not None or args.quality is not None):
        raise ValueError("Chat size/quality parameters are unverified. Omit --size/--quality; describe framing in the prompt (not an exact-size guarantee).")
    content = [{"type": "text", "text": prompt}]
    for path in args.image:
        with Image.open(path) as reference:
            reference.verify()
            if api == "chat":
                mime = Image.MIME[reference.format]
                encoded = base64.b64encode(path.read_bytes()).decode("ascii")
                content.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{encoded}"}})
    args.out.parent.mkdir(parents=True, exist_ok=True)
    if api == "chat":
        endpoint = "/chat/completions"
        payload = {"model": model, "stream": False, "messages": [{"role": "user", "content": content}]}
        parameters = {"model": model, "stream": False, "prompt": prompt}
    else:
        endpoint = "/images/edits" if args.image else "/images/generations"
        payload = {"model": model, "prompt": prompt, "n": 1}
        if args.size or legacy:
            payload["size"] = args.size or "1024x1024"
        if args.quality or legacy:
            payload["quality"] = args.quality or "low"
        parameters = payload
    record = {"endpoint": base_url + endpoint, "api": api, "parameters": parameters, "input_images": [str(p.resolve()) for p in args.image], "mask": None, "status": "started"}
    # Reserve the record before a potentially billable request; never retry POSTs.
    with record_path.open("x", encoding="utf-8") as handle:
        handle.write(record_json(record, key))
    started = time.monotonic()
    try:
        with httpx.Client(timeout=httpx.Timeout(args.timeout, connect=30), follow_redirects=False) as client, ExitStack() as stack:
            headers = {"Authorization": "Bearer " + key}
            if api == "images" and args.image:
                field = "image" if len(args.image) == 1 else "image[]"
                files = [(field, (p.name, stack.enter_context(p.open("rb")))) for p in args.image]
                response = client.post(base_url + endpoint, headers=headers, data={k: str(v) for k, v in payload.items()}, files=files)
            else:
                response = client.post(base_url + endpoint, headers=headers, json=payload)
            check_response(response)
            result = response.json()
            data, record["response_format"] = image_bytes(client, image_item(result, api))
            with Image.open(io.BytesIO(data)) as generated:
                generated.load()
                record["actual_size"] = list(generated.size)
                record["source_format"] = generated.format
                with args.out.open("xb") as handle:
                    generated.save(handle, format="PNG")
            record.update(status="succeeded", output=str(args.out.resolve()), usage=result.get("usage"), request_id=response.headers.get("x-request-id"))
    except Exception as error:
        detail = type(error).__name__ if isinstance(error, (httpx.HTTPError, httpx.InvalidURL)) else str(error)
        record.update(status="failed_or_unknown", error=detail.replace(key, "[REDACTED]"))
        raise ValueError(record["error"]) from None
    finally:
        record["elapsed_seconds"] = round(time.monotonic() - started, 2)
        record_path.write_text(record_json(record, key), encoding="utf-8")
    print(json.dumps({"status": record["status"], "image": record["output"], "size": record["actual_size"], "elapsed_seconds": record["elapsed_seconds"]}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"ERROR: {error}", file=sys.stderr)
        print("No automatic retry. If the request was sent, check provider billing before resubmitting.", file=sys.stderr)
        sys.exit(1)


