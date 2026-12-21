package app

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/microcosm-cc/bluemonday"
)

func mulberry32(a uint32) func() float64 {
	return func() float64 {
		a += 0x6D2B79F5
		t := a
		t ^= t >> 15
		t *= 0x85ebca6b
		t ^= t >> 13
		t *= 0xc2b2ae35
		t ^= t >> 16
		return float64(t) / 4294967296
	}
}
func SeedToUint32(seed string) uint32 {
	h := sha256.Sum256([]byte(seed))
	return binary.LittleEndian.Uint32(h[:4])
}
func Shuffle[T any](in []T) []T {
	out := append([]T(nil), in...)
	for i := len(out) - 1; i > 0; i-- {
		j := int(math.Floor(randFloat64() * float64(i+1)))
		out[i], out[j] = out[j], out[i]
	}
	return out
}
func randFloat64() float64 {
	var b [8]byte
	if _, e := rand.Read(b[:]); e != nil {
		return 0
	}
	return float64(binary.LittleEndian.Uint64(b[:])>>11) / 9007199254740992
}
func ShuffleSeeded[T any](in []T, seed string) []T {
	out := append([]T(nil), in...)
	rng := mulberry32(SeedToUint32(seed))
	for i := len(out) - 1; i > 0; i-- {
		j := int(math.Floor(rng() * float64(i+1)))
		out[i], out[j] = out[j], out[i]
	}
	return out
}

func (a *App) Encrypt(plaintext string) string {
	if plaintext == "" {
		return plaintext
	}
	if a.Cfg.EncryptionKey == "" {
		return plaintext
	}
	k := sha256.Sum256([]byte(a.Cfg.EncryptionKey))
	block, _ := aes.NewCipher(k[:])
	iv := make([]byte, 12)
	_, _ = rand.Read(iv)
	g, _ := cipher.NewGCM(block)
	ct := g.Seal(nil, iv, []byte(plaintext), nil)
	tag := ct[len(ct)-g.Overhead():]
	encrypted := ct[:len(ct)-g.Overhead()]
	out := append([]byte{}, iv...)
	out = append(out, tag...)
	out = append(out, encrypted...)
	return "enc:" + base64.StdEncoding.EncodeToString(out)
}
func (a *App) Decrypt(ciphertext string) string {
	if ciphertext == "" || a.Cfg.EncryptionKey == "" {
		return ciphertext
	}
	raw := ciphertext
	if strings.HasPrefix(raw, "enc:") {
		raw = raw[4:]
	}
	b, e := base64.StdEncoding.DecodeString(raw)
	if e != nil || len(b) < 28 {
		return ciphertext
	}
	k := sha256.Sum256([]byte(a.Cfg.EncryptionKey))
	block, _ := aes.NewCipher(k[:])
	g, e := cipher.NewGCM(block)
	if e != nil {
		return ""
	}
	iv, tag, ct := b[:12], b[12:28], b[28:]
	sealed := append(append([]byte{}, ct...), tag...)
	p, e := g.Open(nil, iv, sealed, nil)
	if e != nil {
		return ""
	}
	return string(p)
}

var richPolicy = bluemonday.NewPolicy()

func init() {
	richPolicy.AllowElements("p", "br", "strong", "b", "em", "i", "u", "s", "sub", "sup", "mark", "blockquote", "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6", "pre", "code", "hr", "span", "div", "table", "thead", "tbody", "tfoot", "tr", "th", "td", "figure", "figcaption", "a", "img")
	richPolicy.AllowAttrs("class").Globally()
	richPolicy.AllowAttrs("href", "name", "target", "rel").OnElements("a")
	richPolicy.AllowAttrs("alt", "title", "width", "height").OnElements("img")
	richPolicy.AllowAttrs("src").Matching(regexp.MustCompile(`^/assets/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+\.(png|jpg|jpeg|gif|webp)$`)).OnElements("img")
	richPolicy.AllowAttrs("class", "style", "border", "cellpadding", "cellspacing").OnElements("table")
	richPolicy.AllowAttrs("class", "style", "colspan", "rowspan").OnElements("td", "th")
	richPolicy.AllowAttrs("class", "style").OnElements("span", "div", "p")
	richPolicy.AllowAttrs("class", "style").OnElements("mark")
	// Persamaan Word (OMML) disimpan sebagai span ber-atribut data-omml.
	richPolicy.AllowAttrs("data-omml").OnElements("span")
}
func SanitizeRichHTML(s string) string {
	if s == "" {
		return s
	}
	return richPolicy.Sanitize(s)
}
func SanitizePlainText(s string) string { return bluemonday.StrictPolicy().Sanitize(s) }

type Storage struct {
	DB         *pgxpool.Pool
	AssetsPath string
}

func (s *Storage) IsWithin(base, target string) bool {
	b, e := filepath.Abs(base)
	t, e2 := filepath.Abs(target)
	if e != nil || e2 != nil {
		return false
	}
	rel, e := filepath.Rel(b, t)
	return e == nil && (rel == "." || !strings.HasPrefix(rel, ".."+string(os.PathSeparator)))
}
func (s *Storage) SyncSekolah(ctx context.Context, sekolahID string) (int64, error) {
	var used int64
	var exists bool
	if err := s.DB.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM sekolahs WHERE id=$1)`, sekolahID).Scan(&exists); err != nil {
		return 0, err
	}
	if !exists {
		return 0, &HTTPError{404, "Data sekolah tidak ditemukan"}
	}
	assets := filepath.Join(s.AssetsPath, "assets")
	var optJSON []byte
	if err := s.DB.QueryRow(ctx, `SELECT opt FROM sekolahs WHERE id=$1`, sekolahID).Scan(&optJSON); err == nil && len(optJSON) > 0 {
		var opt map[string]any
		if json.Unmarshal(optJSON, &opt) == nil {
			if v, ok := opt["kop"].(string); ok && strings.HasPrefix(v, "/assets/kop/") {
				p := filepath.Join(s.AssetsPath, filepath.FromSlash(v[1:]))
				if s.IsWithin(filepath.Join(assets, "kop"), p) {
					if st, e := os.Stat(p); e == nil && st.Mode().IsRegular() {
						used += st.Size()
					}
				}
			}
		}
	}
	rows, e := s.DB.Query(ctx, `SELECT q.id::text FROM soals q JOIN soal_kategories k ON k.id=q."soalKategoryId" WHERE k."sekolahId"=$1`, sekolahID)
	if e != nil {
		return 0, e
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			dir := filepath.Join(assets, id)
			if s.IsWithin(assets, dir) {
				used += dirSize(dir)
			}
		}
	}
	_, e = s.DB.Exec(ctx, `UPDATE sekolahs SET "storageUsedBytes"=$1,"updatedAt"=now() WHERE id=$2`, used, sekolahID)
	return used, e
}

// ApplySekolahDelta menyesuaikan pemakaian storage sekolah secara atomik
// berdasarkan selisih byte, tanpa memindai ulang seluruh direktori sekolah.
func (s *Storage) ApplySekolahDelta(ctx context.Context, sekolahID string, delta int64) error {
	if delta == 0 || strings.TrimSpace(sekolahID) == "" {
		return nil
	}
	_, err := s.DB.Exec(ctx, `UPDATE sekolahs SET "storageUsedBytes"=GREATEST(COALESCE("storageUsedBytes",0)+$1,0),"updatedAt"=now() WHERE id=$2::uuid`, delta, sekolahID)
	return err
}
func dirSize(p string) int64 {
	var n int64
	entries, e := os.ReadDir(p)
	if e != nil {
		return 0
	}
	for _, x := range entries {
		q := filepath.Join(p, x.Name())
		if x.IsDir() {
			n += dirSize(q)
		} else if x.Type().IsRegular() {
			if st, e := os.Stat(q); e == nil {
				n += st.Size()
			}
		}
	}
	return n
}
