package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

func beat() {
	client := http.Client{Timeout: 4 * time.Second}
	for {
		var stat syscall.Statfs_t
		syscall.Statfs(root, &stat)
		var used, count int64
		filepath.Walk(root, func(path string, f os.FileInfo, e error) error {
			if e == nil && !f.IsDir() {
				if strings.HasPrefix(f.Name(), ".tmp-") {
					if time.Since(f.ModTime()) > time.Hour {
						os.Remove(path)
					}
				} else {
					count++
					used += f.Size()
				}
			}
			return nil
		})
		free := stat.Bavail * uint64(stat.Bsize)
		data, _ := json.Marshal(map[string]any{"id": os.Getenv("ID"), "used": used, "free": free, "capacity": limit("CAPACITY", 10<<30), "chunks": count, "reads": len(reads), "writes": len(writes), "errors": failures.Load(), "requests": requests.Load(), "traffic": traffic.Load()})
		req, _ := http.NewRequest("POST", "http://api:3000/internal/beat", bytes.NewReader(data))
		req.Header.Set("Authorization", string(secret))
		req.Header.Set("Content-Type", "application/json")
		res, e := client.Do(req)
		if e == nil {
			res.Body.Close()
		}
		time.Sleep(time.Duration(limit("HEARTBEAT", 5)) * time.Second)
	}
}
func init() {
	http.HandleFunc("GET /metrics", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, "node_bytes_total %d\nnode_errors_total %d\nnode_requests_total %d\n", traffic.Load(), failures.Load(), requests.Load())
	})
}
