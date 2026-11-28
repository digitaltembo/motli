package shares

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"gopkg.in/yaml.v3"
)

// required are the fields every game definition has (see ts/core/games/game.schema.json)
var required = []string{"schema", "id", "name", "description", "turn"}

// checkDefinition looks over a game definition enough to be sure it's meant as one, and
// to know its name. Whether it can be played is for the clients to check when they load it,
// with the same code that checks the built in games
func checkDefinition(def map[string]any) (name string, err error) {
	for _, field := range required {
		if _, ok := def[field]; !ok {
			return "", fmt.Errorf("a game definition needs a %s", field)
		}
	}
	name, ok := def["name"].(string)
	if !ok || strings.TrimSpace(name) == "" {
		return "", errors.New("a game definition's name should be some text")
	}
	if _, ok := def["id"].(string); !ok {
		return "", errors.New("a game definition's id should be some text")
	}
	return name, nil
}

// CheckDefinition reads a game definition, written in YAML or JSON (as the games in
// ts/core/games are), giving its name
func CheckDefinition(content string) (string, error) {
	var def map[string]any
	if err := yaml.Unmarshal([]byte(content), &def); err != nil {
		return "", fmt.Errorf("this isn't readable as YAML: %w", err)
	}
	if def == nil {
		return "", errors.New("a game definition should be a map of fields")
	}
	return checkDefinition(def)
}

// the shared puzzles file, as ts/core/src/games/shared.ts writes it: a header line, then
// JSON xored with a key and base64 encoded, so a glance doesn't give the answers away
const (
	setHeader = "motli shared puzzles v1"
	setKey    = "motli"
)

var periodPattern = regexp.MustCompile(`^\s*([1-9]\d*)[hdw]\s*$`)

type setGame struct {
	Definition map[string]any `json:"definition"`
	Options    map[string]any `json:"options"`
	Seed       *int64         `json:"seed"`
	From       string         `json:"from"`
	Every      string         `json:"every"`
	Puzzles    []string       `json:"puzzles"`
}

// CheckSet reads a set game: a game, its settings and the puzzles written for it, as the
// shared puzzles file core's encodeSharedGame writes. It gives the name of its game
func CheckSet(content string) (string, error) {
	lines := strings.Split(strings.TrimSpace(content), "\n")
	if strings.TrimSpace(lines[0]) != setHeader {
		return "", errors.New("this isn't a motli shared puzzles file")
	}
	damaged := errors.New("this shared puzzles file is damaged")
	body := strings.Join(strings.Fields(strings.Join(lines[1:], "")), "")
	bytes, err := base64.StdEncoding.DecodeString(body)
	if err != nil {
		return "", damaged
	}
	for i := range bytes {
		bytes[i] ^= setKey[i%len(setKey)]
	}
	var g setGame
	if err := json.Unmarshal(bytes, &g); err != nil {
		return "", damaged
	}
	if _, err := time.Parse(time.RFC3339, g.From); err != nil ||
		g.Definition == nil || g.Options == nil || g.Seed == nil ||
		!periodPattern.MatchString(g.Every) || len(g.Puzzles) == 0 {
		return "", damaged
	}
	return checkDefinition(g.Definition)
}
