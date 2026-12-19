// xizhou-bridge is private to one app-server session. Its parent keeps stdin
// open; no configuration file, external listener or management API is needed.
package main

import (
	"bufio"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
	"unicode"
)

type route struct {
	ID       string
	Protocol string
}
type config struct {
	BaseURL string
	Key     string
	Models  []route
}
type bridge struct {
	root   string
	token  string
	key    string
	routes map[string]string
	client *http.Client
	slots  chan struct{}
}

func newBridge(cfg config) (*bridge, error) {
	u, err := url.Parse(strings.TrimRight(cfg.BaseURL, "/"))
	if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.ForceQuery || cfg.Key == "" || len(cfg.Models) == 0 || len(cfg.Models) > 1000 {
		return nil, errors.New("invalid gateway")
	}
	local := u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost" || u.Hostname() == "::1"
	if u.Scheme != "https" && !(u.Scheme == "http" && local) {
		return nil, errors.New("invalid transport")
	}
	token := make([]byte, 32)
	if _, err = rand.Read(token); err != nil {
		return nil, err
	}
	routes := make(map[string]string, len(cfg.Models))
	for _, m := range cfg.Models {
		if !validModel(m.ID, m.Protocol) || routes[m.ID] != "" || !validProtocol(m.Protocol) {
			return nil, errors.New("invalid model")
		}
		routes[m.ID] = m.Protocol
	}
	return &bridge{root: u.String(), token: hex.EncodeToString(token), key: cfg.Key, routes: routes,
		slots: make(chan struct{}, 8),
		client: &http.Client{
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
			Timeout:       15 * time.Minute,
			Transport:     &http.Transport{MaxIdleConns: 8, IdleConnTimeout: 60 * time.Second, TLSHandshakeTimeout: 12 * time.Second, ResponseHeaderTimeout: 120 * time.Second},
		}}, nil
}

func validModel(id, protocol string) bool {
	if len(id) == 0 || len(id) > 256 || strings.TrimSpace(id) != id || strings.IndexFunc(id, unicode.IsControl) != -1 {
		return false
	}
	if protocol != "gemini" {
		return true
	}
	name := strings.TrimPrefix(id, "models/")
	return name != "" && name != "." && name != ".." && !strings.ContainsAny(name, "/\\:?#%")
}

func main() {
	// A dedicated pipe carries the upstream key once. Never log SDK payloads.
	input := bufio.NewReader(io.LimitReader(os.Stdin, 1024*1024))
	line, err := input.ReadBytes('\n')
	if err != nil {
		os.Exit(1)
	}
	var cfg config
	if json.Unmarshal(line, &cfg) != nil {
		os.Exit(1)
	}
	b, err := newBridge(cfg)
	if err != nil {
		os.Exit(1)
	}
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		os.Exit(1)
	}
	server := &http.Server{Handler: b, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32768, ErrorLog: log.New(io.Discard, "", 0)}
	if json.NewEncoder(os.Stdout).Encode(map[string]any{"port": ln.Addr().(*net.TCPAddr).Port, "token": b.token}) != nil {
		os.Exit(1)
	}
	go func() {
		_, _ = input.ReadByte()
		server.Close()
	}()
	if err = server.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
		os.Exit(1)
	}
}

func reject(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"error": map[string]string{"type": "gateway_error", "message": msg}})
}

func (b *bridge) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost || (r.URL.Path != "/v1/responses" && r.URL.Path != "/v1/responses/compact") || r.URL.IsAbs() || r.Header.Get("Origin") != "" || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+b.token)) != 1 {
		reject(w, 403, "Local connection rejected")
		return
	}
	select {
	case b.slots <- struct{}{}:
		defer func() { <-b.slots }()
	default:
		reject(w, 429, "本地兼容通道繁忙")
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 32<<20))
	if err != nil {
		reject(w, 413, "请求过大或读取失败")
		return
	}
	var req struct {
		Model  string
		Stream bool
	}
	if json.Unmarshal(raw, &req) != nil || b.routes[req.Model] == "" {
		reject(w, 400, "该模型尚未在当前渠道启用，请在渠道设置中选择模型。")
		return
	}
	b.forward(w, r, raw, req.Model, b.routes[req.Model], req.Stream)
}
