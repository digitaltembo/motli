package processes

import (
	"encoding/json"
	"fmt"
	"os"
	"sort"

	"github.com/digitaltembo/motli/go/corpus/sources"
	"github.com/digitaltembo/motli/go/corpus/utils"
)

type DictionaryForSerialization struct {
	License    string         `json:"license"`
	Source     string         `json:"source"`
	Categories map[int]string `json:"categories"`
	Words      []interface{}  `json:"words"`
}

func GetDictionary(wordSourceId sources.WordSourceId) error {
	wordSource, err := sources.GetWordSource(wordSourceId)
	if err != nil {
		return err
	}
	words := wordSource.GetWordList()
	sort.Slice(words, func(i, j int) bool {
		return words[i].Word < words[j].Word
	})
	a := wordSource.Attribution()
	d := DictionaryForSerialization{
		Categories: map[int]string{},
		License:    a.License,
		Source:     a.Source}
	for _, w := range words {
		d.Words = append(d.Words, w.Word)

		for _, c := range w.Categories {
			d.Words = append(d.Words, c)
			_, ok := d.Categories[c]
			if !ok {
				d.Categories[c] = wordSource.GetCategory(c)
			}
		}
	}

	asJson, err := json.Marshal(d)
	if err != nil {
		return err
	}
	outputFilepath, err := utils.DictionaryFile(string(wordSourceId))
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
