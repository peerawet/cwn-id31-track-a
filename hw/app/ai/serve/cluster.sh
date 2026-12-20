#!/usr/bin/env bash
# BloodCount serving cluster: FastAPI micro-batching servers (8101-8104 = GPU 0, 8201-8204 = GPU 1) + NGINX :8080.
#
#   cluster.sh up [--config c1|c2|c3] [--model trained|baseline|fake] [--per-gpu N]
#       c1 = 1 process GPU0, MODE=single (MAX_BATCH=1) · nginx_c1.conf
#       c2 = 1 process GPU0, MODE=micro                · nginx_c2.conf
#       c3 = N per GPU (default 4) on GPU0+GPU1, micro · nginx.conf (least_conn)      [default]
#   cluster.sh swap baseline|trained   restart the servers with the other model, same config (NGINX untouched)
#   cluster.sh kill-gpu 1              SIGKILL only the GPU-1 group (82xx); GPU 0 + NGINX keep running (failover test)
#   cluster.sh status | down
#
# model files: $MODELS_DIR/best.pt (trained) · $MODELS_DIR/baseline.pt (baseline) · fake = CPU stand-in, no GPU/torch
# API key: AI_API_KEY from the environment or $RUN/api_key.env (created once, mode 600, never printed, never committed);
#          the NGINX side reads it from api_key.map (generated here, git-ignored).
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
RUN=${RUN_DIR:-$HERE/runtime}; LOGS=$RUN/logs; MODELS_DIR=${MODELS_DIR:-$HERE/models}
STATE=$RUN/cluster.state; KEYFILE=$RUN/api_key.env; READY_TIMEOUT=${READY_TIMEOUT:-600}
PY=${PYTHON:-python3}; NGINX=${NGINX_BIN:-nginx}
mkdir -p "$LOGS" /root/hw/results/serving
say() { echo "[cluster] $*"; }
die() { echo "[cluster] ERROR: $*" >&2; exit 1; }
port_of() { echo $(( 8000 + 100 * ($1 + 1) + $2 )); }          # port_of <gpu> <k>
http() { curl -s -o /dev/null -m 3 -w '%{http_code}' "$1" 2>/dev/null; }

ensure_key() {
  if [ -n "${AI_API_KEY:-}" ]; then KEY=$AI_API_KEY
  else
    [ -s "$KEYFILE" ] || ( umask 077; $PY -c "import secrets;print('AI_API_KEY='+secrets.token_urlsafe(32))" > "$KEYFILE" )
    chmod 600 "$KEYFILE"; KEY=$(sed -n 's/^AI_API_KEY=//p' "$KEYFILE")
  fi
  ( umask 077; printf '"Bearer %s" 1;\n' "$KEY" > "$HERE/api_key.map" )
}

stop_servers() {   # stop_servers [gpu] : SIGKILL when a gpu is given, else TERM then KILL
  local pat='uvicorn server:app' pids
  [ -n "${1:-}" ] && pat="uvicorn server:app .*--port 8$(( $1 + 1 ))[0-9][0-9] "
  pids=$(pgrep -f "$pat")
  [ -z "$pids" ] && return 0
  if [ -n "${1:-}" ]; then kill -9 $pids 2>/dev/null; return 0; fi
  kill $pids 2>/dev/null
  for _ in $(seq 1 20); do [ -z "$(pgrep -f "$pat")" ] && return 0; sleep 0.5; done
  kill -9 $(pgrep -f "$pat") 2>/dev/null; sleep 1
}
stop_nginx() {
  [ -s "$LOGS/nginx.pid" ] && kill -QUIT "$(cat "$LOGS/nginx.pid")" 2>/dev/null
  for _ in 1 2 3 4 5 6; do [ -z "$(pgrep -f '^nginx: master')" ] && break; sleep 0.5; done
  pkill -9 -f '^nginx: (master|worker)' 2>/dev/null; return 0
}

start_servers() {   # start_servers <gpus> <per> <mode> <model> ; sets PORTS
  local gpus=$1 per=$2 mode=$3 model=$4 g k port mp t0; t0=$(date +%s); PORTS=()
  case "$model" in
    fake) mp=fake;;
    trained) mp=$MODELS_DIR/best.pt;;
    baseline) mp=$MODELS_DIR/baseline.pt;;
    *) die "--model must be trained|baseline|fake";;
  esac
  [ "$mp" = fake ] || [ -f "$mp" ] || die "model file $mp not found"
  for k in $(seq 1 "$per"); do for g in $(seq 0 $((gpus - 1))); do
    port=$(port_of "$g" "$k")
    ( cd "$HERE"
      export CUDA_VISIBLE_DEVICES=$g MODE=$mode SERVER_ID="gpu$g-$port" MODEL_PATH=$mp MAX_BATCH=32 MAX_WAIT_MS=5 \
             IMGSZ=${IMGSZ:-640} CONF_THRESHOLD=${CONF_THRESHOLD:-0.25} OMP_NUM_THREADS=${OMP_NUM_THREADS:-4}
      [ "$per" -gt 1 ] && export GPU_MEM_FRACTION=$($PY -c "print(round(0.85/$per,4))")
      nohup setsid $PY -m uvicorn server:app --host 127.0.0.1 --port "$port" --workers 1 --no-access-log \
            > "$LOGS/server_$port.log" 2>&1 < /dev/null &
      echo $! > "$LOGS/server_$port.pid" )
    PORTS+=("$port")
  done; done
  local ready last=-1
  while :; do
    ready=0
    for port in "${PORTS[@]}"; do
      if [ "$(http "http://127.0.0.1:$port/health")" = 200 ]; then ready=$((ready + 1))
      elif ! kill -0 "$(cat "$LOGS/server_$port.pid")" 2>/dev/null; then
        tail -15 "$LOGS/server_$port.log"; stop_servers; die "server $port died during start"; fi
    done
    [ "$ready" != "$last" ] && { say "servers ready: $ready/${#PORTS[@]} ($(( $(date +%s) - t0 ))s)"; last=$ready; }
    [ "$ready" = "${#PORTS[@]}" ] && return 0
    [ $(( $(date +%s) - t0 )) -gt "$READY_TIMEOUT" ] && { stop_servers; die "timeout waiting for servers"; }
    sleep 1
  done
}

start_nginx() {   # start_nginx <conf file name>
  $NGINX -t -p "$RUN/" -c "$HERE/$1" 2> "$LOGS/configtest.log" || { cat "$LOGS/configtest.log"; die "$1 is not valid"; }
  $NGINX -p "$RUN/" -c "$HERE/$1" || die "nginx did not start"
  for _ in $(seq 1 40); do [ "$(http http://127.0.0.1:8080/lb/health)" = 200 ] && return 0; sleep 0.5; done
  die "NGINX did not open port 8080"
}

cmd_up() {
  local config=c3 model=trained per=4 mode conf gpus
  while [ $# -gt 0 ]; do case "$1" in
    --config) config=${2:-}; shift 2;; --model) model=${2:-}; shift 2;; --per-gpu) per=${2:-}; shift 2;;
    *) die "unknown option $1";; esac; done
  case "$config" in
    c1) gpus=1; per=1; mode=single; conf=nginx_c1.conf;;
    c2) gpus=1; per=1; mode=micro;  conf=nginx_c2.conf;;
    c3) gpus=2; mode=micro;         conf=nginx.conf;;
    *) die "--config must be c1|c2|c3";;
  esac
  case "$per" in ''|*[!0-9]*) die "--per-gpu must be 1..4";; esac
  [ "$per" -ge 1 ] && [ "$per" -le 4 ] || die "--per-gpu must be 1..4"
  if [ "$model" != fake ] && [ "${ALLOW_CPU:-0}" != 1 ]; then   # ALLOW_CPU=1: CPU rehearsal only
    local have; have=$(nvidia-smi --query-gpu=index --format=csv,noheader 2>/dev/null | wc -l)
    [ "$gpus" -le "$have" ] || die "config $config needs $gpus GPU(s), machine has $have"
  fi
  say "up: config=$config model=$model gpus=$gpus per-gpu=$per mode=$mode"
  stop_nginx; stop_servers
  ensure_key
  start_servers "$gpus" "$per" "$mode" "$model"
  start_nginx "$conf"
  printf 'CONFIG=%s\nMODEL=%s\nGPUS=%s\nPER_GPU=%s\nMODE=%s\nCONF_FILE=%s\nPORTS="%s"\nSTARTED_UTC=%s\n' \
    "$config" "$model" "$gpus" "$per" "$mode" "$conf" "${PORTS[*]}" "$(date -u +%FT%TZ)" > "$STATE"
  say "READY: nginx :8080 -> ${#PORTS[@]} server(s) [${PORTS[*]}] model=$model"
}

cmd_swap() {   # same config, other model; NGINX stays up (connect errors in the gap are retried by max_fails/failover)
  local m=${1:-}; case "$m" in baseline|trained|fake) ;; *) die "swap needs baseline|trained|fake";; esac
  [ -f "$STATE" ] || die "not started by cluster.sh"
  . "$STATE"
  say "swap: $MODEL -> $m"
  stop_servers
  start_servers "$GPUS" "$PER_GPU" "$MODE" "$m"
  sed -i "s/^MODEL=.*/MODEL=$m/" "$STATE"
  say "READY: model=$m on [${PORTS[*]}]"
}

cmd_kill_gpu() {   # only GPU 1 may be killed here (the failover test); GPU 0 and NGINX stay
  [ "${1:-}" = 1 ] || die "kill-gpu supports only GPU 1 (82xx)"
  [ -f "$STATE" ] || die "not started by cluster.sh"
  . "$STATE"; [ "$GPUS" = 2 ] || die "GPU 1 is not in use in config $CONFIG"
  local t; t=$(date -u +%FT%T.%3NZ)
  stop_servers 1
  sleep 1
  say "killed GPU 1 group (82xx) at $t; remaining: $(pgrep -af 'uvicorn server:app' | grep -o -- '--port [0-9]*' | tr '\n' ' ')"
}

cmd_status() {
  [ -f "$STATE" ] && { cat "$STATE"; . "$STATE"; } || { say "status: DOWN"; return 3; }
  local bad=0 port
  for port in $PORTS; do
    printf '  %s -> %s\n' "$port" "$(http "http://127.0.0.1:$port/health")"
    [ "$(http "http://127.0.0.1:$port/health")" = 200 ] || bad=$((bad + 1))
  done
  printf '  nginx -> %s\n' "$(http http://127.0.0.1:8080/lb/health)"
  [ "$bad" = 0 ] && say "status: OK" || say "status: $bad server(s) not healthy"
}

case "${1:-}" in
  up) shift; cmd_up "$@";;
  swap) shift; cmd_swap "$@";;
  kill-gpu) shift; cmd_kill_gpu "$@";;
  status) cmd_status;;
  down) stop_nginx; stop_servers; rm -f "$STATE" "$LOGS"/server_*.pid; say "stopped";;
  *) sed -n '2,13p' "$0"; exit 2;;
esac
