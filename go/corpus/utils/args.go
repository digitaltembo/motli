package utils

import "flag"

// Struct representing parsed command line args for the corpus tool
type Args struct {
	ListArgs ListArgs
	// Either parsed download command or nil, if we do not want to download
	Download *DownloadArgs
	// Either parsed analyze command or nil, if we do not want to analyze
	Analyze *AnalyzeArgs
	// Either parsed corpus commend or nil, if we do not want to generate a corpus
	Dictionary *DictionaryArgs
}

// Struct representing parsed command line args for the download command in the corpus tool
type DownloadArgs struct {
	// Language to analyze. Currently supported "simple-en" and "en"
	Language string
}

// Struct representing parsed command line args for the corpus command in the corpus tool
type DictionaryArgs struct {
	// word source to generate a corpus from
	Language string
}

type ListArgs struct {
	// List available sources of natural language for construction of statistics around symbol
	// appearances in those languages. These are used in the --analysis command
	ListLanguageSources bool
	// List available sources of words. These are implicitly used by several sources of natural language,
	// and explicitly used in the --dictionary command for generating dictionaries
	ListWordSources bool
}

// Struct representing parsed command line args for the analyze command in the corpus tool
type AnalyzeArgs struct {
	// Language to analyze. Currently supported "simple-en" and "en"
	Language string
	// Size of ngrams to analyze, defaults to 1 - meaning ["a", "b", "c",...].
	// 2 means ["aa", "ab", ...], and as you can see, grows by power of 26^n,
	// so not very scalable - but good for analyzing a complete set of letters/digrams/trigrams
	Ngrams int
	// Building on ngram analysis, generates a distribution of tiles over the language, using
	// the provided number of tiles - e.g. passing Tiles = 100 means it will compute
	// a distribution of 100 tiles
	Tiles int
	// When deducing tile distribution, make the average score of a tile this value
	AvgTileScore float64

	TileAlgorithmArgs TileAlgorithmArgs
}

type TileAlgorithmArgs struct {
	// Directly calculate tile count proportional to frequency of symbol in corpus,
	// disregarding complications induced by needing to round the resultant values
	CalculateTileCount bool
	// Search for the tile count proportional to frequency of symbol in corpus using
	// binary search, meaning it should get you an exact answer
	SearchForTileCount bool
	// Directly calculate the tile score inversely proportional to the frequency of the symbol
	// in the corpus and disregarding rounding complications
	CalculateTileScore bool
	// Search for tile scores inversely proportional to frequency of symbol in corpus
	// using binary search
	SearchForTileScore bool
	// Directly calculate the tile score inversely proportional to the count of the tile
	// in the corpus and disregarding rounding complications
	CalculateTileScoreByTileCount bool
	// Search for tile scores inversely proportional to the count of the tile using
	// binary search
	SearchForTileScoreByTileCount bool
}

// Parse command line arguments into the structured Args type
func ParseArgs() Args {
	a := Args{Download: &DownloadArgs{}, Dictionary: &DictionaryArgs{}, Analyze: &AnalyzeArgs{}}

	flag.StringVar(&a.Download.Language, "download", "", "Download specified language")
	flag.StringVar(&a.Dictionary.Language, "dictionary", "", "Generate a dictionary of the specified language")
	flag.BoolVar(&a.ListArgs.ListLanguageSources, "list-languages", false, "List available sources of natural language for construction of statistics around symbol appearances in those languages. These are used in the analysis command")
	flag.BoolVar(&a.ListArgs.ListWordSources, "list-word-sources", false, " List available sources of words. These are implicitly used by several sources of natural language, and explicitly used in the --dictionary command for generating dictionaries")
	flag.StringVar(&a.Analyze.Language, "analyze", "", "Analyze specified language")
	flag.IntVar(&a.Analyze.Ngrams, "ngrams", 1, "Analyze all ngrams in the dictionary for this language up to the provided length")
	flag.IntVar(&a.Analyze.Tiles, "tiles", 0, "Analyze this language and create a set of tiles")
	flag.Float64Var(&a.Analyze.AvgTileScore, "avg-score", 2, "Set the average tile score when creating a tile analysis")
	flag.BoolVar(&a.Analyze.TileAlgorithmArgs.CalculateTileCount, "calc-tile-count", false,
		"Directly calculate tile count proportional to frequency of symbol in corpus, disregarding complications induced by needing to round the resultant values")
	flag.BoolVar(&a.Analyze.TileAlgorithmArgs.SearchForTileCount, "search-tile-count", true,
		"Search for the tile count proportional to frequency of symbol in corpus using binary search, meaning it should get you an exact answer")
	flag.BoolVar(&a.Analyze.TileAlgorithmArgs.CalculateTileScore, "calc-tile-score", false,
		"Directly calculate the tile score inversely proportional to the frequency of the symbol in the corpus and disregarding rounding complications")
	flag.BoolVar(&a.Analyze.TileAlgorithmArgs.SearchForTileScore, "search-tile-score", true,
		"Search for tile scores inversely proportional to frequency of symbol in corpus using binary search")
	flag.BoolVar(&a.Analyze.TileAlgorithmArgs.CalculateTileScoreByTileCount, "calc-tile-score-by-count", false,
		"Directly calculate the tile score inversely proportional to the count of tiles in the corpus and disregarding rounding complications")
	flag.BoolVar(&a.Analyze.TileAlgorithmArgs.SearchForTileScoreByTileCount, "search-tile-score-by-count", false,
		"Search for tile scores inversely proportional to count of tiles in corpus using binary search")

	flag.Parse()

	if a.Download.Language == "" {
		a.Download = nil
	}
	if a.Dictionary.Language == "" {
		a.Dictionary = nil
	}
	if a.Analyze.Language == "" {
		a.Analyze = nil
	}
	return a
}
