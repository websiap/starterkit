package main

import (
	"bufio"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Pure-Go Linux account lookup (reads /etc/passwd, /etc/group, and /etc/shadow when readable) so the agent
// works as a static binary with CGO_ENABLED=0. Never creates, edits, or deletes Linux accounts.

var linuxUserPattern = regexp.MustCompile(`^[a-z_][a-z0-9_-]{0,31}$`)

// Groups that commonly allow easy escalation to root on Linux servers.
var privilegedGroupNames = map[string]bool{
	"sudo":           true,
	"wheel":          true,
	"admin":          true,
	"root":           true,
	"docker":         true,
	"lxd":            true,
	"incus":          true,
	"incus-admin":    true,
	"podman":         true,
	"libvirt":        true,
	"disk":           true,
	"shadow":         true,
	"google-sudoers": true,
}

// Non-interactive login shells refused for terminal sessions.
var nonInteractiveShells = map[string]bool{
	"nologin":  true,
	"false":    true,
	"sync":     true,
	"halt":     true,
	"shutdown": true,
	"reboot":   true,
}

type userDB struct {
	passwdPath string
	groupPath  string
	shadowPath string
	now        func() time.Time
}

func defaultUserDB() userDB {
	return userDB{
		passwdPath: "/etc/passwd",
		groupPath:  "/etc/group",
		shadowPath: "/etc/shadow",
		now:        time.Now,
	}
}

type linuxUserInfo struct {
	name             string
	uid              uint32
	gid              uint32
	groups           []uint32
	home             string
	shell            string
	privilegedGroups []string
}

func validNonRootUserName(name string) bool {
	return name != "root" && linuxUserPattern.MatchString(name)
}

func (db userDB) lookup(name string) (linuxUserInfo, error) {
	if !linuxUserPattern.MatchString(name) {
		return linuxUserInfo{}, errors.New("Nama akun Linux tidak valid.")
	}
	if name == "root" {
		return linuxUserInfo{}, errors.New("Akun root tidak boleh dibuka sebagai akun Linux biasa.")
	}
	info, err := db.lookupPasswd(name)
	if err != nil {
		return linuxUserInfo{}, err
	}
	if info.uid == 0 {
		return linuxUserInfo{}, errors.New("Akun Linux ini memiliki UID 0 (setara root) dan ditolak.")
	}
	if err := checkHome(info.home); err != nil {
		return linuxUserInfo{}, err
	}
	if err := checkShell(info.shell); err != nil {
		return linuxUserInfo{}, err
	}
	if err := db.checkShadow(name); err != nil {
		return linuxUserInfo{}, err
	}
	groups, privileged, err := db.lookupGroups(name, info.gid)
	if err != nil {
		return linuxUserInfo{}, err
	}
	info.groups = groups
	info.privilegedGroups = privileged
	return info, nil
}

func (db userDB) lookupPasswd(name string) (linuxUserInfo, error) {
	f, err := os.Open(db.passwdPath)
	if err != nil {
		return linuxUserInfo{}, errors.New("Tidak bisa membaca daftar akun Linux di server.")
	}
	defer f.Close()

	var found *linuxUserInfo
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		parts := strings.Split(line, ":")
		if len(parts) < 7 || parts[0] != name {
			continue
		}
		if found != nil {
			return linuxUserInfo{}, errors.New("Data akun Linux ganda di /etc/passwd.")
		}
		uid, err := strconv.ParseUint(parts[2], 10, 32)
		if err != nil {
			return linuxUserInfo{}, errors.New("UID akun Linux tidak valid.")
		}
		gid, err := strconv.ParseUint(parts[3], 10, 32)
		if err != nil {
			return linuxUserInfo{}, errors.New("GID akun Linux tidak valid.")
		}
		found = &linuxUserInfo{
			name:  name,
			uid:   uint32(uid),
			gid:   uint32(gid),
			home:  parts[5],
			shell: parts[6],
		}
	}
	if err := scanner.Err(); err != nil {
		return linuxUserInfo{}, errors.New("Gagal membaca /etc/passwd.")
	}
	if found == nil {
		return linuxUserInfo{}, fmt.Errorf("Akun Linux %q tidak ditemukan di server.", name)
	}
	return *found, nil
}

func checkHome(home string) error {
	if home == "" || !strings.HasPrefix(home, "/") {
		return errors.New("Direktori home akun Linux tidak valid.")
	}
	stat, err := os.Stat(home)
	if err != nil || !stat.IsDir() {
		return fmt.Errorf("Direktori home akun Linux (%s) tidak ditemukan.", home)
	}
	return nil
}

func checkShell(shell string) error {
	if shell == "" || !strings.HasPrefix(shell, "/") {
		return errors.New("Shell login akun Linux tidak valid.")
	}
	base := filepath.Base(shell)
	if nonInteractiveShells[base] {
		return fmt.Errorf("Shell akun Linux (%s) tidak mengizinkan sesi terminal.", shell)
	}
	stat, err := os.Stat(shell)
	if err != nil || stat.IsDir() || stat.Mode()&0o111 == 0 {
		return fmt.Errorf("Shell akun Linux (%s) tidak tersedia atau tidak bisa dijalankan.", shell)
	}
	if target, err := filepath.EvalSymlinks(shell); err == nil {
		if nonInteractiveShells[filepath.Base(target)] {
			return fmt.Errorf("Shell akun Linux (%s) mengarah ke shell non-interaktif (%s).", shell, filepath.Base(target))
		}
	}
	return nil
}

// checkShadow checks whether the account is locked or expired when /etc/shadow is readable.
// Note: fresh passwordless accounts created by `useradd -m -s /bin/bash` have "!" (Debian/Ubuntu) or "!!" (RHEL),
// and `adduser --disabled-password` writes "*". Those indicate "no password login" and are allowed.
// A locked password hash ("!<hash>", "*<hash>", or "LK") or an expired date (expire == 0 or <= today) is refused.
func (db userDB) checkShadow(name string) error {
	f, err := os.Open(db.shadowPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) || errors.Is(err, os.ErrPermission) {
			return nil
		}
		return nil
	}
	defer f.Close()

	todayDays := db.now().Unix() / 86400
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		parts := strings.Split(line, ":")
		if len(parts) < 2 || parts[0] != name {
			continue
		}
		if isLockedShadowPassword(parts[1]) {
			return fmt.Errorf("Akun Linux %q sedang dikunci.", name)
		}
		if len(parts) >= 8 && parts[7] != "" {
			expire, err := strconv.ParseInt(parts[7], 10, 64)
			if err != nil {
				return fmt.Errorf("Masa berlaku akun Linux %q tidak valid.", name)
			}
			if expire == 0 || (expire > 0 && expire <= todayDays) {
				return fmt.Errorf("Akun Linux %q sudah kedaluwarsa.", name)
			}
		}
		return nil
	}
	return nil
}

// isLockedShadowPassword distinguishes passwordless accounts from locked ones.
// Any run of only '!' and '*' (e.g. "!", "!!", "*", "!*") means password login is disabled (no hash) and is allowed.
// "LK" is a lock marker only when it is the entire field after leading '!'/'*' (never matched inside a hash).
// A hash prefixed with '!' or '*' (e.g. "!$6$...", "*$y$...") indicates a locked password and is refused.
func isLockedShadowPassword(pw string) bool {
	if pw == "" {
		return false
	}
	rest := strings.TrimLeft(pw, "!*")
	if rest == "" {
		return false
	}
	if rest == "LK" {
		return true
	}
	return pw[0] == '!' || pw[0] == '*'
}

func (db userDB) lookupGroups(name string, primaryGid uint32) (gids []uint32, privileged []string, err error) {
	privileged = []string{}
	f, err := os.Open(db.groupPath)
	if err != nil {
		return nil, nil, errors.New("Tidak bisa membaca daftar grup Linux di server.")
	}
	defer f.Close()

	seenGid := map[uint32]bool{primaryGid: true}
	seenPriv := map[string]bool{}
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		parts := strings.Split(line, ":")
		if len(parts) < 4 {
			continue
		}
		groupName := parts[0]
		gid64, err := strconv.ParseUint(parts[2], 10, 32)
		if err != nil {
			continue
		}
		gid := uint32(gid64)
		isPrimary := gid == primaryGid
		isMember := false
		if parts[3] != "" {
			for _, member := range strings.Split(parts[3], ",") {
				if member == name {
					isMember = true
					break
				}
			}
		}
		if isMember && !seenGid[gid] {
			seenGid[gid] = true
			gids = append(gids, gid)
		}
		if (isPrimary || isMember) && privilegedGroupNames[groupName] && !seenPriv[groupName] {
			seenPriv[groupName] = true
			privileged = append(privileged, groupName)
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, nil, errors.New("Gagal membaca /etc/group.")
	}
	slices.Sort(privileged)
	return gids, privileged, nil
}
