"""Running an agent harness on one task.

A harness is any command. It runs in an empty directory with:

  stdin                 the task prompt
  ATLAS_PROMPT_FILE     the same prompt, as a file
  ATLAS_MCP_CONFIG      JSON file with the usual {"mcpServers": {name: {"type": "http", "url"}}}
  ATLAS_MODEL           the --model argument
  ATLAS_ARTIFACTS_DIR   a directory kept with the results, for transcripts and the like

It prints its final answer to stdout and exits 0. Any other exit status means the run
failed for reasons other than the agent's ability, and it is retried on the next `atlas run`.
If it writes usage.json to the artifacts directory, that is copied into the result.
"""

import asyncio
import json
import os
import signal
import tempfile
from pathlib import Path

from .tasks import ROOT

HARNESSES_DIR = ROOT / "harnesses"


def builtin_harnesses():
    return sorted(path.parent.name for path in HARNESSES_DIR.glob("*/run"))


def check_installed(harness):
    package = HARNESSES_DIR / harness / "package.json"
    if package.exists() and not (package.parent / "node_modules").exists():
        raise SystemExit(f"Install the {harness} harness first: npm ci --prefix harnesses/{harness}")


def resolve(harness):
    """A built-in harness's name, or else a shell command."""
    if harness in builtin_harnesses():
        return [str(HARNESSES_DIR / harness / "run")]
    return ["sh", "-c", harness]


async def run_harness(harness, prompt, mcp_config, model, artifacts, timeout):
    """Returns the outcome as {status, answer, error?}."""
    artifacts.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="atlas-") as tmp:
        prompt_file = Path(tmp, "prompt.txt")
        prompt_file.write_text(prompt)
        config_file = Path(tmp, "mcp.json")
        config_file.write_text(json.dumps(mcp_config, indent=2))
        workdir = Path(tmp, "work")
        workdir.mkdir()
        with prompt_file.open() as stdin, (artifacts / "stderr.log").open("w") as stderr:
            process = await asyncio.create_subprocess_exec(
                *resolve(harness),
                cwd=workdir,
                env=os.environ | {
                    "ATLAS_PROMPT_FILE": str(prompt_file),
                    "ATLAS_MCP_CONFIG": str(config_file),
                    "ATLAS_MODEL": model,
                    "ATLAS_ARTIFACTS_DIR": str(artifacts),
                },
                stdin=stdin,
                stdout=asyncio.subprocess.PIPE,
                stderr=stderr,
                start_new_session=True,
            )
        try:
            stdout, _ = await asyncio.wait_for(process.communicate(), timeout)
        except TimeoutError:
            return {"status": "timeout", "answer": ""}
        finally:
            # The whole group, so that a harness's children don't outlive it.
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            await process.wait()
    answer = stdout.decode(errors="replace").strip()
    if process.returncode == 0:
        return {"status": "completed", "answer": answer}
    log = (artifacts / "stderr.log").read_text(errors="replace").strip().splitlines()
    error = f"exit status {process.returncode}: {log[-1][:300] if log else 'no output on stderr'}"
    return {"status": "harness_error", "answer": answer, "error": error}
