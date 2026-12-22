package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"syscall"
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
	f.Payload = append([]byte(nil), f.Payload...) // the sender reuses its buffer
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
	s := newSessions()
	s.attach(r.send)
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

func (r *recorder) resumedAt(id uint32) (uint64, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, f := range r.frames {
		if f.Type == frameResume && f.Session == id {
			var body struct{ At uint64 }
			_ = json.Unmarshal(f.Payload, &body)
			return body.At, true
		}
	}
	return 0, false
}

func (s *sessions) kept(id uint32) (total uint64, exited bool) {
	session := s.get(id)
	session.mu.Lock()
	defer session.mu.Unlock()
	return session.total, session.exited
}

func openWithoutEcho(t *testing.T, s *sessions, r *recorder, id uint32) {
	t.Helper()
	s.handle(frame{Type: frameOpen, Session: id, Payload: []byte(`{"cols":80,"rows":24}`)})
	s.handle(frame{Type: frameData, Session: id, Payload: []byte("PS1=; stty -echo; echo rea''dy\n")})
	waitFor(t, "ready", func() bool { return strings.Contains(r.output(id), "ready\r\n") })
}

func resumeFrom(id uint32, from uint64) frame {
	return frame{Type: frameResume, Session: id, Payload: []byte(fmt.Sprintf(`{"from":%d,"cols":100,"rows":30}`, from))}
}

func TestShellSurvivesALostConnection(t *testing.T) {
	s, before := newTestSessions()
	openWithoutEcho(t, s, before, 5)
	s.handle(frame{Type: frameData, Session: 5, Payload: []byte("X=same; sleep 0.3; echo missed\n")})
	s.detach()
	seen := uint64(len(before.output(5)))
	waitFor(t, "output while away", func() bool { total, _ := s.kept(5); return total >= seen+8 })
	if ids := s.ids(); len(ids) != 1 || ids[0] != 5 {
		t.Fatalf("ids = %v", ids)
	}

	after := &recorder{}
	s.attach(after.send)
	s.handle(resumeFrom(5, seen))
	if at, ok := after.resumedAt(5); !ok || at != seen {
		t.Fatalf("resumed at %d, want %d", at, seen)
	}
	if got := after.output(5); got != "missed\r\n" {
		t.Fatalf("replayed %q", got)
	}
	s.handle(frame{Type: frameData, Session: 5, Payload: []byte("echo $X; stty size; exit 4\n")})
	waitFor(t, "exit", func() bool { _, ok := after.exitCode(5); return ok })
	if got := after.output(5); got != "missed\r\nsame\r\n30 100\r\n" {
		t.Fatalf("output %q", got)
	}
	waitFor(t, "forgotten", func() bool { return s.count() == 0 })
}

func TestExitWhileAwayIsToldOnResume(t *testing.T) {
	s, r := newTestSessions()
	openWithoutEcho(t, s, r, 6)
	s.handle(frame{Type: frameData, Session: 6, Payload: []byte("sleep 0.2; echo last; exit 9\n")})
	s.detach()
	waitFor(t, "exit", func() bool { _, exited := s.kept(6); return exited })
	after := &recorder{}
	s.attach(after.send)
	s.handle(resumeFrom(6, uint64(len(r.output(6)))))
	if code, ok := after.exitCode(6); !ok || code != 9 || after.output(6) != "last\r\n" {
		t.Fatalf("exit %d %v, output %q", code, ok, after.output(6))
	}
	if s.count() != 0 {
		t.Fatal("session still open")
	}
}

func TestResumeStartsAtALineWhenOutputIsGone(t *testing.T) {
	s, r := newTestSessions()
	openWithoutEcho(t, s, r, 8)
	s.detach()
	session := s.get(8)
	line := strings.Repeat("x", 98) + "\r\n"
	for range 6000 {
		session.output([]byte(line))
	}
	after := &recorder{}
	s.attach(after.send)
	s.handle(resumeFrom(8, 0))
	at, ok := after.resumedAt(8)
	total, _ := s.kept(8)
	got := after.output(8)
	if !ok || at == 0 || at+uint64(len(got)) != total || len(got) < keepOutput-100 || len(got)%100 != 0 {
		t.Fatalf("at %d, %d bytes of %d", at, len(got), total)
	}
	s.stopAll()
}

func TestUnresumedSessionIsHungUp(t *testing.T) {
	s, r := newTestSessions()
	s.keepFor = 200 * time.Millisecond
	openWithoutEcho(t, s, r, 9)
	pid := s.get(9).cmd.Process.Pid
	s.detach()
	s.attach((&recorder{}).send) // connected again, but the relay does not ask for it
	waitFor(t, "hang-up", func() bool { return s.count() == 0 })
	if err := syscall.Kill(pid, 0); err == nil {
		t.Fatal("shell still running")
	}
}
