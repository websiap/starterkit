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
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"
)

// The connection to the app: one WebSocket to /api/agent/connect, kept open and reopened with backoff.
// Every terminal session of this server travels inside it.

const (
	pingEvery    = 30 * time.Second
	silenceLimit = 90 * time.Second
	// While a terminal is open, someone is waiting: notice a dead connection and come back sooner.
	busyPingEvery    = 10 * time.Second
	busySilenceLimit = 30 * time.Second
	busyMaxBackoff   = 10 * time.Second
	metricsEvery     = 30 * time.Second
	maxBackoff       = 60 * time.Second
	// A connection that lasted this long worked: the next attempt starts over with a short wait.
	healthyAfter = 20 * time.Second
	// Close code the relay sends when this agent's credential is no longer valid (src/features/servers/relay.ts).
	closeRevoked = 4001
)

// errRevoked: the app no longer accepts this credential (server deleted or enrolled again). Retrying cannot help.
var errRevoked = errors.New("the app no longer accepts this agent's credential")

type agent struct {
	cfg           config
	version       string
	terminals     *sessions
	updater       *updater
	updating      atomic.Bool
	watching      atomic.Bool
	pendingReport atomic.Bool
	updateState   updateState
	updateMu      sync.Mutex
	watchdog      *time.Timer
	settleDelay   time.Duration
}

func (a *agent) run(ctx context.Context) error {
	a.terminals = newSessions()
	defer a.terminals.stopAll()
	if a.updater == nil {
		a.updater = newUpdater(a.cfg, a.version)
	}
	if a.settleDelay == 0 {
		a.settleDelay = verifySettle
	}
	watching, pendingReport, st := a.updater.checkStartup()
	a.updateMu.Lock()
	a.updateState = st
	a.updateMu.Unlock()
	a.watching.Store(watching)
	a.pendingReport.Store(pendingReport)
	if watching {
		remaining := time.Duration(st.StartedAt+int64(a.updater.verifyTimeout.Seconds())-a.updater.now().Unix()) * time.Second
		if remaining < time.Second {
			remaining = time.Second
		}
		a.watchdog = time.AfterFunc(remaining, func() {
			if a.watching.Load() {
				log.Printf("update verification timed out; rolling back to %s", st.From)
				a.terminals.stopAll()
				a.updater.rollback(st, "Versi baru tidak berhasil tersambung ke aplikasi dalam 2 menit.")
			}
		})
		defer a.watchdog.Stop()
	}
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
		if time.Since(started) > healthyAfter {
			backoff = time.Second
		}
		if a.terminals.count() > 0 {
			backoff = min(backoff, busyMaxBackoff)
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
	// `sessions` tells the relay that this agent keeps its shells when the connection drops.
	// `caps` advertises features the relay may rely on (non-root Linux accounts and self-update).
	payload, _ := json.Marshal(map[string]any{
		"version":  a.version,
		"os":       osName(),
		"arch":     runtime.GOARCH,
		"hostname": hostname,
		"sessions": a.terminals.ids(),
		"caps":     []string{"linux_user", "self_update"},
	})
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
	defer a.terminals.detach() // after stop, which cancels pending sends
	defer stop()
	send := func(f frame) error {
		writeCtx, cancel := context.WithTimeout(connCtx, 30*time.Second)
		defer cancel()
		return conn.Write(writeCtx, websocket.MessageBinary, encodeFrame(f))
	}
	a.terminals.attach(send)
	if err := send(frame{Type: frameHello, Payload: a.hello()}); err != nil {
		return err
	}
	if a.watching.Load() || a.pendingReport.Load() {
		writeCtx, cancel := context.WithTimeout(connCtx, 10*time.Second)
		_ = conn.Write(writeCtx, websocket.MessageText, []byte("ping"))
		cancel()
	}

	var (
		lastRead atomic.Int64
		verified atomic.Bool
	)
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
		if !verified.Swap(true) && (a.watching.Load() || a.pendingReport.Load()) {
			go a.settleUpdate(connCtx, send)
		}
		if kind != websocket.MessageBinary {
			continue // pong
		}
		if f, err := decodeFrame(data); err == nil {
			if f.Type == frameUpdate {
				go a.performUpdate(send)
				continue
			}
			a.terminals.handle(f)
		}
	}
}

func (a *agent) settleUpdate(ctx context.Context, send func(frame) error) {
	select {
	case <-ctx.Done():
		return
	case <-time.After(a.settleDelay):
	}
	a.updateMu.Lock()
	st := a.updateState
	a.updateMu.Unlock()
	if a.pendingReport.Load() {
		if send(updateStatusFrame("failed", st.From, st.To, st.Reason)) == nil {
			a.pendingReport.Store(false)
			a.updater.clearState()
		}
		return
	}
	if a.watching.CompareAndSwap(true, false) {
		if a.watchdog != nil {
			a.watchdog.Stop()
		}
		a.updater.clearState()
		_ = send(updateStatusFrame("ok", st.From, st.To, ""))
		log.Printf("update to %s verified", a.version)
	}
}

func (a *agent) performUpdate(send func(frame) error) {
	if !a.updating.CompareAndSwap(false, true) {
		return
	}
	newVer, err := a.updater.stageAndSwap(send)
	if err != nil {
		log.Printf("update failed: %v", err)
		_ = send(updateStatusFrame("failed", a.version, "", err.Error()))
		a.updating.Store(false)
		return
	}
	log.Printf("swapped agent %s -> %s; exiting for systemd restart", a.version, newVer)
	a.terminals.stopAll()
	a.updater.exit(1)
}

// keepAlive pings every 30 s and drops a connection that has been silent for 90 s (a dead network path); every 10 s
// and 30 s while a terminal is open.
func (a *agent) keepAlive(ctx context.Context, stop context.CancelFunc, conn *websocket.Conn, lastRead *atomic.Int64) {
	ticker := time.NewTicker(busyPingEvery)
	defer ticker.Stop()
	lastPing := time.Now()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		every, limit := pingEvery, silenceLimit
		if a.terminals.count() > 0 {
			every, limit = busyPingEvery, busySilenceLimit
		}
		if time.Since(time.Unix(0, lastRead.Load())) > limit {
			log.Print("no answer from the app; reconnecting")
			stop()
			return
		}
		if time.Since(lastPing) < every-time.Second {
			continue
		}
		lastPing = time.Now()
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
