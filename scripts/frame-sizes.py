#!/usr/bin/env python3
import json
import math
import sys
import zlib

SYNC_TAIL = 4


def percentile(sizes, percent):
    ordered = sorted(sizes)
    index = max(0, math.ceil(len(ordered) * percent / 100) - 1)
    return ordered[min(index, len(ordered) - 1)]


def deflate_alone(text):
    compressor = zlib.compressobj(9, zlib.DEFLATED, -15)
    return len(compressor.compress(text) + compressor.flush(zlib.Z_SYNC_FLUSH)) - SYNC_TAIL


def deflate_in_stream(messages):
    compressor = zlib.compressobj(9, zlib.DEFLATED, -15)
    return [len(compressor.compress(text) + compressor.flush(zlib.Z_SYNC_FLUSH)) - SYNC_TAIL for text in messages]


def report(label, sizes):
    print(f"{label}: median {percentile(sizes, 50)} bytes, p95 {percentile(sizes, 95)} bytes")


def main(path):
    with open(path, "rb") as dump:
        lines = [line.rstrip(b"\n") for line in dump if line.strip()]
    terrain = [line for line in lines if json.loads(line).get("type") == "terrain"]
    frames = [line for line in lines if json.loads(line).get("type") == "frame"]
    if not frames:
        sys.exit("no frames in the dump")
    for message in terrain:
        print(f"terrain: {len(message)} bytes, deflated {deflate_alone(message)} bytes")
    print(f"frames: {len(frames)}")
    report("uncompressed", [len(frame) for frame in frames])
    report("permessage-deflate, no context takeover", [deflate_alone(frame) for frame in frames])
    report("permessage-deflate, context takeover", deflate_in_stream(frames)[1:])


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: scripts/frame-sizes.py FRAME_DUMP.jsonl")
    main(sys.argv[1])
