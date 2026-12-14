import importlib.util
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from PIL import Image

script = Path(__file__).resolve().parents[2] / "bundled/skills/image-gen/scripts/prepare_preview.py"
spec = importlib.util.spec_from_file_location("image_preview", script)
preview = importlib.util.module_from_spec(spec)
with patch.object(sys, "dont_write_bytecode", True):
    spec.loader.exec_module(preview)


class PreviewTests(unittest.TestCase):
    def test_local_cutout_keeps_subject_and_source(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.png"
            output = Path(directory) / "cutout.png"
            image = Image.new("RGB", (16, 16), "lime")
            image.paste("red", (4, 4, 12, 12))
            image.save(source)
            before = source.read_bytes()
            command = [sys.executable, "-B", str(script.with_name("remove_chroma_key.py")),
                       "--input", str(source), "--out", str(output), "--key-color", "#00ff00",
                       "--soft-matte", "--despill"]
            subprocess.run(command, check=True, capture_output=True, timeout=10)
            with Image.open(output) as cutout:
                self.assertEqual(cutout.getpixel((0, 0))[3], 0)
                self.assertEqual(cutout.getpixel((8, 8)), (255, 0, 0, 255))
            self.assertEqual(source.read_bytes(), before)
            saved = output.read_bytes()
            self.assertNotEqual(subprocess.run(command, capture_output=True, timeout=10).returncode, 0)
            self.assertEqual(output.read_bytes(), saved)

    def test_resize_preserves_source_and_flattens_alpha(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.png"
            output = Path(directory) / "preview.jpg"
            Image.new("RGBA", (2048, 1024), (0, 0, 0, 0)).save(source)
            before = source.read_bytes()
            self.assertEqual(preview.prepare_preview(source, output), (1024, 512))
            self.assertEqual(source.read_bytes(), before)
            with Image.open(output) as image:
                self.assertEqual(image.format, "JPEG")
                self.assertEqual(image.getpixel((0, 0)), (255, 255, 255))
            saved = output.read_bytes()
            with self.assertRaises(FileExistsError):
                preview.prepare_preview(source, output)
            self.assertEqual(saved, output.read_bytes())

    def test_small_image_and_exif_orientation(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.jpg"
            exif = Image.Exif()
            exif[274] = 6
            Image.new("RGB", (40, 20), "red").save(source, exif=exif)
            self.assertEqual(preview.prepare_preview(source, Path(directory) / "preview.jpg"), (20, 40))
            with self.assertRaises(FileExistsError):
                preview.prepare_preview(source, source)

    def test_invalid_input_and_output(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "missing.png"
            output = Path(directory) / "preview.jpg"
            with self.assertRaises(FileNotFoundError):
                preview.prepare_preview(source, output)
            source.write_bytes(b"not an image")
            with self.assertRaises(OSError):
                preview.prepare_preview(source, output)
            self.assertFalse(output.exists())
            with self.assertRaises(ValueError):
                preview.prepare_preview(source, source)


if __name__ == "__main__":
    unittest.main()
