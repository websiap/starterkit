package main

import (
	"bytes"
	"testing"
)

func TestFrameRoundTrip(t *testing.T) {
	in := frame{Type: frameData, Session: 0x01020304, Payload: []byte("ls -la\n")}
	encoded := encodeFrame(in)
	// The same bytes the TypeScript side expects (src/features/servers/frames.ts).
	if !bytes.Equal(encoded[:5], []byte{4, 1, 2, 3, 4}) {
		t.Fatalf("header = %v", encoded[:5])
	}
	out, err := decodeFrame(encoded)
	if err != nil || out.Type != in.Type || out.Session != in.Session || string(out.Payload) != string(in.Payload) {
		t.Fatalf("decoded %+v, %v", out, err)
	}
}

func TestFrameUninstallRoundTrip(t *testing.T) {
	in := frame{Type: frameUninstall, Session: 0, Payload: []byte(`{"id":"req-1"}`)}
	encoded := encodeFrame(in)
	if !bytes.Equal(encoded[:5], []byte{11, 0, 0, 0, 0}) {
		t.Fatalf("header = %v", encoded[:5])
	}
	out, err := decodeFrame(encoded)
	if err != nil || out.Type != in.Type || out.Session != in.Session || string(out.Payload) != string(in.Payload) {
		t.Fatalf("decoded %+v, %v", out, err)
	}
}

func TestDecodeRefusesBadFrames(t *testing.T) {
	for _, message := range [][]byte{nil, {4, 0, 0, 0}, {0, 0, 0, 0, 0}, {12, 0, 0, 0, 0}, {99, 0, 0, 0, 0}} {
		if _, err := decodeFrame(message); err == nil {
			t.Errorf("accepted %v", message)
		}
	}
}
