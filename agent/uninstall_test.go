package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"
)

type uninstallFixture struct {
	root        string
	paths       uninstallPaths
	ops         uninstallOps
	events      *[]string
	unitFile    string
	wantsLink   string
	configFile  string
	configTmp   string
	updateFile  string
	updateTmp   string
	binaryFile  string
	prevFile    string
	prevTmpFile string
}

func makeUninstallFixture(t *testing.T, removeConfigDir bool) uninstallFixture {
	t.Helper()
	root := t.TempDir()
	systemdDir := filepath.Join(root, "etc", "systemd", "system")
	wantsDir := filepath.Join(systemdDir, "multi-user.target.wants")
	cfgDir := filepath.Join(root, "etc", "websiap-agent")
	binDir := filepath.Join(root, "usr", "local", "bin")
	for _, dir := range []string{systemdDir, wantsDir, cfgDir, binDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	f := uninstallFixture{
		root:        root,
		unitFile:    filepath.Join(systemdDir, "websiap-agent.service"),
		wantsLink:   filepath.Join(wantsDir, "websiap-agent.service"),
		configFile:  filepath.Join(cfgDir, "config.json"),
		configTmp:   filepath.Join(cfgDir, "config.json.tmp"),
		updateFile:  filepath.Join(cfgDir, "update.json"),
		updateTmp:   filepath.Join(cfgDir, "update.json.tmp"),
		binaryFile:  filepath.Join(binDir, "websiap-agent"),
		prevFile:    filepath.Join(binDir, "websiap-agent.prev"),
		prevTmpFile: filepath.Join(binDir, "websiap-agent.prev.tmp"),
	}
	for _, path := range []string{f.unitFile, f.configFile, f.configTmp, f.updateFile, f.updateTmp, f.binaryFile, f.prevFile, f.prevTmpFile} {
		if err := os.WriteFile(path, []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(f.unitFile, f.wantsLink); err != nil {
		t.Fatal(err)
	}
	events := []string{}
	f.events = &events
	f.paths = uninstallPaths{
		unitPath:        f.unitFile,
		wantsPath:       f.wantsLink,
		configPath:      f.configFile,
		configDir:       cfgDir,
		removeConfigDir: removeConfigDir,
		binaryPath:      f.binaryFile,
	}
	f.ops = uninstallOps{
		euid:             func() int { return 0 },
		underSystemd:     func() bool { return true },
		hasSystemctl:     func() bool { return true },
		disableService:   func() error { *f.events = append(*f.events, "disable"); return nil },
		daemonReload:     func() error { *f.events = append(*f.events, "daemon-reload"); return nil },
		stopService:      func() error { *f.events = append(*f.events, "stop"); return nil },
		resetFailed:      func() error { *f.events = append(*f.events, "reset-failed"); return nil },
		lstat:            os.Lstat,
		removeFile:       func(p string) error { *f.events = append(*f.events, "rm:"+filepath.Base(p)); return os.Remove(p) },
		removeDir:        func(p string) error { *f.events = append(*f.events, "rmdir:"+filepath.Base(p)); return os.Remove(p) },
		checkDirWritable: probeDirWritable,
	}
	return f
}

func assertMissing(t *testing.T, paths ...string) {
	t.Helper()
	for _, p := range paths {
		if _, err := os.Lstat(p); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("expected %s to be removed, got err=%v", p, err)
		}
	}
}

func assertExists(t *testing.T, paths ...string) {
	t.Helper()
	for _, p := range paths {
		if _, err := os.Lstat(p); err != nil {
			t.Errorf("expected %s to still exist, got err=%v", p, err)
		}
	}
}

func TestRemoveAgentFilesRemovesEverythingInOrder(t *testing.T) {
	f := makeUninstallFixture(t, true)
	if err := removeAgentFiles(f.paths, f.ops, true); err != nil {
		t.Fatalf("removeAgentFiles failed: %v", err)
	}
	assertMissing(t, f.unitFile, f.wantsLink, f.configFile, f.configTmp, f.updateFile, f.updateTmp, f.binaryFile, f.prevFile, f.prevTmpFile, f.paths.configDir)

	disableIdx := slices.Index(*f.events, "disable")
	unitIdx := slices.Index(*f.events, "rm:websiap-agent.service")
	binIdx := slices.Index(*f.events, "rm:websiap-agent")
	reloadIdx := slices.Index(*f.events, "daemon-reload")
	if disableIdx < 0 || unitIdx < 0 || binIdx < 0 || reloadIdx < 0 {
		t.Fatalf("missing expected events: %v", *f.events)
	}
	if !(disableIdx < unitIdx && unitIdx < binIdx && binIdx < reloadIdx) {
		t.Fatalf("wrong order: %v", *f.events)
	}
	if slices.Contains(*f.events, "stop") {
		t.Fatalf("removeAgentFiles must not stop service before confirmation: %v", *f.events)
	}
}

func TestRemoveAgentFilesPreservesUnrelatedFilesAndCustomConfigDir(t *testing.T) {
	t.Run("unrelated file inside configDir", func(t *testing.T) {
		f := makeUninstallFixture(t, true)
		note := filepath.Join(f.paths.configDir, "notes.txt")
		if err := os.WriteFile(note, []byte("keep me"), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := removeAgentFiles(f.paths, f.ops, true); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		assertMissing(t, f.configFile, f.updateFile, f.unitFile, f.binaryFile)
		assertExists(t, note, f.paths.configDir)
	})

	t.Run("custom configDir is never removed", func(t *testing.T) {
		f := makeUninstallFixture(t, false)
		if err := removeAgentFiles(f.paths, f.ops, false); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		assertMissing(t, f.configFile, f.updateFile, f.unitFile, f.binaryFile)
		assertExists(t, f.paths.configDir)
	})
}

func TestRemoveAgentFilesMissingFilesAreFine(t *testing.T) {
	f := makeUninstallFixture(t, true)
	if err := removeAgentFiles(f.paths, f.ops, true); err != nil {
		t.Fatalf("first run failed: %v", err)
	}
	if err := removeAgentFiles(f.paths, f.ops, true); err != nil {
		t.Fatalf("second run on already-removed files should succeed: %v", err)
	}
}

func TestRemoveAgentFilesPartialFailureThenRetry(t *testing.T) {
	f := makeUninstallFixture(t, true)
	failOnce := true
	f.ops.removeFile = func(p string) error {
		if p == f.binaryFile && failOnce {
			failOnce = false
			return syscall.EROFS
		}
		return os.Remove(p)
	}
	err := removeAgentFiles(f.paths, f.ops, true)
	if err == nil || !strings.Contains(err.Error(), "hanya-baca") {
		t.Fatalf("expected Indonesian read-only error, got %v", err)
	}
	assertExists(t, f.binaryFile)
	assertMissing(t, f.unitFile, f.configFile)

	// Second run ignores already-removed files and finishes removing binaryFile.
	if err := removeAgentFiles(f.paths, f.ops, true); err != nil {
		t.Fatalf("retry failed: %v", err)
	}
	assertMissing(t, f.binaryFile, f.unitFile, f.configFile, f.paths.configDir)
}

func TestRemoveAgentFilesPrechecksDeleteNothing(t *testing.T) {
	t.Run("not root", func(t *testing.T) {
		f := makeUninstallFixture(t, true)
		f.ops.euid = func() int { return 1000 }
		if err := removeAgentFiles(f.paths, f.ops, true); err == nil {
			t.Fatal("expected error for non-root")
		}
		assertExists(t, f.unitFile, f.configFile, f.binaryFile)
	})

	t.Run("remote not under systemd", func(t *testing.T) {
		f := makeUninstallFixture(t, true)
		f.ops.underSystemd = func() bool { return false }
		err := removeAgentFiles(f.paths, f.ops, true)
		if err == nil || !strings.Contains(err.Error(), "systemd") {
			t.Fatalf("expected systemd error, got %v", err)
		}
		assertExists(t, f.unitFile, f.configFile, f.binaryFile)
		// CLI uninstall still works outside systemd.
		if err := removeAgentFiles(f.paths, f.ops, false); err != nil {
			t.Fatalf("CLI uninstall should not require underSystemd: %v", err)
		}
	})

	t.Run("read-only filesystem", func(t *testing.T) {
		f := makeUninstallFixture(t, true)
		f.ops.checkDirWritable = func(dir string) error {
			if dir == filepath.Dir(f.binaryFile) {
				return syscall.EROFS
			}
			return nil
		}
		err := removeAgentFiles(f.paths, f.ops, true)
		if err == nil || !strings.Contains(err.Error(), "hanya-baca") {
			t.Fatalf("expected read-only error, got %v", err)
		}
		// Nothing should have been deleted when the pre-check failed.
		assertExists(t, f.unitFile, f.wantsLink, f.configFile, f.updateFile, f.binaryFile, f.prevFile)
	})

	t.Run("remote missing systemctl", func(t *testing.T) {
		f := makeUninstallFixture(t, true)
		f.ops.hasSystemctl = func() bool { return false }
		err := removeAgentFiles(f.paths, f.ops, true)
		if err == nil || !strings.Contains(err.Error(), "systemctl") {
			t.Fatalf("expected systemctl error, got %v", err)
		}
		assertExists(t, f.unitFile, f.configFile, f.binaryFile)
	})
}

func TestPerformUninstallOrdersConfirmationBeforeStopAndGuardsRaces(t *testing.T) {
	t.Run("sends ok after removing files and before stopping service", func(t *testing.T) {
		f := makeUninstallFixture(t, true)
		ctx, stop := context.WithCancel(context.Background())
		a := &agent{
			version:        "0.4.0",
			uninstaller:    &uninstaller{paths: f.paths, ops: f.ops},
			uninstallGrace: 30 * time.Millisecond,
		}
		send := func(fr frame) error {
			var body map[string]string
			_ = json.Unmarshal(fr.Payload, &body)
			*f.events = append(*f.events, "send:"+body["state"]+":"+body["id"])
			return nil
		}
		a.performUninstall(ctx, stop, nil, send, []byte(`{"id":"req-42"}`))
		assertMissing(t, f.unitFile, f.configFile, f.binaryFile)
		sendIdx := slices.Index(*f.events, "send:ok:req-42")
		stopIdx := slices.Index(*f.events, "stop")
		if sendIdx < 0 || stopIdx < 0 || sendIdx > stopIdx {
			t.Fatalf("expected send:ok before stop, got %v", *f.events)
		}
		if ctx.Err() == nil {
			t.Fatal("expected context to be cancelled after stop")
		}
		if !a.uninstalled.Load() {
			t.Fatal("expected uninstalled flag to be set")
		}
	})

	t.Run("refuses when update is running and leaves files untouched", func(t *testing.T) {
		f := makeUninstallFixture(t, true)
		a := &agent{
			version:     "0.4.0",
			uninstaller: &uninstaller{paths: f.paths, ops: f.ops},
		}
		a.updating.Store(true)
		var got map[string]string
		send := func(fr frame) error {
			_ = json.Unmarshal(fr.Payload, &got)
			return nil
		}
		a.performUninstall(context.Background(), nil, nil, send, []byte(`{"id":"req-99"}`))
		if got["state"] != "failed" || got["id"] != "req-99" || !strings.Contains(got["reason"], "Pembaruan") {
			t.Fatalf("unexpected reply: %v", got)
		}
		assertExists(t, f.unitFile, f.configFile, f.binaryFile)
		if a.uninstalled.Load() || a.uninstalling.Load() {
			t.Fatal("uninstall flags should remain false")
		}
	})

	t.Run("failure sends failed, does not stop service, and allows retry", func(t *testing.T) {
		f := makeUninstallFixture(t, true)
		f.ops.euid = func() int { return 1000 }
		a := &agent{
			version:        "0.4.0",
			uninstaller:    &uninstaller{paths: f.paths, ops: f.ops},
			uninstallGrace: 20 * time.Millisecond,
		}
		var replies []map[string]string
		send := func(fr frame) error {
			var body map[string]string
			_ = json.Unmarshal(fr.Payload, &body)
			replies = append(replies, body)
			return nil
		}
		a.performUninstall(context.Background(), nil, nil, send, []byte(`{"id":"r1"}`))
		if len(replies) != 1 || replies[0]["state"] != "failed" {
			t.Fatalf("expected failed reply, got %v", replies)
		}
		if slices.Contains(*f.events, "stop") {
			t.Fatalf("must not stop on failure: %v", *f.events)
		}
		f.ops.euid = func() int { return 0 }
		a.uninstaller.ops.euid = func() int { return 0 }
		ctx, stop := context.WithCancel(context.Background())
		a.performUninstall(ctx, stop, nil, send, []byte(`{"id":"r2"}`))
		if len(replies) != 2 || replies[1]["state"] != "ok" || replies[1]["id"] != "r2" {
			t.Fatalf("expected ok on retry, got %v", replies)
		}
		assertMissing(t, f.unitFile, f.configFile, f.binaryFile)
	})
}
