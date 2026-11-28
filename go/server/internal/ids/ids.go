// Package ids makes the short codes people read out and type in (lobby codes, share ids)
// and the long random tokens they never have to.
package ids

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"strings"
)

// Alphabet is upper case letters and digits, leaving out those easily mistaken for one
// another when read aloud or handwritten: 0/O, 1/I/L
const Alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"

// Code is n characters from Alphabet, chosen uniformly at random
func Code(n int) string {
	out := make([]byte, n)
	buf := make([]byte, 1)
	for i := 0; i < n; {
		if _, err := rand.Read(buf); err != nil {
			panic(err)
		}
		// rejection sampling, so every character is equally likely
		if int(buf[0]) >= 256-256%len(Alphabet) {
			continue
		}
		out[i] = Alphabet[int(buf[0])%len(Alphabet)]
		i++
	}
	return string(out)
}

// Normalize tidies a code as typed: upper case, with spaces and dashes left out
func Normalize(code string) string {
	return strings.Map(func(r rune) rune {
		switch r {
		case ' ', '-', '\t', '\n', '\r':
			return -1
		}
		return r
	}, strings.ToUpper(code))
}

// Valid reports whether a (normalized) code is n characters of Alphabet
func Valid(code string, n int) bool {
	if len(code) != n {
		return false
	}
	for i := 0; i < len(code); i++ {
		if strings.IndexByte(Alphabet, code[i]) < 0 {
			return false
		}
	}
	return true
}

// Token is a long random secret, e.g. for editing a share later
func Token() string {
	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(buf)
}

// Hash of a secret, to keep instead of the secret itself
func Hash(secret string) string {
	sum := sha256.Sum256([]byte(secret))
	return hex.EncodeToString(sum[:])
}

// Matches reports whether a secret is the one hashed, taking the same time either way
func Matches(secret, hash string) bool {
	return subtle.ConstantTimeCompare([]byte(Hash(secret)), []byte(hash)) == 1
}
