"""HTTP API.

POST   /sessions             start a session  {tools, max_tool_calls, tool_timeout}
GET    /sessions/{id}/calls  every tool call made so far
DELETE /sessions/{id}        stop it
*      /mcp/{id}/{server}    the session's servers, each a streamable HTTP MCP endpoint
GET    /health

/sessions needs the bearer token. The /mcp URLs need no header, so any MCP client can use
them: the unguessable session id is the credential, and it only grants that task's tools.
"""

import hmac
from contextlib import asynccontextmanager

from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .session import Session


class RequireToken:
    def __init__(self, app, token):
        self.app = app
        self.expected = f"Bearer {token}".encode()

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope["path"].startswith("/sessions"):
            given = dict(scope["headers"]).get(b"authorization", b"")
            if not hmac.compare_digest(given, self.expected):
                await JSONResponse({"error": "unauthorized"}, 401)(scope, receive, send)
                return
        await self.app(scope, receive, send)


def create_app(server_specs, token):
    sessions = {}

    async def health(request):
        return JSONResponse({"status": "ok"})

    async def start_session(request):
        body = await request.json()
        session = Session(
            server_specs,
            tools=body.get("tools"),
            max_tool_calls=body.get("max_tool_calls"),
            tool_timeout=body.get("tool_timeout", 60),
        )
        await session.start()
        sessions[session.id] = session
        return JSONResponse({
            "id": session.id,
            "servers": {name: f"/mcp/{session.id}/{name}" for name in session.endpoints},
            "tools": [f"{name}_{tool.name}"
                      for name, up in session.upstreams.items() for tool in up.tools],
            "failed": session.failed,
            "unknown": session.unknown,
        })

    async def calls(request):
        session = sessions.get(request.path_params["id"])
        return JSONResponse(session.calls) if session else Response(status_code=404)

    async def stop_session(request):
        session = sessions.pop(request.path_params["id"], None)
        if session:
            await session.stop()
        return Response(status_code=204 if session else 404)

    class McpEndpoint:
        async def __call__(self, scope, receive, send):
            params = scope["path_params"]
            session = sessions.get(params["id"])
            endpoint = session and session.endpoints.get(params["server"])
            handler = endpoint.handle_request if endpoint else Response(status_code=404)
            await handler(scope, receive, send)

    @asynccontextmanager
    async def lifespan(app):
        yield
        for session in sessions.values():
            await session.stop()

    return Starlette(
        routes=[
            Route("/health", health),
            Route("/sessions", start_session, methods=["POST"]),
            Route("/sessions/{id}/calls", calls),
            Route("/sessions/{id}", stop_session, methods=["DELETE"]),
            Route("/mcp/{id}/{server}", McpEndpoint()),
        ],
        middleware=[Middleware(RequireToken, token=token)],
        lifespan=lifespan,
    )
