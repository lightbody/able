#!/bin/bash
# SessionStart hook for Claude Code cloud sessions: gets the container ready
# to build and test the app. Idempotent.
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "$CLAUDE_PROJECT_DIR"

# Run the Node CI runs (the workflows' node-version) and the app's
# Dockerfile, if it has one, and keep this line in step with them. The
# containers default to Node 22, but ship Node 24 in /opt/node24: put it
# first on PATH, for this script and (through CLAUDE_ENV_FILE) every later
# command. It brings npm 11 with it.
NODE_DIR=/opt/node24
if [ "$(node -p 'process.versions.node.split(".")[0]')" != "${NODE_DIR##*node}" ]; then
  if [ -x "$NODE_DIR/bin/node" ]; then
    export PATH="$NODE_DIR/bin:$PATH"
    if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
      echo "export PATH=\"$NODE_DIR/bin:\$PATH\"" >> "$CLAUDE_ENV_FILE"
    fi
  else
    echo "session-start: no $NODE_DIR; staying on Node $(node -v), unlike CI and Production" >&2
  fi
fi

# npm 10's resolver crashes on some dependency trees ("Cannot read
# properties of null (reading 'edgesOut')", on vitest 4's peer
# dependencies). Node 24 brings npm 11; a container that stayed on an older
# Node gets npm 11 here. Pinned to major 11, so it never jumps further.
if [ "$(npm -v | cut -d. -f1)" -lt 11 ]; then
  npm install -g npm@11 --no-audit --no-fund >/dev/null ||
    echo "session-start: couldn't upgrade npm $(npm -v) to 11; npm install may crash on some dependency trees" >&2
fi

npm install --no-audit --no-fund
# able:begin backend
# backend consumes shared's compiled dist/.
npm run build --workspace=shared
# able:end

# able:begin postgres
# A throwaway local Postgres, so `npm test --workspace=backend` works. The
# cloud containers have Postgres binaries but no running Docker daemon, so
# docker-compose isn't an option there.
# --- Postgres, matching backend/test/postgres.test.ts's default DATABASE_URL ---
PG_BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n1 || true)"
if [ -z "$PG_BIN" ]; then
  echo "session-start: no Postgres binaries found; backend tests will need a DATABASE_URL" >&2
  exit 0
fi

if ! "$PG_BIN/pg_isready" -q -h 127.0.0.1 -p 5432; then
  id postgres >/dev/null 2>&1 || useradd --system --create-home postgres
  PGDATA="$(getent passwd postgres | cut -d: -f6)/app-pgdata"
  if [ ! -s "$PGDATA/PG_VERSION" ]; then
    su postgres -c "'$PG_BIN/initdb' -D '$PGDATA' -U postgres --auth=trust" >/dev/null
  fi
  su postgres -c "'$PG_BIN/pg_ctl' -D '$PGDATA' -l '$PGDATA/server.log' -o \"-k /tmp -c listen_addresses=127.0.0.1\" start" >/dev/null
  for _ in $(seq 1 30); do
    "$PG_BIN/pg_isready" -q -h 127.0.0.1 -p 5432 && break
    sleep 1
  done
fi

psql -h 127.0.0.1 -U postgres -qtAc "ALTER USER postgres PASSWORD 'password'"
if [ "$(psql -h 127.0.0.1 -U postgres -qtAc "SELECT 1 FROM pg_database WHERE datname = 'app_test'")" != "1" ]; then
  psql -h 127.0.0.1 -U postgres -qc "CREATE DATABASE app_test"
fi
# able:end
