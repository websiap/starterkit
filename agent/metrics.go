package main

import (
	"bufio"
	"os"
	"slices"
	"strconv"
	"strings"
	"syscall"
)

// Metrics sent every 30 seconds (frame `metrics`, JSON). Read from /proc and statfs: no external tools.

type disk struct {
	Mount string `json:"mount"`
	Used  uint64 `json:"used"`
	Total uint64 `json:"total"`
}

type metrics struct {
	CPU      float64   `json:"cpu"`
	MemUsed  uint64    `json:"mem_used"`
	MemTotal uint64    `json:"mem_total"`
	Disks    []disk    `json:"disks"`
	Load     []float64 `json:"load"`
	Uptime   uint64    `json:"uptime"`
}

const maxDisks = 8

var diskTypes = map[string]bool{"ext2": true, "ext3": true, "ext4": true, "xfs": true, "btrfs": true, "zfs": true, "f2fs": true, "vfat": true}

// collector remembers the previous CPU sample: usage is the share of busy time between two samples.
type collector struct {
	proc              string
	lastIdle, lastAll uint64
}

func newCollector() *collector { return &collector{proc: "/proc"} }

func (c *collector) read(name string) string {
	data, _ := os.ReadFile(c.proc + "/" + name)
	return string(data)
}

func (c *collector) collect() metrics {
	m := metrics{CPU: c.cpu(), Load: parseLoad(c.read("loadavg")), Disks: c.disks()}
	m.MemTotal, m.MemUsed = parseMeminfo(c.read("meminfo"))
	if fields := strings.Fields(c.read("uptime")); len(fields) > 0 {
		seconds, _ := strconv.ParseFloat(fields[0], 64)
		m.Uptime = uint64(seconds)
	}
	return m
}

func (c *collector) cpu() float64 {
	idle, all := parseStat(c.read("stat"))
	defer func() { c.lastIdle, c.lastAll = idle, all }()
	if c.lastAll == 0 || all <= c.lastAll {
		return 0
	}
	busy := float64((all-c.lastAll)-(idle-c.lastIdle)) / float64(all-c.lastAll) * 100
	return float64(int(busy*10)) / 10
}

// parseStat returns idle (idle + iowait) and total jiffies of the `cpu` line.
func parseStat(stat string) (idle, all uint64) {
	for _, line := range strings.Split(stat, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 5 || fields[0] != "cpu" {
			continue
		}
		for i, field := range fields[1:] {
			value, _ := strconv.ParseUint(field, 10, 64)
			all += value
			if i == 3 || i == 4 {
				idle += value
			}
		}
	}
	return idle, all
}

// parseMeminfo returns total and used bytes (total minus available).
func parseMeminfo(meminfo string) (total, used uint64) {
	var available uint64
	for _, line := range strings.Split(meminfo, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		kb, _ := strconv.ParseUint(fields[1], 10, 64)
		switch fields[0] {
		case "MemTotal:":
			total = kb * 1024
		case "MemAvailable:":
			available = kb * 1024
		}
	}
	if available > total {
		return total, 0
	}
	return total, total - available
}

func parseLoad(loadavg string) []float64 {
	load := []float64{0, 0, 0}
	for i, field := range strings.Fields(loadavg) {
		if i > 2 {
			break
		}
		load[i], _ = strconv.ParseFloat(field, 64)
	}
	return load
}

// disks lists real filesystems, one entry per device, at most maxDisks. Read-only ones are left out (images are always
// 100% full), except `/`, which a disk error can turn read-only.
func (c *collector) disks() []disk {
	file, err := os.Open(c.proc + "/mounts")
	if err != nil {
		return []disk{}
	}
	defer file.Close()
	seen := map[string]bool{}
	disks := []disk{}
	scanner := bufio.NewScanner(file)
	for scanner.Scan() && len(disks) < maxDisks {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 4 || !diskTypes[fields[2]] || seen[fields[0]] {
			continue
		}
		if fields[1] != "/" && slices.Contains(strings.Split(fields[3], ","), "ro") {
			continue
		}
		var st syscall.Statfs_t
		if syscall.Statfs(fields[1], &st) != nil || st.Blocks == 0 {
			continue
		}
		seen[fields[0]] = true
		total := st.Blocks * uint64(st.Bsize)
		disks = append(disks, disk{Mount: fields[1], Total: total, Used: total - st.Bfree*uint64(st.Bsize)})
	}
	return disks
}
