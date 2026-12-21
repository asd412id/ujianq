package app

import (
	"archive/zip"
	"bytes"
	"encoding/base64"
	"encoding/xml"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	stdhtml "html"

	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"

	xhtml "golang.org/x/net/html"
)

type soalDocChoice struct {
	Key  string `json:"key"`
	Text string `json:"text"`
}

type soalDocItem struct {
	Type      string
	Num       int
	Bobot     float64
	Text      string
	Options   []soalDocChoice
	Corrects  map[string]any
	Relations []soalDocChoice
	Labels    []string
	Shuffle   bool
	Answer    string
}

type docxRun struct {
	Text   string
	Break  bool
	Bold   bool
	Italic bool
	Under  bool
	Strike bool
	Vert   string
	Size   int
	Color  string
	Shade  string
	Media  *docxMedia
	Omml   string
}

type docxMedia struct {
	ID   int
	Ext  string
	Mime string
	Data []byte
	W    int
	H    int
}

type docxPara struct {
	Runs        []docxRun
	Indent      int
	SpaceBefore int
	SpaceAfter  int
	Align       string
	Shade       string
	BorderColor string
	KeepNext    bool
}

type docxBuilder struct {
	paras     []docxPara
	media     []docxMedia
	assetBase string
	soalID    string
}

func (b *docxBuilder) plain(text string, bold ...bool) {
	p := docxPara{Runs: []docxRun{{Text: text, Bold: len(bold) > 0 && bold[0]}}}
	b.paras = append(b.paras, p)
}

func (b *docxBuilder) addHTML(src string) {
	if strings.TrimSpace(src) == "" {
		b.paras = append(b.paras, docxPara{})
		return
	}
	root, err := xhtml.Parse(strings.NewReader("<div>" + src + "</div>"))
	if err != nil {
		b.plain(stdhtml.UnescapeString(src))
		return
	}
	var cur []docxRun
	flush := func() {
		if len(cur) > 0 {
			b.paras = append(b.paras, docxPara{Runs: cur})
			cur = nil
		}
	}
	var walk func(*xhtml.Node, docxRun)
	walk = func(n *xhtml.Node, st docxRun) {
		switch n.Type {
		case xhtml.TextNode:
			t := n.Data
			if strings.TrimSpace(t) != "" || (len(cur) > 0 && t != "") {
				r := st
				r.Text = t
				r.Media = nil
				cur = append(cur, r)
			}
			return
		case xhtml.ElementNode:
			tag := strings.ToLower(n.Data)
			if tag == "script" || tag == "style" {
				return
			}
			if tag == "span" {
				if omml := docNodeOmml(n); omml != "" {
					cur = append(cur, docxRun{Omml: omml})
					return
				}
			}
			for _, a := range n.Attr {
				switch strings.ToLower(a.Key) {
				case "style":
					if c := docCSSColorValue(a.Val, "color"); c != "" {
						st.Color = c
					}
					if c := docCSSColorValue(a.Val, "background-color"); c != "" {
						st.Shade = c
					} else if c := docCSSColorValue(a.Val, "background"); c != "" {
						st.Shade = c
					}
				case "class":
					for _, cls := range strings.Fields(a.Val) {
						if c, ok := docHighlightClasses[strings.ToLower(cls)]; ok {
							st.Shade = c
						}
						if c, ok := docPenClasses[strings.ToLower(cls)]; ok {
							st.Color = c
						}
					}
				case "color":
					if tag == "font" {
						if c := docCSSColorToHex(a.Val); c != "" {
							st.Color = c
						}
					}
				}
			}
			switch tag {
			case "p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "table":
				flush()
				for c := n.FirstChild; c != nil; c = c.NextSibling {
					walk(c, st)
				}
				flush()
				return
			case "br":
				cur = append(cur, docxRun{Break: true})
				return
			case "img":
				if m := b.readImage(n); m != nil {
					cur = append(cur, docxRun{Media: m})
				}
				return
			case "strong", "b":
				st.Bold = true
			case "em", "i":
				st.Italic = true
			case "u":
				st.Under = true
			case "s", "strike", "del":
				st.Strike = true
			case "mark":
				if st.Shade == "" {
					st.Shade = "FFFF00"
				}
			case "sup":
				st.Vert = "superscript"
			case "sub":
				st.Vert = "subscript"
			}
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c, st)
		}
	}
	walk(root, docxRun{})
	flush()
	if len(b.paras) == 0 {
		b.paras = append(b.paras, docxPara{})
	}
}

func docNodeAttr(n *xhtml.Node, key string) string {
	for _, a := range n.Attr {
		if strings.EqualFold(a.Key, key) {
			return strings.TrimSpace(a.Val)
		}
	}
	return ""
}

// docNodeOmml mengambil persamaan OMML yang disimpan pada atribut data-omml.
func docNodeOmml(n *xhtml.Node) string {
	if !strings.Contains(strings.ToLower(docNodeAttr(n, "class")), "math-omml") {
		return ""
	}
	raw := docNodeAttr(n, "data-omml")
	if raw == "" {
		return ""
	}
	decoded, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		return ""
	}
	omml := strings.TrimSpace(string(decoded))
	if !strings.HasPrefix(omml, "<m:oMath") {
		return ""
	}
	return omml
}

func (b *docxBuilder) readImage(n *xhtml.Node) *docxMedia {
	attr := func(k string) string { return docNodeAttr(n, k) }
	src := attr("src")
	if src == "" {
		return nil
	}
	var data []byte
	if strings.HasPrefix(src, "data:") {
		i := strings.Index(src, ",")
		if i < 0 || !strings.Contains(strings.ToLower(src[:i]), ";base64") {
			return nil
		}
		raw, err := base64.StdEncoding.DecodeString(src[i+1:])
		if err != nil || len(raw) == 0 {
			return nil
		}
		data = raw
	} else if strings.HasPrefix(src, "/assets/") && b.assetBase != "" {
		full := filepathJoinSafe(b.assetBase, strings.TrimPrefix(src, "/"))
		if full == "" {
			return nil
		}
		raw, err := readFileLimited(full, 20<<20)
		if err != nil {
			return nil
		}
		data = raw
	}
	if len(data) == 0 {
		return nil
	}
	ct := strings.ToLower(strings.TrimSpace(strings.Split(attr("src"), ";")[0]))
	ext := ""
	switch {
	case strings.Contains(ct, "png"):
		ext = "png"
	case strings.Contains(ct, "jpeg") || strings.Contains(ct, "jpg"):
		ext = "jpeg"
	case strings.Contains(ct, "gif"):
		ext = "gif"
	case strings.Contains(ct, "webp"):
		ext = "webp"
	}
	if ext == "" {
		ext = docExtFromMagic(data)
	}
	if ext == "" {
		return nil
	}
	if ext == "webp" && strings.Contains(ct, "png") {
		ext = "png"
	}
	m := &docxMedia{ID: len(b.media) + 1, Ext: ext, Mime: "image/" + ext, Data: data, W: 480, H: 360}
	if cfg, _, err := image.DecodeConfig(bytes.NewReader(data)); err == nil && cfg.Width > 0 && cfg.Height > 0 {
		m.W, m.H = cfg.Width, cfg.Height
	}
	b.media = append(b.media, *m)
	cp := b.media[len(b.media)-1]
	return &cp
}

func filepathJoinSafe(base, rel string) string {
	base, err := filepath.Abs(base)
	if err != nil {
		return ""
	}
	target := filepath.Join(base, filepath.FromSlash(rel))
	relCheck, err := filepath.Rel(base, target)
	if err != nil || relCheck == ".." || strings.HasPrefix(relCheck, ".."+string(os.PathSeparator)) {
		return ""
	}
	return target
}

func readFileLimited(p string, max int64) ([]byte, error) {
	f, err := os.Open(p)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, max+1))
	if err != nil {
		return nil, err
	}
	if int64(len(b)) > max {
		return nil, fmt.Errorf("file terlalu besar")
	}
	return b, nil
}

func docExtFromMagic(b []byte) string {
	switch {
	case len(b) > 8 && bytes.Equal(b[:8], []byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}):
		return "png"
	case len(b) > 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF:
		return "jpeg"
	case len(b) > 6 && string(b[:6]) == "GIF87a" || len(b) > 6 && string(b[:6]) == "GIF89a":
		return "gif"
	case len(b) > 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP":
		return "webp"
	}
	return ""
}

func (b *docxBuilder) xmlParagraph(p docxPara) string {
	var sb strings.Builder
	sb.WriteString(`<w:p>`)
	var ppr strings.Builder
	if p.KeepNext {
		ppr.WriteString(`<w:keepNext/>`)
	}
	if p.BorderColor != "" {
		ppr.WriteString(`<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="4" w:color="` + p.BorderColor + `"/></w:pBdr>`)
	}
	if p.Shade != "" {
		ppr.WriteString(`<w:shd w:val="clear" w:color="auto" w:fill="` + p.Shade + `"/>`)
	}
	if p.SpaceBefore > 0 || p.SpaceAfter > 0 {
		ppr.WriteString(`<w:spacing w:before="` + strconv.Itoa(p.SpaceBefore) + `" w:after="` + strconv.Itoa(p.SpaceAfter) + `"/>`)
	}
	if p.Indent > 0 {
		ppr.WriteString(`<w:ind w:left="` + strconv.Itoa(p.Indent) + `"/>`)
	}
	if p.Align != "" {
		ppr.WriteString(`<w:jc w:val="` + p.Align + `"/>`)
	}
	if ppr.Len() > 0 {
		sb.WriteString(`<w:pPr>` + ppr.String() + `</w:pPr>`)
	}
	for _, r := range p.Runs {
		if r.Break {
			sb.WriteString(`<w:r><w:br/></w:r>`)
			continue
		}
		if r.Media != nil {
			sb.WriteString(b.drawingXML(r.Media))
			continue
		}
		if r.Omml != "" {
			sb.WriteString(r.Omml)
			continue
		}
		if r.Text == "" {
			continue
		}
		sb.WriteString(`<w:r>`)
		var rp strings.Builder
		if r.Bold {
			rp.WriteString(`<w:b/>`)
		}
		if r.Italic {
			rp.WriteString(`<w:i/>`)
		}
		if r.Strike {
			rp.WriteString(`<w:strike/>`)
		}
		if r.Color != "" {
			rp.WriteString(`<w:color w:val="` + r.Color + `"/>`)
		}
		if r.Size > 0 {
			sz := strconv.Itoa(r.Size)
			rp.WriteString(`<w:sz w:val="` + sz + `"/><w:szCs w:val="` + sz + `"/>`)
		}
		if r.Under {
			rp.WriteString(`<w:u w:val="single"/>`)
		}
		if r.Shade != "" {
			rp.WriteString(`<w:shd w:val="clear" w:color="auto" w:fill="` + r.Shade + `"/>`)
		}
		if r.Vert != "" {
			rp.WriteString(`<w:vertAlign w:val="` + r.Vert + `"/>`)
		}
		if rp.Len() > 0 {
			sb.WriteString(`<w:rPr>` + rp.String() + `</w:rPr>`)
		}
		parts := strings.Split(r.Text, "\n")
		for i, part := range parts {
			if i > 0 {
				sb.WriteString(`<w:br/>`)
			}
			if part != "" {
				sb.WriteString(`<w:t xml:space="preserve">` + xmlEscape(part) + `</w:t>`)
			}
		}
		sb.WriteString(`</w:r>`)
	}
	sb.WriteString(`</w:p>`)
	return sb.String()
}

func (b *docxBuilder) drawingXML(m *docxMedia) string {
	w := int64(m.W) * 9525
	h := int64(m.H) * 9525
	const maxW = int64(5943600) // 6.5 in
	if w > maxW && w > 0 {
		h = h * maxW / w
		w = maxW
	}
	if w <= 0 || h <= 0 {
		w, h = 4572000, 3429000
	}
	rid := fmt.Sprintf("rId%d", m.ID)
	return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
		`<wp:extent cx="` + strconv.FormatInt(w, 10) + `" cy="` + strconv.FormatInt(h, 10) + `"/>` +
		`<wp:docPr id="` + strconv.Itoa(m.ID) + `" name="Picture ` + strconv.Itoa(m.ID) + `"/>` +
		`<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
		`<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
		`<pic:pic><pic:nvPicPr><pic:cNvPr id="` + strconv.Itoa(m.ID) + `" name="Picture ` + strconv.Itoa(m.ID) + `"/><pic:cNvPicPr/></pic:nvPicPr>` +
		`<pic:blipFill><a:blip r:embed="` + rid + `"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
		`<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="` + strconv.FormatInt(w, 10) + `" cy="` + strconv.FormatInt(h, 10) + `"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
		`</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
}

func xmlEscape(s string) string {
	var sb strings.Builder
	for _, r := range s {
		if r == '\t' || r == '\n' || r == '\r' || r >= 0x20 {
			_ = xml.EscapeText(&sb, []byte(string(r)))
		}
	}
	return sb.String()
}

func (b *docxBuilder) addHTMLWithRuns(prefix []docxRun, src string) int {
	start := len(b.paras)
	b.addHTML(src)
	if len(b.paras) == start {
		b.paras = append(b.paras, docxPara{})
	}
	if len(prefix) > 0 {
		first := &b.paras[start]
		runs := make([]docxRun, 0, len(prefix)+len(first.Runs))
		runs = append(runs, prefix...)
		runs = append(runs, first.Runs...)
		first.Runs = runs
	}
	return start
}

func (b *docxBuilder) indentParas(from, indent int) {
	for i := from; i < len(b.paras); i++ {
		b.paras[i].Indent = indent
		if b.paras[i].SpaceAfter == 0 {
			b.paras[i].SpaceAfter = 40
		}
	}
}

var docHighlightClasses = map[string]string{
	"marker-yellow": "FDFD77",
	"marker-green":  "62F962",
	"marker-pink":   "FC7899",
	"marker-blue":   "72CCFD",
}

var docPenClasses = map[string]string{
	"pen-red":   "E71313",
	"pen-green": "128A00",
}

var docCSSNamedColors = map[string]string{
	"black": "000000", "white": "FFFFFF", "red": "FF0000", "green": "008000",
	"blue": "0000FF", "yellow": "FFFF00", "cyan": "00FFFF", "aqua": "00FFFF",
	"magenta": "FF00FF", "fuchsia": "FF00FF", "gray": "808080", "grey": "808080",
	"silver": "C0C0C0", "maroon": "800000", "olive": "808000", "lime": "00FF00",
	"teal": "008080", "navy": "000080", "purple": "800080", "orange": "FFA500",
	"pink": "FFC0CB", "brown": "A52A2A", "gold": "FFD700",
}

func docCSSStyleValue(style, prop string) string {
	for _, decl := range strings.Split(style, ";") {
		i := strings.IndexByte(decl, ':')
		if i < 0 {
			continue
		}
		if strings.EqualFold(strings.TrimSpace(decl[:i]), prop) {
			return strings.TrimSpace(decl[i+1:])
		}
	}
	return ""
}

func docCSSColorValue(style, prop string) string {
	return docCSSColorToHex(docCSSStyleValue(style, prop))
}

func docCSSColorToHex(v string) string {
	v = strings.TrimSpace(strings.ToLower(v))
	if i := strings.IndexByte(v, '!'); i >= 0 {
		v = strings.TrimSpace(v[:i])
	}
	if v == "" {
		return ""
	}
	if strings.HasPrefix(v, "hsl") {
		i := strings.IndexByte(v, '(')
		j := strings.LastIndexByte(v, ')')
		if i >= 0 && j > i {
			fields := strings.FieldsFunc(v[i+1:j], func(r rune) bool {
				return r == ',' || r == ' ' || r == '/'
			})
			if len(fields) >= 3 {
				h, o1 := docCSSHueComponent(fields[0])
				s, o2 := docCSSPercentComponent(fields[1])
				l, o3 := docCSSPercentComponent(fields[2])
				if o1 && o2 && o3 {
					return docCSSHSLToHex(h, s, l)
				}
			}
		}
		return ""
	}
	if strings.HasPrefix(v, "rgb") {
		i := strings.IndexByte(v, '(')
		j := strings.LastIndexByte(v, ')')
		if i >= 0 && j > i {
			fields := strings.FieldsFunc(v[i+1:j], func(r rune) bool {
				return r == ',' || r == ' ' || r == '/'
			})
			if len(fields) >= 3 {
				r, o1 := docCSSColorComponent(fields[0])
				g, o2 := docCSSColorComponent(fields[1])
				b, o3 := docCSSColorComponent(fields[2])
				if o1 && o2 && o3 {
					return fmt.Sprintf("%02X%02X%02X", r, g, b)
				}
			}
		}
		return ""
	}
	v = strings.TrimPrefix(v, "#")
	if len(v) == 3 || len(v) == 6 {
		valid := true
		for _, c := range v {
			if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
				valid = false
				break
			}
		}
		if valid {
			if len(v) == 3 {
				return strings.ToUpper(string([]byte{v[0], v[0], v[1], v[1], v[2], v[2]}))
			}
			return strings.ToUpper(v)
		}
	}
	if hex, ok := docCSSNamedColors[v]; ok {
		return hex
	}
	return ""
}

func docCSSHueComponent(s string) (float64, bool) {
	s = strings.TrimSpace(strings.ToLower(s))
	s = strings.TrimSuffix(s, "deg")
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return 0, false
	}
	f = math.Mod(f, 360)
	if f < 0 {
		f += 360
	}
	return f, true
}

func docCSSPercentComponent(s string) (float64, bool) {
	s = strings.TrimSpace(s)
	s = strings.TrimSuffix(s, "%")
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return 0, false
	}
	if f < 0 {
		f = 0
	}
	if f > 100 {
		f = 100
	}
	return f, true
}

func docCSSHSLToHex(h, s, l float64) string {
	s /= 100
	l /= 100
	c := (1 - math.Abs(2*l-1)) * s
	x := c * (1 - math.Abs(math.Mod(h/60, 2)-1))
	m := l - c/2
	var r, g, b float64
	switch {
	case h < 60:
		r, g, b = c, x, 0
	case h < 120:
		r, g, b = x, c, 0
	case h < 180:
		r, g, b = 0, c, x
	case h < 240:
		r, g, b = 0, x, c
	case h < 300:
		r, g, b = x, 0, c
	default:
		r, g, b = c, 0, x
	}
	to8 := func(f float64) int {
		v := int(math.Round((f + m) * 255))
		if v < 0 {
			return 0
		}
		if v > 255 {
			return 255
		}
		return v
	}
	return fmt.Sprintf("%02X%02X%02X", to8(r), to8(g), to8(b))
}

func docCSSColorComponent(s string) (int, bool) {
	s = strings.TrimSpace(s)
	percent := strings.HasSuffix(s, "%")
	if percent {
		s = strings.TrimSuffix(s, "%")
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return 0, false
	}
	if percent {
		f = f * 255 / 100
	}
	if f < 0 {
		f = 0
	}
	if f > 255 {
		f = 255
	}
	return int(f + 0.5), true
}

func formatDocMeta(it soalDocItem) string {
	parts := []string{}
	if it.Bobot > 0 && it.Bobot != 1 {
		parts = append(parts, "Bobot: "+strconv.FormatFloat(it.Bobot, 'f', -1, 64))
	}
	if len(it.Labels) > 0 {
		parts = append(parts, "Label: "+strings.Join(it.Labels, ";"))
	}
	return strings.Join(parts, " | ")
}

func buildSoalDocx(title string, items []soalDocItem, soalID, assetBase string) ([]byte, error) {
	b := &docxBuilder{assetBase: assetBase, soalID: soalID}
	b.paras = append(b.paras, docxPara{
		Runs:        []docxRun{{Text: title, Bold: true, Size: 32, Color: "1F3864"}},
		Align:       "center",
		SpaceAfter:  240,
		BorderColor: "1F3864",
	})
	b.paras = append(b.paras, docxPara{SpaceAfter: 40})

	for i := range items {
		it := items[i]
		typ := strings.ToUpper(strings.TrimSpace(it.Type))
		if typ == "" {
			typ = "PG"
		}
		num := it.Num
		if num <= 0 {
			num = i + 1
		}
		mark := "[" + typ + "]"
		if it.Shuffle {
			mark += "[ACAK]"
		}
		prefix := []docxRun{
			{Text: strconv.Itoa(num) + ". ", Bold: true, Color: "1F3864"},
			{Text: mark + " ", Bold: true, Size: 20, Color: "2E7D32"},
		}
		qStart := b.addHTMLWithRuns(prefix, it.Text)
		b.paras[qStart].SpaceBefore = 200
		b.paras[qStart].SpaceAfter = 60
		if meta := formatDocMeta(it); meta != "" {
			b.paras = append(b.paras, docxPara{
				Runs:       []docxRun{{Text: meta, Italic: true, Size: 18, Color: "6B7280"}},
				Indent:     425,
				SpaceAfter: 60,
			})
		}
		for oi, o := range it.Options {
			key := strings.TrimSpace(o.Key)
			if key == "" {
				key = docChoiceKey(oi)
			}
			st := b.addHTMLWithRuns([]docxRun{{Text: strings.ToLower(key) + ". ", Bold: true, Color: "1F3864"}}, o.Text)
			b.indentParas(st, 460)
		}
		for ri, o := range it.Relations {
			if ri == 0 {
				b.paras = append(b.paras, docxPara{
					Runs:        []docxRun{{Text: "Pasangan:", Bold: true, Color: "1F3864"}},
					SpaceBefore: 120,
					SpaceAfter:  40,
				})
			}
			key := strings.TrimSpace(o.Key)
			if key == "" {
				key = strconv.Itoa(ri + 1)
			}
			st := b.addHTMLWithRuns([]docxRun{{Text: key + ". ", Bold: true}}, o.Text)
			b.indentParas(st, 460)
		}
		if typ == "U" || typ == "IS" {
			answer := strings.TrimSpace(it.Answer)
			if typ == "IS" {
				answer = strings.TrimSpace(stdhtml.UnescapeString(answer))
			}
			label := docxPara{
				Runs:        []docxRun{{Text: "Jawaban:", Bold: true, Color: "1E6B34"}},
				Indent:      425,
				SpaceBefore: 120,
				SpaceAfter:  40,
			}
			if answer != "" {
				label.KeepNext = true
			}
			b.paras = append(b.paras, label)
			if typ == "U" {
				if strings.TrimSpace(it.Answer) != "" {
					st := b.addHTMLWithRuns(nil, it.Answer)
					b.indentParas(st, 425)
				}
			} else if answer != "" {
				b.paras = append(b.paras, docxPara{
					Runs:       []docxRun{{Text: answer}},
					Indent:     425,
					SpaceAfter: 40,
				})
			}
		} else if ans := formatDocCorrects(typ, it.Corrects); ans != "" {
			b.paras = append(b.paras, docxPara{
				Runs:        []docxRun{{Text: "Jawaban: ", Bold: true, Color: "1E6B34"}, {Text: ans}},
				Indent:      425,
				SpaceBefore: 100,
				SpaceAfter:  60,
				Shade:       "EAF5EA",
			})
		}
	}

	var body strings.Builder
	for _, p := range b.paras {
		body.WriteString(b.xmlParagraph(p))
	}
	docXML := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
		`xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" ` +
		`xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
		`xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
		`xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
		`xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>` +
		body.String() +
		`<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>` +
		`</w:body></w:document>`

	var rels strings.Builder
	rels.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
		`<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`)
	for _, m := range b.media {
		rels.WriteString(`<Relationship Id="rId` + strconv.Itoa(m.ID) + `" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image` + strconv.Itoa(m.ID) + `.` + m.Ext + `"/>`)
	}
	rels.WriteString(`</Relationships>`)

	exts := map[string]string{"png": "image/png", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp"}
	var ct strings.Builder
	ct.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
		`<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
		`<Default Extension="xml" ContentType="application/xml"/>`)
	seen := map[string]bool{}
	for _, m := range b.media {
		if !seen[m.Ext] {
			seen[m.Ext] = true
			ct.WriteString(`<Default Extension="` + m.Ext + `" ContentType="` + exts[m.Ext] + `"/>`)
		}
	}
	ct.WriteString(`<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
		`<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
		`</Types>`)

	rootRels := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
		`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
		`</Relationships>`
	styles := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
		`<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:style>` +
		`</w:styles>`

	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	add := func(name string, data []byte) error {
		h := &zip.FileHeader{Name: name, Method: zip.Deflate}
		h.SetMode(0644)
		w, err := zw.CreateHeader(h)
		if err != nil {
			return err
		}
		_, err = w.Write(data)
		return err
	}
	if err := add("[Content_Types].xml", []byte(ct.String())); err != nil {
		return nil, err
	}
	if err := add("_rels/.rels", []byte(rootRels)); err != nil {
		return nil, err
	}
	if err := add("word/document.xml", []byte(docXML)); err != nil {
		return nil, err
	}
	if err := add("word/styles.xml", []byte(styles)); err != nil {
		return nil, err
	}
	if err := add("word/_rels/document.xml.rels", []byte(rels.String())); err != nil {
		return nil, err
	}
	for _, m := range b.media {
		if err := add("word/media/image"+strconv.Itoa(m.ID)+"."+m.Ext, m.Data); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func formatDocCorrects(typ string, corrects map[string]any) string {
	var parts []string
	if strings.EqualFold(typ, "JD") {
		for k, v := range corrects {
			if s, ok := v.(string); ok && s != "" {
				parts = append(parts, strings.ToUpper(k)+"="+strings.ToUpper(s))
			}
		}
		sortStrings(parts)
		return strings.Join(parts, "; ")
	}
	if strings.EqualFold(typ, "BS") {
		for k, v := range corrects {
			on := false
			switch t := v.(type) {
			case bool:
				on = t
			case string:
				on = strings.EqualFold(t, "true") || strings.EqualFold(t, "benar")
			}
			if on {
				parts = append(parts, strings.ToUpper(k)+"=Benar")
			} else {
				parts = append(parts, strings.ToUpper(k)+"=Salah")
			}
		}
		sortStrings(parts)
		return strings.Join(parts, "; ")
	}
	for k, v := range corrects {
		on := false
		switch t := v.(type) {
		case bool:
			on = t
		case string:
			on = strings.EqualFold(t, "true") || (len(t) == 1 && t != "")
		}
		if on {
			parts = append(parts, strings.ToUpper(k))
		}
	}
	sortStrings(parts)
	return strings.Join(parts, "; ")
}

func sortStrings(a []string) {
	for i := 1; i < len(a); i++ {
		for j := i; j > 0 && a[j] < a[j-1]; j-- {
			a[j], a[j-1] = a[j-1], a[j]
		}
	}
}
