"""A stdio MCP server for the tests. It takes the place of the real `calculator`."""

import os
import time

from mcp.server.mcpserver import MCPServer

server = MCPServer("toy", instructions="A toy calculator")


@server.tool()
def add(a: int, b: int) -> str:
    return str(a + b)


@server.tool()
def echo(text: str, loud: bool = False) -> str:
    return text.upper() if loud else text


@server.tool()
def secret() -> str:
    return "not enabled for any task"


@server.tool()
def sleep(seconds: float) -> str:
    time.sleep(seconds)
    return "awake"


@server.tool()
def crash() -> str:
    os._exit(1)


server.run("stdio")
