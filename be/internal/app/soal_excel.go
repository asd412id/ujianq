package app

import (
	"bytes"
	_ "embed"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"math"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/xuri/excelize/v2"
	xhtml "golang.org/x/net/html"
)

//go:embed templates/format_soal.xlsx
var soalExcelTemplate []byte

const (
	soalExcelSheet     = "Soal"
	soalExcelFirstCol  = 1
	soalExcelLastCol   = 17 // kolom A..Q (No, Soal, Jenis, Label, Acak, Bobot, Opsi, A..J)
	soalExcelOptionCol = 8  // H
	soalExcelMaxRowPx  = 545
	soalExcelCorrect   = "C6EFCE"
)

var (
	soalExcelWSRe    = regexp.MustCompile(`[ \t\r\n]+`)
	soalExcelBreakRe = regexp.MustCompile(`\n{3,}`)
	soalExcelLineRe  = regexp.MustCompile(` *\n *`)
)

type soalExcelRun struct {
	Text      string
	Bold      bool
	Italic    bool
	Underline bool
	Strike    bool
	Vert      string
	Color     string
}

type soalExcelImage struct {
	Data  []byte
	Ext   string
	W     int
	H     int
	Scale float64
}

type soalExcelCell struct {
	Runs   []soalExcelRun
	Images []soalExcelImage
	Fill   string
	textPx int
	imgH   []int
}

func (c *soalExcelCell) hasFormatting() bool {
	for _, r := range c.Runs {
		if r.Bold || r.Italic || r.Underline || r.Strike || r.Vert != "" || r.Color != "" {
			return true
		}
	}
	return false
}

func (c *soalExcelCell) plain() string {
	var b strings.Builder
	for _, r := range c.Runs {
		b.WriteString(r.Text)
	}
	return b.String()
}

// measure menghitung tinggi teks dan skala gambar agar semua isi sel tetap berada di dalam satu baris.
func (c *soalExcelCell) measure(col int) int {
	c.textPx = soalExcelLines(c.Runs, soalExcelColChars(col)) * 15
	maxW := soalExcelColPx(col) - 8
	if maxW < 16 {
		maxW = 16
	}
	const maxImgH = 260
	c.imgH = make([]int, len(c.Images))
	total := c.textPx
	if len(c.Images) > 0 {
		total += 4
	}
	for i := range c.Images {
		img := &c.Images[i]
		scale := 1.0
		if img.W > 0 && float64(img.W)*scale > float64(maxW) {
			scale = float64(maxW) / float64(img.W)
		}
		if img.H > 0 && float64(img.H)*scale > maxImgH {
			scale = maxImgH / float64(img.H)
		}
		if scale <= 0 {
			scale = 1
		}
		img.Scale = scale
		h := int(math.Round(float64(img.H) * scale))
		if h < 1 {
			h = 1
		}
		c.imgH[i] = h
		total += h + 4
	}
	return total
}

// buildSoalXlsx menulis seluruh soal ke salinan template format_soal.xlsx (sheet "Soal"),
// termasuk teks kaya, opsi, kunci jawaban (warna sel), label, bobot, dan gambar aset.
func buildSoalXlsx(items []soalDocItem, assetBase string) ([]byte, error) {
	f, err := excelize.OpenReader(bytes.NewReader(soalExcelTemplate))
	if err != nil {
		return nil, err
	}
	defer f.Close()
	sheet := soalExcelSheet
	if idx, _ := f.GetSheetIndex(sheet); idx < 0 {
		return nil, fmt.Errorf("sheet %q tidak ditemukan pada template", sheet)
	}

	centerStyle, err := f.GetCellStyle(sheet, "A2")
	if err != nil {
		return nil, err
	}
	textStyle, err := f.GetCellStyle(sheet, "B3")
	if err != nil {
		return nil, err
	}

	// Hapus contoh gambar bawaan template agar tidak terbawa ke hasil export.
	if pics, err := f.GetPictureCells(sheet); err == nil {
		for _, cell := range pics {
			if err := f.DeletePicture(sheet, cell); err != nil {
				return nil, err
			}
		}
	}

	// Bersihkan baris contoh pada template sebelum diisi data soal.
	templateRows, _ := f.GetRows(sheet)
	clearTo := len(templateRows)
	if clearTo < 2 {
		clearTo = 2
	}
	for row := 2; row <= clearTo; row++ {
		for col := soalExcelFirstCol; col <= soalExcelLastCol; col++ {
			name, _ := excelize.CoordinatesToCellName(col, row)
			_ = f.SetCellValue(sheet, name, nil)
			style := centerStyle
			if col == 2 {
				style = textStyle
			}
			if err := f.SetCellStyle(sheet, name, name, style); err != nil {
				return nil, err
			}
		}
		if err := f.SetRowHeight(sheet, row, -1); err != nil {
			return nil, err
		}
	}

	fillStyles := map[string]int{}
	fillStyle := func(color string, left bool) (int, error) {
		key := color
		horizontal := "center"
		if left {
			key += "L"
			horizontal = "left"
		}
		if s, ok := fillStyles[key]; ok {
			return s, nil
		}
		s, err := f.NewStyle(&excelize.Style{
			Fill:      excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{color}},
			Alignment: &excelize.Alignment{Horizontal: horizontal, Vertical: "top", WrapText: true},
		})
		if err != nil {
			return 0, err
		}
		fillStyles[key] = s
		return s, nil
	}

	for i, it := range items {
		row := i + 2
		typ := strings.ToUpper(strings.TrimSpace(it.Type))
		num := it.Num
		if num <= 0 {
			num = i + 1
		}
		bobot := it.Bobot
		if bobot <= 0 {
			bobot = 1
		}
		shuffle := "Tidak"
		if it.Shuffle {
			shuffle = "Ya"
		}

		scalars := map[int]any{
			1: num,
			3: typ,
			4: strings.Join(it.Labels, ";"),
			5: shuffle,
			6: bobot,
		}
		switch typ {
		case "PG", "PGK", "BS":
			scalars[7] = len(it.Options)
		case "JD":
			scalars[7] = fmt.Sprintf("%d;%d", len(it.Options), len(it.Relations))
		default: // U, IS
			scalars[7] = 1
		}

		cells := map[int]*soalExcelCell{}
		addCell := func(col int, src string) *soalExcelCell {
			if col < soalExcelFirstCol || col > soalExcelLastCol {
				return &soalExcelCell{}
			}
			c := &soalExcelCell{}
			c.Runs, c.Images = soalExcelHTMLContent(src, assetBase)
			cells[col] = c
			return c
		}

		addCell(2, it.Text)
		switch typ {
		case "PG", "PGK", "BS":
			for j, opt := range it.Options {
				col := soalExcelOptionCol + j
				if col > soalExcelLastCol {
					break
				}
				c := addCell(col, opt.Text)
				if soalExcelIsTrue(it.Corrects[opt.Key]) {
					c.Fill = soalExcelCorrect
				}
			}
		case "JD":
			relIdx := make(map[string]int, len(it.Relations)*2)
			for j, rel := range it.Relations {
				relIdx[rel.Key] = j
				relIdx[strings.ToUpper(rel.Key)] = j
			}
			relPairs := map[int]int{}
			optPair := make([]int, len(it.Options))
			for j := range optPair {
				optPair[j] = -1
			}
			nextPair := 0
			for j, opt := range it.Options {
				if tgt, ok := soalExcelPairTarget(it.Corrects[opt.Key], relIdx, len(it.Relations)); ok {
					p, exists := relPairs[tgt]
					if !exists {
						p = nextPair
						nextPair++
						relPairs[tgt] = p
					}
					optPair[j] = p
				}
				col := soalExcelOptionCol + j
				if col > soalExcelLastCol {
					break
				}
				c := addCell(col, opt.Text)
				if optPair[j] >= 0 {
					c.Fill = soalExcelPairColor(optPair[j])
				}
			}
			for j, rel := range it.Relations {
				col := soalExcelOptionCol + len(it.Options) + j
				if col > soalExcelLastCol {
					break
				}
				c := addCell(col, rel.Text)
				if p, ok := relPairs[j]; ok {
					c.Fill = soalExcelPairColor(p)
				}
			}
		case "U", "IS":
			addCell(soalExcelOptionCol, it.Answer)
		default:
			for j, opt := range it.Options {
				col := soalExcelOptionCol + j
				if col > soalExcelLastCol {
					break
				}
				addCell(col, opt.Text)
			}
		}

		for col, v := range scalars {
			name, _ := excelize.CoordinatesToCellName(col, row)
			if err := f.SetCellValue(sheet, name, v); err != nil {
				return nil, err
			}
		}

		rowPx := 24
		for col, c := range cells {
			if px := c.measure(col); px > rowPx {
				rowPx = px
			}
		}
		if rowPx > soalExcelMaxRowPx {
			rowPx = soalExcelMaxRowPx
		}

		for col, c := range cells {
			name, _ := excelize.CoordinatesToCellName(col, row)
			if len(c.Runs) > 0 {
				if c.hasFormatting() {
					runs := make([]excelize.RichTextRun, 0, len(c.Runs))
					for _, r := range c.Runs {
						font := &excelize.Font{
							Bold:      r.Bold,
							Italic:    r.Italic,
							Strike:    r.Strike,
							VertAlign: r.Vert,
							Color:     r.Color,
						}
						if r.Underline {
							font.Underline = "single"
						}
						runs = append(runs, excelize.RichTextRun{Text: r.Text, Font: font})
					}
					if err := f.SetCellRichText(sheet, name, runs); err != nil {
						return nil, err
					}
				} else {
					if err := f.SetCellValue(sheet, name, c.plain()); err != nil {
						return nil, err
					}
				}
			}
			style := centerStyle
			if col == 2 {
				style = textStyle
			}
			if c.Fill != "" {
				s, err := fillStyle(c.Fill, col == 2)
				if err != nil {
					return nil, err
				}
				style = s
			}
			if err := f.SetCellStyle(sheet, name, name, style); err != nil {
				return nil, err
			}
		}
		for col := soalExcelFirstCol; col <= soalExcelLastCol; col++ {
			if _, ok := cells[col]; ok {
				continue
			}
			name, _ := excelize.CoordinatesToCellName(col, row)
			style := centerStyle
			if col == 2 {
				style = textStyle
			}
			if err := f.SetCellStyle(sheet, name, name, style); err != nil {
				return nil, err
			}
		}

		// Sisipkan gambar setelah tinggi baris diketahui agar tetap berada di dalam sel.
		cols := make([]int, 0, len(cells))
		for col := range cells {
			cols = append(cols, col)
		}
		sort.Ints(cols)
		for _, col := range cols {
			c := cells[col]
			if len(c.Images) == 0 {
				continue
			}
			totalImg := 0
			for _, h := range c.imgH {
				totalImg += h + 4
			}
			if totalImg > rowPx {
				factor := float64(rowPx) / float64(totalImg)
				totalImg = 0
				for j := range c.Images {
					c.Images[j].Scale *= factor
					c.imgH[j] = int(math.Round(float64(c.imgH[j]) * factor))
					if c.imgH[j] < 1 {
						c.imgH[j] = 1
					}
					totalImg += c.imgH[j] + 4
				}
			}
			startY := c.textPx + 4
			if len(c.Runs) == 0 {
				startY = 4
			}
			if startY+totalImg > rowPx {
				startY = rowPx - totalImg
				if startY < 0 {
					startY = 0
				}
			}
			name, _ := excelize.CoordinatesToCellName(col, row)
			y := startY
			for j := range c.Images {
				img := c.Images[j]
				ext := "." + strings.ToLower(img.Ext)
				if img.Ext == "jpeg" || img.Ext == "jpg" {
					ext = ".jpg"
				}
				if err := f.AddPictureFromBytes(sheet, name, &excelize.Picture{
					Extension: ext,
					File:      img.Data,
					Format: &excelize.GraphicOptions{
						Positioning: "oneCell",
						OffsetX:     2,
						OffsetY:     y,
						ScaleX:      img.Scale,
						ScaleY:      img.Scale,
					},
				}); err != nil {
					return nil, err
				}
				y += c.imgH[j] + 4
			}
		}

		if err := f.SetRowHeight(sheet, row, float64(rowPx)*0.75); err != nil {
			return nil, err
		}
	}

	buf, err := f.WriteToBuffer()
	if err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func soalExcelPlain(runs []soalExcelRun) string {
	var b strings.Builder
	for _, r := range runs {
		b.WriteString(r.Text)
	}
	return b.String()
}

// soalExcelHTMLContent mengubah HTML soal menjadi run teks Excel dan daftar gambar lokal.
func soalExcelHTMLContent(src, assetBase string) ([]soalExcelRun, []soalExcelImage) {
	runs, srcs := soalExcelHTMLRuns(src)
	if assetBase == "" || len(srcs) == 0 {
		return runs, nil
	}
	images := make([]soalExcelImage, 0, len(srcs))
	for _, s := range srcs {
		if img, ok := soalExcelLoadImage(s, assetBase); ok {
			images = append(images, img)
		}
	}
	return runs, images
}

func soalExcelHTMLRuns(src string) ([]soalExcelRun, []string) {
	if strings.TrimSpace(src) == "" {
		return nil, nil
	}
	root, err := xhtml.Parse(strings.NewReader("<div>" + src + "</div>"))
	if err != nil {
		return []soalExcelRun{{Text: strings.TrimSpace(src)}}, nil
	}
	runs := []soalExcelRun{}
	images := []string{}

	ensureBreak := func(n int) {
		if len(runs) == 0 {
			return
		}
		i := len(runs) - 1
		trail := 0
		for j := len(runs[i].Text) - 1; j >= 0 && runs[i].Text[j] == '\n'; j-- {
			trail++
		}
		if trail < n {
			runs[i].Text += strings.Repeat("\n", n-trail)
		}
	}
	addText := func(s string, style soalExcelRun) {
		if s == "" {
			return
		}
		s = strings.ReplaceAll(s, "\u00a0", " ")
		s = soalExcelWSRe.ReplaceAllString(s, " ")
		if s == "" {
			return
		}
		if strings.TrimSpace(s) == "" {
			if len(runs) == 0 {
				return
			}
			i := len(runs) - 1
			if !strings.HasSuffix(runs[i].Text, " ") && !strings.HasSuffix(runs[i].Text, "\n") {
				runs[i].Text += " "
			}
			return
		}
		if len(runs) > 0 && strings.HasPrefix(s, " ") {
			i := len(runs) - 1
			if strings.HasSuffix(runs[i].Text, " ") || strings.HasSuffix(runs[i].Text, "\n") {
				s = strings.TrimPrefix(s, " ")
			}
		}
		style.Text = s
		runs = append(runs, style)
	}

	var walk func(*xhtml.Node, soalExcelRun)
	walk = func(n *xhtml.Node, style soalExcelRun) {
		if n.Type == xhtml.DocumentNode {
			for c := n.FirstChild; c != nil; c = c.NextSibling {
				walk(c, style)
			}
			return
		}
		switch n.Type {
		case xhtml.TextNode:
			addText(n.Data, style)
		case xhtml.ElementNode:
			tag := strings.ToLower(n.Data)
			for _, a := range n.Attr {
				switch strings.ToLower(a.Key) {
				case "style":
					if c := docCSSColorValue(a.Val, "color"); c != "" {
						style.Color = c
					}
				case "class":
					for _, cls := range strings.Fields(a.Val) {
						if c, ok := docPenClasses[strings.ToLower(cls)]; ok {
							style.Color = c
						}
					}
				case "color":
					if tag == "font" {
						if c := docCSSColorToHex(a.Val); c != "" {
							style.Color = c
						}
					}
				}
			}
			switch tag {
			case "script", "style", "noscript", "template":
				return
			case "img":
				for _, a := range n.Attr {
					if strings.EqualFold(a.Key, "src") {
						if v := strings.TrimSpace(a.Val); v != "" {
							images = append(images, v)
						}
						break
					}
				}
				return
			case "br":
				ensureBreak(1)
				return
			case "p", "div", "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "figure", "figcaption", "table", "ul", "ol":
				ensureBreak(2)
			case "li":
				ensureBreak(1)
				addText("•", style)
				addText(" ", style)
			case "tr":
				ensureBreak(1)
			case "td", "th":
				if len(runs) > 0 {
					i := len(runs) - 1
					if !strings.HasSuffix(runs[i].Text, "\n") && !strings.HasSuffix(runs[i].Text, " ") && !strings.HasSuffix(runs[i].Text, "• ") {
						addText(" | ", style)
					}
				}
			case "strong", "b":
				style.Bold = true
			case "em", "i":
				style.Italic = true
			case "u", "ins":
				style.Underline = true
			case "s", "strike", "del":
				style.Strike = true
			case "sup":
				style.Vert = "superscript"
			case "sub":
				style.Vert = "subscript"
			}
			for c := n.FirstChild; c != nil; c = c.NextSibling {
				walk(c, style)
			}
			switch tag {
			case "p", "div", "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "figure", "figcaption", "table", "ul", "ol":
				ensureBreak(2)
			case "li", "tr":
				ensureBreak(1)
			}
		}
	}
	walk(root, soalExcelRun{})

	out := make([]soalExcelRun, 0, len(runs))
	for _, r := range runs {
		r.Text = soalExcelBreakRe.ReplaceAllString(r.Text, "\n\n")
		r.Text = soalExcelLineRe.ReplaceAllString(r.Text, "\n")
		if r.Text == "" {
			continue
		}
		if len(out) > 0 {
			last := &out[len(out)-1]
			if last.Bold == r.Bold && last.Italic == r.Italic && last.Underline == r.Underline && last.Strike == r.Strike && last.Vert == r.Vert && last.Color == r.Color {
				last.Text += r.Text
				continue
			}
		}
		out = append(out, r)
	}
	for len(out) > 0 {
		out[0].Text = strings.TrimLeft(out[0].Text, " \n")
		if out[0].Text == "" {
			out = out[1:]
			continue
		}
		break
	}
	for len(out) > 0 {
		last := len(out) - 1
		out[last].Text = strings.TrimRight(out[last].Text, " \n")
		if out[last].Text == "" {
			out = out[:last]
			continue
		}
		break
	}
	return out, images
}

func soalExcelLoadImage(src, assetBase string) (soalExcelImage, bool) {
	ext := strings.ToLower(strings.TrimPrefix(filepath.Ext(src), "."))
	switch ext {
	case "png", "jpg", "jpeg", "gif":
	case "webp":
		return soalExcelImage{}, false // excelize belum mendukung gambar webp
	default:
		return soalExcelImage{}, false
	}
	if !soalitemAssetNameRe.MatchString(src) {
		return soalExcelImage{}, false
	}
	full := filepathJoinSafe(assetBase, strings.TrimPrefix(src, "/"))
	if full == "" {
		return soalExcelImage{}, false
	}
	data, err := readFileLimited(full, 20<<20)
	if err != nil || len(data) == 0 {
		return soalExcelImage{}, false
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 {
		return soalExcelImage{}, false
	}
	return soalExcelImage{Data: data, Ext: ext, W: cfg.Width, H: cfg.Height, Scale: 1}, true
}

func soalExcelLines(runs []soalExcelRun, chars float64) int {
	if len(runs) == 0 {
		return 0
	}
	if chars < 4 {
		chars = 4
	}
	var b strings.Builder
	for _, r := range runs {
		b.WriteString(r.Text)
	}
	lines := 0
	for _, para := range strings.Split(b.String(), "\n") {
		n := utf8.RuneCountInString(para)
		l := 1
		if n > 0 {
			l = int(math.Ceil(float64(n) / chars))
		}
		if l < 1 {
			l = 1
		}
		lines += l
	}
	return lines
}

func soalExcelColChars(col int) float64 {
	switch col {
	case 1:
		return 4.86
	case 2:
		return 58.14
	case 3:
		return 7.71
	case 4:
		return 14
	case 5, 6, 7:
		return 7
	case 8:
		return 20
	default:
		return 9.14
	}
}

func soalExcelColPx(col int) int {
	return int(soalExcelColChars(col)*7 + 5)
}

func soalExcelIsTrue(v any) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case string:
		switch strings.ToLower(strings.TrimSpace(x)) {
		case "", "false", "0", "null", "tidak":
			return false
		}
		return true
	case float64:
		return x != 0
	case int:
		return x != 0
	case int64:
		return x != 0
	default:
		return false
	}
}

func soalExcelPairTarget(v any, relIdx map[string]int, relCount int) (int, bool) {
	var s string
	switch x := v.(type) {
	case string:
		s = strings.TrimSpace(x)
	case float64:
		n := int(x)
		if n >= 1 && n <= relCount {
			return n - 1, true
		}
		return 0, false
	default:
		return 0, false
	}
	if s == "" || strings.EqualFold(s, "false") || strings.EqualFold(s, "null") {
		return 0, false
	}
	if i, ok := relIdx[s]; ok {
		return i, true
	}
	if i, ok := relIdx[strings.ToUpper(s)]; ok {
		return i, true
	}
	if n, err := strconv.Atoi(s); err == nil && n >= 1 && n <= relCount {
		return n - 1, true
	}
	return 0, false
}

// soalExcelPairColor menghasilkan warna pastel unik per pasangan (golden-angle hue) agar
// pembaca impor Excel dapat mencocokkan opsi kiri dengan pasangan kanan berdasarkan warna.
func soalExcelPairColor(pair int) string {
	hue := math.Mod(float64(pair)*137.508, 360) / 60
	const s, v = 0.38, 0.92
	c := v * s
	x := c * (1 - math.Abs(math.Mod(hue, 2)-1))
	m := v - c
	var r, g, b float64
	switch int(hue) {
	case 0:
		r, g, b = c, x, 0
	case 1:
		r, g, b = x, c, 0
	case 2:
		r, g, b = 0, c, x
	case 3:
		r, g, b = 0, x, c
	case 4:
		r, g, b = x, 0, c
	default:
		r, g, b = c, 0, x
	}
	return fmt.Sprintf("%02X%02X%02X",
		int(math.Round((r+m)*255)),
		int(math.Round((g+m)*255)),
		int(math.Round((b+m)*255)),
	)
}
