import json
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
import runpy
import tempfile
import unittest
from zipfile import ZipFile


class TestKit(unittest.TestCase):
    def test_reproducible_and_refuses_drift(self):
        kit = runpy.run_path(str(Path(__file__).with_name("release-kit.py")))
        with tempfile.TemporaryDirectory() as folder, redirect_stdout(StringIO()):
            root = Path(folder)
            out, notes = root / "output", root / "release"
            out.mkdir()
            notes.mkdir()
            (root / "package.json").write_text(json.dumps({"version": "1.2.3"}))
            (notes / "1.2.3.md").write_text("Release")
            (notes / "START-HERE.md").write_text("Install humanctl-@VERSION@.tgz")
            name = "humanctl-1.2.3"
            archive = name + ".tgz"
            (out / archive).write_bytes(b"package")
            (out / "secret.txt").write_bytes(b"must not be included")
            digest = kit["sha"](b"package")
            (notes / "1.2.3.sha256").write_text(f"{digest}  {archive}\n")
            kit["build"](root)
            z = out / (name + ".zip")
            before = z.read_bytes()
            kit["build"](root)
            self.assertEqual(before, z.read_bytes())
            self.assertIn(kit["sha"](before), (out / "release-notes.md").read_text())
            with ZipFile(z) as files:
                self.assertEqual(files.namelist(), [name + "/" + f for f in ("START-HERE.md", archive, "SHA256SUMS")])
                self.assertEqual(files.read(name + "/" + archive), b"package")
            (out / archive).write_bytes(b"different")
            with self.assertRaises(ValueError):
                kit["build"](root)


if __name__ == "__main__":
    unittest.main()
