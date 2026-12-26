#!/usr/bin/env python3
"""Build-time installer: puts every server in servers.json under /opt/servers/<name>.

Dependencies are resolved as of `resolvedBefore`. The servers only pin themselves, so
without a cutoff a rebuild picks up whatever is newest (mcp 2.x breaks most of the
Python ones). Servers run from these directories, never through npx/uvx, so starting
one needs no package index.
"""

import csv
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SERVERS_DIR = Path("/opt/servers")


def run(*cmd, cwd=None):
    result = subprocess.run([str(c) for c in cmd], cwd=cwd, text=True, capture_output=True)
    if result.returncode:
        sys.exit(f"{' '.join(map(str, cmd))} failed:\n{result.stdout}\n{result.stderr}")
    return result.stdout.strip()


def install_server(name, spec, before):
    target = SERVERS_DIR / name
    install = spec["install"]
    if "pip" in install:
        run("uv", "venv", "--python", install.get("python", "3.12"), target)
        run("uv", "pip", "install", "--python", target / "bin/python",
            "--exclude-newer", before, install["pip"])
    else:
        target.mkdir(parents=True)
        run("npm", "install", "--prefix", target, "--before", before,
            "--no-audit", "--no-fund", install["npm"])
    if patch := install.get("patch"):
        path = target / patch["file"]
        text = path.read_text()
        if text.count(patch["old"]) != 1:
            sys.exit(f"{name}: the patch no longer applies to {path}")
        path.write_text(text.replace(patch["old"], patch["new"]))
    print(f"installed {name}", flush=True)


def prepare_data(csv_path, before):
    """Check out the repositories the tasks refer to and build the code executor's venv."""
    for url, sha, path in csv.reader(csv_path.open()):
        run("git", "clone", "--quiet", url, path)
        run("git", "checkout", "--quiet", sha, cwd=path)
        assert run("git", "rev-parse", "HEAD", cwd=path) == sha, path
        print(f"cloned {path}", flush=True)
    run("uv", "sync", "--exclude-newer", before, cwd="/data/repos/mcp_code_executor_workspace")


if __name__ == "__main__":
    config = json.loads(Path(__file__).with_name("servers.json").read_text())
    cutoff = config["resolvedBefore"]
    if sys.argv[1] == "servers":
        with ThreadPoolExecutor(4) as pool:
            jobs = [pool.submit(install_server, name, spec, cutoff)
                    for name, spec in config["servers"].items()]
            for job in jobs:
                job.result()
    else:
        prepare_data(Path("/data/repos/git_submodule_info.csv"), cutoff)
