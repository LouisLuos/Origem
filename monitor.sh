#!/bin/sh
# Amostra o SO a cada cinco segundos no terminal e em MONITOR_LOG (monitor.log).
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
export PYTHONPATH="$root/services/monitoring-service${PYTHONPATH:+:$PYTHONPATH}"
exec "${PYTHON:-python3}" -m monitoring.terminal
