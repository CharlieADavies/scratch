import argparse
import asyncio
import json
import re
import subprocess
import sys
from pathlib import Path

from dotenv import load_dotenv

from . import diagnose, run, sandbox, score
from .harness import builtin_harnesses
from .judge import CommandJudge, EndpointJudge
from .tasks import ROOT, SUITES, load_tasks


def add_dataset_options(parser):
    parser.add_argument("--dataset", metavar="FILE",
                        help="local .jsonl or .parquet file instead of the published dataset")


def add_judge_options(parser):
    parser.add_argument("run", type=Path, help="a run directory, e.g. results/<run>")
    judge = parser.add_mutually_exclusive_group()
    judge.add_argument("--judge-model", help="model at EVAL_LLM_BASE_URL (or LLM_BASE_URL)")
    judge.add_argument("--judge-cmd",
                       help="shell command that reads a prompt on stdin and prints JSON, "
                            "e.g. 'claude -p --model sonnet'")
    parser.add_argument("--concurrency", type=int, default=8)
    add_dataset_options(parser)


def parse_args():
    parser = argparse.ArgumentParser(prog="atlas", description="MCP-Atlas without API keys")
    commands = parser.add_subparsers(dest="command", required=True)

    runner = commands.add_parser("run", help="run a harness over a suite")
    runner.add_argument("--model", required=True, help="passed to the harness as ATLAS_MODEL")
    runner.add_argument("--harness", default="pi",
                        help=f"{', '.join(builtin_harnesses())}, or any shell command (default: pi)")
    runner.add_argument("--suite", choices=SUITES, default="keyfree")
    runner.add_argument("--task", action="append", metavar="ID", help="only this task; repeatable")
    runner.add_argument("--limit", type=int, help="only the first N tasks")
    runner.add_argument("--concurrency", type=int, default=4, help="tasks (and containers) at once")
    runner.add_argument("--timeout", type=float, default=1800, help="seconds per task")
    runner.add_argument("--max-tool-calls", type=int, default=100, help="per task")
    runner.add_argument("--tool-timeout", type=float, default=60, help="seconds per tool call")
    runner.add_argument("--image", default=sandbox.DEFAULT_IMAGE)
    runner.add_argument("--sandbox-url",
                        help="use this running gateway for every task instead of starting containers")
    runner.add_argument("--out", type=Path, help="default: results/<harness>-<model>")
    add_dataset_options(runner)

    add_judge_options(commands.add_parser("score", help="judge a run's answers"))
    add_judge_options(commands.add_parser("diagnose", help="classify a scored run's failures"))

    lister = commands.add_parser("tasks", help="list a suite's tasks")
    lister.add_argument("--suite", choices=SUITES, default="keyfree")
    add_dataset_options(lister)

    doctor = commands.add_parser("doctor", help="make one real call to each MCP server")
    doctor.add_argument("servers", nargs="*")
    doctor.add_argument("--image", default=sandbox.DEFAULT_IMAGE)
    return parser.parse_args()


def default_out(harness, model):
    return ROOT / "results" / re.sub(r"[^\w.]+", "-", f"{harness}-{model}").strip("-")[:100]


def run_command(args):
    tasks = load_tasks(args.suite, args.dataset)
    if args.task:
        unknown = set(args.task) - {task.id for task in tasks}
        if unknown:
            raise SystemExit(f"not in the {args.suite} suite: {', '.join(sorted(unknown))}")
        tasks = [task for task in tasks if task.id in args.task]
    settings = {
        "harness": args.harness,
        "model": args.model,
        "image": None if args.sandbox_url else args.image,
        "timeout": args.timeout,
        "max_tool_calls": args.max_tool_calls,
        "tool_timeout": args.tool_timeout,
    }
    out = (args.out or default_out(args.harness, args.model)).resolve()
    failed = asyncio.run(
        run.run_suite(tasks[: args.limit], settings, out, args.concurrency, args.sandbox_url)
    )
    if failed:
        print(f"{failed} tasks failed to run; the same command retries them", file=sys.stderr)
    return 1 if failed else 0


def judge_command(args):
    if not (args.run / "run.json").exists():
        raise SystemExit(f"{args.run} is not a run directory")
    judge = CommandJudge(args.judge_cmd) if args.judge_cmd else EndpointJudge(args.judge_model)
    work = score.score_run if args.command == "score" else diagnose.diagnose_run
    report = asyncio.run(work(load_tasks(dataset=args.dataset), args.run, judge, args.concurrency))
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 1 if report.get("unscored") or report.get("undiagnosed") else 0


def tasks_command(args):
    for task in load_tasks(args.suite, args.dataset):
        servers = sorted({tool.partition("_")[0] for tool in task.tools})
        print(task.id, "strict" if task.strict else "-", ",".join(servers), sep="\t")
    return 0


def doctor_command(args):
    process = subprocess.run(
        ["docker", "run", "--rm", "--init", *sandbox.extra_docker_args(), args.image,
         "/opt/atlas/gateway/.venv/bin/atlas-gateway", "check", "/opt/atlas/servers.json",
         *args.servers],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
    )
    reports = [json.loads(line) for line in process.stdout.splitlines()]
    for report in sorted(reports, key=lambda r: r["server"]):
        detail = " ".join(report["detail"].split())[:90]
        print(f"{'ok  ' if report['ok'] else 'FAIL'}  {report['server']:<30}{detail}")
    return 0 if process.returncode == 0 and all(r["ok"] for r in reports) else 1


def main():
    load_dotenv(ROOT / ".env")
    args = parse_args()
    handlers = {
        "run": run_command, "score": judge_command, "diagnose": judge_command,
        "tasks": tasks_command, "doctor": doctor_command,
    }
    sys.exit(handlers[args.command](args))
