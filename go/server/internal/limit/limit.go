// Package limit keeps any one client from making too many requests of a kind, e.g. guessing
// lobby codes and passwords, or handing out TURN credentials to whoever asks
package limit

import (
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

// Limiter is a token bucket for each key (usually a client's IP address): each holds up to
// Burst tokens, refilled at Rate a second, and each request takes one
type Limiter struct {
	Rate  float64
	Burst float64

	mu      sync.Mutex
	buckets map[string]*bucket
	now     func() time.Time
}

type bucket struct {
	tokens float64
	at     time.Time
}

// maxBuckets is how many keys are remembered before those with full buckets are forgotten
const maxBuckets = 10000

// PerMinute allows n requests a minute, up to burst at once
func PerMinute(n, burst int) *Limiter {
	return &Limiter{Rate: float64(n) / 60, Burst: float64(burst)}
}

// Allow takes a token from key's bucket, reporting false if there are none
func (l *Limiter) Allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if l.now != nil {
		now = l.now()
	}
	if l.buckets == nil {
		l.buckets = map[string]*bucket{}
	}
	b, ok := l.buckets[key]
	if !ok {
		if len(l.buckets) >= maxBuckets {
			l.sweep(now)
		}
		b = &bucket{tokens: l.Burst, at: now}
		l.buckets[key] = b
	}
	b.tokens = min(l.Burst, b.tokens+now.Sub(b.at).Seconds()*l.Rate)
	b.at = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

// sweep forgets every key whose bucket has refilled, which is as good as new
func (l *Limiter) sweep(now time.Time) {
	for key, b := range l.buckets {
		if b.tokens+now.Sub(b.at).Seconds()*l.Rate >= l.Burst {
			delete(l.buckets, key)
		}
	}
}

// ClientIP is the address a request came from: the first in X-Forwarded-For when behind a
// proxy that's trusted to set it, otherwise the connection's own
func ClientIP(r *http.Request, trustProxy bool) string {
	if trustProxy {
		if fwd := r.Header.Get("X-Forwarded-For"); fwd != "" {
			return strings.TrimSpace(strings.Split(fwd, ",")[0])
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
