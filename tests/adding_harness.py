"""A complete harness with no LLM: adds the numbers in the prompt using the `add` tool."""

import asyncio
import json
import os
import re
import sys

from mcp import Client


async def main():
    config = json.load(open(os.environ["ATLAS_MCP_CONFIG"]))
    a, b = map(int, re.findall(r"\d+", sys.stdin.read()))
    async with Client(config["mcpServers"]["calculator"]["url"]) as client:
        result = await client.call_tool("add", {"a": a, "b": b})
    print(f"{os.environ['ATLAS_MODEL']} says {result.content[0].text}")


asyncio.run(main())
