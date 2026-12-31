package main

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"
)

func writeFile(t *testing.T, dir, name, content string) string {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestParseOpenRequest(t *testing.T) {
	req, err := parseOpenRequest([]byte(`{"cols":80,"rows":24}`))
	if err != nil || req.user != nil || req.Cols != 80 || req.Rows != 24 {
		t.Fatalf("root open failed: %+v, %v", req, err)
	}
	req, err = parseOpenRequest([]byte(`{"cols":100,"rows":30,"user":"deploy_1"}`))
	if err != nil || req.user == nil || *req.user != "deploy_1" {
		t.Fatalf("user open failed: %+v, %v", req, err)
	}
	bad := []string{
		`not-json`,
		`null`,
		`[]`,
		`{}`,
		`{"cols":0,"rows":24}`,
		`{"cols":80,"rows":1001}`,
		`{"cols":80,"rows":24,"user":null}`,
		`{"cols":80,"rows":24,"user":""}`,
		`{"cols":80,"rows":24,"user":123}`,
		`{"cols":80,"rows":24,"user":{}}`,
		`{"cols":80,"rows":24,"user":"root"}`,
		`{"cols":80,"rows":24,"user":"Root"}`,
		`{"cols":80,"rows":24,"user":"-bad"}`,
		`{"cols":80,"rows":24,"user":"1abc"}`,
		`{"cols":80,"rows":24,"user":"a;id"}`,
		`{"cols":80,"rows":24,"user":"deploy "}`,
		`{"cols":80,"rows":24,"user":"` + strings.Repeat("a", 33) + `"}`,
	}
	for _, payload := range bad {
		if _, err := parseOpenRequest([]byte(payload)); err == nil {
			t.Errorf("expected refusal for %s", payload)
		}
	}
}

func TestIsLockedShadowPassword(t *testing.T) {
	cases := []struct {
		pw     string
		locked bool
	}{
		{"", false},
		{"!", false},
		{"!!", false},
		{"*", false},
		{"!*", false},
		{"*!", false},
		{"!**", false},
		{"$6$saltsalt$abcLKdef1234567890", false},
		{"$y$j9T$AbcLKx12$9xYzLKhashValue", false},
		{"LK", true},
		{"!LK", true},
		{"*LK", true},
		{"!!LK", true},
		{"!$6$saltsalt$abc1234567890", true},
		{"*$y$j9T$Abc12345$hashValue", true},
	}
	for _, tc := range cases {
		if got := isLockedShadowPassword(tc.pw); got != tc.locked {
			t.Errorf("isLockedShadowPassword(%q) = %v, want %v", tc.pw, got, tc.locked)
		}
	}
}

func TestLookupLinuxUser(t *testing.T) {
	dir := t.TempDir()
	home := filepath.Join(dir, "home-deploy")
	if err := os.Mkdir(home, 0o755); err != nil {
		t.Fatal(err)
	}
	fakeShell := writeFile(t, dir, "myshell", "#!/bin/sh\n")
	if err := os.Chmod(fakeShell, 0o755); err != nil {
		t.Fatal(err)
	}
	fakeNoLogin := writeFile(t, dir, "nologin", "#!/bin/sh\n")
	if err := os.Chmod(fakeNoLogin, 0o755); err != nil {
		t.Fatal(err)
	}
	symNoLogin := filepath.Join(dir, "sneaky-sh")
	if err := os.Symlink(fakeNoLogin, symNoLogin); err != nil {
		t.Fatal(err)
	}
	now := time.Unix(20000*86400, 0)
	passwd := strings.Join([]string{
		"root:x:0:0:root:/root:" + fakeShell,
		"fakero:x:0:1000:fake root:" + home + ":" + fakeShell,
		"deploy:x:1001:1001::" + home + ":" + fakeShell,
		"ops:x:1002:1002::" + home + ":" + fakeShell,
		"wheelie:x:1003:27::" + home + ":" + fakeShell,
		"noshell:x:1004:1004::" + home + ":" + fakeNoLogin,
		"symshell:x:1005:1005::" + home + ":" + symNoLogin,
		"nohome:x:1006:1006::/nonexistent-home-xyz:" + fakeShell,
		"locked:x:1007:1007::" + home + ":" + fakeShell,
		"expired:x:1008:1008::" + home + ":" + fakeShell,
		"expzero:x:1009:1009::" + home + ":" + fakeShell,
		"dup:x:1010:1010::" + home + ":" + fakeShell,
		"dup:x:1011:1011::" + home + ":" + fakeShell,
	}, "\n") + "\n"
	groups := strings.Join([]string{
		"root:x:0:",
		"sudo:x:27:ops",
		"docker:x:999:ops,nobody",
		"www-data:x:33:deploy,ops",
		"deploy:x:1001:",
		"ops:x:1002:",
		"wheelie:x:1003:",
	}, "\n") + "\n"
	shadow := strings.Join([]string{
		"deploy:!:19000:0:99999:7:::",
		"ops:!!:19000:0:99999:7::25000:",
		"wheelie:*:19000:0:99999:7:::",
		"locked:!$6$salt$hash:19000:0:99999:7:::",
		"expired:!:19000:0:99999:7::19999:",
		"expzero:!:19000:0:99999:7::0:",
	}, "\n") + "\n"

	db := userDB{
		passwdPath: writeFile(t, dir, "passwd", passwd),
		groupPath:  writeFile(t, dir, "group", groups),
		shadowPath: writeFile(t, dir, "shadow", shadow),
		now:        func() time.Time { return now },
	}

	u, err := db.lookup("deploy")
	if err != nil {
		t.Fatalf("deploy rejected: %v", err)
	}
	if u.uid != 1001 || u.gid != 1001 || !slices.Equal(u.groups, []uint32{33}) || len(u.privilegedGroups) != 0 || u.privilegedGroups == nil {
		t.Fatalf("unexpected deploy info: %+v", u)
	}

	ops, err := db.lookup("ops")
	if err != nil {
		t.Fatalf("ops rejected: %v", err)
	}
	if !slices.Equal(ops.groups, []uint32{27, 999, 33}) || !slices.Equal(ops.privilegedGroups, []string{"docker", "sudo"}) {
		t.Fatalf("unexpected ops info: %+v", ops)
	}

	wheelie, err := db.lookup("wheelie")
	if err != nil {
		t.Fatalf("wheelie rejected: %v", err)
	}
	if !slices.Equal(wheelie.privilegedGroups, []string{"sudo"}) {
		t.Fatalf("primary privileged group not detected: %+v", wheelie.privilegedGroups)
	}

	refused := []string{"root", "fakero", "missing", "noshell", "symshell", "nohome", "locked", "expired", "expzero", "dup", "bad!name"}
	for _, name := range refused {
		if _, err := db.lookup(name); err == nil {
			t.Errorf("expected lookup(%q) to fail", name)
		}
	}

	// Unreadable/missing shadow skips shadow checks gracefully.
	dbNoShadow := db
	dbNoShadow.shadowPath = filepath.Join(dir, "missing-shadow")
	if _, err := dbNoShadow.lookup("locked"); err != nil {
		t.Fatalf("missing shadow should skip shadow check: %v", err)
	}
}

func (r *recorder) exitInfo(id uint32) (code int, reason string, ok bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, f := range r.frames {
		if f.Type == frameExit && f.Session == id {
			var body struct {
				Code   int    `json:"code"`
				Reason string `json:"reason"`
			}
			_ = json.Unmarshal(f.Payload, &body)
			return body.Code, body.Reason, true
		}
	}
	return 0, "", false
}

func (r *recorder) privilegedGroups(id uint32) ([]string, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, f := range r.frames {
		if f.Type == frameInfo && f.Session == id {
			var body struct {
				Groups []string `json:"privileged_groups"`
			}
			if json.Unmarshal(f.Payload, &body) == nil {
				return body.Groups, true
			}
		}
	}
	return nil, false
}

func TestOpenRefusesBadUserWithoutFallingBackToRoot(t *testing.T) {
	s, r := newTestSessions()
	cases := []struct {
		id      uint32
		payload string
	}{
		{10, `{"cols":80,"rows":24,"user":null}`},
		{11, `{"cols":80,"rows":24,"user":""}`},
		{12, `{"cols":80,"rows":24,"user":"root"}`},
		{13, `{"cols":80,"rows":24,"user":42}`},
		{14, `{"cols":80,"rows":24,"user":"no_such_websiap_user_xyz"}`},
	}
	for _, tc := range cases {
		s.handle(frame{Type: frameOpen, Session: tc.id, Payload: []byte(tc.payload)})
		code, reason, ok := r.exitInfo(tc.id)
		if !ok || code != -1 || reason == "" {
			t.Errorf("payload %s: got ok=%v code=%d reason=%q", tc.payload, ok, code, reason)
		}
	}
	if s.count() != 0 {
		t.Fatalf("sessions left open: %d", s.count())
	}
}

// Root-only integration test (run in Docker as root): verifies a real PTY shell under another UID.
func TestUserShellAsRoot(t *testing.T) {
	if os.Geteuid() != 0 {
		t.Skip("requires root (run in Docker)")
	}
	name := "websiap_test_u"
	groupName := "docker"
	_ = exec.Command("userdel", "-r", name).Run()
	if err := exec.Command("useradd", "-m", "-s", "/bin/sh", name).Run(); err != nil {
		t.Fatalf("useradd failed: %v", err)
	}
	t.Cleanup(func() { _ = exec.Command("userdel", "-r", name).Run() })

	// Ensure a privileged group exists and add the test user to it.
	if exec.Command("getent", "group", groupName).Run() != nil {
		if err := exec.Command("groupadd", groupName).Run(); err != nil {
			t.Fatalf("groupadd failed: %v", err)
		}
		t.Cleanup(func() { _ = exec.Command("groupdel", groupName).Run() })
	}
	if err := exec.Command("usermod", "-aG", groupName, name).Run(); err != nil {
		t.Fatalf("usermod failed: %v", err)
	}

	// Open a root-only file in the parent process to prove O_CLOEXEC prevents leaking it to the child.
	secretFile := filepath.Join(t.TempDir(), "root-secret")
	if err := os.WriteFile(secretFile, []byte("TOP-SECRET"), 0o600); err != nil {
		t.Fatal(err)
	}
	secretFD, err := os.Open(secretFile)
	if err != nil {
		t.Fatal(err)
	}
	defer secretFD.Close()

	// Set a root-only environment variable in the agent process.
	t.Setenv("WEBSIAP_ROOT_SECRET", "DO-NOT-LEAK")

	s, r := newTestSessions()
	s.handle(frame{Type: frameOpen, Session: 42, Payload: []byte(`{"cols":80,"rows":24,"user":"` + name + `"}`)})
	waitFor(t, "info frame", func() bool { _, ok := r.privilegedGroups(42); return ok })
	groups, _ := r.privilegedGroups(42)
	if !slices.Equal(groups, []string{groupName}) {
		t.Fatalf("privileged_groups = %v, want [%s]", groups, groupName)
	}

	cmd := "PS1=; stty -echo; echo USER=$(id -un) UID=$(id -u) GID=$(id -g) GRPS=$(id -Gn) HOME=$HOME PWD=$(pwd) UMASK=$(umask) SECRET=${WEBSIAP_ROOT_SECRET:-none}; " +
		"echo TTY_OWNER=$(stat -c %U $(tty)); " +
		"echo FDS=$(for f in /proc/self/fd/*; do readlink $f 2>/dev/null; done | tr '\\n' ','); " +
		"echo DONE''_CHECK\n"
	s.handle(frame{Type: frameData, Session: 42, Payload: []byte(cmd)})
	waitFor(t, "check output", func() bool { return strings.Contains(r.output(42), "DONE_CHECK") })
	out := r.output(42)
	for _, want := range []string{
		"USER=" + name,
		"HOME=/home/" + name,
		"PWD=/home/" + name,
		"SECRET=none",
		"TTY_OWNER=" + name,
		groupName,
	} {
		if !strings.Contains(out, want) {
			t.Errorf("missing %q in output:\n%s", want, out)
		}
	}
	if strings.Contains(out, "root-secret") {
		t.Errorf("root file descriptor leaked to child:\n%s", out)
	}
	if strings.Contains(out, "UID=0 ") {
		t.Errorf("shell ran as uid 0:\n%s", out)
	}

	// Foreground process must be hung up when the session closes.
	s.handle(frame{Type: frameData, Session: 42, Payload: []byte("sh -c 'echo CHILD_''PID=$$; exec sleep 60'\n")})
	waitFor(t, "child pid", func() bool { return strings.Contains(r.output(42), "CHILD_PID=") })
	var childPid int
	for _, line := range strings.Split(r.output(42), "\n") {
		line = strings.TrimSpace(line)
		if rest, ok := strings.CutPrefix(line, "CHILD_PID="); ok {
			_ = json.Unmarshal([]byte(rest), &childPid)
		}
	}
	if childPid <= 0 {
		t.Fatalf("could not parse child PID from %q", r.output(42))
	}
	s.handle(frame{Type: frameClose, Session: 42})
	waitFor(t, "session exit", func() bool { _, ok := r.exitCode(42); return ok })
	waitFor(t, "child killed", func() bool { return syscall.Kill(childPid, 0) != nil })
}
