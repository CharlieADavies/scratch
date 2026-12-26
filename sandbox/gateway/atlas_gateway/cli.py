import argparse
import asyncio
import json
import os
import sys
from pathlib import Path

import uvicorn

from .app import create_app
from .session import TOKEN_VAR, Session


async def check(server_specs, names):
    """Make one real call to each server and print a JSON line per server."""
    specs = {name: server_specs[name] for name in names or server_specs}
    session = Session(specs, tools=None, max_tool_calls=None, tool_timeout=60)
    await session.start()

    async def check_one(name):
        if name in session.failed:
            return {"server": name, "ok": False, "detail": f"did not start: {session.failed[name]}"}
        probe = specs[name]["check"]
        result = await session.call(name, probe["tool"], probe["args"])
        text = " ".join(getattr(block, "text", "") for block in result.content).strip()
        ok = not result.is_error and probe["expect"] in text
        tools = [tool.name for tool in session.upstreams[name].tools]
        return {"server": name, "ok": ok, "detail": text[:300], "tools": tools}

    for report in asyncio.as_completed([check_one(name) for name in specs]):
        print(json.dumps(await report), flush=True)
    await session.stop()


def main():
    parser = argparse.ArgumentParser(prog="atlas-gateway")
    commands = parser.add_subparsers(dest="command", required=True)
    serve = commands.add_parser("serve", help="run the gateway")
    serve.add_argument("config", type=Path)
    serve.add_argument("--host", default="127.0.0.1")
    serve.add_argument("--port", type=int, default=1984)
    probe = commands.add_parser("check", help="make one real call to each server")
    probe.add_argument("config", type=Path)
    probe.add_argument("servers", nargs="*")
    args = parser.parse_args()

    server_specs = json.loads(args.config.read_text())["servers"]
    if args.command == "check":
        asyncio.run(check(server_specs, args.servers))
        return
    token = os.environ.get(TOKEN_VAR)
    if not token:
        sys.exit(f"{TOKEN_VAR} is not set")
    uvicorn.run(create_app(server_specs, token), host=args.host, port=args.port, log_level="warning")
