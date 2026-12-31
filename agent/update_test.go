package main

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func makeTestUpdater(t *testing.T, serverURL, currentVer, arch string, binContent []byte) (*updater, string, *[]int) {
	t.Helper()
	dir := t.TempDir()
	selfPath := filepath.Join(dir, "websiap-agent")
	if err := os.WriteFile(selfPath, binContent, 0o755); err != nil {
		t.Fatal(err)
	}
	statePath := filepath.Join(t.TempDir(), "update.json")
	var exits []int
	u := &updater{
		baseURL:        serverURL,
		arch:           arch,
		currentVersion: currentVer,
		selfPath:       selfPath,
		statePath:      statePath,
		client:         &http.Client{Timeout: 5 * time.Second},
		maxBytes:       1024 * 1024,
		maxSumsBytes:   64 * 1024,
		runVersion:     func(string) (string, error) { return "0.4.0", nil },
		exit:           func(code int) { exits = append(exits, code) },
		now:            func() time.Time { return time.Unix(1_700_000_000, 0) },
		verifyTimeout:  2 * time.Minute,
	}
	return u, selfPath, &exits
}

func TestCompareSemver(t *testing.T) {
	cases := []struct {
		a, b string
		want int
		ok   bool
	}{
		{"0.3.0", "0.3.0", 0, true},
		{"0.3.1", "0.3.0", 1, true},
		{"0.2.9", "0.3.0", -1, true},
		{"1.0.0", "0.9.9", 1, true},
		{"v0.3.0", "0.3.0", 0, false},
		{"dev", "0.3.0", 0, false},
		{"0.3", "0.3.0", 0, false},
	}
	for _, tc := range cases {
		got, ok := compareSemver(tc.a, tc.b)
		if got != tc.want || ok != tc.ok {
			t.Errorf("compareSemver(%q, %q) = (%d, %v), want (%d, %v)", tc.a, tc.b, got, ok, tc.want, tc.ok)
		}
	}
}

func TestUpdaterSuccessAndBackup(t *testing.T) {
	oldBin := []byte("old-agent-binary")
	newBin := []byte("new-agent-binary-v0.4.0")
	sums := sha256Hex(newBin) + "  websiap-agent-linux-amd64\n"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/agent/SHA256SUMS":
			_, _ = w.Write([]byte(sums))
		case "/agent/websiap-agent-linux-amd64":
			_, _ = w.Write(newBin)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	u, selfPath, _ := makeTestUpdater(t, srv.URL, "0.3.0", "amd64", oldBin)
	var sent []frame
	newVer, err := u.stageAndSwap(func(f frame) error {
		sent = append(sent, f)
		return nil
	})
	if err != nil || newVer != "0.4.0" {
		t.Fatalf("stageAndSwap failed: newVer=%q err=%v", newVer, err)
	}
	got, _ := os.ReadFile(selfPath)
	if string(got) != string(newBin) {
		t.Fatalf("binary not swapped: %q", string(got))
	}
	backup, _ := os.ReadFile(filepath.Join(filepath.Dir(selfPath), "websiap-agent.prev"))
	if string(backup) != string(oldBin) {
		t.Fatalf("backup mismatch: %q", string(backup))
	}
	st, ok := u.loadState()
	if !ok || st.Phase != "verifying" || st.From != "0.3.0" || st.To != "0.4.0" {
		t.Fatalf("unexpected state: %+v (ok=%v)", st, ok)
	}
	if len(sent) != 1 || sent[0].Type != frameUpdate || !strings.Contains(string(sent[0].Payload), "restarting") {
		t.Fatalf("expected restarting frame, got %+v", sent)
	}
}

func TestUpdaterRefusesBadUpdates(t *testing.T) {
	oldBin := []byte("old-agent-binary")
	newBin := []byte("new-agent-binary-v0.4.0")

	t.Run("wrong checksum", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/agent/SHA256SUMS" {
				_, _ = w.Write([]byte(strings.Repeat("0", 64) + "  websiap-agent-linux-amd64\n"))
				return
			}
			_, _ = w.Write(newBin)
		}))
		defer srv.Close()
		u, selfPath, _ := makeTestUpdater(t, srv.URL, "0.3.0", "amd64", oldBin)
		if _, err := u.stageAndSwap(nil); err == nil || !strings.Contains(err.Error(), "Checksum") {
			t.Fatalf("expected checksum error, got %v", err)
		}
		got, _ := os.ReadFile(selfPath)
		if string(got) != string(oldBin) {
			t.Fatal("old binary was modified")
		}
	})

	t.Run("truncated file", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/agent/SHA256SUMS" {
				_, _ = w.Write([]byte(sha256Hex(newBin) + "  websiap-agent-linux-amd64\n"))
				return
			}
			_, _ = w.Write(newBin[:5])
		}))
		defer srv.Close()
		u, selfPath, _ := makeTestUpdater(t, srv.URL, "0.3.0", "amd64", oldBin)
		if _, err := u.stageAndSwap(nil); err == nil {
			t.Fatal("expected error for truncated file")
		}
		got, _ := os.ReadFile(selfPath)
		if string(got) != string(oldBin) {
			t.Fatal("old binary was modified")
		}
	})

	t.Run("wrong architecture", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte(sha256Hex(newBin) + "  websiap-agent-linux-arm64\n"))
		}))
		defer srv.Close()
		u, selfPath, _ := makeTestUpdater(t, srv.URL, "0.3.0", "amd64", oldBin)
		if _, err := u.stageAndSwap(nil); err == nil || !strings.Contains(err.Error(), "arsitektur") {
			t.Fatalf("expected arch error, got %v", err)
		}
		got, _ := os.ReadFile(selfPath)
		if string(got) != string(oldBin) {
			t.Fatal("old binary was modified")
		}
	})

	t.Run("same or older version", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/agent/SHA256SUMS" {
				_, _ = w.Write([]byte(sha256Hex(newBin) + "  websiap-agent-linux-amd64\n"))
				return
			}
			_, _ = w.Write(newBin)
		}))
		defer srv.Close()
		for _, ver := range []string{"0.3.0", "0.2.0", "garbage"} {
			u, selfPath, _ := makeTestUpdater(t, srv.URL, "0.3.0", "amd64", oldBin)
			u.runVersion = func(string) (string, error) { return ver, nil }
			if _, err := u.stageAndSwap(nil); err == nil {
				t.Errorf("expected refusal for version %q", ver)
			}
			got, _ := os.ReadFile(selfPath)
			if string(got) != string(oldBin) {
				t.Errorf("old binary modified for version %q", ver)
			}
		}
	})

	t.Run("size limit exceeded", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/agent/SHA256SUMS" {
				_, _ = w.Write([]byte(sha256Hex(newBin) + "  websiap-agent-linux-amd64\n"))
				return
			}
			_, _ = w.Write(newBin)
		}))
		defer srv.Close()
		u, selfPath, _ := makeTestUpdater(t, srv.URL, "0.3.0", "amd64", oldBin)
		u.maxBytes = 4
		if _, err := u.stageAndSwap(nil); err == nil || !strings.Contains(err.Error(), "batas") {
			t.Fatalf("expected size limit error, got %v", err)
		}
		got, _ := os.ReadFile(selfPath)
		if string(got) != string(oldBin) {
			t.Fatal("old binary was modified")
		}
	})

	t.Run("read-only folder", func(t *testing.T) {
		if os.Geteuid() == 0 {
			t.Skip("root bypasses read-only directory mode bits")
		}
		u, selfPath, _ := makeTestUpdater(t, "https://example.com", "0.3.0", "amd64", oldBin)
		dir := filepath.Dir(selfPath)
		if err := os.Chmod(dir, 0o555); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = os.Chmod(dir, 0o755) })
		if _, err := u.stageAndSwap(nil); err == nil || !strings.Contains(err.Error(), "tidak bisa ditulis") {
			t.Fatalf("expected read-only error, got %v", err)
		}
		got, _ := os.ReadFile(selfPath)
		if string(got) != string(oldBin) {
			t.Fatal("old binary was modified")
		}
	})

	t.Run("non-https remote URL refused", func(t *testing.T) {
		u, _, _ := makeTestUpdater(t, "http://evil.example.com", "0.3.0", "amd64", oldBin)
		if _, err := u.stageAndSwap(nil); err == nil || !strings.Contains(err.Error(), "tidak aman") {
			t.Fatalf("expected unsafe URL error, got %v", err)
		}
	})

	t.Run("redirects refused on sums and binary", func(t *testing.T) {
		target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/agent/SHA256SUMS" {
				_, _ = w.Write([]byte(sha256Hex(newBin) + "  websiap-agent-linux-amd64\n"))
				return
			}
			_, _ = w.Write(newBin)
		}))
		defer target.Close()

		redirSums := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, target.URL+r.URL.Path, http.StatusFound)
		}))
		defer redirSums.Close()
		u1, self1, _ := makeTestUpdater(t, redirSums.URL, "0.3.0", "amd64", oldBin)
		if _, err := u1.stageAndSwap(nil); err == nil {
			t.Fatal("expected redirect refusal for SHA256SUMS")
		}
		if got, _ := os.ReadFile(self1); string(got) != string(oldBin) {
			t.Fatal("old binary modified on sums redirect")
		}

		redirBin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/agent/SHA256SUMS" {
				_, _ = w.Write([]byte(sha256Hex(newBin) + "  websiap-agent-linux-amd64\n"))
				return
			}
			http.Redirect(w, r, target.URL+r.URL.Path, http.StatusFound)
		}))
		defer redirBin.Close()
		u2, self2, _ := makeTestUpdater(t, redirBin.URL, "0.3.0", "amd64", oldBin)
		if _, err := u2.stageAndSwap(nil); err == nil {
			t.Fatal("expected redirect refusal for binary")
		}
		if got, _ := os.ReadFile(self2); string(got) != string(oldBin) {
			t.Fatal("old binary modified on binary redirect")
		}
	})
}

func TestUpdaterRollbackCrashLoopAndTimeout(t *testing.T) {
	oldBin := []byte("old-binary")
	badBin := []byte("bad-new-binary")

	t.Run("crash loop rollback after 3 attempts", func(t *testing.T) {
		u, selfPath, exits := makeTestUpdater(t, "http://localhost:5173", "0.4.0", "amd64", badBin)
		backup := filepath.Join(filepath.Dir(selfPath), "websiap-agent.prev")
		if err := os.WriteFile(backup, oldBin, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := u.saveState(updateState{From: "0.3.0", To: "0.4.0", Backup: backup, StartedAt: u.now().Unix(), Attempts: 0, Phase: "verifying"}); err != nil {
			t.Fatal(err)
		}
		for i := range 3 {
			watch, report, _ := u.checkStartup()
			if !watch || report {
				t.Fatalf("attempt %d: want watch=true report=false, got %v %v", i+1, watch, report)
			}
		}
		// 4th startup rolls back.
		u.checkStartup()
		if len(*exits) != 1 || (*exits)[0] != 1 {
			t.Fatalf("expected exit(1), got %v", *exits)
		}
		got, _ := os.ReadFile(selfPath)
		if string(got) != string(oldBin) {
			t.Fatalf("expected restored old binary, got %q", string(got))
		}
		st, ok := u.loadState()
		if !ok || st.Phase != "rolled_back" || !strings.Contains(st.Reason, "crash") {
			t.Fatalf("unexpected rolled_back state: %+v", st)
		}
		// When the old binary boots next, it only reports once and never rolls back again.
		u.currentVersion = "0.3.0"
		watch, report, _ := u.checkStartup()
		if watch || !report {
			t.Fatalf("old binary after rollback: want watch=false report=true, got %v %v", watch, report)
		}
	})

	t.Run("timeout rollback after 2 minutes", func(t *testing.T) {
		u, selfPath, exits := makeTestUpdater(t, "http://localhost:5173", "0.4.0", "amd64", badBin)
		backup := filepath.Join(filepath.Dir(selfPath), "websiap-agent.prev")
		if err := os.WriteFile(backup, oldBin, 0o755); err != nil {
			t.Fatal(err)
		}
		_ = u.saveState(updateState{From: "0.3.0", To: "0.4.0", Backup: backup, StartedAt: u.now().Unix() - 180, Attempts: 0, Phase: "verifying"})
		u.checkStartup()
		if len(*exits) != 1 || (*exits)[0] != 1 {
			t.Fatalf("expected exit(1), got %v", *exits)
		}
		got, _ := os.ReadFile(selfPath)
		if string(got) != string(oldBin) {
			t.Fatalf("expected restored old binary, got %q", string(got))
		}
		st, _ := u.loadState()
		if st.Phase != "rolled_back" || !strings.Contains(st.Reason, "2 menit") {
			t.Fatalf("unexpected timeout rollback state: %+v", st)
		}
	})
}
