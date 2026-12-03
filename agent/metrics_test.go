package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestParsers(t *testing.T) {
	idle, all := parseStat("cpu  100 0 100 700 100 0 0 0 0 0\ncpu0 1 1 1 1 1\n")
	if idle != 800 || all != 1000 {
		t.Fatalf("stat = %d/%d", idle, all)
	}
	total, used := parseMeminfo("MemTotal:       2000 kB\nMemFree:  100 kB\nMemAvailable:   500 kB\n")
	if total != 2000*1024 || used != 1500*1024 {
		t.Fatalf("mem = %d/%d", used, total)
	}
	if load := parseLoad("0.50 1.25 2.00 1/100 42"); load[0] != 0.5 || load[2] != 2 {
		t.Fatalf("load = %v", load)
	}
}

func TestCPUIsTheBusyShareBetweenSamples(t *testing.T) {
	dir := t.TempDir()
	write := func(stat string) { _ = os.WriteFile(filepath.Join(dir, "stat"), []byte(stat), 0o600) }
	c := &collector{proc: dir}
	write("cpu 100 0 100 800 0 0 0 0\n")
	if c.cpu() != 0 {
		t.Fatal("first sample must be 0")
	}
	write("cpu 175 0 100 825 0 0 0 0\n") // 100 more jiffies, 25 idle
	if got := c.cpu(); got != 75 {
		t.Fatalf("cpu = %v", got)
	}
}

func TestCollectOnThisMachine(t *testing.T) {
	m := newCollector().collect()
	if m.MemTotal == 0 || len(m.Load) != 3 {
		t.Fatalf("metrics = %+v", m)
	}
}
