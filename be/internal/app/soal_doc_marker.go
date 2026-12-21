package app

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

// dokumen Word/ODT hasil ekspor memakai penanda blok berikut agar dapat
// diimpor kembali tanpa kehilangan struktur soal.
var docMarkerRe = regexp.MustCompile(`(?i)^\[(SOAL|TEKS|SELESAI|KUNCI|JAWABAN|OPSI|RELASI)(?:[ \t]+([A-Za-z0-9]+))?\]\s*(.*)$`)

var docJdPairRe = regexp.MustCompile(`([A-Za-z0-9]+)\s*[=:\-]\s*([A-Za-z0-9]+)`)

// Format bernomor ala Word yang mudah ditulis guru: "1. soal", "a. pilihan", "Jawaban: A".
var (
	docNaturalQuestionRe   = regexp.MustCompile(`^\s*(\d{1,4})\s*[.)](?:\s+([\s\S]*))?$`)
	docNaturalOptionRe     = regexp.MustCompile(`^\s*([A-Za-z])\s*[.)](?:\s+([\s\S]*))?$`)
	docNaturalTypeLeadRe   = regexp.MustCompile(`(?i)^\s*(?:\[\s*(?:(?:tipe|jenis)\s*(?:soal)?\s*[:=]\s*)?(PGK|PG|BS|JD|U|IS)\s*\]|\(\s*(?:(?:tipe|jenis)\s*(?:soal)?\s*[:=]\s*)?(PGK|PG|BS|JD|U|IS)\s*\))\s*`)
	docNaturalTypeTrailRe  = regexp.MustCompile(`(?i)\s*(?:\[\s*(?:(?:tipe|jenis)\s*(?:soal)?\s*[:=]\s*)?(PGK|PG|BS|JD|U|IS)\s*\]|\(\s*(?:(?:tipe|jenis)\s*(?:soal)?\s*[:=]\s*)?(PGK|PG|BS|JD|U|IS)\s*\))\s*$`)
	docNaturalRelationHead = regexp.MustCompile(`(?i)^\s*(?:pasangan|relasi|pernyataan|pilihan\s+relasi)\s*:?\s*$`)
	docNaturalAnswerRe     = regexp.MustCompile(`(?i)^\s*(?:jawaban(?:\s+yang\s+benar)?|kunci(?:\s+jawaban)?(?:\s+soal)?)\s*[:=]\s*([\s\S]*)$`)
	docNaturalAnswerOnlyRe = regexp.MustCompile(`(?i)^\s*(?:jawaban(?:\s+yang\s+benar)?|kunci(?:\s+jawaban)?(?:\s+soal)?)\s*$`)
	docNaturalMetaKeyRe    = regexp.MustCompile(`(?i)(nomor|tipe\s+soal|tipe|jenis\s+soal|jenis|bobot|acak|label)\s*[:=]`)
	docNaturalBSKeyPairRe  = regexp.MustCompile(`(?i)([A-Za-z0-9]+)\s*[=:]\s*(benar|salah|true|false|b|s)(?:$|[^A-Za-z])`)
)

// Penanda opsi acak opsional di samping tipe soal, misalnya [PG][ACAK]
// atau [ACAK][PG]; tanpa penanda berarti pilihan tidak diacak.
const docNaturalShuffleToken = `(?:\[\s*(?:acak|random|shuffle)\s*\]|\(\s*(?:acak|random|shuffle)\s*\))`

var (
	docNaturalShuffleLeadRe  = regexp.MustCompile(`(?i)^\s*` + docNaturalShuffleToken + `\s*`)
	docNaturalShuffleTrailRe = regexp.MustCompile(`(?i)\s*` + docNaturalShuffleToken + `\s*$`)
)

type docItemDraft struct {
	active  bool
	num     int
	typ     string
	bobot   float64
	shuffle bool
	labels  []string

	textHTML []string
	textRaw  []string
	options  []soalDocChoice
	rels     []soalDocChoice
	keyLines []string
	ansHTML  []string
	ansRaw   []string

	section string
	optIdx  int
	relIdx  int
}

func docChoiceKey(n int) string {
	if n < 26 {
		return string(rune('A' + n))
	}
	return "O" + strconv.Itoa(n+1)
}

func (d *docItemDraft) parseMeta(line string) bool {
	line = strings.TrimSpace(line)
	idx := strings.IndexAny(line, ":=")
	if idx <= 0 {
		return false
	}
	key := strings.ToUpper(strings.TrimSpace(line[:idx]))
	val := strings.TrimSpace(line[idx+1:])
	switch key {
	case "NOMOR":
		if n, err := strconv.Atoi(val); err == nil && n > 0 {
			d.num = n
		}
		return true
	case "TIPE", "TIPE SOAL", "JENIS", "JENIS SOAL":
		d.typ = strings.ToUpper(val)
		return true
	case "BOBOT":
		if f, err := strconv.ParseFloat(strings.ReplaceAll(val, ",", "."), 64); err == nil && f > 0 {
			d.bobot = f
		}
		return true
	case "ACAK":
		v := strings.ToUpper(val)
		d.shuffle = v == "YA" || v == "TRUE" || v == "1" || v == "Y"
		return true
	case "LABEL":
		d.labels = nil
		for _, part := range strings.Split(val, ";") {
			if t := strings.TrimSpace(part); t != "" {
				d.labels = append(d.labels, t)
			}
		}
		return true
	}
	return false
}

// parseMetaLine membaca satu baris meta yang dapat memuat beberapa kolom,
// misalnya "Bobot: 2 | Acak: Ya | Label: HOTS; Sukar".
func (d *docItemDraft) parseMetaLine(line string) bool {
	line = strings.TrimSpace(line)
	locs := docNaturalMetaKeyRe.FindAllStringIndex(line, -1)
	if len(locs) == 0 || locs[0][0] != 0 {
		return false
	}
	parts := make([]string, 0, len(locs))
	for i, loc := range locs {
		end := len(line)
		if i+1 < len(locs) {
			end = locs[i+1][0]
		}
		part := strings.TrimSpace(line[loc[0]:end])
		part = strings.TrimSpace(strings.TrimRight(part, " |\u00b7\u2022"))
		if part != "" {
			parts = append(parts, part)
		}
	}
	if len(parts) == 0 {
		return false
	}
	for _, part := range parts {
		if !d.parseMeta(part) {
			return false
		}
	}
	return true
}

func (d *docItemDraft) inline(rest string) {
	rest = strings.TrimSpace(rest)
	if rest == "" {
		return
	}
	d.appendPara(docPara{HTML: html.EscapeString(rest), Text: rest})
}

func (d *docItemDraft) appendPara(p docPara) {
	h := strings.TrimSpace(p.HTML)
	t := strings.TrimSpace(p.Text)
	if h == "" && t == "" {
		return
	}
	if h == "" {
		h = html.EscapeString(t)
	}
	if t == "" && !strings.Contains(strings.ToLower(h), "<img") {
		return
	}
	block := "<p>" + h + "</p>"
	switch d.section {
	case "teks":
		d.textHTML = append(d.textHTML, block)
		if t != "" {
			d.textRaw = append(d.textRaw, t)
		}
	case "opsi":
		if d.optIdx >= 0 && d.optIdx < len(d.options) {
			d.options[d.optIdx].Text += block
		}
	case "relasi":
		if d.relIdx >= 0 && d.relIdx < len(d.rels) {
			d.rels[d.relIdx].Text += block
		}
	case "kunci":
		if t != "" {
			d.keyLines = append(d.keyLines, t)
		}
	case "jawaban":
		d.ansHTML = append(d.ansHTML, block)
		if t != "" {
			d.ansRaw = append(d.ansRaw, t)
		}
	}
}

func (d *docItemDraft) beginChoice(list *[]soalDocChoice, idx *int, arg string) error {
	key := strings.ToUpper(strings.TrimSpace(arg))
	if key == "" {
		key = docChoiceKey(len(*list))
	}
	if len(key) > 2 {
		return fmt.Errorf("Penanda pilihan %q tidak valid", arg)
	}
	for i := range *list {
		if (*list)[i].Key == key {
			*idx = i
			return nil
		}
	}
	if len(*list) >= 26 {
		return fmt.Errorf("Jumlah pilihan melebihi 26")
	}
	*list = append(*list, soalDocChoice{Key: key})
	*idx = len(*list) - 1
	return nil
}

// parseDocSoalItems memilih format penanda blok ([SOAL]) atau format bernomor
// yang biasa ditulis langsung di Word (1. soal / a. pilihan / Jawaban: ...).
func parseDocSoalItems(paras []docPara) ([]soalitemInput, error) {
	for _, p := range paras {
		line := strings.TrimSpace(strings.TrimPrefix(p.Text, "\ufeff"))
		if m := docMarkerRe.FindStringSubmatch(line); m != nil && strings.EqualFold(m[1], "SOAL") {
			return parseDocMarkerItems(paras)
		}
	}
	return parseDocNaturalItems(paras)
}

func parseDocNaturalItems(paras []docPara) ([]soalitemInput, error) {
	out := []soalitemInput{}
	cur := &docItemDraft{}
	flush := func() error {
		item, ok, err := cur.toInput(len(out) + 1)
		if err != nil {
			return err
		}
		if ok {
			out = append(out, item)
		}
		cur = &docItemDraft{}
		return nil
	}
	for _, p := range paras {
		line := strings.TrimSpace(strings.TrimPrefix(p.Text, "\ufeff"))
		hasImg := strings.Contains(strings.ToLower(p.HTML), "<img")
		if line == "" {
			if cur.active && hasImg {
				cur.appendPara(p)
			}
			continue
		}
		if m := docMarkerRe.FindStringSubmatch(line); m != nil && cur.active {
			kind := strings.ToUpper(m[1])
			arg := strings.ToUpper(strings.TrimSpace(m[2]))
			rest := strings.TrimSpace(m[3])
			switch kind {
			case "TEKS":
				cur.section = "teks"
				cur.inline(rest)
			case "OPSI":
				cur.section = "opsi"
				if err := cur.beginChoice(&cur.options, &cur.optIdx, arg); err != nil {
					return nil, err
				}
				cur.inline(rest)
			case "RELASI":
				cur.section = "relasi"
				if err := cur.beginChoice(&cur.rels, &cur.relIdx, arg); err != nil {
					return nil, err
				}
				cur.inline(rest)
			case "KUNCI":
				cur.section = "kunci"
				cur.inline(rest)
			case "JAWABAN":
				if cur.typ == "U" || cur.typ == "IS" {
					cur.section = "jawaban"
				} else {
					cur.section = "kunci"
				}
				cur.inline(rest)
			}
			continue
		}
		if cur.active {
			if rest, cut, ok := docNaturalAnswerLine(line); ok {
				if cur.typ == "U" || cur.typ == "IS" {
					cur.section = "jawaban"
					h := strings.TrimSpace(docStripPrefixHTML(p.HTML, utf8.RuneCountInString(line[:cut])))
					cur.appendPara(docPara{HTML: h, Text: strings.TrimSpace(rest)})
				} else {
					cur.section = "kunci"
					if rest != "" {
						cur.keyLines = append(cur.keyLines, rest)
					}
				}
				continue
			}
		}
		if cur.active && docNaturalRelationHead.MatchString(line) {
			cur.section = "relasi"
			cur.relIdx = -1
			continue
		}
		if loc := docNaturalQuestionRe.FindStringSubmatchIndex(line); loc != nil && !(cur.active && cur.section == "relasi") {
			if err := flush(); err != nil {
				return nil, err
			}
			num, _ := strconv.Atoi(line[loc[2]:loc[3]])
			prefixRunes := utf8.RuneCountInString(line)
			body := ""
			if loc[4] >= 0 {
				body = line[loc[4]:loc[5]]
				prefixRunes = utf8.RuneCountInString(line[:loc[4]])
			}
			typ := ""
			shuffle := false
			// Tipe soal dan penanda acak opsional dibaca berurutan, misal [PG][ACAK].
			for step := 0; step < 2; step++ {
				if typ == "" {
					if m := docNaturalTypeLeadRe.FindStringSubmatchIndex(body); m != nil {
						typ = docNaturalTypeMatch(body, m)
						prefixRunes += utf8.RuneCountInString(body[:m[1]])
						body = body[m[1]:]
						continue
					}
				}
				if !shuffle {
					if loc := docNaturalShuffleLeadRe.FindStringIndex(body); loc != nil {
						shuffle = true
						prefixRunes += utf8.RuneCountInString(body[:loc[1]])
						body = body[loc[1]:]
						continue
					}
				}
				break
			}
			suffixRunes := 0
			for step := 0; step < 2; step++ {
				if m := docNaturalTypeTrailRe.FindStringSubmatchIndex(body); m != nil {
					if typ == "" {
						typ = docNaturalTypeMatch(body, m)
					}
					suffixRunes += utf8.RuneCountInString(body[m[0]:])
					body = body[:m[0]]
					continue
				}
				if !shuffle {
					if loc := docNaturalShuffleTrailRe.FindStringIndex(body); loc != nil {
						shuffle = true
						suffixRunes += utf8.RuneCountInString(body[loc[0]:])
						body = body[:loc[0]]
						continue
					}
				}
				break
			}
			body = strings.TrimSpace(body)
			h := strings.TrimSpace(docStripSuffixHTML(docStripPrefixHTML(p.HTML, prefixRunes), suffixRunes))
			cur = &docItemDraft{active: true, num: num, typ: typ, section: "teks", shuffle: shuffle}
			if body != "" || strings.Contains(strings.ToLower(h), "<img") {
				cur.appendPara(docPara{HTML: h, Text: body})
			}
			continue
		}
		if cur.active && cur.section == "relasi" {
			if loc := docNaturalQuestionRe.FindStringSubmatchIndex(line); loc != nil {
				prefixRunes := utf8.RuneCountInString(line)
				body := ""
				if loc[4] >= 0 {
					body = line[loc[4]:loc[5]]
					prefixRunes = utf8.RuneCountInString(line[:loc[4]])
				}
				if err := cur.beginChoice(&cur.rels, &cur.relIdx, line[loc[2]:loc[3]]); err != nil {
					return nil, err
				}
				h := strings.TrimSpace(docStripPrefixHTML(p.HTML, prefixRunes))
				cur.appendPara(docPara{HTML: h, Text: strings.TrimSpace(body)})
				continue
			}
		}
		if cur.active && (cur.section == "teks" || cur.section == "opsi") {
			if loc := docNaturalOptionRe.FindStringSubmatchIndex(line); loc != nil {
				key := strings.ToUpper(line[loc[2]:loc[3]])
				prefixRunes := utf8.RuneCountInString(line)
				body := ""
				if loc[4] >= 0 {
					body = line[loc[4]:loc[5]]
					prefixRunes = utf8.RuneCountInString(line[:loc[4]])
				}
				cur.section = "opsi"
				if err := cur.beginChoice(&cur.options, &cur.optIdx, key); err != nil {
					return nil, err
				}
				h := strings.TrimSpace(docStripPrefixHTML(p.HTML, prefixRunes))
				cur.appendPara(docPara{HTML: h, Text: strings.TrimSpace(body)})
				continue
			}
		}
		if cur.active && cur.section == "teks" && cur.parseMetaLine(line) {
			continue
		}
		if !cur.active {
			continue
		}
		if cur.section == "" {
			cur.section = "teks"
		}
		cur.appendPara(p)
	}
	if err := flush(); err != nil {
		return nil, err
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("Tidak ada soal yang dikenali. Gunakan format bernomor (1. ... a. ... Jawaban: ...) atau penanda [SOAL], [TEKS], [OPSI A], [KUNCI], [JAWABAN], [SELESAI]")
	}
	return out, nil
}

func parseDocMarkerItems(paras []docPara) ([]soalitemInput, error) {
	out := []soalitemInput{}
	cur := &docItemDraft{}
	flush := func() error {
		item, ok, err := cur.toInput(len(out) + 1)
		if err != nil {
			return err
		}
		if ok {
			out = append(out, item)
		}
		cur = &docItemDraft{}
		return nil
	}
	for _, p := range paras {
		line := strings.TrimSpace(strings.TrimPrefix(p.Text, "\ufeff"))
		if m := docMarkerRe.FindStringSubmatch(line); m != nil {
			kind := strings.ToUpper(m[1])
			arg := strings.ToUpper(strings.TrimSpace(m[2]))
			rest := strings.TrimSpace(m[3])
			switch kind {
			case "SOAL":
				if err := flush(); err != nil {
					return nil, err
				}
				cur = &docItemDraft{active: true, section: "meta"}
			case "SELESAI":
				if err := flush(); err != nil {
					return nil, err
				}
			case "TEKS":
				if !cur.active {
					cur = &docItemDraft{active: true}
				}
				cur.section = "teks"
				cur.inline(rest)
			case "OPSI":
				if !cur.active {
					cur = &docItemDraft{active: true}
				}
				cur.section = "opsi"
				if err := cur.beginChoice(&cur.options, &cur.optIdx, arg); err != nil {
					return nil, err
				}
				cur.inline(rest)
			case "RELASI":
				if !cur.active {
					cur = &docItemDraft{active: true}
				}
				cur.section = "relasi"
				if err := cur.beginChoice(&cur.rels, &cur.relIdx, arg); err != nil {
					return nil, err
				}
				cur.inline(rest)
			case "KUNCI":
				if !cur.active {
					cur = &docItemDraft{active: true}
				}
				cur.section = "kunci"
				cur.inline(rest)
			case "JAWABAN":
				if !cur.active {
					cur = &docItemDraft{active: true}
				}
				cur.section = "jawaban"
				cur.inline(rest)
			}
			continue
		}
		if !cur.active {
			continue
		}
		if cur.section == "" || cur.section == "meta" {
			cur.parseMeta(line)
			continue
		}
		cur.appendPara(p)
	}
	if err := flush(); err != nil {
		return nil, err
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("Tidak ada soal yang dikenali. Gunakan penanda [SOAL], [TEKS], [OPSI A], [KUNCI], [JAWABAN], [SELESAI] atau unduh template Word terlebih dahulu")
	}
	return out, nil
}

func nonNilChoices(c []soalDocChoice) []soalDocChoice {
	if c == nil {
		return []soalDocChoice{}
	}
	return c
}

func docNaturalTypeMatch(s string, loc []int) string {
	for i := 2; i+1 < len(loc); i += 2 {
		if loc[i] >= 0 && loc[i+1] > loc[i] {
			return strings.ToUpper(s[loc[i]:loc[i+1]])
		}
	}
	return ""
}

func docNaturalAnswerLine(line string) (string, int, bool) {
	if loc := docNaturalAnswerRe.FindStringSubmatchIndex(line); loc != nil {
		return strings.TrimSpace(line[loc[2]:loc[3]]), loc[2], true
	}
	if docNaturalAnswerOnlyRe.MatchString(line) {
		return "", len(line), true
	}
	return "", 0, false
}

type docHTMLAtom struct {
	raw     string
	visible rune
}

// docHTMLAtoms memecah HTML menjadi potongan tag (tanpa lebar) dan karakter
// terlihat, sehingga label nomor/huruf dapat dipotong tanpa merusak format.
func docHTMLAtoms(s string) []docHTMLAtom {
	atoms := make([]docHTMLAtom, 0, len(s))
	for i := 0; i < len(s); {
		if s[i] == '<' {
			if j := strings.IndexByte(s[i:], '>'); j >= 0 {
				raw := s[i : i+j+1]
				vis := rune(0)
				if strings.HasPrefix(strings.ToLower(raw), "<br") {
					vis = '\n'
				}
				atoms = append(atoms, docHTMLAtom{raw: raw, visible: vis})
				i += j + 1
				continue
			}
		}
		if s[i] == '&' {
			if j := strings.IndexByte(s[i:], ';'); j > 1 && j <= 12 {
				ent := s[i : i+j+1]
				if unesc := html.UnescapeString(ent); unesc != ent {
					if rs := []rune(unesc); len(rs) == 1 {
						atoms = append(atoms, docHTMLAtom{raw: ent, visible: rs[0]})
						i += j + 1
						continue
					}
				}
			}
		}
		r, size := utf8.DecodeRuneInString(s[i:])
		atoms = append(atoms, docHTMLAtom{raw: s[i : i+size], visible: r})
		i += size
	}
	return atoms
}

func docStripPrefixHTML(s string, n int) string {
	if n <= 0 || s == "" {
		return s
	}
	var sb strings.Builder
	for _, a := range docHTMLAtoms(s) {
		if a.visible != 0 && n > 0 {
			n--
			continue
		}
		sb.WriteString(a.raw)
	}
	return sb.String()
}

func docStripSuffixHTML(s string, n int) string {
	if n <= 0 || s == "" {
		return s
	}
	atoms := docHTMLAtoms(s)
	drop := make([]bool, len(atoms))
	for i := len(atoms) - 1; i >= 0 && n > 0; i-- {
		if atoms[i].visible != 0 {
			drop[i] = true
			n--
		}
	}
	var sb strings.Builder
	for i, a := range atoms {
		if !drop[i] {
			sb.WriteString(a.raw)
		}
	}
	return sb.String()
}

func parseDocKunci(typ string, lines []string, options, rels []soalDocChoice) map[string]any {
	raw := strings.Join(lines, "\n")
	out := map[string]any{}
	optKeys := map[string]bool{}
	for _, o := range options {
		optKeys[strings.ToUpper(o.Key)] = true
	}
	relKeys := map[string]bool{}
	for _, o := range rels {
		relKeys[strings.ToUpper(o.Key)] = true
	}
	if typ == "JD" {
		for _, m := range docJdPairRe.FindAllStringSubmatch(raw, -1) {
			k, v := strings.ToUpper(m[1]), strings.ToUpper(m[2])
			if optKeys[k] && relKeys[v] {
				out[k] = v
			}
		}
		return out
	}
	if typ == "BS" {
		matched := false
		for _, m := range docNaturalBSKeyPairRe.FindAllStringSubmatch(raw, -1) {
			k := strings.ToUpper(m[1])
			if !optKeys[k] {
				continue
			}
			v := strings.ToLower(m[2])
			out[k] = v == "benar" || v == "true" || v == "b"
			matched = true
		}
		if matched {
			for _, o := range options {
				k := strings.ToUpper(o.Key)
				if _, ok := out[k]; !ok {
					out[k] = false
				}
			}
			return out
		}
	}
	for _, tok := range strings.FieldsFunc(raw, func(r rune) bool {
		return !((r >= 'A' && r <= 'Z') || (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9'))
	}) {
		k := strings.ToUpper(tok)
		if optKeys[k] {
			out[k] = true
			continue
		}
		if len(tok) > 1 {
			all := true
			for _, r := range strings.ToUpper(tok) {
				if !optKeys[string(r)] {
					all = false
					break
				}
			}
			if all {
				for _, r := range strings.ToUpper(tok) {
					out[string(r)] = true
				}
			}
		}
	}
	if typ == "PG" && len(out) > 0 {
		for _, o := range options {
			k := strings.ToUpper(o.Key)
			if v, ok := out[k]; ok && v == true {
				return map[string]any{k: true}
			}
		}
	}
	if typ == "BS" {
		for _, o := range options {
			k := strings.ToUpper(o.Key)
			if _, ok := out[k]; !ok {
				out[k] = false
			}
		}
	}
	return out
}

func (d *docItemDraft) toInput(fallbackNum int) (soalitemInput, bool, error) {
	var zero soalitemInput
	if !d.active {
		return zero, false, nil
	}
	text := strings.Join(d.textHTML, "")
	plain := strings.TrimSpace(strings.Join(d.textRaw, " "))
	hasImg := strings.Contains(strings.ToLower(text), "<img")
	if plain == "" && !hasImg {
		if len(d.options) == 0 && len(d.rels) == 0 && len(d.keyLines) == 0 && len(d.ansHTML) == 0 {
			return zero, false, nil
		}
		return zero, false, fmt.Errorf("Soal nomor %d belum memiliki teks pertanyaan", fallbackNum)
	}
	typ := strings.ToUpper(strings.TrimSpace(d.typ))
	if typ == "" {
		typ = "PG"
	}
	if !soalitemTypeValid(typ) {
		return zero, false, fmt.Errorf("Tipe soal %q pada nomor %d tidak dikenal (gunakan PG, PGK, BS, JD, U, atau IS)", d.typ, fallbackNum)
	}
	num := d.num
	if num <= 0 {
		num = fallbackNum
	}
	bobot := d.bobot
	if bobot <= 0 {
		bobot = 1
	}
	corr := map[string]any{}
	if len(d.keyLines) > 0 {
		corr = parseDocKunci(typ, d.keyLines, d.options, d.rels)
	}
	switch typ {
	case "PG", "PGK", "BS":
		if len(d.options) < 2 {
			return zero, false, fmt.Errorf("Soal nomor %d membutuhkan minimal 2 opsi jawaban", num)
		}
		if typ != "BS" && len(corr) == 0 {
			return zero, false, fmt.Errorf("Soal nomor %d belum memiliki kunci jawaban pada bagian [KUNCI]", num)
		}
	case "JD":
		if len(d.options) == 0 || len(d.rels) == 0 {
			return zero, false, fmt.Errorf("Soal menjodohkan nomor %d membutuhkan [OPSI] dan [RELASI]", num)
		}
		if len(corr) == 0 {
			return zero, false, fmt.Errorf("Soal menjodohkan nomor %d belum memiliki pasangan kunci (contoh: A=B; C=D)", num)
		}
	}
	optJSON, _ := json.Marshal(nonNilChoices(d.options))
	relJSON, _ := json.Marshal(nonNilChoices(d.rels))
	corrJSON, _ := json.Marshal(corr)
	labelsJSON := []byte("[]")
	if len(d.labels) > 0 {
		labelsJSON, _ = json.Marshal(d.labels)
	}
	answerRaw := json.RawMessage("null")
	if typ == "U" {
		if ans := strings.TrimSpace(strings.Join(d.ansHTML, "")); ans != "" {
			if b, err := json.Marshal(ans); err == nil {
				answerRaw = b
			}
		}
	} else if typ == "IS" {
		if ans := strings.TrimSpace(strings.Join(d.ansRaw, "\n")); ans != "" {
			if b, err := json.Marshal(ans); err == nil {
				answerRaw = b
			}
		}
	}
	n := soalitemInt(num)
	bf := soalitemFloat(bobot)
	sh := d.shuffle
	return soalitemInput{
		Type:      typ,
		Num:       &n,
		Text:      &text,
		Bobot:     &bf,
		Options:   optJSON,
		Corrects:  corrJSON,
		Relations: relJSON,
		Labels:    labelsJSON,
		Assets:    json.RawMessage("[]"),
		Shuffle:   &sh,
		Answer:    answerRaw,
	}, true, nil
}

// ------------------------------------------------- gambar data-URI -> aset --

const (
	docAssetMaxBytes = 5 << 20
	docAssetMaxTotal = 24 << 20
)

var (
	docImgTagRe = regexp.MustCompile(`(?is)<img\b[^>]*>`)
	docSrcRe    = regexp.MustCompile(`(?is)\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')`)
)

type docAssetCollector struct {
	soalID  string
	seen    map[string]bool
	total   int64
	perItem [][]map[string]string
	cur     int
}

func (c *docAssetCollector) rewrite(s string) (string, error) {
	if c == nil || !strings.Contains(strings.ToLower(s), "<img") {
		return s, nil
	}
	var sb strings.Builder
	last := 0
	for _, loc := range docImgTagRe.FindAllStringIndex(s, -1) {
		sb.WriteString(s[last:loc[0]])
		tag, err := c.rewriteTag(s[loc[0]:loc[1]])
		if err != nil {
			return "", err
		}
		sb.WriteString(tag)
		last = loc[1]
	}
	sb.WriteString(s[last:])
	return sb.String(), nil
}

func (c *docAssetCollector) rewriteTag(tag string) (string, error) {
	m := docSrcRe.FindStringSubmatchIndex(tag)
	if m == nil {
		return tag, nil
	}
	start, end := m[2], m[3]
	if start < 0 {
		start, end = m[4], m[5]
	}
	if start < 0 {
		return tag, nil
	}
	val := strings.TrimSpace(tag[start:end])
	lower := strings.ToLower(val)
	if !strings.HasPrefix(lower, "data:image/") {
		return tag, nil
	}
	comma := strings.Index(lower, ";base64,")
	if comma < 0 {
		return "", nil
	}
	mime := lower[len("data:"):comma]
	b64 := strings.TrimSpace(val[comma+len(";base64,"):])
	if b64 == "" {
		return "", nil
	}
	data, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		if d2, e2 := base64.RawStdEncoding.DecodeString(strings.TrimRight(b64, "=")); e2 == nil {
			data = d2
		} else {
			return "", nil
		}
	}
	ext := docExtFromMagic(data)
	if ext == "" {
		return "", nil
	}
	if (mime == "image/png" && ext != "png") || ((mime == "image/jpeg" || mime == "image/jpg") && ext != "jpeg") || (mime == "image/gif" && ext != "gif") || (mime == "image/webp" && ext != "webp") {
		return "", nil
	}
	if len(data) > docAssetMaxBytes {
		return "", fmt.Errorf("Ukuran gambar melebihi batas %d MB", docAssetMaxBytes>>20)
	}
	c.total += int64(len(data))
	if c.total > docAssetMaxTotal {
		return "", fmt.Errorf("Total ukuran gambar melebihi batas %d MB", docAssetMaxTotal>>20)
	}
	sum := sha256.Sum256(data)
	name := "/assets/" + c.soalID + "/" + hex.EncodeToString(sum[:16]) + "." + ext
	if !c.seen[name] {
		c.seen[name] = true
		c.perItem[c.cur] = append(c.perItem[c.cur], map[string]string{
			"filename":   name,
			"base64Data": base64.StdEncoding.EncodeToString(data),
		})
	}
	return tag[:start] + name + tag[end:], nil
}

func (c *docAssetCollector) rewriteChoices(raw json.RawMessage) (json.RawMessage, error) {
	if len(raw) == 0 || string(raw) == "null" {
		return raw, nil
	}
	var arr []map[string]any
	if json.Unmarshal(raw, &arr) != nil {
		return raw, nil
	}
	changed := false
	for _, m := range arr {
		if t, ok := m["text"].(string); ok && strings.Contains(strings.ToLower(t), "<img") {
			v, err := c.rewrite(t)
			if err != nil {
				return nil, err
			}
			if v != t {
				m["text"] = v
				changed = true
			}
		}
	}
	if !changed {
		return raw, nil
	}
	b, err := json.Marshal(arr)
	if err != nil {
		return nil, err
	}
	return b, nil
}

func soalDocCollectAssets(soalID string, items []soalitemInput) ([]soalitemInput, error) {
	c := &docAssetCollector{
		soalID:  soalID,
		seen:    map[string]bool{},
		perItem: make([][]map[string]string, len(items)),
	}
	for i := range items {
		c.cur = i
		it := &items[i]
		if it.Text != nil {
			v, err := c.rewrite(*it.Text)
			if err != nil {
				return nil, err
			}
			it.Text = &v
		}
		if v, err := c.rewriteChoices(it.Options); err != nil {
			return nil, err
		} else {
			it.Options = v
		}
		if v, err := c.rewriteChoices(it.Relations); err != nil {
			return nil, err
		} else {
			it.Relations = v
		}
		if strings.EqualFold(it.Type, "U") {
			var s string
			if json.Unmarshal(it.Answer, &s) == nil && strings.Contains(strings.ToLower(s), "<img") {
				v, err := c.rewrite(s)
				if err != nil {
					return nil, err
				}
				if b, e := json.Marshal(v); e == nil {
					it.Answer = b
				}
			}
		}
		if len(c.perItem[i]) > 0 {
			b, err := json.Marshal(c.perItem[i])
			if err != nil {
				return nil, err
			}
			it.Assets = b
		}
	}
	return items, nil
}
