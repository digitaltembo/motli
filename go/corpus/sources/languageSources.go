package sources

import "fmt"

type LanguageBit struct {
	Word  string
	Count int64
}

// Source of words as used in language
type LanguageSource interface {
	Alphabet() string
	// Returns a channel streaming individual words, whch may have punctuation etc.
	Read() (chan *LanguageBit, error)
}

type LanguageSourceId string

const (
	// Language sourced from wikiextract simple-english dictionary examples with default filters
	LanguageSourceId_SimpleEn = "we-simple-en"
	// Language sourced from all simple-english dictionary exampes
	LanguageSourceId_SimpleEnAll = "we-simple-en-all"

	// Language source from the wikiextract English dictionary with words in the simple-english dictionary
	LanguageSourceId_SimpleEnFromEnExamples = "we-simple-en-from-en"
	// Langauge sourced from the wikiextract English dictionary examples with default filters
	LanguageSourceId_En = "we-en"
	// Language source from the wikiextract English dictionary examples
	LanguageSourceId_EnAll = "we-en-all"

	// Language sourced from pre-parsed google ngrams corpus as of 2012
	LanguageSourceId_EnNorvig = "en-norvig"
)

func ListLanguageSources() {
	fmt.Printf("Available Language Sources:\n")
	for _, w := range GetLangaugeSources() {
		fmt.Printf(" - %s\n", w)
	}
}
func GetLangaugeSources() []LanguageSourceId {
	return []LanguageSourceId{
		LanguageSourceId_SimpleEnAll, LanguageSourceId_SimpleEn,
		LanguageSourceId_SimpleEnFromEnExamples, LanguageSourceId_En,
		LanguageSourceId_EnAll, LanguageSourceId_EnNorvig}
}

func GetLanguageSource(srcId LanguageSourceId) (LanguageSource, error) {
	var ws WordSource = nil
	var err error = nil
	switch srcId {
	case LanguageSourceId_SimpleEn:
		ws, err = GetWordSource(WordSourceId_WeSimpleEn)
	case LanguageSourceId_SimpleEnFromEnExamples:
		ws, err = GetWordSource(WordSourceId_WeSimpleEn)
	case LanguageSourceId_En:
		ws, err = GetWordSource(WordSourceId_WeEn)
	}
	if err != nil {
		return nil, fmt.Errorf("failed to get wordsource for language source %s", srcId)
	}

	switch srcId {
	// All from simple-english examples
	case LanguageSourceId_SimpleEnAll:
		return newWikiExtractLanguageSource(WikiExtractLanguage_SimpleEn), nil

	// All simple-english words from simple-english examples which meet the
	// ReasonableEnglishWord criteria
	case LanguageSourceId_SimpleEn:
		return FilterLanguageSource(
			newWikiExtractLanguageSource(WikiExtractLanguage_SimpleEn),
			ws), nil

	// All simple-english words from the full english examples
	case LanguageSourceId_SimpleEnFromEnExamples:
		return FilterLanguageSource(newWikiExtractLanguageSource(WikiExtractLanguage_En), ws), nil

	// All English words from the English examples that meet the
	// Reasonable English Word criteria
	case LanguageSourceId_En:
		return FilterLanguageSource(
			newWikiExtractLanguageSource(WikiExtractLanguage_En),
			ws), nil

	// All words from the English examples
	case LanguageSourceId_EnAll:
		return newWikiExtractLanguageSource(WikiExtractLanguage_En), nil

	case LanguageSourceId_EnNorvig:
		return newNorvigAnalysis()
	default:
		return nil, fmt.Errorf("unsupported language source")
	}
}

type filteredLanguageSource struct {
	ls LanguageSource
	ws WordSource
}

func FilterLanguageSource(ls LanguageSource, ws WordSource) *filteredLanguageSource {
	return &filteredLanguageSource{ls: ls, ws: ws}
}
func (fls *filteredLanguageSource) Alphabet() string { return fls.ls.Alphabet() }
func (fls *filteredLanguageSource) Read() (chan *LanguageBit, error) {
	inCh, err := fls.ls.Read()
	if err != nil {
		return nil, err
	}
	outCh := make(chan *LanguageBit)
	go func(inCh chan *LanguageBit, outCh chan *LanguageBit, ws WordSource) {
		defer func(ch chan *LanguageBit) {
			close(ch)
		}(outCh)
		for {
			word := <-inCh
			if word == nil || ws.GetWord(word.Word) != nil {
				outCh <- word
			}
		}

	}(inCh, outCh, fls.ws)

	return outCh, nil
}
