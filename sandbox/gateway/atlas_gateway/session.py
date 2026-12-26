"""A session: the servers one task may use, restricted to its tools, with every call logged."""

import asyncio
import os
import secrets
import time
from pathlib import Path

import mcp.types as types
from mcp import ClientSession, ConnectionClosedError, RequestTimeoutError
from mcp.client.stdio import StdioServerParameters, stdio_client
from mcp.server.lowlevel import Server
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager

TOKEN_VAR = "ATLAS_GATEWAY_TOKEN"
SERVERS_DIR = Path("/opt/servers")
START_TIMEOUT = 120


def error_result(message):
    return types.CallToolResult(
        content=[types.TextContent(type="text", text=f"Error: {message}")], is_error=True
    )


def root_cause(exc):
    while isinstance(exc, BaseExceptionGroup):
        exc = exc.exceptions[0]
    return exc


class Upstream:
    """A stdio MCP server process and the client connected to it."""

    def __init__(self, name, spec):
        self.name = name
        self.spec = spec
        self.tools = []
        self.instructions = None
        self._client = None
        self._task = None
        self._stop = None
        self._restarting = asyncio.Lock()

    def _parameters(self):
        command = self.spec["command"]
        for bin_dir in ("bin", "node_modules/.bin"):
            installed = SERVERS_DIR / self.name / bin_dir / command
            if installed.exists():
                command = str(installed)
                break
        env = {k: v for k, v in os.environ.items() if k != TOKEN_VAR}
        return StdioServerParameters(
            command=command, args=self.spec.get("args", []), env=env | self.spec.get("env", {})
        )

    async def start(self):
        ready = asyncio.get_running_loop().create_future()
        self._stop = asyncio.Event()
        self._task = asyncio.create_task(self._run(ready, self._stop))
        try:
            await asyncio.wait_for(asyncio.shield(ready), START_TIMEOUT)
        except TimeoutError:
            self._task.cancel()
            raise RuntimeError(f"no response within {START_TIMEOUT}s") from None

    async def _run(self, ready, stop):
        # The process and client must be opened and closed by the same task.
        try:
            async with (
                stdio_client(self._parameters()) as streams,
                ClientSession(*streams, validate_tool_results=False) as client,
            ):
                self.instructions = (await client.initialize()).instructions
                tools, cursor = [], None
                while True:
                    params = types.PaginatedRequestParams(cursor=cursor) if cursor else None
                    page = await client.list_tools(params=params)
                    tools += page.tools
                    cursor = page.next_cursor
                    if not cursor:
                        break
                self.tools = tools
                for step in self.spec.get("setup", []):
                    await client.call_tool(step["tool"], step["args"])
                self._client = client
                ready.set_result(None)
                await stop.wait()
        except Exception as exc:
            if not ready.done():
                ready.set_exception(RuntimeError(str(root_cause(exc)) or repr(exc)))

    async def stop(self):
        self._stop.set()
        await asyncio.wait([self._task], timeout=10)

    async def call(self, tool, args, timeout):
        client = self._client
        args = args | self.spec.get("argOverrides", {}).get(tool, {})
        try:
            return await client.call_tool(tool, args, read_timeout_seconds=timeout)
        except RequestTimeoutError:
            return error_result(f"{tool} timed out after {timeout}s")
        except ConnectionClosedError:
            async with self._restarting:
                if self._client is client:  # not already restarted by a parallel call
                    await self.stop()
                    await self.start()
            return error_result(f"the {self.name} server crashed during this call; it was restarted")


class Session:
    def __init__(self, server_specs, tools, max_tool_calls, tool_timeout):
        """`tools` is a list of "<server>_<tool>" names, or None for everything."""
        self.id = secrets.token_urlsafe(24)
        self.max_tool_calls = max_tool_calls
        self.tool_timeout = tool_timeout
        self.calls = []
        self.endpoints = {}
        self.failed = {}
        self.unknown = []
        self._specs = server_specs
        self._managers = None

        if tools is None:
            self._allowed = {name: None for name in server_specs}
        else:
            self._allowed = {}
            for full_name in tools:
                server, _, tool = full_name.partition("_")
                if server in server_specs:
                    self._allowed.setdefault(server, set()).add(tool)
                else:
                    self.unknown.append(full_name)

    async def start(self):
        self.upstreams = {name: Upstream(name, self._specs[name]) for name in self._allowed}
        results = await asyncio.gather(
            *(up.start() for up in self.upstreams.values()), return_exceptions=True
        )
        for (name, upstream), result in zip(list(self.upstreams.items()), results):
            if isinstance(result, BaseException):
                self.failed[name] = str(result)
                del self.upstreams[name]
                continue
            wanted = self._allowed[name]
            offered = {tool.name for tool in upstream.tools}
            if wanted is not None:
                self.unknown += [f"{name}_{tool}" for tool in sorted(wanted - offered)]
                upstream.tools = [tool for tool in upstream.tools if tool.name in wanted]
            self.endpoints[name] = StreamableHTTPSessionManager(
                self._mcp_server(upstream), json_response=True, stateless=True
            )
        ready = asyncio.Event()
        self._stop = asyncio.Event()
        self._managers = asyncio.create_task(self._run_managers(ready))
        await ready.wait()

    async def _run_managers(self, ready):
        async with asyncio.TaskGroup() as group:
            started = [asyncio.Event() for _ in self.endpoints]

            async def run(manager, event):
                async with manager.run():
                    event.set()
                    await self._stop.wait()

            for manager, event in zip(self.endpoints.values(), started):
                group.create_task(run(manager, event))
            for event in started:
                await event.wait()
            ready.set()

    async def stop(self):
        self._stop.set()
        await self._managers
        await asyncio.gather(*(up.stop() for up in self.upstreams.values()))

    def _mcp_server(self, upstream):
        async def list_tools(ctx, params):
            return types.ListToolsResult(tools=upstream.tools)

        async def call_tool(ctx, params):
            return await self.call(upstream.name, params.name, params.arguments or {})

        return Server(
            upstream.name,
            instructions=upstream.instructions,
            on_list_tools=list_tools,
            on_call_tool=call_tool,
        )

    async def call(self, server, tool, args):
        upstream = self.upstreams[server]
        record = {"index": len(self.calls), "server": server, "tool": tool, "args": args}
        self.calls.append(record)
        started = time.time()
        if tool not in {t.name for t in upstream.tools}:
            result = error_result(f"unknown tool {tool!r}")
        elif self.max_tool_calls is not None and record["index"] >= self.max_tool_calls:
            record["over_limit"] = True
            result = error_result(
                f"the limit of {self.max_tool_calls} tool calls is used up; "
                "answer with what you already have"
            )
        else:
            try:
                result = await upstream.call(tool, args, self.tool_timeout)
            except Exception as exc:
                result = error_result(str(root_cause(exc)) or repr(exc))
        record.update(
            started=started,
            seconds=round(time.time() - started, 3),
            is_error=bool(result.is_error),
            result=[loggable(block) for block in result.content],
        )
        return result


def loggable(block):
    """A content block for the call log, with binary payloads replaced by their size."""
    data = block.model_dump(mode="json", by_alias=True, exclude_none=True)
    if "data" in data:
        data["data"] = f"<{len(data['data'])} base64 characters>"
    return data
