#!/bin/bash
cd "$(dirname "$0")"; for p in browser server; do [ -f $p.pid ] && kill "$(cat $p.pid)" 2>/dev/null; rm -f $p.pid; done; sleep 1
