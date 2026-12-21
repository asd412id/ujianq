package app

import (
	"archive/zip"
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/xml"
	"fmt"
	"html"
	"io"
	"net/url"
	"path"
	"sort"
	"strconv"
	"strings"
	"unicode/utf16"
)

// docPara is one paragraph/block of an imported Word/ODT document.
type docPara struct {
	HTML string // inline rich HTML (escaped), may contain data:image src
	Text string // plain text for marker parsing
}

var docImageExtMime = map[string]string{
	".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
	".gif": "image/gif", ".webp": "image/webp",
}

func docDataURI(name string, data []byte) string {
	m, ok := docImageExtMime[strings.ToLower(path.Ext(name))]
	if !ok || len(data) == 0 {
		return ""
	}
	return "data:" + m + ";base64," + base64.StdEncoding.EncodeToString(data)
}

func docZipRead(f *zip.File) ([]byte, error) {
	r, err := f.Open()
	if err != nil {
		return nil, err
	}
	defer r.Close()
	return io.ReadAll(io.LimitReader(r, 64<<20))
}

// docResolveZipPath resolves an OOXML/ODF relationship target relative to the
// directory of the source part, without allowing traversal outside the ZIP.
func docResolveZipPath(baseDir, target string) string {
	t := strings.ReplaceAll(strings.TrimSpace(target), "\\", "/")
	if u, err := url.PathUnescape(t); err == nil {
		t = u
	}
	if i := strings.IndexAny(t, "?#"); i >= 0 {
		t = t[:i]
	}
	root := strings.HasPrefix(t, "/")
	t = strings.TrimPrefix(t, "/")
	if root || baseDir == "" {
		t = path.Clean(t)
	} else {
		t = path.Clean(path.Join(baseDir, t))
	}
	if t == "." || t == ".." || strings.HasPrefix(t, "../") {
		return ""
	}
	return t
}

func parseDocumentBytes(data []byte, filename string) ([]docPara, error) {
	if len(data) > 4 && bytes.Equal(data[:4], []byte("PK\x03\x04")) {
		zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
		if err != nil {
			return nil, fmt.Errorf("Berkas dokumen tidak valid")
		}
		hasDocx, hasOdt := false, false
		for _, f := range zr.File {
			switch f.Name {
			case "word/document.xml":
				hasDocx = true
			case "content.xml":
				hasOdt = true
			}
		}
		if hasDocx {
			return parseDocx(zr)
		}
		if hasOdt {
			return parseOdt(zr)
		}
		return nil, fmt.Errorf("Berkas bukan dokumen Word (.docx) atau OpenDocument (.odt) yang dikenali")
	}
	if len(data) > 8 && bytes.Equal(data[:8], []byte{0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1}) {
		return parseDocLegacy(data)
	}
	ext := strings.ToLower(path.Ext(filename))
	if ext == ".doc" || ext == ".docx" || ext == ".odt" {
		return nil, fmt.Errorf("Isi berkas %s tidak sesuai dengan ekstensinya", ext)
	}
	return nil, fmt.Errorf("Format dokumen tidak didukung (gunakan .docx, .doc, atau .odt)")
}

// ---------------------------------------------------------------- DOCX ----

type docxRel struct {
	ID     string `xml:"Id,attr"`
	Target string `xml:"Target,attr"`
}

type docNumLevel struct {
	start  int
	format string
	text   string
}

type docNumDef struct {
	levels map[int]docNumLevel
}

// parseDocxNumbering membaca definisi penomoran Word agar paragraf yang memakai
// numbering otomatis (bukan angka/huruf yang diketik manual) tetap terbaca.
func parseDocxNumbering(files map[string]*zip.File) map[string]docNumDef {
	f := files["word/numbering.xml"]
	if f == nil {
		return nil
	}
	raw, err := docZipRead(f)
	if err != nil {
		return nil
	}
	valAttr := func(t xml.StartElement) string {
		for _, a := range t.Attr {
			if a.Name.Local == "val" {
				return a.Value
			}
		}
		return ""
	}
	abstracts := map[string]map[int]docNumLevel{}
	numRefs := map[string]string{}
	dec := xml.NewDecoder(bytes.NewReader(raw))
	inAbstract, inNum := false, false
	abstractID := ""
	var curAbstract map[int]docNumLevel
	var curLvl docNumLevel
	curIlvl := 0
	curNumID, curAbstractRef := "", ""
	for {
		tok, err := dec.Token()
		if err != nil {
			break
		}
		switch t := tok.(type) {
		case xml.StartElement:
			switch t.Name.Local {
			case "abstractNum":
				inAbstract = true
				curAbstract = map[int]docNumLevel{}
				abstractID = ""
				for _, a := range t.Attr {
					if a.Name.Local == "abstractNumId" {
						abstractID = a.Value
					}
				}
			case "lvl":
				if inAbstract {
					curIlvl = 0
					for _, a := range t.Attr {
						if a.Name.Local == "ilvl" {
							if n, e := strconv.Atoi(a.Value); e == nil {
								curIlvl = n
							}
						}
					}
					curLvl = docNumLevel{}
				}
			case "start":
				if inAbstract {
					if n, e := strconv.Atoi(valAttr(t)); e == nil {
						curLvl.start = n
					}
				}
			case "numFmt":
				if inAbstract {
					curLvl.format = valAttr(t)
				}
			case "lvlText":
				if inAbstract {
					curLvl.text = valAttr(t)
				}
			case "num":
				inNum = true
				curNumID, curAbstractRef = "", ""
				for _, a := range t.Attr {
					if a.Name.Local == "numId" {
						curNumID = a.Value
					}
				}
			case "abstractNumId":
				if inNum {
					curAbstractRef = valAttr(t)
				}
			}
		case xml.EndElement:
			switch t.Name.Local {
			case "lvl":
				if inAbstract && curAbstract != nil {
					curAbstract[curIlvl] = curLvl
				}
			case "abstractNum":
				if inAbstract && abstractID != "" {
					abstracts[abstractID] = curAbstract
				}
				inAbstract = false
			case "num":
				if inNum && curNumID != "" {
					numRefs[curNumID] = curAbstractRef
				}
				inNum = false
			}
		}
	}
	defs := map[string]docNumDef{}
	for id, ref := range numRefs {
		defs[id] = docNumDef{levels: abstracts[ref]}
	}
	return defs
}

func docNumLabel(def docNumDef, counters *[9]int, ilvl int) string {
	lv, ok := def.levels[ilvl]
	if !ok {
		return ""
	}
	if strings.EqualFold(lv.format, "bullet") || strings.EqualFold(lv.format, "none") {
		return ""
	}
	if counters[ilvl] <= 0 {
		counters[ilvl] = lv.start
		if counters[ilvl] <= 0 {
			counters[ilvl] = 1
		}
	} else {
		counters[ilvl]++
	}
	for j := ilvl + 1; j < 9; j++ {
		counters[j] = 0
	}
	if lv.text == "" {
		return docFormatNumber(lv.format, counters[ilvl])
	}
	rs := []rune(lv.text)
	var sb strings.Builder
	for i := 0; i < len(rs); i++ {
		if rs[i] == '%' && i+1 < len(rs) && rs[i+1] >= '1' && rs[i+1] <= '9' {
			n := int(rs[i+1] - '1')
			val := counters[n]
			fmtN := ""
			if l, ok := def.levels[n]; ok {
				fmtN = l.format
				if val <= 0 {
					val = l.start
					if val <= 0 {
						val = 1
					}
				}
			}
			sb.WriteString(docFormatNumber(fmtN, val))
			i++
			continue
		}
		sb.WriteRune(rs[i])
	}
	return sb.String()
}

func docFormatNumber(format string, n int) string {
	if n <= 0 {
		n = 1
	}
	switch strings.ToLower(format) {
	case "lowerletter":
		return docAlphaNumber(n, 'a')
	case "upperletter":
		return docAlphaNumber(n, 'A')
	case "lowerroman":
		return strings.ToLower(docRomanNumber(n))
	case "upperroman":
		return docRomanNumber(n)
	default:
		return strconv.Itoa(n)
	}
}

func docAlphaNumber(n int, base rune) string {
	var buf []rune
	for n > 0 {
		n--
		buf = append([]rune{base + rune(n%26)}, buf...)
		n /= 26
	}
	return string(buf)
}

func docRomanNumber(n int) string {
	vals := []int{1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1}
	syms := []string{"M", "CM", "D", "CD", "C", "XC", "L", "XL", "X", "IX", "V", "IV", "I"}
	var sb strings.Builder
	for i, v := range vals {
		for n >= v {
			sb.WriteString(syms[i])
			n -= v
		}
	}
	return sb.String()
}

func parseDocx(zr *zip.Reader) ([]docPara, error) {
	files := map[string]*zip.File{}
	for _, f := range zr.File {
		files[f.Name] = f
	}
	doc := files["word/document.xml"]
	if doc == nil {
		return nil, fmt.Errorf("Dokumen Word tidak memiliki isi utama")
	}
	rels := map[string]string{}
	if rf := files["word/_rels/document.xml.rels"]; rf != nil {
		if b, e := docZipRead(rf); e == nil {
			var x struct {
				R []docxRel `xml:"Relationship"`
			}
			if xml.Unmarshal(b, &x) == nil {
				for _, r := range x.R {
					rels[r.ID] = r.Target
				}
			}
		}
	}
	raw, err := docZipRead(doc)
	if err != nil {
		return nil, fmt.Errorf("Dokumen Word tidak dapat dibaca")
	}
	numbering := parseDocxNumbering(files)
	dec := xml.NewDecoder(bytes.NewReader(raw))
	out := []docPara{}
	var h, txt, runH, runT strings.Builder
	var runB, runI, runU, runS bool
	var runV, runColor, runShade string
	var paraNumID string
	paraIlvl := 0
	numCounters := map[string]*[9]int{}
	inRun, inText, inRPr, inInstr, inPPr := false, false, false, false, false
	flushRun := func() {
		rh := runH.String()
		if rh != "" {
			if runV == "superscript" {
				rh = "<sup>" + rh + "</sup>"
			} else if runV == "subscript" {
				rh = "<sub>" + rh + "</sub>"
			}
			if runShade != "" {
				rh = `<span style="background-color:#` + runShade + `">` + rh + "</span>"
			}
			if runColor != "" {
				rh = `<span style="color:#` + runColor + `">` + rh + "</span>"
			}
			if runS {
				rh = "<s>" + rh + "</s>"
			}
			if runU {
				rh = "<u>" + rh + "</u>"
			}
			if runI {
				rh = "<em>" + rh + "</em>"
			}
			if runB {
				rh = "<strong>" + rh + "</strong>"
			}
			h.WriteString(rh)
		}
		txt.WriteString(runT.String())
		runH.Reset()
		runT.Reset()
		runB, runI, runU, runS = false, false, false, false
		runV, runColor, runShade = "", "", ""
	}
	flushPara := func() {
		flushRun()
		th := strings.TrimSpace(txt.String())
		hh := strings.TrimSpace(h.String())
		if paraNumID != "" && paraNumID != "0" && (hh != "" || th != "") {
			if def, ok := numbering[paraNumID]; ok {
				ilvl := paraIlvl
				if ilvl < 0 || ilvl > 8 {
					ilvl = 0
				}
				c := numCounters[paraNumID]
				if c == nil {
					c = &[9]int{}
					numCounters[paraNumID] = c
				}
				if label := docNumLabel(def, c, ilvl); label != "" {
					if th != "" {
						th = label + " " + th
					} else {
						th = label
					}
					if hh != "" {
						hh = html.EscapeString(label) + " " + hh
					} else {
						hh = html.EscapeString(label)
					}
				}
			}
		}
		if hh != "" || th != "" {
			out = append(out, docPara{HTML: hh, Text: th})
		}
		h.Reset()
		txt.Reset()
		paraNumID = ""
		paraIlvl = 0
	}
	valAttr := func(t xml.StartElement) string {
		for _, a := range t.Attr {
			if a.Name.Local == "val" {
				return a.Value
			}
		}
		return ""
	}
	attrLocal := func(t xml.StartElement, name string) string {
		for _, a := range t.Attr {
			if a.Name.Local == name {
				return a.Value
			}
		}
		return ""
	}
	skipDepth := 0
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("Dokumen Word rusak")
		}
		switch t := tok.(type) {
		case xml.StartElement:
			if skipDepth > 0 {
				skipDepth++
				continue
			}
			// Fallback VML pada mc:AlternateContent menduplikasi gambar DrawingML.
			if t.Name.Local == "Fallback" {
				skipDepth = 1
				continue
			}
			// Rumus Office (OMML) dibaca sebagai rangkaian HTML linear
			// (pecahan, pangkat, akar, operator) agar tidak hilang saat impor.
			if t.Name.Local == "oMath" || t.Name.Local == "oMathPara" {
				node, e := docReadXMLNode(dec, t)
				if e != nil {
					return nil, fmt.Errorf("Dokumen Word rusak")
				}
				oh, ot := docOmmlHTML(node)
				// OMML asli disimpan pada data-omml agar ekspor berikutnya
				// menghasilkan persamaan Word, bukan teks linear.
				if omml := docOmmlXML(node); omml != "" && oh != "" {
					oh = `<span class="math-omml" data-omml="` + base64.StdEncoding.EncodeToString([]byte(omml)) + `">` + oh + `</span>`
				}
				runH.WriteString(oh)
				runT.WriteString(ot)
				continue
			}
			switch t.Name.Local {
			case "pPr":
				inPPr = true
			case "p":
				flushPara()
			case "numId":
				if v := valAttr(t); v != "" {
					paraNumID = v
				}
			case "ilvl":
				if v := valAttr(t); v != "" {
					if n, e := strconv.Atoi(v); e == nil {
						paraIlvl = n
					}
				}
			case "r":
				flushRun()
				inRun = true
			case "rPr":
				if !inPPr {
					inRPr = true
				}
			case "b":
				if inRPr {
					v := valAttr(t)
					runB = v != "0" && !strings.EqualFold(v, "false")
				}
			case "i":
				if inRPr {
					v := valAttr(t)
					runI = v != "0" && !strings.EqualFold(v, "false")
				}
			case "u":
				if inRPr {
					v := valAttr(t)
					runU = v != "none" && v != "0"
				}
			case "strike", "dstrike":
				if inRPr {
					v := valAttr(t)
					runS = v != "0" && !strings.EqualFold(v, "false")
				}
			case "color":
				if inRPr {
					if h := docHexColor(valAttr(t)); h != "" {
						runColor = h
					}
				}
			case "highlight":
				if inRPr {
					if h, ok := docWordHighlightColors[strings.ToLower(strings.TrimSpace(valAttr(t)))]; ok {
						runShade = h
					}
				}
			case "shd":
				if inRPr {
					if h := docHexColor(attrLocal(t, "fill")); h != "" {
						runShade = h
					}
				}
			case "vertAlign":
				if inRPr {
					runV = valAttr(t)
				}
			case "t":
				inText = true
			case "instrText":
				inInstr = true
			case "br", "cr":
				runH.WriteString("<br>")
				runT.WriteString("\n")
			case "tab":
				runH.WriteString(" ")
				runT.WriteString(" ")
			case "blip", "imagedata":
				rid := ""
				for _, a := range t.Attr {
					if a.Name.Local == "embed" || a.Name.Local == "id" {
						rid = a.Value
					}
				}
				if rid != "" {
					if tgt, ok := rels[rid]; ok {
						name := docResolveZipPath("word", tgt)
						if f, ok := files[name]; ok && name != "" {
							if b, e := docZipRead(f); e == nil {
								if uri := docDataURI(name, b); uri != "" {
									runH.WriteString(`<img src="` + uri + `">`)
								}
							}
						}
					}
				}
			}
		case xml.EndElement:
			if skipDepth > 0 {
				skipDepth--
				continue
			}
			switch t.Name.Local {
			case "p":
				flushPara()
			case "r":
				flushRun()
				inRun = false
			case "rPr":
				inRPr = false
			case "pPr":
				inPPr = false
			case "t":
				inText = false
			case "instrText":
				inInstr = false
			}
		case xml.CharData:
			if skipDepth > 0 {
				continue
			}
			if inText && inRun && !inInstr {
				s := string(t)
				runH.WriteString(html.EscapeString(s))
				runT.WriteString(s)
			}
		}
	}
	flushPara()
	return out, nil
}

var docWordHighlightColors = map[string]string{
	"yellow": "FFFF00", "green": "00FF00", "cyan": "00FFFF", "magenta": "FF00FF",
	"blue": "0000FF", "red": "FF0000", "darkblue": "000080", "darkcyan": "008080",
	"darkgreen": "008000", "darkmagenta": "800080", "darkred": "800000",
	"darkyellow": "808000", "darkgray": "808080", "lightgray": "C0C0C0",
	"black": "000000", "white": "FFFFFF",
}

func docHexColor(v string) string {
	v = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(v), "#"))
	if len(v) != 6 {
		return ""
	}
	for _, c := range strings.ToUpper(v) {
		if !((c >= '0' && c <= '9') || (c >= 'A' && c <= 'F')) {
			return ""
		}
	}
	return strings.ToUpper(v)
}

// docXMLNode adalah pohon XML sederhana untuk membaca subtree OMML.
type docXMLNode struct {
	name      string
	space     string
	attrs     map[string]string
	attrSpace map[string]string
	children  []*docXMLNode
	text      string
}

func docReadXMLNode(dec *xml.Decoder, start xml.StartElement) (*docXMLNode, error) {
	n := &docXMLNode{name: start.Name.Local, space: start.Name.Space, attrs: map[string]string{}, attrSpace: map[string]string{}}
	for _, a := range start.Attr {
		n.attrs[a.Name.Local] = a.Value
		n.attrSpace[a.Name.Local] = a.Name.Space
	}
	for {
		tok, err := dec.Token()
		if err != nil {
			return nil, err
		}
		switch t := tok.(type) {
		case xml.StartElement:
			c, err := docReadXMLNode(dec, t)
			if err != nil {
				return nil, err
			}
			n.children = append(n.children, c)
		case xml.EndElement:
			return n, nil
		case xml.CharData:
			n.text += string(t)
		}
	}
}

const (
	docOmmlNamespace = "http://schemas.openxmlformats.org/officeDocument/2006/math"
	docWordNamespace = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
)

func docXMLPrefix(space string) string {
	switch space {
	case docOmmlNamespace:
		return "m:"
	case docWordNamespace:
		return "w:"
	}
	return ""
}

// docOmmlXML menulis kembali subtree OMML menjadi XML agar persamaan Word dapat
// disimpan dan dipulihkan apa adanya saat soal diekspor kembali ke Word.
func docOmmlXML(n *docXMLNode) string {
	if n == nil || n.name == "" {
		return ""
	}
	prefix := docXMLPrefix(n.space)
	var sb strings.Builder
	sb.WriteString("<" + prefix + n.name)
	keys := make([]string, 0, len(n.attrs))
	for k := range n.attrs {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		sb.WriteString(" " + docXMLPrefix(n.attrSpace[k]) + k + `="` + xmlEscape(n.attrs[k]) + `"`)
	}
	if len(n.children) == 0 && n.text == "" {
		sb.WriteString("/>")
		return sb.String()
	}
	sb.WriteString(">")
	if n.text != "" {
		sb.WriteString(xmlEscape(n.text))
	}
	for _, c := range n.children {
		sb.WriteString(docOmmlXML(c))
	}
	sb.WriteString("</" + prefix + n.name + ">")
	return sb.String()
}

func docOmmlChild(n *docXMLNode, name string) *docXMLNode {
	for _, c := range n.children {
		if c.name == name {
			return c
		}
	}
	return &docXMLNode{}
}

func docOmmlPrAttr(pr *docXMLNode, name, def string) string {
	for _, c := range pr.children {
		if c.name == name {
			if v, ok := c.attrs["val"]; ok && v != "" {
				return v
			}
		}
	}
	return def
}

func docOmmlHTML(n *docXMLNode) (string, string) {
	h := docOmmlRender(n)
	return h, docHTMLPlain(h)
}

func docHTMLPlain(s string) string {
	var sb strings.Builder
	depth := 0
	for _, r := range s {
		switch r {
		case '<':
			depth++
		case '>':
			if depth > 0 {
				depth--
			}
		default:
			if depth == 0 {
				sb.WriteRune(r)
			}
		}
	}
	return html.UnescapeString(sb.String())
}

func docOmmlFence(s string) string {
	if s == "" {
		return s
	}
	if strings.ContainsAny(s, " +-=\u2212\u00d7\u00f7/,;<>()") {
		return "(" + s + ")"
	}
	return s
}

func docOmmlRender(n *docXMLNode) string {
	if n == nil {
		return ""
	}
	switch n.name {
	case "t":
		return html.EscapeString(n.text)
	case "r":
		var sb strings.Builder
		for _, c := range n.children {
			if c.name == "t" {
				sb.WriteString(html.EscapeString(c.text))
			}
		}
		return sb.String()
	case "f":
		num := docOmmlRender(docOmmlChild(n, "num"))
		den := docOmmlRender(docOmmlChild(n, "den"))
		return docOmmlFence(num) + "/" + docOmmlFence(den)
	case "sSup":
		return docOmmlRender(docOmmlChild(n, "e")) + "<sup>" + docOmmlRender(docOmmlChild(n, "sup")) + "</sup>"
	case "sSub":
		return docOmmlRender(docOmmlChild(n, "e")) + "<sub>" + docOmmlRender(docOmmlChild(n, "sub")) + "</sub>"
	case "sSubSup":
		return docOmmlRender(docOmmlChild(n, "e")) + "<sub>" + docOmmlRender(docOmmlChild(n, "sub")) + "</sub><sup>" + docOmmlRender(docOmmlChild(n, "sup")) + "</sup>"
	case "sPre":
		return "<sub>" + docOmmlRender(docOmmlChild(n, "sub")) + "</sub><sup>" + docOmmlRender(docOmmlChild(n, "sup")) + "</sup>" + docOmmlRender(docOmmlChild(n, "e"))
	case "rad":
		e := docOmmlRender(docOmmlChild(n, "e"))
		deg := strings.TrimSpace(docOmmlRender(docOmmlChild(n, "deg")))
		if deg == "" || deg == "2" {
			return "\u221a(" + e + ")"
		}
		if deg == "3" {
			return "\u221b(" + e + ")"
		}
		return deg + "\u221a(" + e + ")"
	case "d":
		beg, end, sep := "(", ")", "|"
		if pr := docOmmlChild(n, "dPr"); pr != nil {
			beg = docOmmlPrAttr(pr, "begChr", beg)
			end = docOmmlPrAttr(pr, "endChr", end)
			sep = docOmmlPrAttr(pr, "sepChr", sep)
		}
		parts := []string{}
		for _, c := range n.children {
			if c.name == "e" {
				parts = append(parts, docOmmlRender(c))
			}
		}
		return html.EscapeString(beg) + strings.Join(parts, html.EscapeString(sep)) + html.EscapeString(end)
	case "nary":
		chr := "\u222b"
		if pr := docOmmlChild(n, "naryPr"); pr != nil {
			chr = docOmmlPrAttr(pr, "chr", chr)
		}
		s := html.EscapeString(chr)
		if sub := docOmmlRender(docOmmlChild(n, "sub")); sub != "" {
			s += "<sub>" + sub + "</sub>"
		}
		if sup := docOmmlRender(docOmmlChild(n, "sup")); sup != "" {
			s += "<sup>" + sup + "</sup>"
		}
		if e := docOmmlRender(docOmmlChild(n, "e")); e != "" {
			s += " " + e
		}
		return s
	case "func":
		name := docOmmlRender(docOmmlChild(n, "fName"))
		parts := []string{}
		for _, c := range n.children {
			if c.name == "e" {
				parts = append(parts, docOmmlRender(c))
			}
		}
		return name + " " + strings.Join(parts, " ")
	case "limLow":
		return docOmmlRender(docOmmlChild(n, "e")) + "<sub>" + docOmmlRender(docOmmlChild(n, "lim")) + "</sub>"
	case "limUpp":
		return docOmmlRender(docOmmlChild(n, "e")) + "<sup>" + docOmmlRender(docOmmlChild(n, "lim")) + "</sup>"
	case "acc":
		chr := "\u0302"
		if pr := docOmmlChild(n, "accPr"); pr != nil {
			chr = docOmmlPrAttr(pr, "chr", chr)
		}
		return docOmmlRender(docOmmlChild(n, "e")) + html.EscapeString(chr)
	case "bar", "groupChr", "box", "borderBox", "phant":
		if e := docOmmlChild(n, "e"); e != nil && len(e.children) > 0 {
			return docOmmlRender(e)
		}
		return docOmmlChildText(n)
	case "eqArr":
		parts := []string{}
		for _, c := range n.children {
			if c.name == "e" {
				parts = append(parts, docOmmlRender(c))
			}
		}
		return strings.Join(parts, "; ")
	case "m":
		rows := []string{}
		for _, c := range n.children {
			if c.name != "mr" {
				continue
			}
			cells := []string{}
			for _, cell := range c.children {
				if cell.name == "e" {
					cells = append(cells, docOmmlRender(cell))
				}
			}
			rows = append(rows, strings.Join(cells, ", "))
		}
		return strings.Join(rows, "; ")
	}
	if strings.HasSuffix(n.name, "Pr") {
		return ""
	}
	var sb strings.Builder
	for _, c := range n.children {
		if strings.HasSuffix(c.name, "Pr") {
			continue
		}
		sb.WriteString(docOmmlRender(c))
	}
	return sb.String()
}

func docOmmlChildText(n *docXMLNode) string {
	var sb strings.Builder
	for _, c := range n.children {
		if strings.HasSuffix(c.name, "Pr") {
			continue
		}
		sb.WriteString(docOmmlRender(c))
	}
	return sb.String()
}

// ----------------------------------------------------------------- ODT ----

type docFmt struct {
	B, I, U, S bool
	V          string
	Color      string
	Shade      string
}

func (f docFmt) open() string {
	s := ""
	if f.B {
		s += "<strong>"
	}
	if f.I {
		s += "<em>"
	}
	if f.U {
		s += "<u>"
	}
	if f.S {
		s += "<s>"
	}
	if f.Color != "" {
		s += `<span style="color:#` + f.Color + `">`
	}
	if f.Shade != "" {
		s += `<span style="background-color:#` + f.Shade + `">`
	}
	if f.V == "super" {
		s += "<sup>"
	} else if f.V == "sub" {
		s += "<sub>"
	}
	return s
}

func (f docFmt) close() string {
	s := ""
	if f.V == "super" {
		s += "</sup>"
	} else if f.V == "sub" {
		s += "</sub>"
	}
	if f.Shade != "" {
		s += "</span>"
	}
	if f.Color != "" {
		s += "</span>"
	}
	if f.S {
		s += "</s>"
	}
	if f.U {
		s += "</u>"
	}
	if f.I {
		s += "</em>"
	}
	if f.B {
		s += "</strong>"
	}
	return s
}

func parseOdt(zr *zip.Reader) ([]docPara, error) {
	files := map[string]*zip.File{}
	for _, f := range zr.File {
		files[f.Name] = f
	}
	cf := files["content.xml"]
	if cf == nil {
		return nil, fmt.Errorf("Dokumen ODT tidak memiliki isi utama")
	}
	raw, err := docZipRead(cf)
	if err != nil {
		return nil, fmt.Errorf("Dokumen ODT tidak dapat dibaca")
	}
	styles := map[string]docFmt{}
	out := []docPara{}
	var h, txt strings.Builder
	var closers []string
	inStyle, inTextProps := false, false
	styleName := ""
	styleFmt := docFmt{}
	inPara := false
	flushPara := func() {
		for i := len(closers) - 1; i >= 0; i-- {
			h.WriteString(closers[i])
		}
		closers = nil
		th := strings.TrimSpace(txt.String())
		hh := strings.TrimSpace(h.String())
		if hh != "" || th != "" {
			out = append(out, docPara{HTML: hh, Text: th})
		}
		h.Reset()
		txt.Reset()
		inPara = false
	}
	attr := func(t xml.StartElement, local string) string {
		for _, a := range t.Attr {
			if a.Name.Local == local {
				return a.Value
			}
		}
		return ""
	}
	dec := xml.NewDecoder(bytes.NewReader(raw))
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("Dokumen ODT rusak")
		}
		switch t := tok.(type) {
		case xml.StartElement:
			switch t.Name.Local {
			case "style":
				if attr(t, "family") == "text" || attr(t, "name") != "" {
					inStyle = true
					styleName = attr(t, "name")
					styleFmt = docFmt{}
				}
			case "text-properties":
				if inStyle {
					inTextProps = true
				}
			case "p", "h":
				if !inStyle {
					if inPara {
						flushPara()
					}
					inPara = true
					if sn := attr(t, "style-name"); sn != "" {
						if f, ok := styles[sn]; ok {
							h.WriteString(f.open())
							closers = append(closers, f.close())
						}
					}
				}
			case "span":
				if inPara {
					if sn := attr(t, "style-name"); sn != "" {
						if f, ok := styles[sn]; ok {
							h.WriteString(f.open())
							closers = append(closers, f.close())
						}
					}
				}
			case "s":
				if inPara {
					n := 1
					if c := attr(t, "c"); c != "" {
						fmt.Sscanf(c, "%d", &n)
					}
					if n > 100 {
						n = 100
					}
					h.WriteString(strings.Repeat(" ", n))
					txt.WriteString(strings.Repeat(" ", n))
				}
			case "tab":
				if inPara {
					h.WriteString(" ")
					txt.WriteString(" ")
				}
			case "line-break":
				if inPara {
					h.WriteString("<br>")
					txt.WriteString("\n")
				}
			case "image":
				if inPara {
					href := attr(t, "href")
					name := docResolveZipPath("", href)
					if f, ok := files[name]; ok && name != "" {
						if b, e := docZipRead(f); e == nil {
							if uri := docDataURI(href, b); uri != "" {
								h.WriteString(`<img src="` + uri + `">`)
							}
						}
					}
				}
			}
			if inTextProps {
				if w := attr(t, "font-weight"); w == "bold" || w == "700" || w == "800" || w == "900" {
					styleFmt.B = true
				}
				if fs := strings.ToLower(attr(t, "font-style")); fs == "italic" || fs == "oblique" {
					styleFmt.I = true
				}
				if us := attr(t, "text-underline-style"); us != "" && us != "none" {
					styleFmt.U = true
				}
				if ls := attr(t, "text-line-through-style"); ls != "" && ls != "none" {
					styleFmt.S = true
				}
				if c := docHexColor(attr(t, "color")); c != "" {
					styleFmt.Color = c
				}
				if c := docHexColor(attr(t, "background-color")); c != "" {
					styleFmt.Shade = c
				}
				if tp := strings.ToLower(attr(t, "text-position")); tp != "" {
					if strings.HasPrefix(tp, "super") {
						styleFmt.V = "super"
					} else if strings.HasPrefix(tp, "sub") {
						styleFmt.V = "sub"
					}
				}
			}
		case xml.EndElement:
			switch t.Name.Local {
			case "text-properties":
				inTextProps = false
			case "style":
				if inStyle && styleName != "" {
					styles[styleName] = styleFmt
				}
				inStyle = false
				styleName = ""
			case "p", "h":
				if inPara {
					flushPara()
				}
			case "span":
				if inPara && len(closers) > 0 {
					h.WriteString(closers[len(closers)-1])
					closers = closers[:len(closers)-1]
				}
			}
		case xml.CharData:
			if inPara && !inStyle {
				s := string(t)
				h.WriteString(html.EscapeString(s))
				txt.WriteString(s)
			}
		}
	}
	if inPara {
		flushPara()
	}
	return out, nil
}

// --------------------------------------------------- Legacy .doc (OLE2) ----

type cfbDir struct {
	name  string
	typ   byte
	start uint32
	size  uint32
}

type cfb struct {
	ss, mss int
	data    []byte
	fat     []uint32
	minifat []uint32
	dirs    []cfbDir
	mini    []byte
}

func openCFB(b []byte) (*cfb, error) {
	if len(b) < 512 || !bytes.Equal(b[:8], []byte{0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1}) {
		return nil, fmt.Errorf("Berkas .doc tidak dikenali")
	}
	le16 := func(o int) int { return int(binary.LittleEndian.Uint16(b[o:])) }
	le32 := func(o int) uint32 { return binary.LittleEndian.Uint32(b[o:]) }
	ss, mss := 1<<le16(0x1E), 1<<le16(0x20)
	if ss < 128 || ss > 1<<20 || mss < 32 || mss > 1<<16 {
		return nil, fmt.Errorf("Berkas .doc rusak")
	}
	c := &cfb{ss: ss, mss: mss, data: b}
	sec := func(sid uint32) ([]byte, bool) {
		off := int(sid+1) * c.ss
		if off < 0 || off+c.ss > len(b) {
			return nil, false
		}
		return b[off : off+c.ss], true
	}
	difat := make([]uint32, 0, 109)
	for i := 0; i < 109; i++ {
		difat = append(difat, le32(0x4C+4*i))
	}
	next := le32(0x44)
	for n := 0; next < 0xFFFFFFFA && n < 4096; n++ {
		s, ok := sec(next)
		if !ok {
			break
		}
		for i := 0; i+4 <= c.ss-4; i += 4 {
			difat = append(difat, binary.LittleEndian.Uint32(s[i:]))
		}
		next = binary.LittleEndian.Uint32(s[c.ss-4:])
	}
	for _, fsid := range difat {
		if fsid >= 0xFFFFFFFA {
			continue
		}
		s, ok := sec(fsid)
		if !ok {
			continue
		}
		for i := 0; i+4 <= c.ss; i += 4 {
			c.fat = append(c.fat, binary.LittleEndian.Uint32(s[i:]))
		}
	}
	chain := func(start uint32) []uint32 {
		var out []uint32
		sid := start
		for sid < 0xFFFFFFFA && len(out) < 1<<22 {
			out = append(out, sid)
			if int(sid) >= len(c.fat) {
				break
			}
			sid = c.fat[sid]
		}
		return out
	}
	readChain := func(start uint32) []byte {
		var out []byte
		for _, sid := range chain(start) {
			s, ok := sec(sid)
			if !ok {
				break
			}
			out = append(out, s...)
		}
		return out
	}
	dir := readChain(le32(0x30))
	for off := 0; off+128 <= len(dir); off += 128 {
		e := dir[off : off+128]
		nl := int(binary.LittleEndian.Uint16(e[64:]))
		if nl > 64 {
			nl = 64
		}
		name := strings.TrimRight(decodeUTF16(e[:nl]), "\x00")
		c.dirs = append(c.dirs, cfbDir{name: name, typ: e[66], start: binary.LittleEndian.Uint32(e[116:]), size: binary.LittleEndian.Uint32(e[120:])})
	}
	for _, d := range c.dirs {
		if d.typ == 5 {
			c.mini = readChain(d.start)
			if int(d.size) < len(c.mini) && d.size > 0 {
				c.mini = c.mini[:d.size]
			}
			break
		}
	}
	if mf := le32(0x3C); mf < 0xFFFFFFFA {
		for _, sid := range chain(mf) {
			if s, ok := sec(sid); ok {
				for i := 0; i+4 <= len(s); i += 4 {
					c.minifat = append(c.minifat, binary.LittleEndian.Uint32(s[i:]))
				}
			}
		}
	}
	return c, nil
}

func decodeUTF16(b []byte) string {
	u := make([]uint16, 0, len(b)/2)
	for i := 0; i+1 < len(b); i += 2 {
		u = append(u, binary.LittleEndian.Uint16(b[i:]))
	}
	return string(utf16.Decode(u))
}

func (c *cfb) stream(name string) []byte {
	for _, d := range c.dirs {
		if !strings.EqualFold(d.name, name) || d.typ != 2 {
			continue
		}
		if d.size < 4096 {
			var out []byte
			for sid := d.start; sid < 0xFFFFFFFA && len(out) < int(d.size); {
				off := int(sid) * c.mss
				if off+c.mss > len(c.mini) {
					break
				}
				out = append(out, c.mini[off:off+c.mss]...)
				if int(sid) >= len(c.minifat) {
					break
				}
				sid = c.minifat[sid]
			}
			if len(out) > int(d.size) {
				out = out[:d.size]
			}
			return out
		}
		var out []byte
		for sid := d.start; sid < 0xFFFFFFFA && len(out) < int(d.size); {
			off := int(sid+1) * c.ss
			if off+c.ss > len(c.data) {
				break
			}
			out = append(out, c.data[off:off+c.ss]...)
			if int(sid) >= len(c.fat) {
				break
			}
			sid = c.fat[sid]
		}
		if len(out) > int(d.size) {
			out = out[:d.size]
		}
		return out
	}
	return nil
}

var docCP1252 = [32]rune{0x20AC, 0x81, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0x8D, 0x017D, 0x8F, 0x90, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, 0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0x9D, 0x017E, 0x0178}

func decodeCP1252(b []byte) string {
	var sb strings.Builder
	for _, x := range b {
		if x >= 0x80 && x < 0xA0 {
			sb.WriteRune(docCP1252[x-0x80])
		} else {
			sb.WriteRune(rune(x))
		}
	}
	return sb.String()
}

// parseDocLegacy extracts main-document text of a Word 97-2003 (.doc) file
// through the piece table. Images/embedded objects are not extracted.
func parseDocLegacy(data []byte) ([]docPara, error) {
	c, err := openCFB(data)
	if err != nil {
		return nil, err
	}
	wd := c.stream("WordDocument")
	if len(wd) < 0x1AA {
		return nil, fmt.Errorf("Stream WordDocument tidak ditemukan")
	}
	u16 := func(b []byte, o int) int { return int(binary.LittleEndian.Uint16(b[o:])) }
	u32 := func(b []byte, o int) uint32 { return binary.LittleEndian.Uint32(b[o:]) }
	if u16(wd, 0) != 0xA5EC {
		return nil, fmt.Errorf("Berkas bukan dokumen Word 97-2003")
	}
	flags := u16(wd, 0x0A)
	if flags&0x0100 != 0 {
		return nil, fmt.Errorf("Dokumen .doc terenkripsi tidak dapat diimpor")
	}
	if u16(wd, 2) < 0x00C1 {
		return nil, fmt.Errorf("Format .doc versi lama (Word 6/95) tidak didukung; simpan ulang sebagai .docx")
	}
	tblName := "0Table"
	if flags&0x0200 != 0 {
		tblName = "1Table"
	}
	tbl := c.stream(tblName)
	off := 32
	csw := u16(wd, off)
	off += 2 + csw*2
	if off+2 > len(wd) {
		return nil, fmt.Errorf("FIB .doc rusak")
	}
	cslw := u16(wd, off)
	lwOff := off + 2
	off = lwOff + cslw*4
	if off+2 > len(wd) || cslw < 4 || lwOff+16 > len(wd) {
		return nil, fmt.Errorf("FIB .doc rusak")
	}
	// FibRgLw97: cbMac, reserved, reserved, ccpText (index 3).
	ccpText := int(u32(wd, lwOff+12))
	if ccpText <= 0 || ccpText > 10_000_000 {
		return nil, fmt.Errorf("Jumlah teks .doc tidak valid")
	}
	cb := u16(wd, off)
	blob := off + 2
	const clxPair = 33
	if cb <= clxPair || blob+(clxPair+1)*8 > len(wd) {
		return nil, fmt.Errorf("FIB .doc tidak memiliki piece table")
	}
	fcClx := int(u32(wd, blob+clxPair*8))
	lcbClx := int(u32(wd, blob+clxPair*8+4))
	if fcClx < 0 || lcbClx <= 0 || fcClx+lcbClx > len(tbl) {
		return nil, fmt.Errorf("Piece table .doc berada di luar Table stream")
	}
	clx := tbl[fcClx : fcClx+lcbClx]
	i := 0
	for i < len(clx) && clx[i] == 0x01 {
		if i+3 > len(clx) {
			return nil, fmt.Errorf("Piece table .doc terpotong")
		}
		i += 3 + u16(clx, i+1)
	}
	if i+5 > len(clx) || clx[i] != 0x02 {
		return nil, fmt.Errorf("Piece table .doc tidak valid")
	}
	lcb := int(u32(clx, i+1))
	i += 5
	if lcb < 4 || (lcb-4)%12 != 0 || i+lcb > len(clx) {
		return nil, fmt.Errorf("Ukuran piece table .doc tidak valid")
	}
	plc := clx[i : i+lcb]
	n := (lcb - 4) / 12
	var text strings.Builder
	for k := 0; k < n && text.Len() < ccpText; k++ {
		cpStart := int(u32(plc, 4*k))
		cpEnd := int(u32(plc, 4*(k+1)))
		count := cpEnd - cpStart
		if count <= 0 {
			continue
		}
		if remain := ccpText - text.Len(); count > remain {
			count = remain
		}
		fcRaw := u32(plc, 4*(n+1)+8*k+2)
		if fcRaw&0x40000000 != 0 {
			start := int(fcRaw&0x3FFFFFFF) / 2
			if start+count > len(wd) {
				continue
			}
			text.WriteString(decodeCP1252(wd[start : start+count]))
		} else {
			start := int(fcRaw)
			if start+count*2 > len(wd) {
				continue
			}
			text.WriteString(decodeUTF16(wd[start : start+count*2]))
		}
	}
	raw := text.String()
	// Drop field instructions (0x13..0x14) but keep displayed results (0x14..0x15).
	var clean strings.Builder
	field := 0
	for _, r := range raw {
		switch r {
		case 0x13:
			field++
			continue
		case 0x14:
			if field > 0 {
				field--
			}
			continue
		case 0x15:
			continue
		case 0x01, 0x02, 0x05, 0x08, 0x1F:
			continue
		}
		if field > 0 {
			continue
		}
		switch r {
		case '\r', '\x0b', '\x0c', 0x0e:
			clean.WriteRune('\n')
		case '\x07':
			clean.WriteRune('\n')
		case '\t':
			clean.WriteRune(' ')
		case 0x1e:
			clean.WriteRune('-')
		case 0x1f:
		default:
			if r >= 0x20 || r == '\n' {
				clean.WriteRune(r)
			}
		}
	}
	out := []docPara{}
	for _, line := range strings.Split(clean.String(), "\n") {
		t := strings.TrimSpace(line)
		if t == "" {
			continue
		}
		out = append(out, docPara{HTML: html.EscapeString(t), Text: t})
	}
	return out, nil
}
