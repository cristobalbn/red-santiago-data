"""Build the ingestion Lambda deployment zip.

Bundles the rsd_ingestion package plus its runtime dependencies (tzdata).
boto3 is excluded because the Lambda runtime provides it. Output is
deterministic (sorted entries, fixed timestamps) so Terraform only redeploys
when code actually changes.

    python scripts/build_ingestion_lambda.py
"""

import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROJECT = ROOT / "ingestion"
OUTPUT = PROJECT / "build" / "lambda.zip"
FIXED_TIME = (2020, 1, 1, 0, 0, 0)


def main() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        target = Path(tmp)
        requirements = target / "requirements.txt"
        subprocess.run(
            ["uv", "export", "--no-dev", "--no-hashes", "--no-emit-project",
             "--frozen", "-o", str(requirements)],
            cwd=PROJECT, check=True, capture_output=True,
        )
        subprocess.run(
            ["uv", "pip", "install", "-q", "-r", str(requirements), "--target", str(target / "pkg"),
             "--python-platform", "aarch64-manylinux2014", "--python-version", "3.13"],
            cwd=PROJECT, check=True,
        )
        sources = [(p, p.relative_to(target / "pkg")) for p in (target / "pkg").rglob("*")]
        src_root = PROJECT / "src"
        sources += [(p, p.relative_to(src_root)) for p in (src_root / "rsd_ingestion").rglob("*")]

        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(OUTPUT, "w", zipfile.ZIP_DEFLATED) as archive:
            for path, arcname in sorted(sources, key=lambda item: item[1].as_posix()):
                if path.is_dir() or "__pycache__" in path.parts or path.suffix == ".pyc":
                    continue
                info = zipfile.ZipInfo(arcname.as_posix(), FIXED_TIME)
                info.external_attr = 0o644 << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(info, path.read_bytes())
    print(f"built {OUTPUT.relative_to(ROOT)} ({OUTPUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    sys.exit(main())
