import json
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest

from mcp_atlas.sandbox import TOKEN_VAR

HERE = Path(__file__).parent
TOKEN = "test-token"


@pytest.fixture(scope="session")
def gateway(tmp_path_factory):
    """The URL of a real gateway serving toy_server.py as `calculator`, plus a broken server."""
    config = tmp_path_factory.mktemp("gateway") / "servers.json"
    config.write_text(json.dumps({"servers": {
        "calculator": {
            "command": sys.executable,
            "args": [str(HERE / "toy_server.py")],
            "argOverrides": {"echo": {"loud": True}},
        },
        "whois": {"command": sys.executable, "args": ["-c", "raise SystemExit(1)"]},
    }}))
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    process = subprocess.Popen(
        [Path(sys.executable).with_name("atlas-gateway"), "serve", config, "--port", str(port)],
        env=os.environ | {TOKEN_VAR: TOKEN},
    )
    url = f"http://127.0.0.1:{port}"
    for _ in range(100):
        try:
            httpx.get(f"{url}/health", trust_env=False)
            break
        except httpx.TransportError:
            time.sleep(0.1)
    yield url
    process.terminate()
    process.wait(10)


@pytest.fixture(autouse=True)
def gateway_token(monkeypatch):
    monkeypatch.setenv(TOKEN_VAR, TOKEN)
