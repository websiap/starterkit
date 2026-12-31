// websiap-agent connects a Linux server to a Server Manager app (docs/server-manager/SPEC.md): it keeps one
// outbound WebSocket to the app, so the server needs no public IP or open port, and runs terminals for it
// (as root or as an existing ordinary Linux account specified in the open frame).
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"
)

// Set at build time (agent/build.sh) from agent/VERSION.
var version = "dev"

const usage = `websiap-agent connects this server to a Server Manager app.

  websiap-agent enroll <app-url> <token>   trade a one-time token for this server's credential
  websiap-agent run                        stay connected (what the systemd service runs)
  websiap-agent uninstall                  stop the service and remove the agent
  websiap-agent version`

func main() {
	log.SetFlags(0)
	if len(os.Args) < 2 {
		fmt.Println(usage)
		os.Exit(2)
	}
	var err error
	switch os.Args[1] {
	case "enroll":
		if len(os.Args) != 4 {
			err = errors.New("usage: websiap-agent enroll <app-url> <token>")
		} else {
			err = enroll(os.Args[2], os.Args[3])
		}
	case "run":
		err = run()
	case "uninstall":
		err = uninstall()
	case "version":
		fmt.Println(version)
	default:
		fmt.Println(usage)
		os.Exit(2)
	}
	if err != nil {
		log.Fatalf("websiap-agent: %v", err)
	}
}

func enroll(origin, token string) error {
	u, err := checkOrigin(origin)
	if err != nil {
		return err
	}
	body, _ := json.Marshal(map[string]string{"token": token})
	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Post(u.String()+"/api/agent/enroll", "application/json", bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("cannot reach the app: %w", err)
	}
	defer resp.Body.Close()
	var answer struct {
		Credential string `json:"credential"`
		Error      string `json:"error"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&answer)
	if resp.StatusCode != http.StatusOK || answer.Credential == "" {
		return fmt.Errorf("enrollment refused (%d): %s", resp.StatusCode, answer.Error)
	}
	if err := saveConfig(config{URL: u.String(), Credential: answer.Credential}); err != nil {
		return fmt.Errorf("save config: %w", err)
	}
	fmt.Println("Enrolled. Credential saved to", configPath())
	return nil
}

func run() error {
	// Guarantee a predictable default umask for spawned user shells (before starting goroutines).
	syscall.Umask(0o022)
	cfg, err := loadConfig()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	log.Printf("websiap-agent %s", version)
	err = (&agent{cfg: cfg, version: version}).run(ctx)
	if errors.Is(err, errRevoked) {
		// Exit 0 so systemd does not restart it: run the install command from the app to enroll again.
		log.Printf("%v; run the install command from the app to enroll again", err)
		return nil
	}
	return err
}

const (
	unitPath   = "/etc/systemd/system/websiap-agent.service"
	binaryPath = "/usr/local/bin/websiap-agent"
)

// uninstall removes the files first and stops the service last: run from a web terminal, stopping the service
// ends that terminal too.
func uninstall() error {
	if os.Geteuid() != 0 {
		return errors.New("run as root (sudo websiap-agent uninstall)")
	}
	_ = exec.Command("systemctl", "disable", "websiap-agent").Run()
	dir := filepath.Dir(configPath())
	for _, path := range []string{
		unitPath,
		configPath(),
		filepath.Join(dir, "update.json"),
		filepath.Join(dir, "update.json.tmp"),
		binaryPath,
		binaryPath + ".prev",
		binaryPath + ".prev.tmp",
	} {
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	_ = os.Remove("/etc/websiap-agent")
	_ = exec.Command("systemctl", "daemon-reload").Run()
	fmt.Println("websiap-agent removed. Delete the server in the app as well.")
	return exec.Command("systemctl", "stop", "websiap-agent").Run()
}
