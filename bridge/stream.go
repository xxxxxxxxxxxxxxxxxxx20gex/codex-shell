package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"net/http"

	tr "github.com/router-for-me/CLIProxyAPI/v8/sdk/translator"
)

func validPacket(data []byte) bool {
	var payload struct{ Error json.RawMessage }
	return json.Unmarshal(data, &payload) == nil && (payload.Error == nil || string(payload.Error) == "null") && !bytes.Equal(data, []byte("null"))
}

// The SDK can synthesize a completed event from [DONE] alone. Only finalize
// streams whose upstream has actually declared a finish reason.
func finished(format tr.Format, data []byte) bool {
	var event struct {
		Type    string
		Choices []struct {
			Reason string `json:"finish_reason"`
		}
		Candidates []struct{ FinishReason string }
	}
	if json.Unmarshal(data, &event) != nil {
		return false
	}
	switch format {
	case tr.FormatOpenAI:
		return len(event.Choices) > 0 && event.Choices[0].Reason != ""
	case tr.FormatClaude:
		return event.Type == "message_stop"
	case tr.FormatGemini:
		return len(event.Candidates) > 0 && event.Candidates[0].FinishReason != ""
	}
	return false
}

// Preserve complete SSE events across transport chunks. The SDK keeps tool IDs,
// partial argument strings and usage in a separate state per request.
func translateEvents(w http.ResponseWriter, r *http.Request, src io.Reader, format tr.Format, model string, raw, body []byte) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	out := flushingWriter{w}
	var state any
	failed := func() {
		_, _ = out.Write([]byte("event: response.failed\ndata: {\"type\":\"response.failed\",\"response\":{\"status\":\"failed\",\"error\":{\"code\":\"invalid_response\",\"message\":\"上游流中断或协议不匹配，请检查模型设置。\"}}}\n\n"))
	}
	const maxEvent = 4 << 20
	sc := bufio.NewScanner(io.LimitReader(src, maxReply))
	sc.Buffer(make([]byte, 32<<10), maxEvent)
	var data []byte
	sawFinish := false
	emit := func(packet []byte) bool {
		done := bytes.Equal(packet, []byte("[DONE]"))
		if (done && !sawFinish) || (!done && !validPacket(packet)) {
			failed()
			return true
		}
		sawFinish = sawFinish || finished(format, packet)
		for _, event := range tr.TranslateStream(r.Context(), format, responses, model, raw, body, append([]byte("data: "), packet...), &state) {
			event = bytes.TrimSpace(event)
			if len(event) == 0 {
				continue
			}
			if _, err := out.Write(append(event, '\n', '\n')); err != nil {
				return true
			}
			for _, typ := range []string{"response.completed", "response.failed", "response.incomplete", "error"} {
				if bytes.HasPrefix(event, []byte("event: "+typ+"\n")) {
					return true
				}
			}
		}
		return false
	}
	for sc.Scan() {
		line := sc.Bytes()
		if len(line) == 0 {
			if len(data) > 0 && emit(data) {
				return
			}
			data = nil
		} else if value, found := bytes.CutPrefix(line, []byte("data:")); found {
			if len(data) > 0 {
				data = append(data, '\n')
			}
			data = append(data, bytes.TrimSpace(value)...)
			if len(data) > maxEvent {
				failed()
				return
			}
		}
	}
	if sc.Err() == nil {
		if len(data) > 0 && emit(data) {
			return
		}
		// Only a complete finish_reason lets the SDK finalize on transport EOF.
		if sawFinish && format != tr.FormatClaude && emit([]byte("[DONE]")) {
			return
		}
	}
	failed()
}
