package consumer

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestHTTPSinkLoadCursorAndPersist(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Skyblur-Signature") == "" || r.Header.Get("X-Skyblur-Timestamp") == "" {
			t.Fatalf("missing HMAC headers")
		}
		switch r.URL.Path {
		case "/internal/jetstream/state":
			_, _ = w.Write([]byte(`{"committedCursor":42}`))
		case "/internal/jetstream/ingest":
			_, _ = w.Write([]byte(`{"committedCursor":99}`))
		case "/bad-json":
			_, _ = w.Write([]byte(`{`))
		case "/negative":
			_, _ = w.Write([]byte(`{"committedCursor":-1}`))
		case "/retry-after":
			w.Header().Set("Retry-After", "7")
			w.WriteHeader(http.StatusTooManyRequests)
			_, _ = w.Write([]byte("slow down"))
		default:
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = w.Write([]byte("boom"))
		}
	}))
	defer server.Close()

	sink := &HTTPSink{
		StateURL:  server.URL + "/internal/jetstream/state",
		IngestURL: server.URL + "/internal/jetstream/ingest",
		Secret:    []byte("super-secret"),
		Client:    server.Client(),
		Now:       func() time.Time { return time.Unix(1700000000, 0).UTC() },
	}

	ctx := context.Background()
	cursor, err := sink.LoadCursor(ctx)
	if err != nil || cursor != 42 {
		t.Fatalf("LoadCursor() = (%d, %v), want (42, nil)", cursor, err)
	}

	committed, err := sink.Persist(ctx, Batch{Cursor: 99, Events: []Event{}})
	if err != nil || committed != 99 {
		t.Fatalf("Persist() = (%d, %v), want (99, nil)", committed, err)
	}

	sink.StateURL = server.URL + "/retry-after"
	_, err = sink.LoadCursor(ctx)
	var httpErr *HTTPError
	if !errors.As(err, &httpErr) || !httpErr.Temporary() || httpErr.RetryAfter != 7*time.Second {
		t.Fatalf("expected temporary HTTPError with 7s retry-after, got %v", err)
	}
	if !strings.Contains(httpErr.Error(), "429") {
		t.Fatalf("unexpected Error() string: %s", httpErr.Error())
	}

	sink.StateURL = server.URL + "/bad-json"
	if _, err := sink.LoadCursor(ctx); err == nil {
		t.Fatal("expected decode error")
	}

	sink.IngestURL = server.URL + "/negative"
	if _, err := sink.Persist(ctx, Batch{Cursor: 1}); err == nil {
		t.Fatal("expected negative cursor error")
	}

	sink.IngestURL = server.URL + "/bad-json"
	if _, err := sink.Persist(ctx, Batch{Cursor: 1}); err == nil {
		t.Fatal("expected decode error on Persist")
	}

	sink.IngestURL = "http://insecure.example.com/ingest"
	if _, err := sink.Persist(ctx, Batch{Cursor: 1}); err == nil {
		t.Fatal("expected HTTPS enforcement error")
	}

	sink.Secret = nil
	if _, err := sink.LoadCursor(ctx); err == nil {
		t.Fatal("expected empty secret error")
	}
}
