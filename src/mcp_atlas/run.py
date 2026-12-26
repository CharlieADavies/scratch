"""`atlas run`: run a harness over a suite.

results/<run>/run.json             the settings
results/<run>/<task>/result.json   status, answer and counts
results/<run>/<task>/calls.jsonl   every tool call, as logged by the gateway
results/<run>/<task>/artifacts/    whatever the harness saved
"""

import asyncio
import json
import shutil
import time

from . import sandbox
from .harness import check_installed, run_harness
from .tasks import DATASET_REVISION

FINAL = ("completed", "timeout")  # other statuses are retried by the next run


def read_json(path):
    return json.loads(path.read_text()) if path.exists() else None


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")


async def run_task(task, settings, out, sandbox_url):
    task_dir = out / task.id
    shutil.rmtree(task_dir, ignore_errors=True)
    task_dir.mkdir(parents=True)
    result = {"task": task.id, "strict": task.strict, "status": "sandbox_error", "answer": ""}
    started = time.time()
    calls = []
    place = sandbox.existing(sandbox_url) if sandbox_url else sandbox.container(settings["image"])
    try:
        async with (
            place as (url, token),
            sandbox.session(
                url, token, task.tools, settings["max_tool_calls"], settings["tool_timeout"]
            ) as session,
        ):
            result |= await run_harness(
                settings["harness"], task.prompt, session.mcp_config, settings["model"],
                task_dir / "artifacts", settings["timeout"],
            )
            calls = await session.calls()
    except Exception as exc:
        result.update(status="sandbox_error", error=str(exc) or repr(exc))
    (task_dir / "calls.jsonl").write_text(
        "".join(json.dumps(call, ensure_ascii=False) + "\n" for call in calls)
    )
    result.update(
        seconds=round(time.time() - started, 1),
        tool_calls=len(calls),
        tool_errors=sum(call.get("is_error", False) for call in calls),
        usage=read_json(task_dir / "artifacts" / "usage.json"),
    )
    write_json(task_dir / "result.json", result)
    return result


async def run_suite(tasks, settings, out, concurrency, sandbox_url=None):
    """Runs every task without a final result yet. Returns the number that failed to run."""
    check_installed(settings["harness"])
    out.mkdir(parents=True, exist_ok=True)
    settings = settings | {"dataset_revision": DATASET_REVISION}
    previous = read_json(out / "run.json")
    if previous and previous != settings:
        changed = sorted(k for k in settings | previous if settings.get(k) != previous.get(k))
        raise SystemExit(f"{out} was run with a different {', '.join(changed)}; choose another --out")
    write_json(out / "run.json", settings)

    def is_done(task):
        result = read_json(out / task.id / "result.json")
        return result and result["status"] in FINAL

    pending = [task for task in tasks if not is_done(task)]
    print(f"{len(pending)} to run, {len(tasks) - len(pending)} already done -> {out}", flush=True)
    slots = asyncio.Semaphore(concurrency)

    async def run_one(task):
        async with slots:
            return await run_task(task, settings, out, sandbox_url)

    failed = 0
    for number, job in enumerate(asyncio.as_completed([run_one(task) for task in pending]), 1):
        result = await job
        failed += result["status"] not in FINAL
        print(
            f"[{number}/{len(pending)}] {result['task']} {result['status']} "
            f"({result['tool_calls']} calls, {result['seconds']}s) {result.get('error', '')}",
            flush=True,
        )
    return failed
