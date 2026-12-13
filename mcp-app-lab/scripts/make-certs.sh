#!/usr/bin/env bash
# Self-signed CA + leaf cert for the emulated host topology:
#   https://claude.test:4100                       emulated claude.ai
#   https://<hash>.claudemcpcontent.test:4101      sandbox origins
#   https://api.lab.test:3443                      the MCP server / HTTP API
set -euo pipefail
DIR="${1:-$(dirname "$0")/../.certs}"
mkdir -p "$DIR"
cd "$DIR"
[ -f leaf.pem ] && exit 0
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=mcp-app-lab CA" -keyout ca-key.pem -out ca.pem 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=mcp-app-lab" -keyout leaf-key.pem -out leaf.csr 2>/dev/null
cat > ext.cnf <<EOF
subjectAltName=DNS:claude.test,DNS:*.claudemcpcontent.test,DNS:api.lab.test,DNS:localhost,IP:127.0.0.1
extendedKeyUsage=serverAuth
EOF
openssl x509 -req -in leaf.csr -CA ca.pem -CAkey ca-key.pem -CAcreateserial -days 3650 -extfile ext.cnf -out leaf.pem 2>/dev/null
echo "certs in $DIR"
