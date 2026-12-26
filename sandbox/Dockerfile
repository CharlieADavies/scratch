# BASE_IMAGE is overridable so that builds behind a TLS-intercepting proxy can start
# from a copy with their CA installed (see README, "Building behind a proxy").
ARG BASE_IMAGE=ghcr.io/astral-sh/uv:python3.12-bookworm-slim
FROM node:22-bookworm-slim AS node

FROM ${BASE_IMAGE}
COPY --from=node /usr/local/ /usr/local/

RUN apt-get update \
 && apt-get install -y --no-install-recommends git curl procps ca-certificates \
 && rm -rf /var/lib/apt/lists/*

COPY install.py servers.json /opt/atlas/
RUN python3 /opt/atlas/install.py servers

COPY data /data
RUN python3 /opt/atlas/install.py data

COPY gateway /opt/atlas/gateway
RUN cd /opt/atlas/gateway && uv sync --locked --no-dev

EXPOSE 1984
CMD ["/opt/atlas/gateway/.venv/bin/atlas-gateway", "serve", "/opt/atlas/servers.json", "--host", "0.0.0.0", "--port", "1984"]
