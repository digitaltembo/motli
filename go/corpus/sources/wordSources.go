package sources

import (
	"fmt"
	"regexp"
)

type WordSourceId string
type WordCategory int

const (
	// Words sourced from wikiextract simple-english dictionary with default filters
	WordSourceId_WeSimpleEn = "we-simple-en"
	// Words sourced from wikiextract simple-english dictionary with default filters and types
	WordSourceId_WeSimpleEnRestricted = "we-simple-en-restricted"
	// All words from the wikiextract simple-english dictionary
	WordSourceId_WeSimpleEnAll = "we-simple-en-all"

	// Words sourced from wikiextract English dictionary with default filters
	WordSourceId_WeEn = "we-en"
	// Words sourced from wikiextract English dictionary with default filters and types
	WordSourceId_WeEnRestricted = "we-en-restricted"
	// All English words from the wikiextract English dictionary
	WordSourceId_WeEnAll = "we-en-all"
	// Words sourced from the Norvig dataset with default filters
	WordSourceId_EnNorvig = "en-norvig"
	// All words sourced from the Norvig dataset
	WordSourceId_EnNorvigAll = "en-norvig-all"

	WordSourceId_EnLetterpress = "en-letterpress"
	WordSourceId_EnYawl        = "en-yawl"
	WordSourceId_EnEnable      = "en-enable"
	WordSourceId_DeLetterpress = "de-letterpress"
	WordSourceId_EsLetterpress = "es-letterpress"
	WordSourceId_FrLetterpress = "fr-letterpress"

	WordCategory_ABBREVIATION         = 0 // e.g. "ATM" - not used in full English dictionary for some reason
	WordCategory_ADJECTIVE            = 1
	WordCategory_ADVERB               = 2
	WordCategory_ARTICLE              = 3
	WordCategory_CONJUNCTION          = 4
	WordCategory_CONTRACTION          = 5 // e.g. "dunno"
	WordCategory_DETERMINER           = 6 // e.g. "many"
	WordCategory_INTERJECTION         = 7 // e.g. "dang"
	WordCategory_NAME                 = 8
	WordCategory_NOUN                 = 9
	WordCategory_NUMBER               = 10
	WordCategory_PARTICLE             = 11
	WordCategory_PHRASE               = 12
	WordCategory_PREPOSITIONAL_PHRASE = 13
	WordCategory_PREPOSITION          = 14
	WordCategory_PRONOUN              = 15
	WordCategory_VERB                 = 16
	WordCategory_Count                = 17
)

var strictCats map[WordCategory]bool = map[WordCategory]bool{
	WordCategory_ABBREVIATION: false,
	WordCategory_CONTRACTION:  false,
	WordCategory_DETERMINER:   false,
	WordCategory_INTERJECTION: false,
	WordCategory_NAME:         false,

	WordCategory_ADJECTIVE:            true,
	WordCategory_ADVERB:               true,
	WordCategory_ARTICLE:              true,
	WordCategory_CONJUNCTION:          true,
	WordCategory_NOUN:                 true,
	WordCategory_NUMBER:               true,
	WordCategory_PARTICLE:             true,
	WordCategory_PHRASE:               true,
	WordCategory_PREPOSITIONAL_PHRASE: true,
	WordCategory_PREPOSITION:          true,
	WordCategory_PRONOUN:              true,
	WordCategory_VERB:                 true,
}

type Word struct {
	Word       string `json:"w"`
	Categories []int  `json:"cats,omitempty"`
	Freq       int    `json:"freq,omitempty"`
}

type Attribution struct {
	License string `json:"license"`
	Source  string `json:"source"`
}
type WordSource interface {
	GetCategory(catId int) string
	GetWord(w string) *Word
	GetWordList() []*Word
	Attribution() Attribution
}

func ListWordSources() {
	fmt.Printf("Available Word Sources:\n")
	for _, w := range GetWordSources() {
		fmt.Printf(" - %s\n", w)
	}
}
func GetWordSources() []WordSourceId {
	return []WordSourceId{
		WordSourceId_WeSimpleEn, WordSourceId_WeSimpleEnRestricted,
		WordSourceId_WeSimpleEnAll, WordSourceId_WeEn,
		WordSourceId_WeEnRestricted, WordSourceId_WeEnAll,
		WordSourceId_EnNorvig, WordSourceId_EnNorvigAll,
		WordSourceId_EnLetterpress, WordSourceId_EnYawl,
		WordSourceId_EnEnable, WordSourceId_DeLetterpress,
		WordSourceId_EsLetterpress, WordSourceId_FrLetterpress}
}

func GetWordSource(srcId WordSourceId) (WordSource, error) {
	switch srcId {
	case WordSourceId_WeSimpleEn:
		ws, err := newWikiExtractWordSource(WikiExtractLanguage_SimpleEn)
		if err != nil {
			return nil, err
		}
		return FilterWordSource(ws, ReasonableEnglishWord), nil
	case WordSourceId_WeSimpleEnRestricted:
		ws, err := newWikiExtractWordSource(WikiExtractLanguage_SimpleEn)
		if err != nil {
			return nil, err
		}
		return FilterWordSource(ws, RestrictedEnglishWord), nil
	case WordSourceId_WeSimpleEnAll:
		return newWikiExtractWordSource(WikiExtractLanguage_SimpleEn)

	case WordSourceId_WeEn:
		ws, err := newWikiExtractWordSource(WikiExtractLanguage_En)
		if err != nil {
			return nil, err
		}
		return FilterWordSource(ws, ReasonableEnglishWord), nil

	case WordSourceId_WeEnRestricted:
		ws, err := newWikiExtractWordSource(WikiExtractLanguage_En)
		if err != nil {
			return nil, err
		}
		return FilterWordSource(ws, RestrictedEnglishWord), nil
	case WordSourceId_WeEnAll:
		return newWikiExtractWordSource(WikiExtractLanguage_En)
	case WordSourceId_EnNorvig:
		ws, err := newNorvigAnalysis()
		if err != nil {
			return nil, err
		}
		return FilterWordSource(ws, ReasonableEnglishWord), nil
	case WordSourceId_EnNorvigAll:
		return newNorvigAnalysis()

	default:
		ws, err := newSimpleList(srcId)
		if err != nil {
			return nil, fmt.Errorf("unsupported word source")
		}
		return ws, nil
	}
}

type filteredWordSource struct {
	s      WordSource
	filter func(*Word) bool
}

func (f *filteredWordSource) GetCategory(catId int) string {
	return f.s.GetCategory(catId)
}
func (f *filteredWordSource) GetWord(w string) *Word {
	word := f.s.GetWord(w)
	if word == nil {
		return nil
	}
	if !f.filter(word) {
		return nil
	}
	return word
}

func (f *filteredWordSource) GetWordList() (ret []*Word) {
	for _, s := range f.s.GetWordList() {
		if f.filter(s) {
			ret = append(ret, s)
		}
	}
	return
}

func (f *filteredWordSource) Attribution() Attribution {
	return f.s.Attribution()
}

func FilterWordSource(source WordSource, filter func(*Word) bool) WordSource {
	return &filteredWordSource{
		s:      source,
		filter: filter,
	}
}

var reasonableEnglishRegex *regexp.Regexp = nil

// a simple filter for reasonable words to play,
// requiring at least 2 letters and no punction or spaces
func ReasonableEnglishWord(w *Word) bool {
	if reasonableEnglishRegex == nil {
		reasonableEnglishRegex, _ = regexp.Compile("^[a-zA-Z][a-zA-Z]+$")
	}
	if !reasonableEnglishRegex.Match([]byte(w.Word)) {
		return false
	}
	return true
}

var lowerRegex *regexp.Regexp

// a simple filter for reasonable words to play,
// requiring at least 2 letters, no punctuation or spaces,
// no capital letters, and at least one nonrestricted category
// (e.g. no words whose only meaning is a name)
func RestrictedEnglishWord(w *Word) bool {
	reasonable := ReasonableEnglishWord(w)
	if !reasonable {
		return false
	}

	if lowerRegex == nil {
		lowerRegex, _ = regexp.Compile("^[a-z][a-z]+$")
	}
	if !lowerRegex.Match([]byte(w.Word)) {
		return false
	}
	reasonableCats := false
	for cat := range w.Categories {
		strict, ok := strictCats[WordCategory(cat)]
		if ok && strict {
			reasonableCats = true
			break
		}
	}
	return reasonableCats
}
