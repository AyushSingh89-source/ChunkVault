package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"sync/atomic"
	"time"
)

var root = "/data"
var secret = []byte(os.Getenv("INTERNAL"))
var valid = regexp.MustCompile("^/chunks/([a-f0-9-]{36})/([a-f0-9]{64})$")
var failures, traffic, requests atomic.Int64

func limit(key string, n int) int {
	a, e := strconv.Atoi(os.Getenv(key))
	if e == nil && a > 0 {
		return a
	}
	return n
}

var reads = make(chan bool, limit("READS", 6))
var writes = make(chan bool, limit("WRITES", 3))

func signature(r *http.Request, t string) string {
	h := hmac.New(sha256.New, secret)
	fmt.Fprint(h, r.Method, "\n", r.URL.Path, "\n", t, "\n", os.Getenv("ID"))
	return hex.EncodeToString(h.Sum(nil))
}
func verify(f *os.File, d string) bool {
	h := sha256.New()
	_, e := io.Copy(h, f)
	return e == nil && hex.EncodeToString(h.Sum(nil)) == d
}
func put(r io.Reader, path, d string) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, e := os.CreateTemp(dir, ".tmp-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	defer f.Close()
	h := sha256.New()
	n, e := io.Copy(io.MultiWriter(f, h), io.LimitReader(r, (16<<20)+1))
	if e != nil || n == 0 || n > 16<<20 || hex.EncodeToString(h.Sum(nil)) != d {
		return errors.New("invalid")
	}
	if e = f.Sync(); e != nil {
		return e
	}
	if e = f.Close(); e != nil {
		return e
	}
	if e = os.Rename(f.Name(), path); e != nil {
		return e
	}
	traffic.Add(n)
	folder, e := os.Open(dir)
	if e != nil {
		return e
	}
	defer folder.Close()
	return folder.Sync()
}
func chunk(w http.ResponseWriter, r *http.Request) {
	t := r.Header.Get("X-Time")
	s, e := strconv.ParseInt(t, 10, 64)
	age := time.Now().Unix() - s
	if len(secret) < 16 || e != nil || age > 60 || age < -5 || !hmac.Equal([]byte(signature(r, t)), []byte(r.Header.Get("Authorization"))) {
		w.WriteHeader(401)
		return
	}
	m := valid.FindStringSubmatch(r.URL.Path)
	if m == nil {
		w.WriteHeader(400)
		return
	}
	requests.Add(1)
	d := m[2]
	p := filepath.Join(root, m[1], d[:2], d[2:4], d)
	slots := writes
	if r.Method == "GET" || r.Method == "HEAD" {
		slots = reads
	}
	select {
	case slots <- true:
		defer func() { <-slots }()
	case <-r.Context().Done():
		return
	}
	switch r.Method {
	case "PUT":
		if put(r.Body, p, d) != nil {
			failures.Add(1)
			w.WriteHeader(422)
			return
		}
		w.WriteHeader(204)
	case "HEAD", "GET":
		f, err := os.Open(p)
		if err != nil {
			w.WriteHeader(404)
			return
		}
		defer f.Close()
		if !verify(f, d) {
			failures.Add(1)
			w.WriteHeader(409)
			return
		}
		if r.Method == "GET" {
			f.Seek(0, 0)
			w.Header().Set("Content-Type", "application/octet-stream")
			n, _ := io.Copy(w, f)
			traffic.Add(n)
		}
	case "DELETE":
		if err := os.Remove(p); err != nil && !os.IsNotExist(err) {
			w.WriteHeader(500)
			return
		}
		w.WriteHeader(204)
	case "PATCH":
		if os.Getenv("DEV") != "true" {
			w.WriteHeader(403)
			return
		}
		if os.WriteFile(p+".bad", []byte("damaged"), 0600) != nil || os.Rename(p+".bad", p) != nil {
			w.WriteHeader(500)
			return
		}
		w.WriteHeader(204)
	default:
		w.WriteHeader(405)
	}
}
func main() {
	go beat()
	http.HandleFunc("/chunks/", chunk)
	http.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("ok")) })
	http.HandleFunc("GET /ready", func(w http.ResponseWriter, r *http.Request) {
		if _, err := os.Stat(root); err != nil || len(secret) < 16 {
			http.Error(w, "configuration", 503)
		}
	})
	srv := http.Server{Addr: ":9000", ReadTimeout: 90 * time.Second, WriteTimeout: 100 * time.Second, ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
