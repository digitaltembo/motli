package sources

import (
	"bufio"
	"fmt"
	"os"
	"regexp"
	"strconv"
	"strings"

	"github.com/digitaltembo/motli/go/corpus/utils"
)

const norvigUrl = "https://norvig.com/google-books-common-words.txt"

type NorvigFreqs map[string]int64

// Peter Norvig at Google Books ran some analysis across the Google Ngram
// corpus, coming up with a list of word frequencies as of 2012 (so I guess
// biased against neologisms) in a much larger corpus than what I had
func DownloadNorvigAnalysis() (string, error) {
	target, err := utils.NorvigFile()
	if err != nil {
		return "", fmt.Errorf("failed to find norvig location: %w", err)
	}
	if !utils.FileExists(target) {
		err = utils.DownloadFile(target, norvigUrl)
		if err != nil {
			return "", fmt.Errorf("failed to download norvig file: %w", err)
		}
	}
	return target, nil
}

func newNorvigAnalysis() (NorvigFreqs, error) {
	freqs := NorvigFreqs{}
	filepath, err := DownloadNorvigAnalysis()
	if err != nil {
		return nil, fmt.Errorf("failed to download norvig file: %w", err)
	}
	file, err := os.Open(filepath)
	if err != nil {
		return nil, fmt.Errorf("failed to open norvig file: %w", err)
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	r := regexp.MustCompile(`([A-Z]+)\s+([0-9]+)`)
	for scanner.Scan() {
		t := scanner.Text()
		matches := r.FindStringSubmatch(t)
		if len(matches) == 3 {
			f, err := strconv.ParseInt(matches[2], 10, 64)
			if err == nil {
				freqs[strings.ToLower(matches[1])] = f
			} else {
				return nil, fmt.Errorf("failed to read int '%s', found matches %w, err: %w", matches[2], matches, err)
			}
		} else {
			return nil, fmt.Errorf("failed to parse '%s', found matches %w", t, matches)
		}
	}

	if err := scanner.Err(); err != nil {
		return nil, fmt.Errorf("got error while scanning norvig file: %w", err)
	}

	return freqs, nil
}

func (n NorvigFreqs) Alphabet() string {
	return "abcdefghijklmnopqrstuvwxyz"
}

func (n NorvigFreqs) Read() (chan *LanguageBit, error) {
	outCh := make(chan *LanguageBit)
	go func(n NorvigFreqs, outCh chan *LanguageBit) {
		defer func(outCh chan *LanguageBit) {
			outCh <- nil
			close(outCh)
		}(outCh)

		for word, freq := range n {
			outCh <- &LanguageBit{word, freq}
		}
	}(n, outCh)
	return outCh, nil
}

func (n NorvigFreqs) GetCategory(catId int) string { return "" }
func (n NorvigFreqs) GetWord(s string) *Word {
	f, ok := n[s]
	if !ok {
		return nil
	}
	return &Word{Word: s, Freq: int(f), Categories: []int{}}
}
func (n NorvigFreqs) GetWordList() []*Word {
	ws := make([]*Word, len(n))
	i := 0
	for k, v := range n {
		ws[i] = &Word{Word: k, Freq: int(v), Categories: []int{}}
		i++
	}
	return ws
}

// A bit ambiguous, but the blog post was here: https://norvig.com/mayzner.html, and doesn't
// provide additional licensing commentary beyond that provided by the underlying Google Ngrams
// project, whose FAQ describes what seems to be a public domain license
// per https://books.google.com/ngrams/info#:~:text=Ngram%20Viewer%20graphs%20and%20data%20may%20be%20freely%20used%20for%20any%20purpose
func (n NorvigFreqs) Attribution() Attribution {
	return Attribution{
		License: "CC0",
		Source:  "https://books.google.com/ngrams",
	}
}
