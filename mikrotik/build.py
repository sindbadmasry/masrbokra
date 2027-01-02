#!/usr/bin/env python3
"""يجمع src/*.rsc في ملف تركيب واحد install.rsc (بنفس صيغة export في RouterOS)."""
from pathlib import Path
D = Path(__file__).resolve().parent


def quote(text):
    out = []
    for line in text.strip("\n").split("\n"):
        out.append(line.replace("\\", "\\\\").replace('"', '\\"').replace("$", "\\$"))
    return '"' + "\\r\\\n    \\n".join(out) + '"'


def build():
    parts = [(D / "src/header.rsc").read_text("utf-8")]
    for name in ("mq-tick", "mq-check"):
        src = (D / f"src/{name}.rsc").read_text("utf-8")
        assert src.isascii() and "?" not in src and "\t" not in src
        parts.append(f'/system script add name="{name}" policy=read,write,policy,test source={quote(src)}\n')
    parts.append((D / "src/footer.rsc").read_text("utf-8"))
    return "".join(parts)


if __name__ == "__main__":
    (D / "install.rsc").write_text(build(), "utf-8")
