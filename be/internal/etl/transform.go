package etl

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"hash"
	"math"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// parseSourceLocation interprets the old Sequelize DB_TIMEZONE setting, which
// is normally a fixed offset such as "+08:00". IANA names are accepted too.
func parseSourceLocation(spec string) (*time.Location, error) {
	s := strings.TrimSpace(spec)
	if s == "" {
		return nil, fmt.Errorf("source timezone is empty")
	}
	if s == "UTC" || s == "Z" {
		return time.UTC, nil
	}
	if s[0] == '+' || s[0] == '-' {
		layout := "-07:00"
		if len(s) == 5 && s[2] != ':' {
			layout = "-0700"
		}
		t, err := time.Parse(layout, s)
		if err != nil {
			return nil, fmt.Errorf("invalid source timezone offset %q", spec)
		}
		_, offset := t.Zone()
		return time.FixedZone(spec, offset), nil
	}
	loc, err := time.LoadLocation(s)
	if err != nil {
		return nil, fmt.Errorf("invalid source timezone %q: %w", spec, err)
	}
	return loc, nil
}

type rowDecoder struct {
	loc *time.Location
}

func (d *rowDecoder) decodeTableRow(t *tableSpec, raw []any, rowNum int64) ([]any, error) {
	vals := make([]any, len(t.cols))
	for i, col := range t.cols {
		v, err := d.decodeValue(col, raw[i])
		if err != nil {
			return nil, fmt.Errorf("%s row %d (pk %s) column %s: %w", t.name, rowNum, rawPKLabel(t, raw), col.name, err)
		}
		vals[i] = v
	}
	return vals, nil
}

func rawPKLabel(t *tableSpec, raw []any) string {
	parts := make([]string, 0, len(t.pk))
	for _, pk := range t.pk {
		_, idx, ok := t.column(pk)
		if !ok {
			continue
		}
		v := "-"
		if raw[idx] != nil {
			v = truncate(strings.TrimSpace(rawDisplay(raw[idx])), 64)
		}
		parts = append(parts, pk+"="+v)
	}
	return strings.Join(parts, ",")
}

func rawDisplay(v any) string {
	switch x := v.(type) {
	case []byte:
		return string(x)
	case string:
		return x
	default:
		return fmt.Sprint(x)
	}
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max] + "..."
}

func (d *rowDecoder) decodeValue(col column, raw any) (any, error) {
	if raw == nil {
		if col.notNull {
			return nil, fmt.Errorf("NULL in NOT NULL column")
		}
		return nil, nil
	}
	switch col.kind {
	case kindUUID:
		s, err := rawText(raw)
		if err != nil {
			return nil, err
		}
		return normalizeUUID(s)
	case kindText:
		s, err := rawText(raw)
		if err != nil {
			return nil, err
		}
		if err := validatePostgresText(s); err != nil {
			return nil, err
		}
		return s, nil
	case kindVarchar:
		s, err := rawText(raw)
		if err != nil {
			return nil, err
		}
		if err := validatePostgresText(s); err != nil {
			return nil, err
		}
		if n := utf8.RuneCountInString(s); n > col.maxChars {
			return nil, fmt.Errorf("length %d exceeds varchar(%d)", n, col.maxChars)
		}
		return s, nil
	case kindBool:
		return rawBool(raw)
	case kindInt2:
		n, err := rawInt(raw)
		if err != nil {
			return nil, err
		}
		if n < math.MinInt16 || n > math.MaxInt16 {
			return nil, fmt.Errorf("integer %d out of smallint range", n)
		}
		return int16(n), nil
	case kindInt4:
		n, err := rawInt(raw)
		if err != nil {
			return nil, err
		}
		if n < math.MinInt32 || n > math.MaxInt32 {
			return nil, fmt.Errorf("integer %d out of integer range", n)
		}
		return int32(n), nil
	case kindInt8:
		n, err := rawInt(raw)
		if err != nil {
			return nil, err
		}
		return n, nil
	case kindFloat8:
		return rawFloat(raw)
	case kindTimestamp:
		return d.rawTimestamp(raw)
	default:
		return nil, fmt.Errorf("unknown column kind %d", col.kind)
	}
}

func rawText(v any) (string, error) {
	switch x := v.(type) {
	case []byte:
		return string(x), nil
	case string:
		return x, nil
	default:
		return "", fmt.Errorf("unexpected text value type %T", v)
	}
}

func normalizeUUID(s string) (string, error) {
	s = strings.TrimSpace(s)
	if len(s) != 36 {
		return "", fmt.Errorf("invalid UUID %q: length %d, want 36", truncate(s, 64), len(s))
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if i == 8 || i == 13 || i == 18 || i == 23 {
			if c != '-' {
				return "", fmt.Errorf("invalid UUID %q: missing dash at %d", s, i)
			}
			continue
		}
		if !isHexDigit(c) {
			return "", fmt.Errorf("invalid UUID %q: byte 0x%02x at %d", s, c, i)
		}
	}
	return strings.ToLower(s), nil
}

func isHexDigit(c byte) bool {
	return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')
}

// validatePostgresText rejects values PostgreSQL cannot store in a UTF8
// database: invalid UTF-8 (for example a stray 0xFF byte) and NUL bytes.
func validatePostgresText(s string) error {
	if !utf8.ValidString(s) {
		for i := 0; i < len(s); {
			r, size := utf8.DecodeRuneInString(s[i:])
			if r == utf8.RuneError && size == 1 {
				return fmt.Errorf("invalid UTF-8 byte 0x%02x at offset %d", s[i], i)
			}
			i += size
		}
		return fmt.Errorf("invalid UTF-8 text")
	}
	if i := strings.IndexByte(s, 0); i >= 0 {
		return fmt.Errorf("contains NUL byte at offset %d", i)
	}
	return nil
}

func rawBool(v any) (bool, error) {
	switch x := v.(type) {
	case bool:
		return x, nil
	case []byte:
		// Binary protocol TINYINT(1) is a single 0x00/0x01 byte; text protocol is "0"/"1".
		if len(x) == 1 && x[0] <= 1 {
			return x[0] == 1, nil
		}
		return parseBoolText(string(x))
	case string:
		return parseBoolText(x)
	case int64:
		if x == 0 || x == 1 {
			return x == 1, nil
		}
		return false, fmt.Errorf("invalid boolean value %d", x)
	default:
		return false, fmt.Errorf("unexpected boolean value type %T", v)
	}
}

func parseBoolText(s string) (bool, error) {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "0", "false", "f":
		return false, nil
	case "1", "true", "t":
		return true, nil
	default:
		return false, fmt.Errorf("invalid boolean value %q", s)
	}
}

func rawInt(v any) (int64, error) {
	var n int64
	switch x := v.(type) {
	case []byte:
		parsed, err := strconv.ParseInt(strings.TrimSpace(string(x)), 10, 64)
		if err != nil {
			return 0, fmt.Errorf("invalid integer %q", truncate(string(x), 64))
		}
		n = parsed
	case string:
		parsed, err := strconv.ParseInt(strings.TrimSpace(x), 10, 64)
		if err != nil {
			return 0, fmt.Errorf("invalid integer %q", truncate(x, 64))
		}
		n = parsed
	case int64:
		n = x
	case int32:
		n = int64(x)
	case int16:
		n = int64(x)
	case int:
		n = int64(x)
	default:
		return 0, fmt.Errorf("unexpected integer value type %T", v)
	}
	return n, nil
}

func rawFloat(v any) (float64, error) {
	var f float64
	switch x := v.(type) {
	case []byte:
		parsed, err := strconv.ParseFloat(strings.TrimSpace(string(x)), 64)
		if err != nil {
			return 0, fmt.Errorf("invalid float %q", truncate(string(x), 64))
		}
		f = parsed
	case string:
		parsed, err := strconv.ParseFloat(strings.TrimSpace(x), 64)
		if err != nil {
			return 0, fmt.Errorf("invalid float %q", truncate(x, 64))
		}
		f = parsed
	case float64:
		f = x
	case int64:
		f = float64(x)
	default:
		return 0, fmt.Errorf("unexpected float value type %T", v)
	}
	if math.IsNaN(f) || math.IsInf(f, 0) {
		return 0, fmt.Errorf("non-finite float %v", f)
	}
	return f, nil
}

func (d *rowDecoder) rawTimestamp(raw any) (time.Time, error) {
	switch x := raw.(type) {
	case time.Time:
		return x.UTC(), nil
	case []byte:
		return d.parseTimestamp(string(x))
	case string:
		return d.parseTimestamp(x)
	default:
		return time.Time{}, fmt.Errorf("unexpected timestamp value type %T", raw)
	}
}

func (d *rowDecoder) parseTimestamp(s string) (time.Time, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return time.Time{}, fmt.Errorf("empty timestamp")
	}
	if strings.HasPrefix(s, "0000-00-00") {
		return time.Time{}, fmt.Errorf("invalid zero date %q", s)
	}
	// Sequelize stores DATETIME in the configured timezone without an offset.
	locLayouts := []string{
		"2006-01-02 15:04:05.999999999",
		"2006-01-02 15:04:05",
		"2006-01-02T15:04:05.999999999",
		"2006-01-02T15:04:05",
	}
	for _, layout := range locLayouts {
		if t, err := time.ParseInLocation(layout, s, d.loc); err == nil {
			return t.UTC(), nil
		}
	}
	// Also accept an explicit offset if a source view exposes one.
	for _, layout := range []string{
		time.RFC3339Nano,
		"2006-01-02 15:04:05.999999999Z07:00",
		"2006-01-02 15:04:05Z07:00",
	} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UTC(), nil
		}
	}
	return time.Time{}, fmt.Errorf("invalid timestamp %q", truncate(s, 64))
}

const canonicalTimeLayout = "2006-01-02T15:04:05.000000Z"

// canonicalRow produces a deterministic, type-aware byte encoding of a row.
// Source (after transformation) and target (after normalization) rows must
// produce identical bytes for the checksum comparison to succeed.
func canonicalRow(cols []column, vals []any) ([]byte, error) {
	var buf bytes.Buffer
	var lenBuf [4]byte
	for i, col := range cols {
		if i >= len(vals) {
			return nil, fmt.Errorf("row has %d values for %d columns", len(vals), len(cols))
		}
		v := vals[i]
		if v == nil {
			buf.WriteByte(0)
			continue
		}
		buf.WriteByte(1)
		var s string
		switch col.kind {
		case kindUUID, kindText, kindVarchar:
			str, ok := v.(string)
			if !ok {
				return nil, fmt.Errorf("column %s: expected string, got %T", col.name, v)
			}
			s = str
		case kindInt2:
			n, ok := v.(int16)
			if !ok {
				return nil, fmt.Errorf("column %s: expected int16, got %T", col.name, v)
			}
			s = strconv.FormatInt(int64(n), 10)
		case kindInt4:
			n, ok := v.(int32)
			if !ok {
				return nil, fmt.Errorf("column %s: expected int32, got %T", col.name, v)
			}
			s = strconv.FormatInt(int64(n), 10)
		case kindInt8:
			n, ok := v.(int64)
			if !ok {
				return nil, fmt.Errorf("column %s: expected int64, got %T", col.name, v)
			}
			s = strconv.FormatInt(n, 10)
		case kindFloat8:
			f, ok := v.(float64)
			if !ok {
				return nil, fmt.Errorf("column %s: expected float64, got %T", col.name, v)
			}
			s = strconv.FormatFloat(f, 'g', -1, 64)
		case kindBool:
			b, ok := v.(bool)
			if !ok {
				return nil, fmt.Errorf("column %s: expected bool, got %T", col.name, v)
			}
			if b {
				s = "1"
			} else {
				s = "0"
			}
		case kindTimestamp:
			t, ok := v.(time.Time)
			if !ok {
				return nil, fmt.Errorf("column %s: expected time.Time, got %T", col.name, v)
			}
			s = t.UTC().Truncate(time.Microsecond).Format(canonicalTimeLayout)
		default:
			return nil, fmt.Errorf("column %s: unknown kind %d", col.name, col.kind)
		}
		binary.BigEndian.PutUint32(lenBuf[:], uint32(len(s)))
		buf.Write(lenBuf[:])
		buf.WriteString(s)
	}
	return buf.Bytes(), nil
}

type checksum struct {
	h hash.Hash
}

func newChecksum() *checksum {
	return &checksum{h: sha256.New()}
}

func (c *checksum) addRow(cols []column, vals []any) error {
	rowBytes, err := canonicalRow(cols, vals)
	if err != nil {
		return err
	}
	sum := sha256.Sum256(rowBytes)
	c.h.Write(sum[:])
	return nil
}

func (c *checksum) hex() string {
	return hex.EncodeToString(c.h.Sum(nil))
}

// normalizeTargetValue converts a pgx scan value back into the same typed
// representation produced by the source decoder.
func normalizeTargetValue(col column, v any) (any, error) {
	if v == nil {
		if col.notNull {
			return nil, fmt.Errorf("NULL in NOT NULL column")
		}
		return nil, nil
	}
	switch col.kind {
	case kindUUID:
		s, ok := v.(string)
		if !ok {
			return nil, fmt.Errorf("expected uuid text, got %T", v)
		}
		return normalizeUUID(s)
	case kindText, kindVarchar:
		s, ok := v.(string)
		if !ok {
			return nil, fmt.Errorf("expected text, got %T", v)
		}
		return s, nil
	case kindInt2:
		n, ok := v.(int16)
		if !ok {
			return nil, fmt.Errorf("expected smallint, got %T", v)
		}
		return n, nil
	case kindInt4:
		n, ok := v.(int32)
		if !ok {
			return nil, fmt.Errorf("expected integer, got %T", v)
		}
		return n, nil
	case kindInt8:
		n, ok := v.(int64)
		if !ok {
			return nil, fmt.Errorf("expected bigint, got %T", v)
		}
		return n, nil
	case kindFloat8:
		f, ok := v.(float64)
		if !ok {
			return nil, fmt.Errorf("expected double precision, got %T", v)
		}
		return f, nil
	case kindBool:
		b, ok := v.(bool)
		if !ok {
			return nil, fmt.Errorf("expected boolean, got %T", v)
		}
		return b, nil
	case kindTimestamp:
		t, ok := v.(time.Time)
		if !ok {
			return nil, fmt.Errorf("expected timestamptz, got %T", v)
		}
		return t.UTC(), nil
	default:
		return nil, fmt.Errorf("unknown column kind %d", col.kind)
	}
}
