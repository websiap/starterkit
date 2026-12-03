package main

import (
	"encoding/json"
	"strings"
	"sync"
	"testing"
	"time"
)

type recorder struct {
	mu     sync.Mutex
	frames []frame
}

func (r *recorder) send(f frame) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.frames = append(r.frames, f)
	return nil
}

func (r *recorder) output(id uint32) string {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out strings.Builder
	for _, f := range r.frames {
		if f.Type == frameData && f.Session == id {
			out.Write(f.Payload)
		}
	}
	return out.String()
}

func (r *recorder) exitCode(id uint32) (int, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, f := range r.frames {
		if f.Type == frameExit && f.Session == id {
			var body struct{ Code int }
			_ = json.Unmarshal(f.Payload, &body)
			return body.Code, true
		}
	}
	return 0, false
}

func waitFor(t *testing.T, what string, check func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !check() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func newTestSessions() (*sessions, *recorder) {
	r := &recorder{}
	s := newSessions(r.send)
	s.shell = []string{"/bin/sh"}
	return s, r
}

func TestSessionRunsCommandsAndReportsExit(t *testing.T) {
	s, r := newTestSessions()
	s.handle(frame{Type: frameOpen, Session: 7, Payload: []byte(`{"cols":80,"rows":24}`)})
	s.handle(frame{Type: frameData, Session: 7, Payload: []byte("echo hello-$((40+2))\n")})
	waitFor(t, "output", func() bool { return strings.Contains(r.output(7), "hello-42") })
	s.handle(frame{Type: frameResize, Session: 7, Payload: []byte(`{"cols":120,"rows":40}`)})
	s.handle(frame{Type: frameData, Session: 7, Payload: []byte("stty size; exit 3\n")})
	waitFor(t, "exit", func() bool { _, ok := r.exitCode(7); return ok })
	if code, _ := r.exitCode(7); code != 3 {
		t.Fatalf("exit code %d", code)
	}
	if !strings.Contains(r.output(7), "40 120") {
		t.Fatalf("resize not applied: %q", r.output(7))
	}
	if s.count() != 0 {
		t.Fatal("session still open")
	}
}

func TestCloseHangsUpTheShell(t *testing.T) {
	s, r := newTestSessions()
	s.handle(frame{Type: frameOpen, Session: 1, Payload: []byte(`{"cols":80,"rows":24}`)})
	s.handle(frame{Type: frameData, Session: 1, Payload: []byte("echo ready\n")})
	waitFor(t, "ready", func() bool { return strings.Contains(r.output(1), "ready") })
	s.handle(frame{Type: frameClose, Session: 1})
	waitFor(t, "exit", func() bool { _, ok := r.exitCode(1); return ok })
}

func TestOpenRefusesBadSizeAndDuplicates(t *testing.T) {
	s, r := newTestSessions()
	s.handle(frame{Type: frameOpen, Session: 2, Payload: []byte(`{}`)})
	if code, ok := r.exitCode(2); !ok || code != -1 {
		t.Fatal("bad size accepted")
	}
	s.handle(frame{Type: frameOpen, Session: 3, Payload: []byte(`{"cols":80,"rows":24}`)})
	s.handle(frame{Type: frameOpen, Session: 3, Payload: []byte(`{"cols":80,"rows":24}`)})
	if s.count() != 1 {
		t.Fatalf("sessions = %d", s.count())
	}
	s.stopAll()
	waitFor(t, "exit", func() bool { _, ok := r.exitCode(3); return ok })
}
