package sources

import (
	"bufio"
	"fmt"
	"os"

	"github.com/digitaltembo/motli/go/corpus/utils"
)

type ListSource struct {
	Url     string
	License string
	Source  string
	Set     map[string]struct{}
}

// Map of word sources to urls where we can just download newline-separated utf8 encoded lists of words and nothing else
var urls = map[WordSourceId]ListSource{
	// [Letterpress](https://github.com/lorenbrichter/Words/tree/master) is a wordgame developed
	// by Loren Brichter, which uses a word list that he hand tuned from a collection of other
	// lists and released into creative commons
	WordSourceId_EnLetterpress: ListSource{
		Url:     "https://github.com/lorenbrichter/Words/raw/refs/heads/master/Words/en.txt",
		License: "CC0",
		Source:  "https://github.com/lorenbrichter/Words/tree/master",
	},
	WordSourceId_DeLetterpress: ListSource{
		Url:     "https://github.com/lorenbrichter/Words/raw/refs/heads/master/Words/de.txt",
		License: "CC0",
		Source:  "https://github.com/lorenbrichter/Words/tree/master",
	},
	WordSourceId_EsLetterpress: ListSource{
		Url:     "https://github.com/lorenbrichter/Words/raw/refs/heads/master/Words/es.txt",
		License: "CC0",
		Source:  "https://github.com/lorenbrichter/Words/tree/master",
	},
	WordSourceId_FrLetterpress: ListSource{
		Url:     "https://github.com/lorenbrichter/Words/raw/refs/heads/master/Words/fr.txt",
		License: "CC0",
		Source:  "https://github.com/lorenbrichter/Words/tree/master",
	},

	// [YAWL](https://www.gtoal.com/wordgames/yawl/README) is Yet Another Word List, compiled by
	// Mendel Leo Cooper (a.k.a. thegrendel), last updated 2008, released in the public domain.
	// I believe it is a superset of ENABLE
	WordSourceId_EnYawl: ListSource{
		Url:     "https://www.gtoal.com/wordgames/yawl/word.list",
		License: "CC0",
		Source:  "https://www.gtoal.com/wordgames/yawl/README",
	},

	// [ENABLE](https://everything2.com/title/ENABLE+word+list) is the Enhanced North American
	// Benchmark LEexicon, compiled by Alan Beale (with some help from Mendel Cooper), seems like
	// it was compiled as an alternative to the official scrabble dictionary.
	// Downloaded from the github repo https://github.com/MagicOctopusUrn/wordListsByLength, which
	// is without a license and so I am guessing public domain, as the everything2 article claims
	// ENABLE itself is
	WordSourceId_EnEnable: ListSource{
		Url:     "https://github.com/MagicOctopusUrn/wordListsByLength/raw/refs/heads/master/unsorted.txt",
		License: "CC0",
		Source:  "https://github.com/MagicOctopusUrn/wordListsByLength",
	},
}

func DownloadSimpleList(source WordSourceId) (string, error) {
	listSource, ok := urls[source]
	if !ok {
		return "", fmt.Errorf("invalid simple word list: %s", source)
	}

	target, err := utils.SimpleListFile(string(source))
	if err != nil {
		return "", fmt.Errorf("failed to find norvig location: %w", err)
	}
	if !utils.FileExists(target) {
		err = utils.DownloadFile(target, listSource.Url)
		if err != nil {
			return "", fmt.Errorf("failed to download norvig file: %w", err)
		}
	}
	return target, nil
}

func newSimpleList(source WordSourceId) (*ListSource, error) {
	listSource, ok := urls[source]
	if !ok {
		return nil, fmt.Errorf("invalid simple word list: %s", source)
	}
	listSource.Set = map[string]struct{}{}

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
		listSource.Set[t] = struct{}{}
	}

	if err := scanner.Err(); err != nil {
		return nil, fmt.Errorf("got error while scanning norvig file: %w", err)
	}

	return &listSource, nil
}

func (l ListSource) Alphabet() string {
	return "abcdefghijklmnopqrstuvwxyz"
}

func (l ListSource) Read() (chan *LanguageBit, error) {
	outCh := make(chan *LanguageBit)
	go func(l ListSource, outCh chan *LanguageBit) {
		defer func(outCh chan *LanguageBit) {
			outCh <- nil
			close(outCh)
		}(outCh)

		for word, _ := range l.Set {
			outCh <- &LanguageBit{word, 1}
		}
	}(l, outCh)
	return outCh, nil
}

func (l ListSource) GetCategory(catId int) string { return "" }
func (l ListSource) GetWord(s string) *Word {
	_, ok := l.Set[s]
	if !ok {
		return nil
	}
	return &Word{Word: s, Freq: 1, Categories: []int{}}
}
func (l ListSource) GetWordList() []*Word {
	ws := make([]*Word, len(l.Set))
	i := 0
	for k, _ := range l.Set {
		ws[i] = &Word{Word: k, Freq: 1, Categories: []int{}}
		i++
	}
	return ws
}

func (l ListSource) Attribution() Attribution {
	return Attribution{
		License: l.License,
		Source:  l.Source,
	}
}
