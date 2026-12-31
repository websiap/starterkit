package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"github.com/creack/pty"
)

// Terminal sessions: one shell in a PTY per session id the relay opens (as root when `user` is absent from the open
// frame, or as an existing ordinary Linux account using SysProcAttr.Credential). Output goes back as data frames;
// when the shell ends, an exit frame says so and the session is forgotten.
//
// Choice of SysProcAttr.Credential over runuser/su with PAM:
// - The agent is a static binary (CGO_ENABLED=0) with no dependency on runuser/su or PAM configuration.
// - No wrapper process sits between the agent and the shell, so cmd.Process.Pid is the shell's PID and process group
//   leader; Kill(-pid, SIGHUP) ends the shell and its foreground processes identically to root.
// - The agent controls the exact environment, closes root descriptors (Go opens files with O_CLOEXEC), and chowns the
//   slave PTY to the user so tmux/screen work.
// - Trade-off: PAM session modules (pam_limits, pam_motd, pam_env, pam_systemd) are not run; /etc/shadow locked/expired
//   checks, supplementary groups from /etc/group, a clean env, and umask 0022 are applied explicitly.
//
// Sessions outlive the connection to the app: while it is down, a shell runs on and the end of its output is kept.
// The next hello lists the sessions, and the relay resumes each from the last byte it has, or closes it. One that is
// not resumed within keepFor is hung up: a shell nobody can reach must not stay.

const (
	maxSessions = 32
	keepFor     = 10 * time.Minute
	keepOutput  = 256 * 1024
	chunkSize   = 32 * 1024
)

type size struct {
	Cols uint16 `json:"cols"`
	Rows uint16 `json:"rows"`
}

type ptySession struct {
	id   uint32
	cmd  *exec.Cmd
	file *os.File

	mu     sync.Mutex        // guards the fields below; held while sending, so output stays in order
	send   func(frame) error // nil while the relay has not (re)taken the session on this connection
	tail   []byte            // the end of the output (at least the last keepOutput bytes of it)
	total  uint64            // bytes of output so far
	exited bool
	code   int
	expiry *time.Timer // hangs up a session whose connection is gone

	// Guarded by sessions.mu.
	done   bool // the shell ended; the session stays only until its exit is told
	closed bool // hung up: nobody waits for its exit
}

type openRequest struct {
	size
	// nil ONLY when the JSON key "user" is absent (meaning root). Any present invalid value is an error.
	user *string
}

type sessions struct {
	mu      sync.Mutex
	open    map[uint32]*ptySession
	send    func(frame) error // of the current connection, nil without one
	shell   []string
	keepFor time.Duration
	users   userDB
}

func newSessions() *sessions {
	return &sessions{open: map[uint32]*ptySession{}, shell: loginShell(), keepFor: keepFor, users: defaultUserDB()}
}

// attach starts using a new connection. Kept sessions wait for the relay to resume them.
func (s *sessions) attach(send func(frame) error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.send = send
}

// detach is called when the connection is gone (its pending sends must have been cancelled): shells run on.
func (s *sessions) detach() {
	s.mu.Lock()
	s.send = nil
	s.mu.Unlock()
	for _, session := range s.all() {
		session.mu.Lock()
		session.send = nil
		if session.expiry == nil {
			id := session.id
			session.expiry = time.AfterFunc(s.keepFor, func() { s.stop(id) })
		}
		session.mu.Unlock()
	}
}

func (s *sessions) all() []*ptySession {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := make([]*ptySession, 0, len(s.open))
	for _, session := range s.open {
		list = append(list, session)
	}
	return list
}

// ids of the sessions kept here, for the hello.
func (s *sessions) ids() []uint32 {
	ids := []uint32{}
	for _, session := range s.all() {
		ids = append(ids, session.id)
	}
	return ids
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

func userShellEnv(u linuxUserInfo) []string {
	return []string{
		"TERM=xterm-256color", "HOME=" + u.home, "USER=" + u.name, "LOGNAME=" + u.name,
		"SHELL=" + u.shell,
		"PATH=/usr/local/bin:/usr/bin:/bin",
		"LANG=" + envOr("LANG", "C.UTF-8"),
	}
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func parseSize(payload []byte) (size, error) {
	var s size
	if err := json.Unmarshal(payload, &s); err != nil || s.Cols == 0 || s.Rows == 0 || s.Cols > 1000 || s.Rows > 1000 {
		return s, errors.New("bad size")
	}
	return s, nil
}

// parseOpenRequest parses an open frame strictly: "user" absent means root; "user" present must be a valid
// non-root Linux login name string (never null, empty, non-string, or "root").
func parseOpenRequest(payload []byte) (openRequest, error) {
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(payload, &raw); err != nil || raw == nil {
		return openRequest{}, errors.New("Permintaan membuka terminal tidak valid.")
	}
	colsRaw, hasCols := raw["cols"]
	rowsRaw, hasRows := raw["rows"]
	if !hasCols || !hasRows {
		return openRequest{}, errors.New("Ukuran terminal tidak valid.")
	}
	var cols, rows uint16
	if json.Unmarshal(colsRaw, &cols) != nil || json.Unmarshal(rowsRaw, &rows) != nil || cols == 0 || rows == 0 || cols > 1000 || rows > 1000 {
		return openRequest{}, errors.New("Ukuran terminal tidak valid.")
	}
	req := openRequest{size: size{Cols: cols, Rows: rows}}
	if userRaw, hasUser := raw["user"]; hasUser {
		trimmed := bytes.TrimSpace(userRaw)
		if len(trimmed) == 0 || trimmed[0] != '"' {
			return openRequest{}, errors.New("Akun Linux pada permintaan terminal tidak valid.")
		}
		var name string
		if json.Unmarshal(trimmed, &name) != nil || !validNonRootUserName(name) {
			return openRequest{}, errors.New("Akun Linux pada permintaan terminal tidak valid.")
		}
		req.user = &name
	}
	return req, nil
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
	case frameResume:
		s.resume(f.Session, f.Payload)
	}
}

func (s *sessions) get(id uint32) *ptySession {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.open[id]
}

func (s *sessions) start(id uint32, payload []byte) {
	req, err := parseOpenRequest(payload)
	if err != nil {
		s.exitReason(id, -1, err.Error())
		return
	}
	var target *linuxUserInfo
	if req.user != nil {
		info, err := s.users.lookup(*req.user)
		if err != nil {
			s.exitReason(id, -1, err.Error())
			return
		}
		target = &info
	}
	s.mu.Lock()
	if _, taken := s.open[id]; taken || len(s.open) >= maxSessions {
		s.mu.Unlock()
		if !taken {
			s.exitReason(id, -1, "Batas jumlah sesi terminal di server sudah tercapai.")
		}
		return
	}
	var (
		cmd  *exec.Cmd
		file *os.File
	)
	if target != nil {
		file, cmd, err = startUserShell(*target, req.size)
	} else {
		cmd = exec.Command(s.shell[0], s.shell[1:]...)
		cmd.Env = shellEnv()
		if home, _ := account(); home != "" {
			if info, statErr := os.Stat(home); statErr == nil && info.IsDir() {
				cmd.Dir = home
			}
		}
		file, err = pty.StartWithSize(cmd, &pty.Winsize{Cols: req.Cols, Rows: req.Rows})
	}
	if err != nil {
		s.mu.Unlock()
		s.exitReason(id, -1, err.Error())
		return
	}
	session := &ptySession{id: id, cmd: cmd, file: file, send: s.send}
	s.open[id] = session
	send := s.send
	s.mu.Unlock()
	if target != nil && send != nil {
		infoPayload, _ := json.Marshal(map[string][]string{"privileged_groups": target.privilegedGroups})
		_ = send(frame{Type: frameInfo, Session: id, Payload: infoPayload})
	}
	go s.pump(session)
}

// startUserShell starts the target user's login shell in their home directory with uid, gid, supplementary groups,
// a clean environment, and a PTY slave owned by that user (mode 0600) so tmux and screen work.
func startUserShell(u linuxUserInfo, sz size) (*os.File, *exec.Cmd, error) {
	master, slave, err := pty.Open()
	if err != nil {
		return nil, nil, errors.New("Gagal menyiapkan terminal di server.")
	}
	if err := slave.Chown(int(u.uid), int(u.gid)); err != nil {
		_ = slave.Close()
		_ = master.Close()
		return nil, nil, errors.New("Gagal mengatur kepemilikan terminal untuk akun Linux.")
	}
	if err := slave.Chmod(0o600); err != nil {
		_ = slave.Close()
		_ = master.Close()
		return nil, nil, errors.New("Gagal mengatur izin terminal untuk akun Linux.")
	}
	if err := pty.Setsize(master, &pty.Winsize{Cols: sz.Cols, Rows: sz.Rows}); err != nil {
		_ = slave.Close()
		_ = master.Close()
		return nil, nil, errors.New("Gagal mengatur ukuran terminal.")
	}
	cmd := exec.Command(u.shell)
	// POSIX login shell convention: leading "-" in argv[0] works for bash, dash, sh, zsh, etc.
	cmd.Args = []string{"-" + filepath.Base(u.shell)}
	cmd.Dir = u.home
	cmd.Env = userShellEnv(u)
	cmd.Stdin = slave
	cmd.Stdout = slave
	cmd.Stderr = slave
	cmd.SysProcAttr = &syscall.SysProcAttr{
		Setsid:  true,
		Setctty: true,
		Credential: &syscall.Credential{
			Uid:    u.uid,
			Gid:    u.gid,
			Groups: u.groups,
		},
	}
	if err := cmd.Start(); err != nil {
		_ = slave.Close()
		_ = master.Close()
		return nil, nil, errors.New("Gagal menjalankan shell untuk akun Linux tersebut.")
	}
	_ = slave.Close()
	return master, cmd, nil
}

// resume continues a kept session on this connection: the output from byte `from` on (or from the first line still
// kept), then live output again.
func (s *sessions) resume(id uint32, payload []byte) {
	var request struct {
		From uint64 `json:"from"`
	}
	session := s.get(id)
	if session == nil || json.Unmarshal(payload, &request) != nil {
		s.exit(id, -1)
		return
	}
	if sz, err := parseSize(payload); err == nil {
		_ = pty.Setsize(session.file, &pty.Winsize{Cols: sz.Cols, Rows: sz.Rows})
	}
	s.mu.Lock()
	send := s.send
	s.mu.Unlock()
	if send == nil {
		return
	}
	session.mu.Lock()
	defer session.mu.Unlock()
	first := session.total - uint64(len(session.tail))
	from := min(request.From, session.total)
	if from < first {
		from = first + uint64(bytes.IndexByte(session.tail, '\n')+1)
	}
	at, _ := json.Marshal(map[string]uint64{"at": from})
	if send(frame{Type: frameResume, Session: id, Payload: at}) != nil {
		return
	}
	for missed := session.tail[from-first:]; len(missed) > 0; {
		n := min(len(missed), chunkSize)
		if send(frame{Type: frameData, Session: id, Payload: missed[:n]}) != nil {
			return
		}
		missed = missed[n:]
	}
	if session.expiry != nil {
		session.expiry.Stop()
		session.expiry = nil
	}
	session.send = send
	if session.exited && session.sendExit() {
		s.forget(session)
	}
}

// pump reads the shell's output until it ends, then reports its exit code.
func (s *sessions) pump(session *ptySession) {
	buf := make([]byte, chunkSize)
	for {
		n, err := session.file.Read(buf)
		if n > 0 {
			session.output(buf[:n])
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
	session.mu.Lock()
	session.exited, session.code = true, code
	told := session.sendExit()
	session.mu.Unlock()
	s.mu.Lock()
	session.done = true
	forget := told || session.closed
	s.mu.Unlock()
	if forget {
		s.forget(session)
	}
}

// output keeps the bytes and sends them when connected. A failed send means the connection is gone: they stay kept.
func (session *ptySession) output(data []byte) {
	session.mu.Lock()
	defer session.mu.Unlock()
	session.tail = append(session.tail, data...)
	session.total += uint64(len(data))
	if len(session.tail) > 2*keepOutput {
		session.tail = append([]byte(nil), session.tail[len(session.tail)-keepOutput:]...)
	}
	if session.send != nil && session.send(frame{Type: frameData, Session: session.id, Payload: data}) != nil {
		session.send = nil
	}
}

// sendExit tells the exit code when connected. Call with session.mu held.
func (session *ptySession) sendExit() bool {
	return session.send != nil && session.send(exitFrame(session.id, session.code, "")) == nil
}

func (s *sessions) forget(session *ptySession) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.open[session.id] == session {
		delete(s.open, session.id)
	}
}

func exitFrame(id uint32, code int, reason string) frame {
	if reason != "" {
		payload, _ := json.Marshal(map[string]any{"code": code, "reason": reason})
		return frame{Type: frameExit, Session: id, Payload: payload}
	}
	payload, _ := json.Marshal(map[string]int{"code": code})
	return frame{Type: frameExit, Session: id, Payload: payload}
}

// exit reports a session that has no shell (it could not start, or is no longer here).
func (s *sessions) exit(id uint32, code int) {
	s.exitReason(id, code, "")
}

func (s *sessions) exitReason(id uint32, code int, reason string) {
	s.mu.Lock()
	send := s.send
	s.mu.Unlock()
	if send != nil {
		_ = send(exitFrame(id, code, reason))
	}
}

// stop hangs up the session's whole process group, as closing a terminal window does.
func (s *sessions) stop(id uint32) {
	s.mu.Lock()
	session := s.open[id]
	if session == nil {
		s.mu.Unlock()
		return
	}
	session.closed = true
	if session.done {
		delete(s.open, id)
		s.mu.Unlock()
		return
	}
	s.mu.Unlock()
	_ = syscall.Kill(-session.cmd.Process.Pid, syscall.SIGHUP)
	_ = session.file.Close()
}

// stopAll ends every session: the agent stops, or the app no longer accepts it.
func (s *sessions) stopAll() {
	for _, session := range s.all() {
		s.stop(session.id)
	}
}

func (s *sessions) count() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.open)
}
