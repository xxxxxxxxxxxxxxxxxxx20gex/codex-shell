package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"

	tr "github.com/router-for-me/CLIProxyAPI/v8/sdk/translator"
	_ "github.com/router-for-me/CLIProxyAPI/v8/sdk/translator/builtin"
)

const responses = tr.FormatOpenAIResponse

var formats = map[string]tr.Format{
	"responses": responses, "chat": tr.FormatOpenAI, "claude": tr.FormatClaude, "gemini": tr.FormatGemini,
}

func validProtocol(protocol string) bool { return formats[protocol] != "" }

func (b *bridge) endpoint(format tr.Format, model string, stream bool) string {
	switch format {
	case tr.FormatOpenAI:
		return b.root + "/chat/completions"
	case tr.FormatClaude:
		return b.root + "/messages"
	case tr.FormatGemini:
		method := ":generateContent"
		if stream {
			method = ":streamGenerateContent?alt=sse"
		}
		root := strings.TrimSuffix(b.root, "/v1")
		if !strings.HasSuffix(root, "/v1beta") {
			root += "/v1beta"
		}
		return root + "/models/" + url.PathEscape(strings.TrimPrefix(model, "models/")) + method
	default:
		return b.root + "/responses"
	}
}

const maxReply = 32 << 20

func (b *bridge) forward(w http.ResponseWriter, r *http.Request, raw []byte, model, protocol string, stream bool) {
	format := formats[protocol]
	address := b.endpoint(format, model, stream)
	if strings.HasSuffix(r.URL.Path, "/compact") {
		if format != responses {
			reject(w, 400, "当前协议无法远程压缩，请保留此会话并切回原模型或新建对话。")
			return
		}
		address += "/compact"
	}
	body := raw
	if format != responses {
		var history struct {
			Previous string `json:"previous_response_id"`
		}
		if json.Unmarshal(raw, &history) != nil || history.Previous != "" {
			reject(w, 400, "此模型需要完整对话历史，请切回原模型或新建对话。")
			return
		}
		out := tr.TranslateRequestEnvelope(r.Context(), responses, format, tr.RequestEnvelope{Format: responses, Model: model, Body: raw, Stream: stream})
		if out.Err != nil || !json.Valid(out.Body) || !tr.HasStreamResponseTransformer(responses, format) || !tr.HasNonStreamResponseTransformer(responses, format) {
			reject(w, 400, "该请求无法转换为目标协议，请切换模型。")
			return
		}
		body = out.Body
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, address, bytes.NewReader(body))
	if err != nil {
		reject(w, 400, "网关地址无效")
		return
	}
	req.Header.Set("Content-Type", "application/json")
	if stream {
		req.Header.Set("Accept", "text/event-stream")
	}
	if format == tr.FormatClaude {
		req.Header.Set("X-Api-Key", b.key)
		req.Header.Set("Anthropic-Version", "2023-06-01")
	} else {
		req.Header.Set("Authorization", "Bearer "+b.key)
	}
	if format == responses {
		for _, key := range []string{"User-Agent", "OpenAI-Beta", "session_id", "originator", "x-codex-turn-state", "x-codex-turn-metadata", "x-client-request-id"} {
			if v := r.Header.Get(key); v != "" {
				req.Header.Set(key, v)
			}
		}
	}
	res, err := b.client.Do(req)
	if err != nil {
		reject(w, 502, "上游请求失败，请检查连接和模型协议。")
		return
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		status := res.StatusCode
		if status < 400 {
			status = 400
		}
		reject(w, status, "上游拒绝请求，请检查模型权限和协议。")
		return
	}
	if res.ContentLength > maxReply {
		reject(w, 502, "上游返回数据过大")
		return
	}
	var data []byte
	if !stream {
		data, err = io.ReadAll(io.LimitReader(res.Body, maxReply+1))
		if err != nil || len(data) > maxReply || !validPacket(data) || (format != responses && !validResult(format, data)) {
			reject(w, 502, "上游未返回有效结果")
			return
		}
	}
	if format == responses {
		for _, key := range []string{"Content-Type", "x-request-id", "x-codex-turn-state", "x-models-etag", "openai-model"} {
			if v := res.Header.Get(key); v != "" {
				w.Header().Set(key, v)
			}
		}
		w.WriteHeader(res.StatusCode)
		if stream {
			_, _ = io.Copy(flushingWriter{w}, io.LimitReader(res.Body, maxReply))
		} else {
			_, _ = w.Write(data)
		}
		return
	}
	if stream {
		translateEvents(w, r, res.Body, format, model, raw, body)
		return
	}
	var state any
	translated := tr.TranslateNonStream(r.Context(), format, responses, model, raw, body, data, &state)
	if !json.Valid(translated) {
		reject(w, 502, "响应转换失败")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(translated)
}

// Do not let an empty/mismatched HTTP 200 envelope become a successful answer.
func validResult(format tr.Format, data []byte) bool {
	var result struct {
		Choices    []json.RawMessage
		Content    []json.RawMessage
		Candidates []json.RawMessage
	}
	if json.Unmarshal(data, &result) != nil {
		return false
	}
	switch format {
	case tr.FormatOpenAI:
		return len(result.Choices) > 0
	case tr.FormatClaude:
		return len(result.Content) > 0
	case tr.FormatGemini:
		return len(result.Candidates) > 0
	}
	return false
}

type flushingWriter struct{ http.ResponseWriter }

func (w flushingWriter) Write(p []byte) (int, error) {
	n, err := w.ResponseWriter.Write(p)
	if err == nil {
		err = http.NewResponseController(w.ResponseWriter).Flush()
	}
	return n, err
}
