package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

// Shared removal implementation used by both `websiap-agent uninstall` (CLI) and `FRAME.uninstall` (remote).
// It touches only the agent's fixed paths and never accepts a path, command, or URL from the app.

const (
	defaultConfigDir = "/etc/websiap-agent"
	wantsPath        = "/etc/systemd/system/multi-user.target.wants/websiap-agent.service"
	serviceName      = "websiap-agent"
)

type uninstallPaths struct {
	unitPath        string
	wantsPath       string
	configPath      string
	configDir       string
	removeConfigDir bool
	binaryPath      string
}

type uninstallOps struct {
	euid             func() int
	underSystemd     func() bool
	hasSystemctl     func() bool
	disableService   func() error
	daemonReload     func() error
	stopService      func() error
	resetFailed      func() error
	lstat            func(path string) (os.FileInfo, error)
	removeFile       func(path string) error
	removeDir        func(path string) error
	checkDirWritable func(dir string) error
}

type uninstaller struct {
	paths uninstallPaths
	ops   uninstallOps
}

func defaultUninstallPaths() uninstallPaths {
	cfg := configPath()
	dir := filepath.Dir(cfg)
	return uninstallPaths{
		unitPath:        unitPath,
		wantsPath:       wantsPath,
		configPath:      cfg,
		configDir:       dir,
		removeConfigDir: filepath.Clean(dir) == defaultConfigDir,
		binaryPath:      binaryPath,
	}
}

func defaultUninstallOps(remote bool) uninstallOps {
	stopArgs := []string{"stop", serviceName}
	if remote {
		// Non-blocking so the process can exit 0 cleanly without waiting on systemd's stop transaction.
		stopArgs = []string{"--no-block", "stop", serviceName}
	}
	return uninstallOps{
		euid:         os.Geteuid,
		underSystemd: isRunningUnderSystemd,
		hasSystemctl: func() bool {
			_, err := exec.LookPath("systemctl")
			return err == nil
		},
		disableService:   func() error { return exec.Command("systemctl", "disable", serviceName).Run() },
		daemonReload:     func() error { return exec.Command("systemctl", "daemon-reload").Run() },
		stopService:      func() error { return exec.Command("systemctl", stopArgs...).Run() },
		resetFailed:      func() error { return exec.Command("systemctl", "reset-failed", serviceName).Run() },
		lstat:            os.Lstat,
		removeFile:       os.Remove,
		removeDir:        os.Remove,
		checkDirWritable: probeDirWritable,
	}
}

func newDefaultUninstaller(remote bool) *uninstaller {
	return &uninstaller{
		paths: defaultUninstallPaths(),
		ops:   defaultUninstallOps(remote),
	}
}

// isRunningUnderSystemd checks whether this process was started as the websiap-agent systemd unit.
// Checks both INVOCATION_ID and /proc/self/cgroup so it stays accurate even if the unit file was already removed.
func isRunningUnderSystemd() bool {
	if os.Getenv("INVOCATION_ID") != "" {
		if data, err := os.ReadFile("/proc/self/cgroup"); err == nil {
			if strings.Contains(string(data), "websiap-agent.service") {
				return true
			}
		}
		if os.Getenv("SYSTEMD_EXEC_PID") != "" {
			return true
		}
	}
	if data, err := os.ReadFile("/proc/self/cgroup"); err == nil {
		return strings.Contains(string(data), "websiap-agent.service")
	}
	return false
}

// probeDirWritable tests write access on a directory, catching EROFS (read-only mount, even as root)
// and EACCES/EPERM. ENOSPC is ignored because removing files can still succeed on a full disk.
func probeDirWritable(dir string) error {
	f, err := os.CreateTemp(dir, ".websiap-uninstall-check-*")
	if err != nil {
		if errors.Is(err, syscall.EROFS) || errors.Is(err, syscall.EACCES) || errors.Is(err, syscall.EPERM) {
			return err
		}
		return nil
	}
	name := f.Name()
	_ = f.Close()
	_ = os.Remove(name)
	return nil
}

func uninstallTargets(p uninstallPaths) (beforeDisable, unitFiles, binaryFiles []string) {
	beforeDisable = []string{
		filepath.Join(p.configDir, "update.json.tmp"),
		filepath.Join(p.configDir, "update.json"),
		filepath.Join(p.configDir, "config.json.tmp"),
	}
	unitFiles = []string{
		p.wantsPath,
		p.unitPath,
		p.configPath,
	}
	binaryFiles = []string{
		p.binaryPath + ".prev.tmp",
		p.binaryPath + ".prev",
		p.binaryPath,
	}
	return
}

func checkUninstallPrereqs(p uninstallPaths, ops uninstallOps, remote bool) error {
	if ops.euid() != 0 {
		if remote {
			return errors.New("Agent tidak berjalan sebagai root, jadi tidak bisa mencopot dirinya sendiri. Jalankan sudo websiap-agent uninstall lewat SSH.")
		}
		return errors.New("run as root (sudo websiap-agent uninstall)")
	}
	if remote && !ops.underSystemd() {
		return errors.New("Agent ini tidak dijalankan oleh systemd, jadi tidak bisa dicopot dari aplikasi. Hentikan prosesnya secara manual dan hapus berkas agent bila perlu.")
	}
	if remote && !ops.hasSystemctl() {
		return errors.New("Perintah systemctl tidak ditemukan di server. Copot agent secara manual lewat SSH.")
	}

	beforeDisable, unitFiles, binaryFiles := uninstallTargets(p)
	all := make([]string, 0, len(beforeDisable)+len(unitFiles)+len(binaryFiles))
	all = append(all, beforeDisable...)
	all = append(all, unitFiles...)
	all = append(all, binaryFiles...)

	checked := map[string]bool{}
	for _, target := range all {
		if target == "" {
			continue
		}
		if _, err := ops.lstat(target); err != nil {
			continue
		}
		dir := filepath.Dir(target)
		if checked[dir] {
			continue
		}
		checked[dir] = true
		if err := ops.checkDirWritable(dir); err != nil {
			if remote {
				if errors.Is(err, syscall.EROFS) {
					return fmt.Errorf("Folder %s bersifat hanya-baca (read-only), jadi agent tidak bisa dihapus.", dir)
				}
				return fmt.Errorf("Folder %s tidak bisa diubah: %v", dir, err)
			}
			return fmt.Errorf("directory %s is not writable: %w", dir, err)
		}
	}
	if p.removeConfigDir && p.configDir != "" {
		if _, err := ops.lstat(p.configDir); err == nil {
			parent := filepath.Dir(p.configDir)
			if !checked[parent] {
				if err := ops.checkDirWritable(parent); err != nil {
					if remote {
						if errors.Is(err, syscall.EROFS) {
							return fmt.Errorf("Folder %s bersifat hanya-baca (read-only), jadi agent tidak bisa dihapus.", parent)
						}
						return fmt.Errorf("Folder %s tidak bisa diubah: %v", parent, err)
					}
					return fmt.Errorf("directory %s is not writable: %w", parent, err)
				}
			}
		}
	}
	return nil
}

// removeAgentFiles verifies prerequisites and removes the agent's systemd unit, config, update state, and binary
// files in an order safe for retries after partial failure. It does NOT stop the running service, so callers can
// send a confirmation frame (remote) or print a message (CLI) first.
func removeAgentFiles(p uninstallPaths, ops uninstallOps, remote bool) error {
	if err := checkUninstallPrereqs(p, ops, remote); err != nil {
		return err
	}
	beforeDisable, unitFiles, binaryFiles := uninstallTargets(p)
	removeOne := func(path string) error {
		if path == "" {
			return nil
		}
		err := ops.removeFile(path)
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			if remote {
				if errors.Is(err, syscall.EROFS) {
					return fmt.Errorf("Gagal menghapus %s karena sistem berkas bersifat hanya-baca (read-only).", path)
				}
				return fmt.Errorf("Gagal menghapus %s: %v", path, err)
			}
			return err
		}
		return nil
	}

	for _, path := range beforeDisable {
		if err := removeOne(path); err != nil {
			return err
		}
	}

	// Best-effort: may return non-zero if already disabled or removed by an earlier partial run.
	_ = ops.disableService()

	for _, path := range unitFiles {
		if err := removeOne(path); err != nil {
			return err
		}
	}
	if p.removeConfigDir && p.configDir != "" {
		if err := ops.removeDir(p.configDir); err != nil &&
			!errors.Is(err, os.ErrNotExist) &&
			!errors.Is(err, syscall.ENOTEMPTY) &&
			!errors.Is(err, syscall.EEXIST) {
			if remote {
				return fmt.Errorf("Gagal menghapus folder %s: %v", p.configDir, err)
			}
			return err
		}
	}
	for _, path := range binaryFiles {
		if err := removeOne(path); err != nil {
			return err
		}
	}

	_ = ops.daemonReload()
	_ = ops.resetFailed()
	return nil
}

func runCLIUninstall(p uninstallPaths, ops uninstallOps) error {
	if err := removeAgentFiles(p, ops, false); err != nil {
		return err
	}
	fmt.Println("websiap-agent removed. Delete the server in the app as well.")
	err := ops.stopService()
	if err != nil {
		// On a retry after a partial removal, systemd may already have unloaded the unit (exit status 5).
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) && exitErr.ExitCode() == 5 {
			return nil
		}
	}
	return err
}

func uninstallStatusFrame(id, state, reason string) frame {
	body := map[string]string{"state": state}
	if id != "" {
		body["id"] = id
	}
	if reason != "" {
		body["reason"] = reason
	}
	payload, _ := json.Marshal(body)
	return frame{Type: frameUninstall, Session: 0, Payload: payload}
}
