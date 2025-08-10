/*
Corpus is a set of tools for creating and analyzing word corpora for the purposes of word games.

My goal here is a set of functionality for creating word lists and scoring algorithms
for tiles and words that is open-source and easily tunable for different games, play styles,
and languages.

Outputs data files in the data directory, including large wiktionary exported files that are
downloaded when run

Usage:

	corpus
			[--list-languages]
			[--list-word-sources]
			[--download <language>]
			[--dictionary <language>]
			[--analyze <language> [--ngrams <int>]]
			[--tiles <int> [--avg-score <float>]]

The flags are:

	--help
			Print the help text

	--list-languages
			List languages that can be used for analysis/with the --analysis command

	--list-word-sources
			List distinct sources of words that can be used with the --dictionary command. Some
			of these are also used in the construction of language sources

	--download <language>
			Download the wikiextract file for the given language, storing the gzipped jsonl files
			in the data directory. Currently supporting we-en and we-simple-en

	--dictionary <language>
			Create a dictionary file for the provided word source. Available word sources are listed with
			--lst-word-source command

	--analyse <language>
			Run analysis on the language, defaulting to an ngram analysis of size 1. Available languages
			are listed with the --list-langauges command

	--analyse <language> --ngrams <int>
			Run ngram analysis of the provided size, storing thee results as a csv in the data directory

	--analyse <language> --tiles <int> [--avg-score <float>]
			Run analysis of ngram size of 1 and create a set of tiles of the provided size whose
			frequency corresponds to the frequency of the ngrams in that language's corpus, storing the
			results as a JSON file in the data directory. The score of the tiles will average to the
			provided average, or 2 if not provided
*/
package main

import (
	"fmt"

	"github.com/digitaltembo/motli/go/corpus/processes"
	"github.com/digitaltembo/motli/go/corpus/sources"
	"github.com/digitaltembo/motli/go/corpus/utils"
)

func main() {
	args := utils.ParseArgs()

	if args.ListArgs.ListLanguageSources {
		sources.ListLanguageSources()
	}
	if args.ListArgs.ListWordSources {
		sources.ListWordSources()
	}
	if args.Download != nil {
		filename, err := sources.DownloadWikiExtract(sources.WikiExtractLanguage(args.Download.Language))
		if err != nil {
			fmt.Printf("Failed to download %s: %s\n", args.Download.Language, err.Error())
		} else {
			fmt.Printf("File downloaded at %s\n", filename)
		}
		return
	}
	if args.Dictionary != nil {
		err := processes.GetDictionary(sources.WordSourceId(args.Dictionary.Language))
		if err != nil {
			fmt.Printf("Failed to get dictionary for word source %s: %s\n", args.Dictionary.Language, err.Error())
		}
		return
	}
	if args.Analyze != nil {
		if args.Analyze.Tiles > 0 {
			_, err := processes.TileSet(
				sources.LanguageSourceId(args.Analyze.Language),
				args.Analyze.TileAlgorithmArgs,
				args.Analyze.Tiles,
				args.Analyze.AvgTileScore)

			if err != nil {
				fmt.Printf("Failed to get tiles %s: %s\n", args.Analyze.Language, err.Error())
			}
		} else {
			_, err := processes.AnalyzeNgrams(sources.LanguageSourceId(args.Analyze.Language), args.Analyze.Ngrams)

			if err != nil {
				fmt.Printf("Failed to analyze %s: %s\n", args.Analyze.Language, err.Error())
			}
		}
		return
	}
}
