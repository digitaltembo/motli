package processes

import (
	"encoding/json"
	"fmt"
	"math"
	"os"

	"github.com/digitaltembo/motli/go/corpus/sources"
	"github.com/digitaltembo/motli/go/corpus/utils"
)

type Tile struct {
	Count int `json:"count"`
	Score int `json:"score"`
}

// Runs an ngram analysis on the language over the corpus created by example
// in the wiktionary examples in the provided language, and creates a "fairish"
// distribution of tiles - currently specifically by looking at the number of
// occurrences of a given character throughout the entire corpus of example sentences
// in the wiktionary for the provided language
func TileSet(language sources.LanguageSourceId, algo utils.TileAlgorithmArgs, totalTileCount int, avgTileScore float64) (map[string]Tile, error) {
	analysis, err := AnalyzeNgrams(language, 1)
	if err != nil {
		return nil, fmt.Errorf("failed to analyze 1grams in %s: %w", language, err)
	}
	fmt.Printf("Hey so found %d\n", len(analysis))
	var tileMap map[string]Tile
	var scoredTileMap map[string]Tile
	if algo.CalculateTileCount {
		tileMap, err = calculateTileCounts(analysis, totalTileCount)
	} else {
		tileMap, err = searchForTileCounts(analysis, totalTileCount)
	}
	if err != nil {
		return nil, err
	}
	if algo.CalculateTileScore {
		scoredTileMap, err = calculateTileScore(analysis, tileMap, avgTileScore)

	} else if algo.SearchForTileScore {
		scoredTileMap, err = searchForTileScore(analysis, tileMap, avgTileScore)

	} else if algo.CalculateTileScoreByTileCount {
		scoredTileMap, err = calculateTileScoreByTileCount(analysis, tileMap, avgTileScore)

	} else if algo.SearchForTileScoreByTileCount {
		scoredTileMap, err = searchForTileScoreByTileCount(analysis, tileMap, avgTileScore)

	}
	if err != nil {
		return nil, err
	}

	err = writeFile(language, totalTileCount, scoredTileMap)
	if err != nil {
		return nil, err
	}
	return tileMap, nil
}

// Calculate the counts of different tiles with some quick algebra
func calculateTileCounts(analysis []*Analysis, totalTileCount int) (tileMap map[string]Tile, e error) {
	var totalCounts int64 = 0
	for _, a := range analysis {
		totalCounts += (a.CorpusCounts.Count)
	}

	ratio := float64(totalTileCount) / float64(totalCounts)

	for _, a := range analysis {
		t := tileMap[a.Symbol]
		t.Count = int(ratio * float64(a.CorpusCounts.Count))
	}
	return tileMap, nil
}

// Calculate counts of different tiles linearly proportionate to the frequency of their count
// in the provided analysis such that the total number of tiles is the passed in totalTileCount
// ...searches for solution in case regular algebra is wrong
func searchForTileCounts(analysis []*Analysis, totalTileCount int) (map[string]Tile, error) {
	// search for a bucket size that gives the appropriate number of tiles
	var min int64 = math.MaxInt64
	var max int64 = 0
	for _, a := range analysis {
		fmt.Fprintf(os.Stderr, "%s - %d\n", a.Symbol, a.CorpusCounts.Count)
		if a.CorpusCounts.Count > max {
			max = a.CorpusCounts.Count
		}
		if a.CorpusCounts.Count < min {
			min = a.CorpusCounts.Count
		}
	}
	tiles := -1
	var tileMap map[string]Tile
	for tiles != totalTileCount {
		bucketSize := (max-min)/2 + min
		tileMap, tiles = tilesGivenBucketSize(analysis, bucketSize)
		if tiles < totalTileCount {
			max = bucketSize
		} else {
			min = bucketSize
		}

		if max-min < 2 {
			return nil, fmt.Errorf("could not match file size, found %d with a bucket size of %d", tiles, bucketSize)
		}
	}
	return tileMap, nil
}

// Count the tiles created by making one tile for every bucketsize appearances of the tile string
// throughout the entire corpus
func tilesGivenBucketSize(analysis []*Analysis, bucketSize int64) (map[string]Tile, int) {
	tileMap := map[string]Tile{}
	count := 0
	for _, tile := range analysis {
		tileMap[tile.Symbol] = Tile{
			Count: int(math.Ceil(float64(tile.CorpusCounts.Count) / float64(bucketSize)))}
		count += tileMap[tile.Symbol].Count
	}
	return tileMap, count
}

func calculateTileScore(analysis []*Analysis, tiles map[string]Tile, avgTileScore float64) (map[string]Tile, error) {
	var totalCountsWithTileCount float64 = 0
	totalTileCount := 0

	for _, tile := range analysis {
		totalTileCount += tiles[tile.Symbol].Count
		totalCountsWithTileCount += float64(tiles[tile.Symbol].Count) / float64(tile.CorpusCounts.Count)

	}

	ratio := avgTileScore * float64(totalTileCount) / totalCountsWithTileCount
	for _, tile := range analysis {
		tiles[tile.Symbol] = Tile{
			Count: tiles[tile.Symbol].Count,
			Score: max(int(ratio/float64(tile.CorpusCounts.Count)), 1)}
	}
	return tiles, nil
}

func calculateTileScoreByTileCount(analysis []*Analysis, tiles map[string]Tile, avgTileScore float64) (map[string]Tile, error) {
	var totalCountsWithTileCount float64 = 0
	totalTileCount := 0

	for _, tile := range analysis {
		totalTileCount += tiles[tile.Symbol].Count
		totalCountsWithTileCount += 1 / float64(tiles[tile.Symbol].Count)

	}

	ratio := avgTileScore * float64(totalTileCount) / totalCountsWithTileCount
	for _, tile := range analysis {
		tiles[tile.Symbol] = Tile{
			Count: tiles[tile.Symbol].Count,
			Score: int(math.Ceil(ratio / float64(tiles[tile.Symbol].Count))),
		}
	}
	return tiles, nil
}

func searchForTileScore(analysis []*Analysis, tileMap map[string]Tile, avgTileScore float64) (map[string]Tile, error) {
	totalTileCount := 0
	// search for a bucket size that gives the appropriate number of tiles
	var min int64 = math.MaxInt64
	var max int64 = 0
	for _, a := range analysis {
		totalTileCount += tileMap[a.Symbol].Count
		if a.CorpusCounts.Count > max {
			max = a.CorpusCounts.Count
		}
		if a.CorpusCounts.Count < min {
			min = a.CorpusCounts.Count
		}
	}

	max *= 4
	targetTotalScore := int(float64(totalTileCount) * avgTileScore)
	totalScore := -1
	for totalScore != targetTotalScore {
		bucketSize := (max-min)/2 + min
		totalScore = tileScoresGivenBucketSize(analysis, tileMap, bucketSize)
		if totalScore > targetTotalScore {
			max = bucketSize
		} else {
			min = bucketSize
		}

		if max-min < 2 {
			fmt.Printf("could not match average score, found %d vs %d with a bucket size of %d", totalScore, targetTotalScore, bucketSize)
			return tileMap, nil
		}
	}
	return tileMap, nil
}

func tileScoresGivenBucketSize(analysis []*Analysis, tileMap map[string]Tile, bucketSize int64) int {
	sum := 0
	for _, tile := range analysis {
		tileMap[tile.Symbol] = Tile{
			Count: tileMap[tile.Symbol].Count,
			Score: min(12, int(math.Ceil(float64(bucketSize)/float64(tile.CorpusCounts.Count))))}
		sum += tileMap[tile.Symbol].Score * tileMap[tile.Symbol].Count
	}
	return sum
}

func searchForTileScoreByTileCount(analysis []*Analysis, tileMap map[string]Tile, avgTileScore float64) (map[string]Tile, error) {
	totalTileCount := 0
	// search for a bucket size that gives the appropriate number of tiles
	var min int64 = math.MaxInt64
	var max int64 = 0
	for _, a := range analysis {
		c := int64(tileMap[a.Symbol].Count)
		totalTileCount += int(c)
		if c > max {
			max = c
		}
		if c < min {
			min = c
		}
	}

	max *= 2
	targetTotalScore := int(float64(totalTileCount) * avgTileScore)
	totalScore := -1
	for totalScore != targetTotalScore {
		bucketSize := (max-min)/2 + min
		totalScore = tileScoresGivenCountBucket(analysis, tileMap, bucketSize)
		if totalScore > targetTotalScore {
			max = bucketSize
		} else {
			min = bucketSize
		}

		if max-min < 2 {
			// return nil, fmt.Errorf("could not match file size, found %d with a bucket size of %d", totalScore, bucketSize)
			return tileMap, nil
		}
	}
	return tileMap, nil
}

func tileScoresGivenCountBucket(analysis []*Analysis, tileMap map[string]Tile, bucketSize int64) int {
	sum := 0
	for _, tile := range analysis {
		tileMap[tile.Symbol] = Tile{
			Count: tileMap[tile.Symbol].Count,
			Score: int(math.Round(float64(bucketSize) / float64(tileMap[tile.Symbol].Count)))}
		sum += tileMap[tile.Symbol].Score * tileMap[tile.Symbol].Count
	}
	return sum
}

func writeFile(language sources.LanguageSourceId, totalTileCount int, tiles map[string]Tile) error {

	outputFile, err := utils.TileFile(string(language), totalTileCount)
	if err != nil {
		return fmt.Errorf("failed to get tile file: %w", err)
	}
	asJson, err := json.MarshalIndent(tiles, "", "  ")
	if err != nil {
		return err
	}
	out, err := os.Create(outputFile)
	if err != nil {
		return err
	}
	defer out.Close()
	fmt.Fprint(out, string(asJson))
	return nil
}
