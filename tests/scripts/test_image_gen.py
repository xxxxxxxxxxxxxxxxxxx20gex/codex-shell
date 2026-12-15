import base64
import importlib.util
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch

import httpx
from PIL import Image


script = Path(__file__).resolve().parents[2] / "bundled/skills/image-gen/scripts/image_gen.py"
spec = importlib.util.spec_from_file_location("image_gen", script)
skill = importlib.util.module_from_spec(spec)
with patch.object(sys, "dont_write_bytecode", True):
    spec.loader.exec_module(skill)
CONNECTION = {
    "IMAGE_GEN_API_KEY": "test-image-key",
    "IMAGE_GEN_BASE_URL": "https://images.example.test/v1/",
    "IMAGE_GEN_MODEL": "Image/Custom-v2",
}


class ImageSkillTests(unittest.TestCase):
    def setUp(self):
        self.registry = MagicMock()
        self.registry.QueryValueEx.side_effect = FileNotFoundError
        registry_patch = patch.dict(sys.modules, {"winreg": self.registry})
        registry_patch.start()
        self.addCleanup(registry_patch.stop)

    def test_existing_key_keeps_original_default_only_without_generic_config(self):
        with patch.dict(os.environ, {"TUZI_API_KEY": "test-image-key"}, clear=True):
            self.assertEqual(skill.load_connection(), ("test-image-key", "https://api.tu-zi.com/v1", "gpt-image-2.5", "chat", True))
            self.assertEqual(skill.load_connection(model="gpt-image-2", editing=True)[3], "images")
            with self.assertRaisesRegex(ValueError, "参考图"):
                skill.load_connection(model="gpt-image-2.5-flare", editing=True)

    def test_windows_environment_precedence_and_empty_fallback(self):
        for process, user, system, expected in (
            ("process", "user", "system", "process"),
            ("", "user", "system", "user"),
            (" ", " ", "system", "system"),
            ("", None, "system", "system"),
            ("", None, None, ""),
        ):
            def query(handle, name):
                value = user if handle == self.registry.HKEY_CURRENT_USER else system
                if value is None:
                    raise FileNotFoundError
                return value, self.registry.REG_SZ

            self.registry.OpenKey.side_effect = lambda hive, path: unittest.mock.MagicMock(__enter__=lambda _: hive)
            self.registry.QueryValueEx.side_effect = query
            with self.subTest(expected=expected), patch.dict(os.environ, {"IMAGE_GEN_API_KEY": process}, clear=True), patch.object(sys, "platform", "win32"):
                self.assertEqual(skill.read_group("IMAGE_GEN_", ("API_KEY",))["API_KEY"], expected)

    def test_registry_error_is_not_reported_as_missing(self):
        self.registry.QueryValueEx.side_effect = PermissionError
        with patch.dict(os.environ, {}, clear=True), patch.object(sys, "platform", "win32"):
            with self.assertRaisesRegex(ValueError, "读取权限"):
                skill.load_connection()

    def test_system_url_and_key_are_loaded_without_process_values(self):
        self.registry.OpenKey.side_effect = lambda hive, path: MagicMock(__enter__=lambda _: hive)

        def query(handle, name):
            if handle == self.registry.HKEY_CURRENT_USER or name not in CONNECTION:
                raise FileNotFoundError
            return CONNECTION[name], self.registry.REG_SZ

        self.registry.QueryValueEx.side_effect = query
        with patch.dict(os.environ, {}, clear=True), patch.object(sys, "platform", "win32"):
            self.assertEqual(skill.load_connection(), ("test-image-key", "https://images.example.test/v1", "Image/Custom-v2", "images", False))

    def test_request_failure_redacts_registry_key_and_never_retries(self):
        requests = []

        def respond(request):
            requests.append(request)
            raise RuntimeError("transport echoed registry-test-key")

        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "result.png"
            client = httpx.Client(transport=httpx.MockTransport(respond))
            with patch.object(skill, "read_group", return_value={"API_KEY": "registry-test-key", "BASE_URL": "https://images.example.test/v1", "API": "images", "MODEL": "custom"}), \
                    patch.object(sys, "argv", [str(script), "--prompt", "test", "--out", str(output)]), \
                    patch.object(skill.httpx, "Client", return_value=client):
                with self.assertRaises(ValueError) as error:
                    skill.main()
            self.assertNotIn("registry-test-key", str(error.exception))
            self.assertNotIn("registry-test-key", output.with_suffix(".json").read_text(encoding="utf-8"))
            self.assertFalse(output.exists())
            self.assertEqual(len(requests), 1)

    def test_endpoint_error_is_distinct_and_redacted(self):
        response = httpx.Response(400, text='wrong_endpoint_for_model test-image-key')
        with self.assertRaisesRegex(ValueError, "不是环境变量缺失") as error:
            skill.check_response(response)
        self.assertNotIn("test-image-key", str(error.exception))

    def test_connection_uses_only_paired_image_variables(self):
        with patch.dict(os.environ, {**CONNECTION, "OPENAI_API_KEY": "chat-key"}, clear=True):
            self.assertEqual(skill.load_connection()[:2], ("test-image-key", "https://images.example.test/v1"))

    def test_missing_pair_never_reads_legacy_credentials(self):
        for values in ({}, {"CODEX_SHELL_IMAGE_API_KEY": "old-key", "CODEX_SHELL_IMAGE_BASE_URL": "https://old.example.test/v1", "OPENAI_API_KEY": "chat-key"},
                       {"IMAGE_GEN_BASE_URL": "https://images.example.test/v1", "TUZI_API_KEY": "old-key"},
                       {"IMAGE_GEN_API_KEY": "test-image-key", "TUZI_BASE_URL": "https://images.example.test/v1"}):
            with self.subTest(values=list(values)), patch.dict(os.environ, values, clear=True), \
                    patch.object(Path, "open", side_effect=AssertionError("must not read credential files")):
                with self.assertRaisesRegex(ValueError, "IMAGE_GEN_API_KEY.*IMAGE_GEN_BASE_URL"):
                    skill.load_connection()

    def test_rejects_unsafe_base_urls_without_echoing_them(self):
        for url in ("http://images.example.test/v1", "https://user:secret@example.test/v1",
                    "https://example.test/v1?key=secret", "https://example.test/v1#secret", "not-a-url", "https://example.test/v1/images/edits"):
            with self.subTest(url=url), patch.dict(os.environ, {**CONNECTION, "IMAGE_GEN_BASE_URL": url}, clear=True):
                with self.assertRaises(ValueError) as error:
                    skill.load_connection()
                self.assertNotIn("secret", str(error.exception))

    def test_requests_preserve_model_route_and_do_not_send_key_to_cdn(self):
        png = io.BytesIO()
        Image.new("RGB", (2, 2)).save(png, format="PNG")
        for options, model, route in (([], "Image/Custom-v2", "/v1/images/generations"),
                                     (["--api", "chat"], "Image/Custom-v2", "/v1/chat/completions"),
                                     (["--model", "user-choice", "--api", "images"], "user-choice", "/v1/images/generations")):
            requests = []

            def respond(request):
                requests.append(request)
                if request.method == "GET":
                    self.assertNotIn("authorization", request.headers)
                    return httpx.Response(200, content=png.getvalue())
                self.assertEqual(request.url.host, "images.example.test")
                self.assertEqual(request.url.path, route)
                self.assertEqual(request.headers["authorization"], "Bearer test-image-key")
                payload = json.loads(request.content)
                self.assertEqual(payload["model"], model)
                prompt = payload["messages"][0]["content"][0]["text"] if route.endswith("completions") else payload["prompt"]
                self.assertEqual(prompt, "test")
                if route.endswith("completions"):
                    return httpx.Response(200, json={"choices": [{"message": {"content": "![image](https://cdn.example.test/image.png)"}, "finish_reason": "stop"}]})
                self.assertNotIn("size", payload)
                self.assertNotIn("quality", payload)
                return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(png.getvalue()).decode()}]})

            with self.subTest(model=model), tempfile.TemporaryDirectory() as directory:
                output = Path(directory) / "result.png"
                client = httpx.Client(transport=httpx.MockTransport(respond))
                with patch.dict(os.environ, CONNECTION, clear=True), \
                        patch.object(sys, "argv", [str(script), "--prompt", "test", "--out", str(output), *options]), \
                        patch.object(skill.httpx, "Client", return_value=client), patch("sys.stdout", new=io.StringIO()):
                    skill.main()
                self.assertTrue(output.is_file())
                record = output.with_suffix(".json").read_text(encoding="utf-8")
                self.assertNotIn("test-image-key", record)
                self.assertEqual(json.loads(record)["status"], "succeeded")
                self.assertEqual(sum(r.method == "POST" for r in requests), 1)

    def test_mask_is_rejected_before_configuration_files_or_requests(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "results" / "result.png"
            for options in (["--mask", "mask.png"],
                            ["--api", "images", "--image", "source.png", "--mask=mask.png"],
                            ["--api", "chat", "--mask", "mask.png"]):
                argv = [str(script), "--prompt", "test", "--out", str(output), *options]
                with self.subTest(options=options), patch.object(sys, "argv", argv), \
                        patch.object(skill, "load_connection") as load, patch.object(skill.httpx, "Client") as client, \
                        patch.object(Image, "open") as read_image, patch("sys.stderr", new=io.StringIO()) as errors:
                    with self.assertRaises(SystemExit) as error:
                        skill.main()
                    self.assertEqual(error.exception.code, 2)
                    self.assertIn("--mask", errors.getvalue())
                    self.assertNotIn("mask.png", errors.getvalue())
                    read_image.assert_not_called()
                    load.assert_not_called()
                    client.assert_not_called()
                    self.assertEqual(list(Path(directory).iterdir()), [])

    def test_reference_edit_still_uploads_the_original_image(self):
        with tempfile.TemporaryDirectory() as directory:
            reference = Path(directory) / "source.png"
            Image.new("RGB", (2, 2)).save(reference)
            output = Path(directory) / "result.png"
            png = reference.read_bytes()

            def respond(request):
                self.assertEqual(request.url.path, "/v1/images/edits")
                self.assertIn(b'name="image"; filename="source.png"', request.content)
                self.assertIn(png, request.content)
                self.assertNotIn(b'name="mask"', request.content)
                return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(png).decode()}]})

            argv = [str(script), "--model", "gpt-image-2", "--prompt", "test", "--image", str(reference), "--out", str(output)]
            client = httpx.Client(transport=httpx.MockTransport(respond))
            with patch.dict(os.environ, CONNECTION, clear=True), patch.object(sys, "argv", argv), \
                    patch.object(skill.httpx, "Client", return_value=client), patch("sys.stdout", new=io.StringIO()):
                skill.main()
            self.assertTrue(output.is_file())
            self.assertIsNone(json.loads(output.with_suffix(".json").read_text(encoding="utf-8"))["mask"])

    def test_missing_config_does_not_send_request_or_create_output(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "result.png"
            with patch.dict(os.environ, {}, clear=True), \
                    patch.object(sys, "argv", [str(script), "--prompt", "test", "--out", str(output)]), \
                    patch.object(skill.httpx, "Client", side_effect=AssertionError("must not send request")):
                with self.assertRaises(ValueError):
                    skill.main()
            self.assertEqual(list(Path(directory).iterdir()), [])

    def test_named_profile_uploads_only_its_own_inputs_and_decodes_chat_images(self):
        profile = {"IMAGE_GEN_ART_API_KEY": "art-channel-key", "IMAGE_GEN_ART_BASE_URL": "https://art.example.test/proxy/v2/",
                   "IMAGE_GEN_ART_MODEL": "Art-Preview", "IMAGE_GEN_ART_API": "Chat"}
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {**CONNECTION, **profile}, clear=True):
            reference = Path(directory) / "input.png"
            Image.new("RGB", (2, 4)).save(reference)
            encoded = base64.b64encode(reference.read_bytes()).decode()
            part = {"type": "image_url", "image_url": {"url": "data:image/png;base64," + encoded}}
            for field in ("content", "images"):
                requests = []

                def respond(request):
                    requests.append(request)
                    self.assertEqual(str(request.url), "https://art.example.test/proxy/v2/chat/completions")
                    self.assertEqual(request.headers["authorization"], "Bearer art-channel-key")
                    body = json.loads(request.content)
                    self.assertEqual(body["model"], "Art-Preview")
                    self.assertEqual(body["messages"][0]["content"][1], part)
                    return httpx.Response(200, json={"choices": [{"message": {field: [part]}}]})

                output = Path(directory) / f"{field}.png"
                argv = [str(script), "--profile", "art", "--image", str(reference), "--prompt", "test", "--out", str(output)]
                client = httpx.Client(transport=httpx.MockTransport(respond))
                with patch.object(sys, "argv", argv), patch.object(skill.httpx, "Client", return_value=client), patch("sys.stdout", new=io.StringIO()):
                    skill.main()
                self.assertEqual(len(requests), 1)
                with Image.open(output) as result:
                    self.assertEqual(result.size, (2, 4))
                record = output.with_suffix(".json").read_text(encoding="utf-8")
                self.assertNotIn(encoded, record)
                self.assertNotIn("art-channel-key", record)
                self.assertEqual(json.loads(record)["input_images"], [str(reference.resolve())])

    def test_incomplete_profile_never_falls_back_to_other_credentials(self):
        with patch.dict(os.environ, {**CONNECTION, "IMAGE_GEN_ART_BASE_URL": "https://art.example.test/v1", "TUZI_API_KEY": "old-key"}, clear=True):
            for name in ("art", "missing", "bad-name", ""):
                with self.subTest(profile=name), self.assertRaises(ValueError):
                    skill.load_connection(profile=name, model="selected")

    def test_partial_default_never_borrows_system_credentials(self):
        with patch.object(sys, "platform", "win32"), patch.dict(os.environ, {"IMAGE_GEN_BASE_URL": "https://art.example.test/v1"}, clear=True):
            with self.assertRaisesRegex(ValueError, "IMAGE_GEN_API_KEY"):
                skill.load_connection(model="selected")
            self.registry.OpenKey.assert_not_called()

    def test_model_and_protocol_can_be_selected_independently(self):
        with patch.dict(os.environ, {**CONNECTION, "IMAGE_GEN_MODEL": "", "IMAGE_GEN_API": "chat"}, clear=True):
            with self.assertRaisesRegex(ValueError, "IMAGE_GEN_MODEL"):
                skill.load_connection()
            self.assertEqual(skill.load_connection(model="Custom")[2:4], ("Custom", "chat"))
            self.assertEqual(skill.load_connection(model="Custom", api="images")[2:4], ("Custom", "images"))
            os.environ["IMAGE_GEN_API"] = "unsupported"
            with self.assertRaisesRegex(ValueError, "IMAGE_GEN_API"):
                skill.load_connection(model="Custom")

    def test_response_does_not_treat_prose_or_multiple_images_as_one_image(self):
        for content in ("download https://cdn.example.test/a.png", [{"type":"image_url"}] * 2):
            with self.assertRaises(ValueError):
                skill.image_item({"choices": [{"message": {"content": content}}]}, "chat")

    def test_chat_rejects_distinct_images_across_all_fields(self):
        a, b = "https://cdn.example.test/a.png", "https://cdn.example.test/b.png"
        image = {"type": "image_url", "image_url": {"url": a}}
        for message in ({"images": [image], "content": f"![]({b})"},
                        {"content": f"![]({a})![]({b})"},
                        {"content": [image, {"type": "text", "text": f"![]({b})"}]}):
            with self.subTest(message=message), self.assertRaisesRegex(ValueError, "单张"):
                skill.image_item({"choices": [{"message": message}]}, "chat")

    def test_chat_accepts_the_same_image_in_multiple_fields(self):
        url = "https://cdn.example.test/a(1).png"
        image = {"type": "image_url", "image_url": url}
        for content in ([image], f"![preview]({url})"):
            result = {"choices": [{"message": {"images": [image], "content": content}}]}
            self.assertEqual(skill.image_item(result, "chat"), {"url": url})

    def test_download_rejects_insecure_redirect_before_following_it(self):
        calls = []

        def redirect(request):
            calls.append(request)
            return httpx.Response(302, headers={"Location": "http://cdn.example.test/file.png"})

        with httpx.Client(transport=httpx.MockTransport(redirect)) as client:
            with self.assertRaisesRegex(ValueError, "HTTPS"):
                skill.image_bytes(client, {"url": "https://images.example.test/file"})
        self.assertEqual(len(calls), 1)


if __name__ == "__main__":
    unittest.main()
