package sources

import (
	"bufio"
	"fmt"
	"os"

	"github.com/digitaltembo/motli/go/corpus/utils"
)

var urls = map[WordSourceId]string{
	// [Letterpress](https://github.com/lorenbrichter/Words/tree/master) is a wordgame developed
	// by Loren Brichter, which uses a word list that he hand tuned from a collection of other
	// lists and released into creative commons
	WordSourceId_EnLetterpress: "https://github.com/lorenbrichter/Words/raw/refs/heads/master/Words/en.txt",
	WordSourceId_DeLetterpress: "https://github.com/lorenbrichter/Words/raw/refs/heads/master/Words/de.txt",
	WordSourceId_EsLetterpress: "https://github.com/lorenbrichter/Words/raw/refs/heads/master/Words/es.txt",
	WordSourceId_FrLetterpress: "https://github.com/lorenbrichter/Words/raw/refs/heads/master/Words/fr.txt",

	// [YAWL](https://www.gtoal.com/wordgames/yawl/README) is Yet Another Word List, compiled by
	// Mendel Leo Cooper (a.k.a. thegrendel), last updated 2008, released in the public domain.
	// I believe it is a superset of ENABLE
	WordSourceId_EnYawl: "https://www.gtoal.com/wordgames/yawl/word.list",

	// [ENABLE](https://everything2.com/title/ENABLE+word+list) is the Enhanced North American
	// Benchmark LEexicon, compiled by Alan Beale (with some help from Mendel Cooper), seems like
	// it was compiled as an alternative to the official scrabble dictionary.
	WordSourceId_EnEnable: "https://github.com/MagicOctopusUrn/wordListsByLength/raw/refs/heads/master/unsorted.txt",
}

type WordSet map[string]struct{}

func DownloadSimpleList(source WordSourceId) (string, error) {
	url, ok := urls[source]
	if !ok {
		return "", fmt.Errorf("invalid simple word list: %s", source)
	}

	target, err := utils.SimpleListFile(string(source))
	if err != nil {
		return "", fmt.Errorf("failed to find norvig location: %w", err)
	}
	if !utils.FileExists(target) {
		err = utils.DownloadFile(target, url)
		if err != nil {
			return "", fmt.Errorf("failed to download norvig file: %w", err)
		}
	}
	return target, nil
}

func newSimpleList(source WordSourceId) (WordSet, error) {
	s := WordSet{}
	filepath, err := DownloadSimpleList(source)
	if err != nil {
		return nil, fmt.Errorf("failed to download norvig file: %w", err)
	}
	file, err := os.Open(filepath)
	if err != nil {
		return nil, fmt.Errorf("failed to open norvig file: %w", err)
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		t := scanner.Text()
		s[t] = struct{}{}
	}

	if err := scanner.Err(); err != nil {
		return nil, fmt.Errorf("got error while scanning norvig file: %w", err)
	}

	return s, nil
}

func (n WordSet) Alphabet() string {
	return "abcdefghijklmnopqrstuvwxyz"
}

func (n WordSet) Read() (chan *LanguageBit, error) {
	outCh := make(chan *LanguageBit)
	go func(ws WordSet, outCh chan *LanguageBit) {
		defer func(outCh chan *LanguageBit) {
			outCh <- nil
			close(outCh)
		}(outCh)

		for word, _ := range ws {
			outCh <- &LanguageBit{word, 1}
		}
	}(n, outCh)
	return outCh, nil
}

func (n WordSet) GetCategory(catId int) string { return "" }
func (n WordSet) GetWord(s string) *Word {
	_, ok := n[s]
	if !ok {
		return nil
	}
	return &Word{Word: s, Freq: 1, Categories: []int{}}
}
func (n WordSet) GetWordList() []*Word {
	ws := make([]*Word, len(n))
	i := 0
	for k, _ := range n {
		ws[i] = &Word{Word: k, Freq: 1, Categories: []int{}}
		i++
	}
	return ws
}
