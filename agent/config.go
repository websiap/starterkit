package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
)

// The agent's configuration: the app's address and the credential it got at enrollment. Readable by root only.
type config struct {
	URL        string `json:"url"`
	Credential string `json:"credential"`
}

func configPath() string {
	if path := os.Getenv("WEBSIAP_AGENT_CONFIG"); path != "" {
		return path
	}
	return "/etc/websiap-agent/config.json"
}

func loadConfig() (config, error) {
	var c config
	data, err := os.ReadFile(configPath())
	if err != nil {
		return c, fmt.Errorf("read config: %w (run the install command from the app first)", err)
	}
	if err := json.Unmarshal(data, &c); err != nil || c.URL == "" || c.Credential == "" {
		return c, errors.New("config is incomplete: run the install command from the app again")
	}
	return c, nil
}

func saveConfig(c config) error {
	path := configPath()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	data, _ := json.MarshalIndent(c, "", "  ")
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

// checkOrigin accepts https, and plain http only for a local development server.
func checkOrigin(origin string) (*url.URL, error) {
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" || u.Path != "" && u.Path != "/" {
		return nil, fmt.Errorf("not an app address: %q", origin)
	}
	local := u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1"
	if u.Scheme != "https" && !(u.Scheme == "http" && local) {
		return nil, fmt.Errorf("the app address must use https: %q", origin)
	}
	u.Path = ""
	return u, nil
}
