package processes

import (
	"encoding/json"
	"fmt"
	"os"
	"sort"

	"github.com/digitaltembo/motli/go/corpus/sources"
	"github.com/digitaltembo/motli/go/corpus/utils"
)

type CorpusForSerialization struct {
	Categories map[int]string `json:"categories"`
	Words      []interface{}  `json:"words"`
}

func GetCorpus(wordSourceId sources.WordSourceId) error {
	wordSource, err := sources.GetWordSource(wordSourceId)
	if err != nil {
		return err
	}
	words := wordSource.GetWordList()
	sort.Slice(words, func(i, j int) bool {
		return words[i].Word < words[j].Word
	})
	s := CorpusForSerialization{Categories: map[int]string{}}
	for _, w := range words {
		s.Words = append(s.Words, w.Word)

		for _, c := range w.Categories {
			s.Words = append(s.Words, c)
			_, ok := s.Categories[c]
			if !ok {
				s.Categories[c] = wordSource.GetCategory(c)
			}
		}
	}

	asJson, err := json.Marshal(s)
	if err != nil {
		return err
	}
	outputFilepath, err := utils.CorpusFile(string(wordSourceId))
	if err != nil {
		return err
	}
	f, err := os.Create(outputFilepath)
	if err != nil {
		return err
	}
	defer f.Close()

	fmt.Fprint(f, string(asJson))

	return nil
}
