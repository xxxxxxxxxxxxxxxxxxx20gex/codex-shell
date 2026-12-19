package main

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func setup(t *testing.T, handler http.HandlerFunc) *bridge {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	b, err := newBridge(config{server.URL + "/v1", "fixture", []route{{"native", "responses"}, {"one", "chat"}, {"two", "claude"}, {"three", "gemini"}}})
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func submit(b *bridge, path, payload string) *http.Request {
	req := httptest.NewRequest("POST", path, strings.NewReader(payload))
	req.Header.Set("Authorization", "Bearer "+b.token)
	return req
}

func TestBoundary(t *testing.T) {
	for _, root := range []string{"http://external.invalid/v1", "https://a:b@invalid/v1", "https://invalid/v1?x=1", "https://invalid/v1#f"} {
		if _, err := newBridge(config{root, "mock", []route{{"id", "chat"}}}); err == nil {
			t.Errorf("accepted %q", root)
		}
	}
	b := setup(t, func(http.ResponseWriter, *http.Request) { t.Error("unexpected upstream request") })
	const payload = `{"model":"one","stream":true}`
	bad := submit(b, "/v1/responses", payload)
	bad.Header.Del("Authorization")
	browser := submit(b, "/v1/responses", payload)
	browser.Header.Set("Origin", "https://invalid")
	for _, req := range []*http.Request{bad, browser, submit(b, "/v1/models", payload), submit(b, "/v1/responses/compact", payload),
		submit(b, "/v1/responses", `{"model":"unknown"}`), submit(b, "/v1/responses", `{"model":"one","previous_response_id":"missing"}`)} {
		w := httptest.NewRecorder()
		b.ServeHTTP(w, req)
		if w.Code < 400 || strings.Contains(w.Body.String(), "fixture") {
			t.Errorf("unsafe result %d", w.Code)
		}
	}
}

func TestNoReplayOrRedirect(t *testing.T) {
	count := 0
	b := setup(t, func(w http.ResponseWriter, r *http.Request) {
		count++
		w.Header().Set("Location", "/do-not-follow")
		w.WriteHeader(307)
		_, _ = io.WriteString(w, "fixture")
	})
	w := httptest.NewRecorder()
	b.ServeHTTP(w, submit(b, "/v1/responses", `{"model":"one"}`))
	if count != 1 || w.Code != 400 || strings.Contains(w.Body.String(), "fixture") {
		t.Errorf("redirect count=%d status=%d", count, w.Code)
	}
}

func TestUpstreamCancellation(t *testing.T) {
	started, canceled := make(chan struct{}), make(chan struct{})
	b := setup(t, func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		close(started)
		select {
		case <-r.Context().Done():
			close(canceled)
		case <-time.After(3 * time.Second):
		}
	})
	req := submit(b, "/v1/responses", `{"model":"one","stream":true}`)
	ctx, stop := context.WithCancel(req.Context())
	defer stop()
	done := make(chan struct{})
	go func() { defer close(done); b.ServeHTTP(httptest.NewRecorder(), req.WithContext(ctx)) }()
	select {
	case <-started:
		stop()
	case <-time.After(2 * time.Second):
		t.Fatal("request did not start")
	}
	select {
	case <-canceled:
	case <-time.After(2 * time.Second):
		t.Fatal("upstream still running")
	}
	<-done
}

func TestInterruptedEventsNeverComplete(t *testing.T) {
	for _, body := range []string{"data: {\"error\":{\"message\":\"private\"}}\n\n", "data: invalid\n\n",
		"data: {\"id\":\"cmpl\",\"choices\":[{\"index\":0,\"delta\":{\"content\":\"partial\"}}]}\n\n"} {
		b := setup(t, func(w http.ResponseWriter, r *http.Request) { _, _ = io.WriteString(w, body) })
		w := httptest.NewRecorder()
		b.ServeHTTP(w, submit(b, "/v1/responses", `{"model":"one","stream":true}`))
		got := w.Body.String()
		if !strings.Contains(got, "response.failed") || strings.Contains(got, "response.completed") || strings.Contains(got, "private") {
			t.Error(got)
		}
	}
}

func TestNonStreaming(t *testing.T) {
	b := setup(t, func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, `{"id":"cmpl","object":"chat.completion","model":"one","choices":[{"index":0,"message":{"role":"assistant","content":"hello"},"finish_reason":"stop"}]}`)
	})
	w := httptest.NewRecorder()
	b.ServeHTTP(w, submit(b, "/v1/responses", `{"model":"one","input":"Hi"}`))
	if !strings.Contains(w.Body.String(), "hello") || !strings.Contains(w.Body.String(), "output_text") {
		t.Error(w.Body.String())
	}
}

func TestRejectMismatchedResults(t *testing.T) {
	for _, model := range []string{"one", "two", "three"} {
		b := setup(t, func(w http.ResponseWriter, r *http.Request) { _, _ = io.WriteString(w, `{"data":[]}`) })
		w := httptest.NewRecorder()
		b.ServeHTTP(w, submit(b, "/v1/responses", `{"model":"`+model+`","input":"Hi"}`))
		if w.Code != 502 {
			t.Errorf("accepted empty result for %s", model)
		}
	}
}

func TestGeminiRoute(t *testing.T) {
	for _, id := range []string{"models/", ".", "..", "a/b", "a:b", "a#b", "a%2Fb", "models/..", "a\tb"} {
		if validModel(id, "gemini") {
			t.Errorf("invalid model accepted: %q", id)
		}
	}
	if !validModel("models/demo-1", "gemini") {
		t.Fatal("valid model rejected")
	}
}

func TestTruncationOnOtherProtocols(t *testing.T) {
	for model, packet := range map[string]string{
		"two":   `{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"partial"}}`,
		"three": `{"candidates":[{"content":{"role":"model","parts":[{"text":"partial"}]}}]}`,
	} {
		b := setup(t, func(w http.ResponseWriter, r *http.Request) {
			_, _ = io.WriteString(w, "data: "+packet+"\n\ndata: [DONE]\n\n")
		})
		w := httptest.NewRecorder()
		b.ServeHTTP(w, submit(b, "/v1/responses", `{"model":"`+model+`","stream":true}`))
		got := w.Body.String()
		if !strings.Contains(got, "response.failed") || strings.Contains(got, "response.completed") {
			t.Fatalf("truncated %s returned an invalid completion", model)
		}
	}
}
