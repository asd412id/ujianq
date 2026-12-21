package etl

// valueKind is the target PostgreSQL type family for a source column.
type valueKind uint8

const (
	kindUUID valueKind = iota + 1
	kindText
	kindVarchar
	kindInt2
	kindInt4
	kindInt8
	kindFloat8
	kindBool
	kindTimestamp
)

type column struct {
	name     string
	kind     valueKind
	notNull  bool
	maxChars int // only for kindVarchar
}

type tableSpec struct {
	name string
	pk   []string
	cols []column
}

func uuidCol(name string, notNull bool) column {
	return column{name: name, kind: kindUUID, notNull: notNull}
}
func textCol(name string, notNull bool) column {
	return column{name: name, kind: kindText, notNull: notNull}
}
func varcharCol(name string, maxChars int, notNull bool) column {
	return column{name: name, kind: kindVarchar, notNull: notNull, maxChars: maxChars}
}
func int2Col(name string, notNull bool) column {
	return column{name: name, kind: kindInt2, notNull: notNull}
}
func int4Col(name string, notNull bool) column {
	return column{name: name, kind: kindInt4, notNull: notNull}
}
func int8Col(name string, notNull bool) column {
	return column{name: name, kind: kindInt8, notNull: notNull}
}
func float8Col(name string, notNull bool) column {
	return column{name: name, kind: kindFloat8, notNull: notNull}
}
func boolCol(name string, notNull bool) column {
	return column{name: name, kind: kindBool, notNull: notNull}
}
func tsCol(name string, notNull bool) column {
	return column{name: name, kind: kindTimestamp, notNull: notNull}
}

// tables is ordered so every parent row is copied before the rows that
// reference it. Target DDL comes exclusively from be/migrations; this list only
// maps source data into that fixed schema.
var tables = []tableSpec{
	{
		name: "sekolahs",
		pk:   []string{"id"},
		cols: []column{
			uuidCol("id", true),
			varcharCol("name", 255, true),
			int8Col("maxStorageBytes", true),
			int8Col("storageUsedBytes", true),
			textCol("opt", false),
			tsCol("createdAt", true),
			tsCol("updatedAt", true),
		},
	},
	{
		name: "users",
		pk:   []string{"id"},
		cols: []column{
			uuidCol("id", true),
			varcharCol("name", 255, true),
			varcharCol("email", 255, true),
			varcharCol("password", 255, true),
			varcharCol("role", 255, true),
			tsCol("createdAt", true),
			tsCol("updatedAt", true),
			uuidCol("sekolahId", false),
		},
	},
	{
		name: "mapels",
		pk:   []string{"id"},
		cols: []column{
			uuidCol("id", true),
			varcharCol("name", 255, true),
			textCol("desc", false),
			tsCol("createdAt", true),
			tsCol("updatedAt", true),
			uuidCol("sekolahId", false),
		},
	},
	{
		name: "soal_kategories",
		pk:   []string{"id"},
		cols: []column{
			uuidCol("id", true),
			varcharCol("name", 255, true),
			textCol("desc", false),
			tsCol("createdAt", true),
			tsCol("updatedAt", true),
			uuidCol("sekolahId", false),
		},
	},
	{
		name: "jadwal_kategories",
		pk:   []string{"id"},
		cols: []column{
			uuidCol("id", true),
			varcharCol("name", 255, true),
			textCol("desc", false),
			tsCol("createdAt", true),
			tsCol("updatedAt", true),
			uuidCol("sekolahId", false),
		},
	},
	{
		name: "soals",
		pk:   []string{"id"},
		cols: []column{
			uuidCol("id", true),
			varcharCol("name", 255, true),
			textCol("desc", false),
			tsCol("createdAt", true),
			tsCol("updatedAt", true),
			uuidCol("mapelId", false),
			uuidCol("soalKategoryId", false),
			uuidCol("userId", false),
		},
	},
	{
		name: "soal_items",
		pk:   []string{"id"},
		cols: []column{
			uuidCol("id", true),
			varcharCol("type", 3, true),
			int4Col("num", true),
			textCol("text", true),
			float8Col("bobot", true),
			textCol("options", false),
			textCol("corrects", false),
			textCol("relations", false),
			textCol("labels", false),
			textCol("assets", false),
			boolCol("shuffle", true),
			textCol("answer", false),
			tsCol("createdAt", true),
			tsCol("updatedAt", true),
			uuidCol("soalId", false),
		},
	},
	{
		name: "jadwals",
		pk:   []string{"id"},
		cols: []column{
			uuidCol("id", true),
			varcharCol("name", 255, true),
			textCol("desc", false),
			tsCol("start", true),
			tsCol("end", true),
			int2Col("duration", false),
			int2Col("soal_count", false),
			boolCol("shuffle", false),
			boolCol("show_score", false),
			boolCol("partial_scoring", true),
			boolCol("strict_page", false),
			boolCol("active", false),
			tsCol("createdAt", true),
			tsCol("updatedAt", true),
			uuidCol("jadwalKategoryId", false),
		},
	},
	{
		name: "pesertas",
		pk:   []string{"id"},
		cols: []column{
			uuidCol("id", true),
			varcharCol("name", 255, true),
			varcharCol("jk", 1, false),
			varcharCol("username", 255, true),
			varcharCol("password", 255, true),
			varcharCol("ruang", 255, false),
			varcharCol("token", 255, false),
			textCol("password_plain", false),
			tsCol("createdAt", true),
			tsCol("updatedAt", true),
			uuidCol("sekolahId", false),
		},
	},
	{
		name: "peserta_logins",
		pk:   []string{"id"},
		cols: []column{
			uuidCol("id", true),
			tsCol("start", false),
			tsCol("end", false),
			int2Col("current_number", false),
			boolCol("checked", false),
			float8Col("total_bobot", true),
			boolCol("partial_scoring", true),
			tsCol("createdAt", true),
			tsCol("updatedAt", true),
			uuidCol("jadwalId", false),
			uuidCol("pesertaId", false),
		},
	},
	{
		name: "peserta_tests",
		pk:   []string{"id"},
		cols: []column{
			int4Col("id", true),
			varcharCol("type", 3, true),
			int4Col("num", true),
			textCol("text", true),
			float8Col("bobot", true),
			float8Col("nilai", true),
			textCol("options", false),
			textCol("corrects", false),
			textCol("relations", false),
			textCol("labels", false),
			textCol("answer", false),
			textCol("jawaban", false),
			tsCol("createdAt", true),
			tsCol("updatedAt", true),
			uuidCol("pesertaLoginId", false),
			uuidCol("soalItemId", false),
		},
	},
	{
		name: "jadwal_peserta",
		pk:   []string{"jadwalId", "pesertaId"},
		cols: []column{
			uuidCol("jadwalId", true),
			uuidCol("pesertaId", true),
		},
	},
	{
		name: "jadwal_soal",
		pk:   []string{"jadwalId", "soalId"},
		cols: []column{
			uuidCol("jadwalId", true),
			uuidCol("soalId", true),
		},
	},
	{
		name: "jadwalkategori_soalkategori",
		pk:   []string{"soalKategoryId", "jadwalKategoryId"},
		cols: []column{
			uuidCol("soalKategoryId", true),
			uuidCol("jadwalKategoryId", true),
		},
	},
	{
		name: "user_jadwal",
		pk:   []string{"userId", "jadwalId"},
		cols: []column{
			uuidCol("userId", true),
			uuidCol("jadwalId", true),
		},
	},
	{
		name: "user_mapel",
		pk:   []string{"userId", "mapelId"},
		cols: []column{
			uuidCol("userId", true),
			uuidCol("mapelId", true),
		},
	},
}

func (t *tableSpec) column(name string) (column, int, bool) {
	for i, c := range t.cols {
		if c.name == name {
			return c, i, true
		}
	}
	return column{}, -1, false
}
