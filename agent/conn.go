package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"math/rand/v2"
	"net/http"
	"os"
	"runtime"
	"strings"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"
)

// The connection to the app: one WebSocket to /api/agent/connect, kept open and reopened with backoff.
// Every terminal session of this server travels inside it.

const (
	pingEvery    = 30 * time.Second
	silenceLimit = 90 * time.Second
	metricsEvery = 30 * time.Second
	maxBackoff   = 60 * time.Second
	// Close code the relay sends when this agent's credential is no longer valid (src/features/servers/relay.ts).
	closeRevoked = 4001
)

// errRevoked: the app no longer accepts this credential (server deleted or enrolled again). Retrying cannot help.
var errRevoked = errors.New("the app no longer accepts this agent's credential")

type agent struct {
	cfg     config
	version string
}

func (a *agent) run(ctx context.Context) error {
	backoff := time.Second
	for {
		started := time.Now()
		err := a.connectOnce(ctx)
		if ctx.Err() != nil {
			return nil
		}
		if errors.Is(err, errRevoked) {
			return err
		}
		if time.Since(started) > time.Minute {
			backoff = time.Second
		}
		wait := backoff + time.Duration(rand.Int64N(int64(backoff/2)+1))
		log.Printf("disconnected (%v); reconnecting in %s", err, wait.Round(time.Second))
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(wait):
		}
		backoff = min(backoff*2, maxBackoff)
	}
}

func wsURL(origin string) string {
	if rest, ok := strings.CutPrefix(origin, "https://"); ok {
		return "wss://" + rest
	}
	return "ws://" + strings.TrimPrefix(origin, "http://")
}

func (a *agent) hello() []byte {
	hostname, _ := os.Hostname()
	payload, _ := json.Marshal(map[string]string{"version": a.version, "os": osName(), "arch": runtime.GOARCH, "hostname": hostname})
	return payload
}

// osName is PRETTY_NAME from /etc/os-release, or "Linux".
func osName() string {
	data, _ := os.ReadFile("/etc/os-release")
	for _, line := range strings.Split(string(data), "\n") {
		if value, ok := strings.CutPrefix(line, "PRETTY_NAME="); ok {
			if name := strings.Trim(value, `"`); name != "" && len(name) <= 100 {
				return name
			}
		}
	}
	return "Linux"
}

func (a *agent) connectOnce(ctx context.Context) error {
	dialCtx, cancelDial := context.WithTimeout(ctx, 20*time.Second)
	conn, resp, err := websocket.Dial(dialCtx, wsURL(a.cfg.URL)+"/api/agent/connect", &websocket.DialOptions{
		HTTPHeader: http.Header{"Authorization": {"Bearer " + a.cfg.Credential}, "User-Agent": {"websiap-agent/" + a.version}},
	})
	cancelDial()
	if err != nil {
		if resp != nil && resp.StatusCode == http.StatusUnauthorized {
			return errRevoked
		}
		return err
	}
	defer conn.CloseNow()
	conn.SetReadLimit(1 << 20)
	log.Printf("connected to %s", a.cfg.URL)

	connCtx, stop := context.WithCancel(ctx)
	defer stop()
	send := func(f frame) error {
		writeCtx, cancel := context.WithTimeout(connCtx, 30*time.Second)
		defer cancel()
		return conn.Write(writeCtx, websocket.MessageBinary, encodeFrame(f))
	}
	terminals := newSessions(send)
	defer terminals.stopAll()
	if err := send(frame{Type: frameHello, Payload: a.hello()}); err != nil {
		return err
	}

	var lastRead atomic.Int64
	lastRead.Store(time.Now().UnixNano())
	go a.keepAlive(connCtx, stop, conn, &lastRead)
	go a.reportMetrics(connCtx, send)

	for {
		kind, data, err := conn.Read(connCtx)
		if err != nil {
			if websocket.CloseStatus(err) == closeRevoked {
				return errRevoked
			}
			return err
		}
		lastRead.Store(time.Now().UnixNano())
		if kind != websocket.MessageBinary {
			continue // pong
		}
		if f, err := decodeFrame(data); err == nil {
			terminals.handle(f)
		}
	}
}

// keepAlive pings every 30 s and drops a connection that has been silent for 90 s (a dead network path).
func (a *agent) keepAlive(ctx context.Context, stop context.CancelFunc, conn *websocket.Conn, lastRead *atomic.Int64) {
	ticker := time.NewTicker(pingEvery)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		if time.Since(time.Unix(0, lastRead.Load())) > silenceLimit {
			log.Print("no answer from the app; reconnecting")
			stop()
			return
		}
		writeCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
		_ = conn.Write(writeCtx, websocket.MessageText, []byte("ping"))
		cancel()
	}
}

func (a *agent) reportMetrics(ctx context.Context, send func(frame) error) {
	collector := newCollector()
	collector.collect() // first CPU sample
	ticker := time.NewTicker(metricsEvery)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		payload, _ := json.Marshal(collector.collect())
		_ = send(frame{Type: frameMetrics, Payload: payload})
	}
}
