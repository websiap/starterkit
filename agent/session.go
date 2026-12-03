package main

import (
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"os/user"
	"sync"
	"syscall"

	"github.com/creack/pty"
)

// Terminal sessions: one root shell in a PTY per session id the relay opens. Output goes back as data frames;
// when the shell ends, an exit frame says so and the session is forgotten.

const maxSessions = 32

type size struct {
	Cols uint16 `json:"cols"`
	Rows uint16 `json:"rows"`
}

type ptySession struct {
	cmd  *exec.Cmd
	file *os.File
}

type sessions struct {
	mu    sync.Mutex
	open  map[uint32]*ptySession
	send  func(frame) error
	shell []string
}

func newSessions(send func(frame) error) *sessions {
	return &sessions{open: map[uint32]*ptySession{}, send: send, shell: loginShell()}
}

// loginShell is bash when the server has it, else sh, started as a login shell.
func loginShell() []string {
	if _, err := os.Stat("/bin/bash"); err == nil {
		return []string{"/bin/bash", "-l"}
	}
	return []string{"/bin/sh", "-l"}
}

// account is the agent's user and home, from the user database: systemd starts the agent without $HOME.
func account() (home, name string) {
	if u, err := user.Current(); err == nil && u.HomeDir != "" {
		return u.HomeDir, u.Username
	}
	return "/root", "root"
}

func shellEnv() []string {
	home, name := account()
	env := []string{
		"TERM=xterm-256color", "HOME=" + home, "USER=" + name, "LOGNAME=" + name,
		"PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
		"LANG=" + envOr("LANG", "C.UTF-8"),
	}
	return env
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func parseSize(payload []byte) (size, error) {
	var s size
	if err := json.Unmarshal(payload, &s); err != nil || s.Cols == 0 || s.Rows == 0 {
		return s, errors.New("bad size")
	}
	return s, nil
}

func (s *sessions) handle(f frame) {
	switch f.Type {
	case frameOpen:
		s.start(f.Session, f.Payload)
	case frameData:
		if session := s.get(f.Session); session != nil {
			_, _ = session.file.Write(f.Payload)
		}
	case frameResize:
		if session := s.get(f.Session); session != nil {
			if sz, err := parseSize(f.Payload); err == nil {
				_ = pty.Setsize(session.file, &pty.Winsize{Cols: sz.Cols, Rows: sz.Rows})
			}
		}
	case frameClose:
		s.stop(f.Session)
	}
}

func (s *sessions) get(id uint32) *ptySession {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.open[id]
}

func (s *sessions) start(id uint32, payload []byte) {
	sz, err := parseSize(payload)
	if err != nil {
		s.exit(id, -1)
		return
	}
	s.mu.Lock()
	if _, taken := s.open[id]; taken || len(s.open) >= maxSessions {
		s.mu.Unlock()
		if !taken {
			s.exit(id, -1)
		}
		return
	}
	cmd := exec.Command(s.shell[0], s.shell[1:]...)
	cmd.Env = shellEnv()
	if home, _ := account(); home != "" {
		if info, err := os.Stat(home); err == nil && info.IsDir() {
			cmd.Dir = home
		}
	}
	file, err := pty.StartWithSize(cmd, &pty.Winsize{Cols: sz.Cols, Rows: sz.Rows})
	if err != nil {
		s.mu.Unlock()
		s.exit(id, -1)
		return
	}
	session := &ptySession{cmd: cmd, file: file}
	s.open[id] = session
	s.mu.Unlock()
	go s.pump(id, session)
}

// pump sends the shell's output until it ends, then its exit code.
func (s *sessions) pump(id uint32, session *ptySession) {
	buf := make([]byte, 32*1024)
	for {
		n, err := session.file.Read(buf)
		if n > 0 {
			payload := make([]byte, n)
			copy(payload, buf[:n])
			if s.send(frame{Type: frameData, Session: id, Payload: payload}) != nil {
				break
			}
		}
		if err != nil {
			break
		}
	}
	code := 0
	if err := session.cmd.Wait(); err != nil {
		var exitErr *exec.ExitError
		code = -1
		if errors.As(err, &exitErr) {
			code = exitErr.ExitCode()
		}
	}
	_ = session.file.Close()
	s.mu.Lock()
	if s.open[id] == session {
		delete(s.open, id)
	}
	s.mu.Unlock()
	s.exit(id, code)
}

func (s *sessions) exit(id uint32, code int) {
	payload, _ := json.Marshal(map[string]int{"code": code})
	_ = s.send(frame{Type: frameExit, Session: id, Payload: payload})
}

// stop hangs up the session's whole process group, as closing a terminal window does.
func (s *sessions) stop(id uint32) {
	session := s.get(id)
	if session == nil || session.cmd.Process == nil {
		return
	}
	_ = syscall.Kill(-session.cmd.Process.Pid, syscall.SIGHUP)
	_ = session.file.Close()
}

// stopAll ends every session (the connection to the app is gone; sessions never outlive it).
func (s *sessions) stopAll() {
	s.mu.Lock()
	ids := make([]uint32, 0, len(s.open))
	for id := range s.open {
		ids = append(ids, id)
	}
	s.mu.Unlock()
	for _, id := range ids {
		s.stop(id)
	}
}

func (s *sessions) count() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.open)
}
