"""The dataset, and which of its tasks can run without API keys.

A task belongs to:
  keyfree  if its reference solution calls only key-free servers. Its other enabled tools
           may include ones from servers that need keys; those are removed.
  strict   if every tool it enables is key-free, so nothing had to be removed. A subset
           of keyfree.
"""

import ast
import hashlib
import json
import os
from dataclasses import dataclass
from pathlib import Path

import httpx
import pyarrow.parquet

ROOT = Path(__file__).resolve().parents[2]
SERVERS_JSON = ROOT / "sandbox" / "servers.json"

DATASET_REVISION = "8c563b55d7c967755f474299848049834d624617"
DATASET_SHA256 = "2d7bc052f14cbcb3b8294293481053f7111d256f9c9deaa96f3ff632d19958d0"
DATASET_URL = (
    "https://huggingface.co/datasets/ScaleAI/MCP-Atlas/resolve/"
    f"{DATASET_REVISION}/MCP-Atlas.parquet"
)
SUITES = ("keyfree", "strict")


@dataclass(frozen=True)
class Task:
    id: str
    prompt: str
    tools: list[str]  # "<server>_<tool>"
    claims: list[str]
    reference: list[dict]  # the dataset's solution, as chat messages
    strict: bool


def keyfree_servers():
    return set(json.loads(SERVERS_JSON.read_text())["servers"])


def server_of(tool):
    return tool.partition("_")[0]


def parse_list(text):
    """The dataset stores lists as JSON in some rows and as Python literals in others."""
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return ast.literal_eval(text)


def parse_task(row, servers):
    """Turn a dataset row into a Task, or None if it needs an API key."""
    reference = json.loads(row["TRAJECTORY"])
    used = {
        call["function"]["name"]
        for message in reference
        for call in message.get("tool_calls") or []
    }
    if not {server_of(tool) for tool in used} <= servers:
        return None
    enabled = [t if isinstance(t, str) else t["name"] for t in parse_list(row["ENABLED_TOOLS"])]
    tools = [tool for tool in enabled if server_of(tool) in servers]
    return Task(
        id=row["TASK"],
        prompt=row["PROMPT"],
        tools=tools,
        claims=[claim.strip() for claim in parse_list(row["GTFA_CLAIMS"])],
        reference=reference,
        strict=len(tools) == len(enabled),
    )


def dataset_path():
    """Download the pinned dataset revision on first use."""
    cache = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "mcp-atlas"
    path = cache / f"{DATASET_REVISION}.parquet"
    if not path.exists():
        response = httpx.get(DATASET_URL, follow_redirects=True, timeout=120)
        response.raise_for_status()
        if hashlib.sha256(response.content).hexdigest() != DATASET_SHA256:
            raise RuntimeError(f"{DATASET_URL} does not match its expected checksum")
        cache.mkdir(parents=True, exist_ok=True)
        partial = path.with_suffix(".partial")
        partial.write_bytes(response.content)
        partial.rename(path)
    return path


def load_tasks(suite="keyfree", dataset=None):
    """`dataset` is a local .jsonl or .parquet file with the published dataset's columns."""
    path = Path(dataset) if dataset else dataset_path()
    if path.suffix == ".jsonl":
        rows = [json.loads(line) for line in path.read_text().splitlines()]
    else:
        rows = pyarrow.parquet.read_table(path).to_pylist()
    servers = keyfree_servers()
    tasks = [task for row in rows if (task := parse_task(row, servers))]
    return [task for task in tasks if task.strict] if suite == "strict" else tasks
