package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// Per-server self-update and automatic rollback.
//
// Security note: the agent downloads SHA256SUMS and the binary ONLY from the app URL in its own config (https, or
// plain http only for localhost/127.0.0.1 as enroll allows), never from a URL in the frame. Checksums come from the
// same app, so this adds no new trust beyond the existing root terminal; binaries are not cryptographically signed.
//
// Restart and rollback: the binary is replaced atomically in the same directory with a hardlink backup
// (`websiap-agent.prev`, copy fallback) and `update.json` (phase "verifying") next to `config.json`. The agent then
// exits 1 so systemd `Restart=on-failure` restarts it cleanly. If the new binary crashes >3 times or fails to connect
// and receive a reply after hello within 2 minutes, it restores the backup, writes phase "rolled_back", and exits 1
// so the old binary comes back, reports the failure once, and removes `update.json` (no endless loop).
// Limitation: without a separate watchdog daemon outside the service, a binary that passes `<tmp> version` yet crashes
// in `run()` before reading `update.json` (or hangs without exiting) cannot roll itself back.

const (
	maxBinaryBytes    = 64 * 1024 * 1024
	maxSumsBytes      = 64 * 1024
	maxVerifyAttempts = 3
	verifyTimeout     = 2 * time.Minute
	verifySettle      = 2 * time.Second
)

type updateState struct {
	From      string `json:"from"`
	To        string `json:"to"`
	Backup    string `json:"backup"`
	StartedAt int64  `json:"started_at"`
	Attempts  int    `json:"attempts"`
	Phase     string `json:"phase"` // "verifying" | "rolled_back"
	Reason    string `json:"reason,omitempty"`
}

type updater struct {
	baseURL        string
	arch           string
	currentVersion string
	selfPath       string
	statePath      string
	client         *http.Client
	maxBytes       int64
	maxSumsBytes   int64
	runVersion     func(path string) (string, error)
	exit           func(code int)
	now            func() time.Time
	verifyTimeout  time.Duration
}

func newUpdater(cfg config, version string) *updater {
	self, _ := os.Executable()
	if resolved, err := filepath.EvalSymlinks(self); err == nil {
		self = resolved
	}
	return &updater{
		baseURL:        cfg.URL,
		arch:           runtime.GOARCH,
		currentVersion: version,
		selfPath:       self,
		statePath:      filepath.Join(filepath.Dir(configPath()), "update.json"),
		client:         &http.Client{Timeout: 2 * time.Minute},
		maxBytes:       maxBinaryBytes,
		maxSumsBytes:   maxSumsBytes,
		runVersion:     execVersionCheck,
		exit:           os.Exit,
		now:            time.Now,
		verifyTimeout:  verifyTimeout,
	}
}

func execVersionCheck(path string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, path, "version")
	cmd.Env = []string{"PATH=/usr/local/bin:/usr/bin:/bin"}
	out, err := cmd.Output()
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(string(out)), nil
}

// compareSemver compares strict numeric x.y.z versions. Returns ok=false if either is unreadable.
func compareSemver(a, b string) (int, bool) {
	pa, okA := parseSemver(a)
	pb, okB := parseSemver(b)
	if !okA || !okB {
		return 0, false
	}
	for i := range 3 {
		if pa[i] < pb[i] {
			return -1, true
		}
		if pa[i] > pb[i] {
			return 1, true
		}
	}
	return 0, true
}

func parseSemver(text string) ([3]int, bool) {
	parts := strings.Split(strings.TrimSpace(text), ".")
	if len(parts) != 3 {
		return [3]int{}, false
	}
	var out [3]int
	for i, part := range parts {
		if part == "" {
			return [3]int{}, false
		}
		n, err := strconv.Atoi(part)
		if err != nil || n < 0 {
			return [3]int{}, false
		}
		out[i] = n
	}
	return out, true
}

func (u *updater) loadState() (updateState, bool) {
	data, err := os.ReadFile(u.statePath)
	if err != nil {
		return updateState{}, false
	}
	var st updateState
	if json.Unmarshal(data, &st) != nil || st.Phase == "" {
		return updateState{}, false
	}
	return st, true
}

func (u *updater) saveState(st updateState) error {
	if err := os.MkdirAll(filepath.Dir(u.statePath), 0o700); err != nil {
		return err
	}
	data, _ := json.MarshalIndent(st, "", "  ")
	tmp := u.statePath + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		_ = os.Remove(tmp)
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		_ = os.Remove(tmp)
		return err
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, u.statePath)
}

func (u *updater) clearState() {
	_ = os.Remove(u.statePath)
}

func parseChecksumFor(sums []byte, fileName string) (string, error) {
	scanner := bufio.NewScanner(bytes.NewReader(sums))
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) != 2 {
			continue
		}
		name := strings.TrimPrefix(fields[1], "*")
		if name == fileName {
			sum := strings.ToLower(fields[0])
			if len(sum) != 64 {
				return "", errors.New("Checksum di SHA256SUMS tidak valid.")
			}
			if _, err := hex.DecodeString(sum); err != nil {
				return "", errors.New("Checksum di SHA256SUMS tidak valid.")
			}
			return sum, nil
		}
	}
	return "", fmt.Errorf("Checksum untuk arsitektur %s tidak ditemukan di SHA256SUMS.", fileName)
}

func updateStatusFrame(state, from, to, reason string) frame {
	body := map[string]string{"state": state, "from": from, "to": to}
	if reason != "" {
		body["reason"] = reason
	}
	payload, _ := json.Marshal(body)
	return frame{Type: frameUpdate, Session: 0, Payload: payload}
}

// stageAndSwap downloads and verifies the new binary from the app URL in config, creates a backup in the same
// directory, writes `update.json` (phase "verifying"), and atomically replaces the executable.
// On any error before the final rename, the running binary and credential are untouched.
func (u *updater) stageAndSwap(send func(frame) error) (string, error) {
	origin, err := checkOrigin(u.baseURL)
	if err != nil {
		return "", errors.New("Alamat aplikasi pada konfigurasi agent tidak aman untuk pembaruan.")
	}
	if u.selfPath == "" {
		return "", errors.New("Lokasi berkas agent tidak dapat diketahui.")
	}
	dir := filepath.Dir(u.selfPath)
	fileName := "websiap-agent-linux-" + u.arch

	// Create the temp file first so a read-only directory or full disk fails immediately before downloading.
	tmpFile, err := os.CreateTemp(dir, ".websiap-agent-new-*")
	if err != nil {
		return "", fmt.Errorf("Folder %s tidak bisa ditulis: %w", dir, err)
	}
	tmpPath := tmpFile.Name()
	cleanupTmp := true
	defer func() {
		if cleanupTmp {
			_ = os.Remove(tmpPath)
		}
	}()

	client := u.httpClient()
	// 1. Download SHA256SUMS.
	sumsCtx, cancelSums := context.WithTimeout(context.Background(), 30*time.Second)
	sumsReq, err := http.NewRequestWithContext(sumsCtx, http.MethodGet, origin.String()+"/agent/SHA256SUMS", nil)
	if err != nil {
		cancelSums()
		_ = tmpFile.Close()
		return "", errors.New("Gagal menyiapkan unduhan SHA256SUMS.")
	}
	sumsResp, err := client.Do(sumsReq)
	if err != nil {
		cancelSums()
		_ = tmpFile.Close()
		return "", errors.New("Gagal mengunduh SHA256SUMS dari aplikasi.")
	}
	sumsBody, sumsErr := io.ReadAll(io.LimitReader(sumsResp.Body, u.maxSumsBytes+1))
	_ = sumsResp.Body.Close()
	cancelSums()
	if sumsResp.StatusCode != http.StatusOK || sumsErr != nil || int64(len(sumsBody)) > u.maxSumsBytes {
		_ = tmpFile.Close()
		return "", errors.New("Berkas SHA256SUMS tidak valid atau terlalu besar.")
	}
	expectedSum, err := parseChecksumFor(sumsBody, fileName)
	if err != nil {
		_ = tmpFile.Close()
		return "", err
	}

	// 2. Download the binary for this architecture into the same directory, verifying size and SHA-256.
	binCtx, cancelBin := context.WithTimeout(context.Background(), 2*time.Minute)
	binReq, err := http.NewRequestWithContext(binCtx, http.MethodGet, origin.String()+"/agent/"+fileName, nil)
	if err != nil {
		cancelBin()
		_ = tmpFile.Close()
		return "", errors.New("Gagal menyiapkan unduhan agent baru.")
	}
	binResp, err := client.Do(binReq)
	if err != nil {
		cancelBin()
		_ = tmpFile.Close()
		return "", errors.New("Gagal mengunduh berkas agent baru dari aplikasi.")
	}
	defer func() {
		_ = binResp.Body.Close()
		cancelBin()
	}()
	if binResp.StatusCode != http.StatusOK {
		_ = tmpFile.Close()
		return "", fmt.Errorf("Unduhan agent baru ditolak (%d).", binResp.StatusCode)
	}
	hasher := sha256.New()
	written, copyErr := io.Copy(io.MultiWriter(tmpFile, hasher), io.LimitReader(binResp.Body, u.maxBytes+1))
	if copyErr != nil {
		_ = tmpFile.Close()
		return "", errors.New("Gagal menulis berkas agent baru (ruang disk mungkin penuh).")
	}
	if written > u.maxBytes {
		_ = tmpFile.Close()
		return "", errors.New("Ukuran berkas agent baru melebihi batas.")
	}
	if binResp.ContentLength > 0 && written != binResp.ContentLength {
		_ = tmpFile.Close()
		return "", errors.New("Unduhan berkas agent baru terpotong.")
	}
	if err := tmpFile.Sync(); err != nil {
		_ = tmpFile.Close()
		return "", errors.New("Gagal menyimpan berkas agent baru ke disk.")
	}
	if err := tmpFile.Close(); err != nil {
		return "", errors.New("Gagal menutup berkas agent baru.")
	}
	if err := os.Chmod(tmpPath, 0o755); err != nil {
		return "", errors.New("Gagal mengatur izin eksekusi berkas agent baru.")
	}
	gotSum := hex.EncodeToString(hasher.Sum(nil))
	if gotSum != expectedSum {
		return "", errors.New("Checksum berkas agent baru tidak cocok dengan SHA256SUMS.")
	}

	// 3. Run `<tmp> version` to verify the binary runs and is strictly newer.
	newVer, err := u.runVersion(tmpPath)
	if err != nil || newVer == "" {
		return "", errors.New("Berkas agent baru tidak bisa dijalankan.")
	}
	cmp, ok := compareSemver(newVer, u.currentVersion)
	if !ok {
		return "", fmt.Errorf("Versi agent baru (%s) tidak valid.", newVer)
	}
	if cmp <= 0 {
		return "", fmt.Errorf("Versi agent baru (%s) tidak lebih baru dari versi saat ini (%s).", newVer, u.currentVersion)
	}

	// 4. Keep the current binary next to it as backup (hardlink uses zero extra disk space; copy fallback).
	backupPath := filepath.Join(dir, "websiap-agent.prev")
	if err := makeBackup(u.selfPath, backupPath); err != nil {
		return "", fmt.Errorf("Gagal menyimpan cadangan agent lama: %w", err)
	}

	// 5. Persist update state before swapping so rollback works on crash/timeout.
	state := updateState{
		From:      u.currentVersion,
		To:        newVer,
		Backup:    backupPath,
		StartedAt: u.now().Unix(),
		Attempts:  0,
		Phase:     "verifying",
	}
	if err := u.saveState(state); err != nil {
		return "", fmt.Errorf("Gagal menyimpan status pembaruan: %w", err)
	}

	if send != nil {
		_ = send(updateStatusFrame("restarting", u.currentVersion, newVer, ""))
	}

	// 6. Atomic swap in the same directory.
	if err := os.Rename(tmpPath, u.selfPath); err != nil {
		u.clearState()
		return "", fmt.Errorf("Gagal mengganti berkas agent: %w", err)
	}
	cleanupTmp = false
	return newVer, nil
}

func (u *updater) httpClient() *http.Client {
	c := http.Client{Timeout: 2 * time.Minute}
	if u.client != nil {
		c = *u.client
	}
	c.CheckRedirect = func(*http.Request, []*http.Request) error {
		return errors.New("pengalihan (redirect) tidak diizinkan saat mengunduh pembaruan")
	}
	return &c
}

func makeBackup(src, dst string) error {
	_ = os.Remove(dst)
	if err := os.Link(src, dst); err == nil {
		return nil
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp := dst + ".tmp"
	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		_ = os.Remove(tmp)
		return err
	}
	if err := out.Sync(); err != nil {
		_ = out.Close()
		_ = os.Remove(tmp)
		return err
	}
	if err := out.Close(); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, dst)
}

// checkStartup inspects update.json when `run()` begins.
// Returns (watching=true) when this process is a newly swapped version awaiting verification,
// or (pendingReport=true) when we just rolled back and must report the failure once connected.
func (u *updater) checkStartup() (watching bool, pendingReport bool, st updateState) {
	st, ok := u.loadState()
	if !ok {
		return false, false, updateState{}
	}
	if st.Phase == "rolled_back" {
		return false, true, st
	}
	if st.Phase != "verifying" {
		return false, false, updateState{}
	}
	// If we are somehow already running the old version, treat as rolled back instead of looping.
	if st.From == u.currentVersion {
		st.Phase = "rolled_back"
		if st.Reason == "" {
			st.Reason = "Pembaruan dibatalkan dan agent lama dijalankan kembali."
		}
		_ = u.saveState(st)
		return false, true, st
	}
	st.Attempts++
	_ = u.saveState(st)
	if st.Attempts > maxVerifyAttempts {
		u.rollback(st, "Versi baru terus berhenti sendiri (crash).")
		return false, false, st
	}
	if u.now().Unix() > st.StartedAt+int64(u.verifyTimeout.Seconds()) {
		u.rollback(st, "Versi baru tidak berhasil tersambung ke aplikasi dalam 2 menit.")
		return false, false, st
	}
	return true, false, st
}

func (u *updater) rollback(st updateState, reason string) {
	if st.Backup != "" && u.selfPath != "" && st.From != u.currentVersion {
		if _, err := os.Stat(st.Backup); err == nil {
			_ = os.Rename(st.Backup, u.selfPath)
		}
	}
	st.Phase = "rolled_back"
	st.Reason = reason
	_ = u.saveState(st)
	u.exit(1)
}
