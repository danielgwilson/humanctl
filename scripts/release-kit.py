"""Build the downloadable kit offline from an already reviewed npm archive."""
import hashlib
import json
from pathlib import Path
import re
from zipfile import ZipFile, ZipInfo


def sha(data):
    return hashlib.sha256(data).hexdigest()


def build(root):
    version = json.loads((root / "package.json").read_text())["version"]
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
        raise ValueError("Expected a stable release")
    name = "humanctl-" + version
    out = root / "output"
    release = root / "release"
    archive = name + ".tgz"
    tar = (out / archive).read_bytes()
    expected = (release / (version + ".sha256")).read_text().strip()
    if expected != f"{sha(tar)}  {archive}":
        raise ValueError("The package does not match the reviewed SHA-256")
    guide = (release / "START-HERE.md").read_text().replace("@VERSION@", version).encode()
    notes = (release / (version + ".md")).read_text().strip()
    if not notes or archive.encode() not in guide:
        raise ValueError("Review the release notes and installation steps")
    files = {"START-HERE.md": guide, archive: tar}
    files["SHA256SUMS"] = "".join(f"{sha(data)}  {file}\n" for file, data in files.items()).encode()
    zipname = name + ".zip"
    # Fixed timestamps, permissions, order and uncompressed entries for byte-identical kits.
    with ZipFile(out / zipname, "w") as kit:
        for file, data in files.items():
            item = ZipInfo(f"{name}/{file}")
            item.create_system = 3
            item.external_attr = 0o100644 << 16
            kit.writestr(item, data)
    checksum = sha((out / zipname).read_bytes())
    (out / "release-notes.md").write_text(
        f"{notes}\n\n## SHA-256\n\n```text\n{expected}\n{checksum}  {zipname}\n```\n"
    )
    print(f"{checksum}  {zipname}")


if __name__ == "__main__":
    build(Path.cwd())
