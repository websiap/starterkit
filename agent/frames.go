package main

import (
	"encoding/binary"
	"errors"
)

// Frames of the agent protocol, as src/features/servers/frames.ts defines them:
// binary messages `[type u8][session u32 big-endian][payload]`. Text messages are only the keep-alive ping/pong.
const (
	frameHello   byte = 1
	frameMetrics byte = 2
	frameOpen    byte = 3
	frameData    byte = 4
	frameResize  byte = 5
	frameClose   byte = 6
	frameExit    byte = 7
	// To the agent: continue a kept session, `{from, cols, rows}`. Back: its output continues at byte `{at}`.
	frameResume byte = 8
	// From the agent when a non-root session opens: `{privileged_groups: string[]}`.
	frameInfo byte = 9
	// To the agent: `{to}`. Back: `{state: "restarting"|"ok"|"failed", from, to, reason?}`.
	frameUpdate byte = 10
	// To the agent: `{id}` (no path, command, or URL). Back: `{id, state: "ok"|"failed", reason?}`.
	frameUninstall byte = 11
)

const frameHeader = 5

type frame struct {
	Type    byte
	Session uint32
	Payload []byte
}

var errBadFrame = errors.New("bad frame")

func encodeFrame(f frame) []byte {
	out := make([]byte, frameHeader+len(f.Payload))
	out[0] = f.Type
	binary.BigEndian.PutUint32(out[1:frameHeader], f.Session)
	copy(out[frameHeader:], f.Payload)
	return out
}

func decodeFrame(message []byte) (frame, error) {
	if len(message) < frameHeader || message[0] < frameHello || message[0] > frameUninstall {
		return frame{}, errBadFrame
	}
	return frame{Type: message[0], Session: binary.BigEndian.Uint32(message[1:frameHeader]), Payload: message[frameHeader:]}, nil
}
