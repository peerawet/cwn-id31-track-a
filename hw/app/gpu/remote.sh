#!/usr/bin/env bash
# BloodCount (track A) · steps on the rented Vast.ai machine, one subcommand per phase.
# Files sent by gpu/local.sh into ~/hw/ before `setup`: ai/ · recorder.py · hidden_eval/ · gpu/remote.sh
# Secrets come only from the environment of the ssh call (never written into ~/hw or the repo):
#   setup: GH_DEPLOY_KEY_B64 · ROBOFLOW_API_KEY        others: none (AI_API_KEY is made by cluster.sh, mode 600)
#
#   remote.sh setup      recorder first, then packages, dataset, split.json (phase setup)
#   remote.sh train      train.py train -> results/train/ (phase train, <= 55 min by the script)
#   remote.sh eval       NGINX c3: validation + hidden set, baseline then trained (phase eval)
#   remote.sh serve      phase serve, c3 with the trained model stays up for the web (C1)
#   remote.sh load [c..]  c1 -> c2 -> c3 capacity, each through NGINX :8080 (phase load; default all three)
#   remote.sh failover   c3, N_f users, GPU-1 group killed at second 30 (phase failover)
#   remote.sh videos     timelapse frames -> train.mp4 / eval.mp4 (still in phase failover)
#   remote.sh teardown   phase teardown, cluster down, recorder stopped with SIGTERM + final push
#   remote.sh status     phase · recorder · cluster · GPU
set -euo pipefail
NONCE=xg9wnlaprsnn
TAG=hw-31a-xg9wnl
EXAMINEE=31a
REPO=peerawet/cwn-id31-track-a
HW=$HOME/hw
R=$HW/results
EV=$HOME/evidence
PY=python3
IMGSZ=640
EPOCHS=${EPOCHS:-200}
export STUDENT_TAG=$TAG MODELS_DIR=$R/train/weights RUN_DIR=$HW/runtime IMGSZ
say() { echo "[remote $(date -u +%H:%M:%S)] $*"; }
phase() { echo "$1" > "$HW/PHASE"; say "phase -> $1"; sleep 2; }
conf_thr() { $PY -c "import json;print(json.load(open('$R/train/train-config.json'))['conf_threshold'])"; }
key() { set -a; . "$HW/runtime/api_key.env"; set +a; }
cluster() { CONF_THRESHOLD=$(conf_thr) bash "$HW/ai/serve/cluster.sh" "$@"; }
C="--nonce $NONCE --tag $TAG"
H="--manifest $HW/hidden_eval/manifest.csv --images $HW/hidden_eval"

case "${1:-}" in
setup)
  : "${GH_DEPLOY_KEY_B64:?}" "${ROBOFLOW_API_KEY:?}"
  mkdir -p "$R/train" "$R/quality" "$R/serving" "$R/deploy"
  echo setup > "$HW/PHASE"
  { command -v git && command -v ssh-keyscan; } >/dev/null || { apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git openssh-client >/dev/null; }
  # deploy key (write access to this one repository only) instead of a fine-grained token · deleted at teardown
  install -d -m 700 "$HOME/.ssh"; printf '%s' "$GH_DEPLOY_KEY_B64" | base64 -d > "$HOME/.ssh/evidence_key"; chmod 600 "$HOME/.ssh/evidence_key"
  ssh-keyscan -t ed25519 github.com >> "$HOME/.ssh/known_hosts" 2>/dev/null
  export GIT_SSH_COMMAND="ssh -i $HOME/.ssh/evidence_key -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes"
  [ -d "$EV/.git" ] || git clone -q --branch evidence-live --single-branch "git@github.com:$REPO.git" "$EV"
  git -C "$EV" config core.sshCommand "$GIT_SSH_COMMAND"
  git -C "$EV" config user.name peerawet; git -C "$EV" config user.email "recorder@$TAG"
  sha256sum "$HW/recorder.py" | grep -q '^954d3c36115e00a9f0d90f5f1024283e3d6addc6126e3ac0ead50517545d4f3a' \
      || { echo "recorder.py sha256 mismatch"; exit 1; }
  if ! pgrep -f "recorder.py --nonce" >/dev/null; then
    nohup $PY "$HW/recorder.py" --nonce "$NONCE" --examinee "$EXAMINEE" --repo "$EV" --watch "$R" \
        --phase-file "$HW/PHASE" > "$HOME/recorder.log" 2>&1 &
    echo $! > "$HOME/recorder.pid"; sleep 5
  fi
  tail -3 "$HOME/recorder.log"
  mkdir -p "$EV/evidence/live/timelapse/frames"
  say "packages"
  apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nginx libgl1 libglib2.0-0 ffmpeg curl rsync >/dev/null
  systemctl disable --now nginx >/dev/null 2>&1 || service nginx stop >/dev/null 2>&1 || pkill -x nginx || true
  $PY -m pip install -q ultralytics fastapi "uvicorn[standard]" opencv-python-headless pyyaml matplotlib 2>&1 | tail -2
  $PY -c "import torch;print('cuda', torch.cuda.is_available(), torch.cuda.device_count())" | tee /dev/stderr | grep -q 'cuda True 2' \
      || { echo "need torch.cuda True with 2 GPUs"; exit 1; }
  say "dataset + split.json"
  cp "$HW/hidden_eval/manifest.csv" "$R/quality/manifest.csv"
  ( cd "$HW/ai/train" && $PY train.py prepare --data "$HW/data" --out "$R/train" )
  cp "$HW/data/data.yaml" "$R/train/data.yaml"
  $PY - "$HW/hidden_eval" "$R/train/split.json" <<'PY'
import hashlib, json, os, sys
hid = {hashlib.sha256(open(os.path.join(sys.argv[1], f), "rb").read()).hexdigest()
       for f in os.listdir(sys.argv[1]) if not f.endswith(".csv")}
sp = json.load(open(sys.argv[2]))
bad = [x["id"] for k in ("train", "val") for x in sp[k] if x["sha256"] in hid]
print("K6 self-check: train", len(sp["train"]), "val", len(sp["val"]), "overlap with hidden set", len(bad))
sys.exit(1 if bad or (len(sp["train"]), len(sp["val"])) != (255, 73) else 0)
PY
  say "setup done";;
train)
  phase train
  ( cd "$HW/ai/train" && $PY train.py train --data "$HW/data" --out "$R/train" --epochs "$EPOCHS" --imgsz $IMGSZ \
        --batch ${BATCH:-32} --workers 8 --cache ram --device 0 ) 2>&1 | tee "$HW/train.out" | grep -v '^ *[0-9]*/[0-9]*' | tail -20
  ls -l "$R/train/weights";;
eval)
  phase eval
  cluster up --config c3 --model baseline; key
  V="--split $R/train/split.json --images $HW/data/valid/images --labels $HW/data/valid/labels --out $R/train/val_predictions.jsonl"
  $PY "$HW/ai/eval/run_eval.py" val --model baseline $C $V
  $PY "$HW/ai/eval/run_eval.py" hidden --model baseline $C $H --out "$R/quality/baseline_predictions.jsonl"
  cluster swap trained
  $PY "$HW/ai/eval/run_eval.py" val --model trained $C $V
  $PY "$HW/ai/eval/run_eval.py" hidden --model trained $C $H --out "$R/quality/predictions.jsonl"
  for f in baseline_predictions predictions; do
    $PY "$HW/ai/eval/run_eval.py" check --pred "$R/quality/$f.jsonl" --manifest "$HW/hidden_eval/manifest.csv" --tag $TAG; done
  $PY "$HW/ai/eval/run_eval.py" check --pred "$R/train/val_predictions.jsonl" --tag $TAG
  $PY "$HW/ai/eval/run_eval.py" metrics --pred "$R/train/val_predictions.jsonl";;
serve)
  phase serve
  bash "$HW/ai/serve/cluster.sh" status >/dev/null 2>&1 || cluster up --config c3 --model trained
  cluster status;;
load)
  [ "$(cat "$HW/PHASE")" = load ] || phase load; key
  shift; for c in ${@:-c1 c2 c3}; do
    cluster up --config $c --model trained
    n=nginx$( [ $c = c3 ] || echo "_$c" ).conf; cp "$HW/ai/serve/$n" "$R/serving/$n"
    $PY "$HW/ai/loadgen/loadgen.py" load --config $c $C $H --out "$R/serving"
  done;;
failover)
  phase failover; key
  bash "$HW/ai/serve/cluster.sh" status 2>/dev/null | grep -q 'CONFIG=c3' || cluster up --config c3 --model trained
  $PY "$HW/ai/loadgen/loadgen.py" failover $C $H --out "$R/serving" --kill-cmd "bash $HW/ai/serve/cluster.sh kill-gpu 1" \
      --restart-cmd "bash $HW/ai/serve/cluster.sh up --config c3 --model trained"
  $PY "$HW/ai/loadgen/loadgen.py" summarize --out "$R/serving"
  cat "$R/serving/summary.json" | head -c 1500;;
videos)
  F=$EV/evidence/live/timelapse
  for p in train eval; do
    ls "$F/frames/${p}_"*.jpg >/dev/null 2>&1 || { say "no $p frames"; continue; }
    ffmpeg -y -loglevel error -framerate 1 -i "$F/frames/${p}_%04d.jpg" -vf scale=1280:-2 -c:v libx264 -crf 28 \
        -preset slow -pix_fmt yuv420p "$F/$p.mp4"
    ls -l "$F/$p.mp4"
  done;;
teardown)
  phase teardown
  bash "$HW/ai/serve/cluster.sh" down || true
  sleep 70                                   # at least one heartbeat in phase teardown
  kill -TERM "$(cat "$HOME/recorder.pid")"
  for _ in $(seq 1 120); do grep -q 'final_push=ok' "$HOME/recorder.log" && break; sleep 2; done
  tail -3 "$HOME/recorder.log";;
status)
  echo "phase: $(cat "$HW/PHASE" 2>/dev/null)"; tail -2 "$HOME/recorder.log" 2>/dev/null || true
  bash "$HW/ai/serve/cluster.sh" status 2>/dev/null | tail -4 || true
  nvidia-smi --query-gpu=index,utilization.gpu,memory.used --format=csv,noheader;;
*) sed -n '2,16p' "$0"; exit 2;;
esac
