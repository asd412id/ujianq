package etl

import (
	"strings"
	"testing"
	"time"
)

func TestParseSourceLocation(t *testing.T) {
	loc, err := parseSourceLocation("+08:00")
	if err != nil {
		t.Fatal(err)
	}
	if _, off := time.Date(2026, 1, 1, 0, 0, 0, 0, loc).Zone(); off != 8*3600 {
		t.Fatalf("offset = %d, want 28800", off)
	}
	if _, err := parseSourceLocation("+25:00"); err == nil {
		t.Fatal("expected invalid offset error")
	}
	if loc, err := parseSourceLocation("UTC"); err != nil || loc != time.UTC {
		t.Fatalf("UTC location: %v %v", loc, err)
	}
}

func TestDecodeTimestampConvertsSourceZoneToUTC(t *testing.T) {
	loc, _ := parseSourceLocation("+08:00")
	d := &rowDecoder{loc: loc}
	for _, tc := range []struct {
		raw    string
		micros int
	}{
		{"2026-12-21 10:00:00.123456", 123456000},
		{"2026-12-21 10:00:00", 0},
		{"2026-12-21T10:00:00.123456", 123456000},
	} {
		v, err := d.decodeValue(tsCol("createdAt", true), []byte(tc.raw))
		if err != nil {
			t.Fatalf("%s: %v", tc.raw, err)
		}
		got := v.(time.Time)
		want := time.Date(2026, 12, 21, 2, 0, 0, tc.micros, time.UTC)
		if !got.Equal(want) {
			t.Fatalf("%s: got %s, want %s", tc.raw, got, want)
		}
	}
	for _, raw := range []string{"0000-00-00 00:00:00", "not-a-date", ""} {
		if _, err := d.decodeValue(tsCol("createdAt", true), []byte(raw)); err == nil {
			t.Fatalf("%q should be rejected", raw)
		}
	}
	if v, err := d.decodeValue(tsCol("start", false), nil); err != nil || v != nil {
		t.Fatalf("nullable timestamp: %v %v", v, err)
	}
}

func TestNormalizeUUID(t *testing.T) {
	got, err := normalizeUUID(" 550E8400-E29B-41D4-A716-446655440000 ")
	if err != nil || got != "550e8400-e29b-41d4-a716-446655440000" {
		t.Fatalf("got %q, %v", got, err)
	}
	for _, bad := range []string{
		"",
		"550e8400e29b41d4a716446655440000",
		"550e8400-e29b-41d4-a716-44665544000g",
		"550e8400-e29b-41d4-a716-446655440000\xff",
		"550e8400_e29b-41d4-a716-446655440000",
	} {
		if _, err := normalizeUUID(bad); err == nil {
			t.Fatalf("%q should be rejected", bad)
		}
	}
}

func TestDecodeBoolean(t *testing.T) {
	for _, tc := range []struct {
		raw  any
		want bool
	}{
		{[]byte("1"), true},
		{[]byte("0"), false},
		{[]byte{1}, true},
		{[]byte{0}, false},
		{[]byte("true"), true},
		{[]byte("FALSE"), false},
		{int64(1), true},
	} {
		v, err := rawBool(tc.raw)
		if err != nil || v != tc.want {
			t.Fatalf("%#v: got %v, %v", tc.raw, v, err)
		}
	}
	for _, bad := range []any{[]byte("2"), []byte{2}, int64(2), []byte("yes"), []byte("")} {
		if _, err := rawBool(bad); err == nil {
			t.Fatalf("%#v should be rejected", bad)
		}
	}
}

func TestDecodeIntegerRangesAndFloat(t *testing.T) {
	loc := time.UTC
	d := &rowDecoder{loc: loc}
	if _, err := d.decodeValue(int2Col("duration", false), []byte("32767")); err != nil {
		t.Fatalf("max smallint rejected: %v", err)
	}
	if _, err := d.decodeValue(int2Col("duration", false), []byte("32768")); err == nil {
		t.Fatal("out-of-range smallint accepted")
	}
	if _, err := d.decodeValue(int4Col("num", true), []byte("-2147483648")); err != nil {
		t.Fatalf("min integer rejected: %v", err)
	}
	if _, err := d.decodeValue(int8Col("maxStorageBytes", true), []byte("9007199254740993")); err != nil {
		t.Fatalf("bigint rejected: %v", err)
	}
	f, err := d.decodeValue(float8Col("bobot", true), []byte("0.30000000000000004"))
	if err != nil || f.(float64) != 0.30000000000000004 {
		t.Fatalf("float: %v %v", f, err)
	}
	for _, raw := range []string{"NaN", "Inf", "+Inf"} {
		if _, err := d.decodeValue(float8Col("bobot", true), []byte(raw)); err == nil {
			t.Fatalf("%s should be rejected", raw)
		}
	}
}

func TestDecodeTextValidation(t *testing.T) {
	loc := time.UTC
	d := &rowDecoder{loc: loc}
	if _, err := d.decodeValue(textCol("text", true), []byte("halo \xff dunia")); err == nil || !strings.Contains(err.Error(), "0xff") {
		t.Fatalf("invalid UTF-8 error: %v", err)
	}
	if _, err := d.decodeValue(textCol("text", true), []byte("a\x00b")); err == nil {
		t.Fatal("NUL byte accepted")
	}
	// varchar(3) counts characters (runes), like PostgreSQL, not bytes.
	if _, err := d.decodeValue(varcharCol("type", 3, true), []byte("😀😀😀")); err != nil {
		t.Fatalf("3 emoji should fit varchar(3): %v", err)
	}
	if _, err := d.decodeValue(varcharCol("type", 2, true), []byte("😀😀😀")); err == nil {
		t.Fatal("4-char value accepted in varchar(2)")
	}
	if _, err := d.decodeValue(textCol("text", false), nil); err != nil {
		t.Fatal(err)
	}
	if _, err := d.decodeValue(textCol("text", true), nil); err == nil {
		t.Fatal("NULL accepted for NOT NULL column")
	}
}

func TestChecksumCanonicalAndDeterministic(t *testing.T) {
	loc, _ := parseSourceLocation("+08:00")
	d := &rowDecoder{loc: loc}
	tbl := tableSpec{
		name: "t",
		pk:   []string{"id"},
		cols: []column{
			uuidCol("id", true),
			int2Col("n", true),
			float8Col("f", true),
			boolCol("b", true),
			tsCol("at", true),
			textCol("text", false),
		},
	}
	raw := []any{
		[]byte("550E8400-E29B-41D4-A716-446655440000"),
		[]byte("7"),
		[]byte("0.5"),
		[]byte("1"),
		[]byte("2026-12-21 10:00:00.123456"),
		nil,
	}
	vals, err := d.decodeTableRow(&tbl, raw, 1)
	if err != nil {
		t.Fatal(err)
	}
	c1 := newChecksum()
	if err := c1.addRow(tbl.cols, vals); err != nil {
		t.Fatal(err)
	}
	c2 := newChecksum()
	if err := c2.addRow(tbl.cols, vals); err != nil {
		t.Fatal(err)
	}
	if c1.hex() != c2.hex() {
		t.Fatal("checksum is not deterministic")
	}

	// Target representation: lowercase uuid text, typed values, UTC timezone.
	targetVals := []any{
		"550e8400-e29b-41d4-a716-446655440000",
		int16(7),
		float64(0.5),
		true,
		time.Date(2026, 12, 21, 2, 0, 0, 123456000, time.UTC),
		nil,
	}
	tv := make([]any, len(targetVals))
	for i, col := range tbl.cols {
		v, err := normalizeTargetValue(col, targetVals[i])
		if err != nil {
			t.Fatal(err)
		}
		tv[i] = v
	}
	c3 := newChecksum()
	if err := c3.addRow(tbl.cols, tv); err != nil {
		t.Fatal(err)
	}
	if c3.hex() != c1.hex() {
		t.Fatalf("source and target checksums differ: %s vs %s", c1.hex(), c3.hex())
	}

	// Any value change must change the checksum.
	changed := append([]any(nil), vals...)
	changed[5] = "x"
	c4 := newChecksum()
	if err := c4.addRow(tbl.cols, changed); err != nil {
		t.Fatal(err)
	}
	if c4.hex() == c1.hex() {
		t.Fatal("checksum did not change when a value changed")
	}

	// Changing row order changes the rolling checksum.
	c5 := newChecksum()
	if err := c5.addRow(tbl.cols, changed); err != nil {
		t.Fatal(err)
	}
	if err := c5.addRow(tbl.cols, vals); err != nil {
		t.Fatal(err)
	}
	c6 := newChecksum()
	if err := c6.addRow(tbl.cols, vals); err != nil {
		t.Fatal(err)
	}
	if err := c6.addRow(tbl.cols, changed); err != nil {
		t.Fatal(err)
	}
	if c5.hex() == c6.hex() {
		t.Fatal("checksum must depend on row order")
	}
}

func TestTableSpecsAreConsistent(t *testing.T) {
	if len(tables) != 16 {
		t.Fatalf("expected 16 tables, got %d", len(tables))
	}
	seen := make(map[string]bool, len(tables))
	for _, tbl := range tables {
		if seen[tbl.name] {
			t.Fatalf("duplicate table %s", tbl.name)
		}
		seen[tbl.name] = true
		if len(tbl.pk) == 0 {
			t.Fatalf("%s has no primary key", tbl.name)
		}
		colNames := make(map[string]bool, len(tbl.cols))
		for _, c := range tbl.cols {
			if colNames[c.name] {
				t.Fatalf("%s has duplicate column %s", tbl.name, c.name)
			}
			colNames[c.name] = true
			if c.kind == kindVarchar && c.maxChars <= 0 {
				t.Fatalf("%s.%s varchar without maxChars", tbl.name, c.name)
			}
		}
		for _, pk := range tbl.pk {
			if !colNames[pk] {
				t.Fatalf("%s primary key %s is not a column", tbl.name, pk)
			}
		}
		if !strings.Contains(sourceSelect(&tbl), "ORDER BY") || !strings.Contains(targetSelect(&tbl), "ORDER BY") {
			t.Fatalf("%s selects must be ordered deterministically", tbl.name)
		}
	}
}

func TestDecodeErrorMentionsPrimaryKey(t *testing.T) {
	loc := time.UTC
	d := &rowDecoder{loc: loc}
	tbl := tableSpec{
		name: "sekolahs",
		pk:   []string{"id"},
		cols: []column{uuidCol("id", true), tsCol("createdAt", true)},
	}
	_, err := d.decodeTableRow(&tbl, []any{[]byte("550e8400-e29b-41d4-a716-446655440000"), []byte("0000-00-00 00:00:00")}, 3)
	if err == nil {
		t.Fatal("expected error")
	}
	for _, want := range []string{"sekolahs row 3", "id=550e8400", "createdAt"} {
		if !strings.Contains(err.Error(), want) {
			t.Fatalf("error %q does not contain %q", err.Error(), want)
		}
	}
}
