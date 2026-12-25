package main

import (
	"crypto/sha256"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestStore(t *testing.T) {
	root = t.TempDir()
	secret = []byte("0123456789abcdef")
	body := "abc\x00xyz"
	path := fmt.Sprintf("/chunks/%s/%x", strings.Repeat("a", 36), sha256.Sum256([]byte(body)))
	call := func(method, b string, code int, auth bool) {
		r := httptest.NewRequest(method, path, strings.NewReader(b))
		if auth {
			s := fmt.Sprint(time.Now().Unix())
			r.Header.Set("X-Time", s)
			r.Header.Set("Authorization", signature(r, s))
		}
		w := httptest.NewRecorder()
		chunk(w, r)
		if w.Code != code || method == "GET" && code == 200 && w.Body.String() != body {
			t.Errorf("%s: %d", method, w.Code)
		}
	}
	call("GET", "", 401, false)
	call("PUT", "truncated", 422, true)
	call("GET", "", 404, true)
	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); call("PUT", body, 204, true); call("GET", "", 200, true) }()
	}
	wg.Wait()
	call("PUT", "wrong", 422, true)
	call("GET", "", 200, true)
	files, _ := filepath.Glob(root + "/*/*/*/*")
	if len(files) != 1 {
		t.Fatal(files)
	}
	os.WriteFile(files[0], []byte("bad"), 0600)
	call("GET", "", 409, true)
	call("DELETE", "", 204, true)
	call("DELETE", "", 204, true)
}
