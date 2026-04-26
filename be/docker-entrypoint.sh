#!/bin/sh
set -e

APP_ASSETS_PATH="${APP_ASSETS_PATH:-/app/uploads}"
TARGET_ASSETS_DIR="${APP_ASSETS_PATH}/assets"

mkdir -p "${TARGET_ASSETS_DIR}"

if [ "$(id -u)" = "0" ]; then
  chown node:node "${APP_ASSETS_PATH}" || {
    echo "[entrypoint] failed chown on ${APP_ASSETS_PATH}" >&2
    exit 1
  }
  chown -R node:node "${TARGET_ASSETS_DIR}" || {
    echo "[entrypoint] failed recursive chown on ${TARGET_ASSETS_DIR}" >&2
    exit 1
  }
  chmod u+rwx,g+rwx "${APP_ASSETS_PATH}" "${TARGET_ASSETS_DIR}" || {
    echo "[entrypoint] failed chmod on assets directories" >&2
    exit 1
  }

  if ! gosu node sh -c "test -w \"${APP_ASSETS_PATH}\" && test -w \"${TARGET_ASSETS_DIR}\""; then
    echo "[entrypoint] assets directory is not writable for node user" >&2
    exit 1
  fi

  exec gosu node "$@"
fi

if [ ! -w "${APP_ASSETS_PATH}" ] || [ ! -w "${TARGET_ASSETS_DIR}" ]; then
  echo "[entrypoint] assets directory is not writable (uid=$(id -u))" >&2
  exit 1
fi

exec "$@"
