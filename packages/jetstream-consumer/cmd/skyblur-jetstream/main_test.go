package main

import (
	"reflect"
	"testing"
)

func TestSplitEnv(t *testing.T) {
	t.Setenv("JETSTREAM_ENDPOINTS", " wss://a.example/sub , , wss://b.example/sub ")
	got := splitEnv("JETSTREAM_ENDPOINTS")
	want := []string{"wss://a.example/sub", "wss://b.example/sub"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("splitEnv() = %v, want %v", got, want)
	}

	t.Setenv("JETSTREAM_ENDPOINTS", "   ")
	if gotEmpty := splitEnv("JETSTREAM_ENDPOINTS"); len(gotEmpty) != 0 {
		t.Fatalf("expected empty slice, got %v", gotEmpty)
	}
}

func TestPositiveIntEnv(t *testing.T) {
	t.Setenv("JETSTREAM_QUEUE_CAPACITY", "256")
	if got := positiveIntEnv("JETSTREAM_QUEUE_CAPACITY"); got != 256 {
		t.Fatalf("positiveIntEnv() = %d, want 256", got)
	}

	for _, raw := range []string{"", "0", "-5", "abc"} {
		t.Setenv("JETSTREAM_QUEUE_CAPACITY", raw)
		if got := positiveIntEnv("JETSTREAM_QUEUE_CAPACITY"); got != 0 {
			t.Fatalf("positiveIntEnv(%q) = %d, want 0", raw, got)
		}
	}
}
