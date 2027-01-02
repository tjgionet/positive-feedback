#!/bin/bash
# ./keep.sh <name> <program...>: runs a program, and starts it again when it ends, until stop.sh. What it says is in <name>.log.
cd "$(dirname "$0")"; N=$1; shift; P=; echo $$ > "$N.pid"; : > "$N.log"
trap 'trap "" TERM; [ -n "$P" ] && kill "$P" 2>/dev/null && wait "$P"; exit 0' TERM
while :; do "$@" >> "$N.log" 2>&1 & P=$!; wait "$P"; echo "$(date '+%F %T') $N ended, with $?" >> "$N.log"; P=; sleep 2 & wait $!; done
