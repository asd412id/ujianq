package app

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/redis/go-redis/v9"
)

const examTTLBufferSeconds = 30 * 60
const examMaxTTLSeconds = 24 * 60 * 60

func examComputeTTL(durationMinutes int) time.Duration {
	d := durationMinutes
	if d == 0 {
		d = 120
	}
	s := int(math.Ceil(float64(d)*60)) + examTTLBufferSeconds
	if s > examMaxTTLSeconds {
		s = examMaxTTLSeconds
	}
	return time.Duration(s) * time.Second
}

func examLoginKey(loginID string) string           { return "exam:login:" + loginID }
func examTestsKey(loginID string) string           { return "exam:login:" + loginID + ":tests" }
func examDirtyKey(loginID string) string           { return "exam:login:" + loginID + ":dirty" }
func examActiveKey(pesertaID string) string        { return "exam:active:" + pesertaID }
func examMonitorKey(jadwalID, ruang string) string { return "exam:monitor:" + jadwalID + ":" + ruang }

const examDirtyLoginsKey = "exam:dirty:logins"

var examCompareAndClearDirtyScript = redis.NewScript(`
local removed = 0
local pairsCount = #ARGV - 1
for i = 1, pairsCount, 2 do
  local id = ARGV[i]
  local expected = ARGV[i + 1]
  if redis.call("HGET", KEYS[1], id) == expected then
    removed = removed + redis.call("SREM", KEYS[2], id)
  end
end
if redis.call("SCARD", KEYS[2]) == 0 then
  redis.call("SREM", KEYS[3], ARGV[#ARGV])
end
return removed
`)

func examJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

func examBoolString(v bool) string {
	if v {
		return "1"
	}
	return "0"
}

func examParseBoolString(v string) bool { return v == "1" }

func examTimeISO(v time.Time) string {
	if v.IsZero() {
		return ""
	}
	return v.UTC().Format(time.RFC3339Nano)
}

func (a *App) examWarmUp(ctx context.Context, loginID, pesertaID, jadwalID string, start time.Time, duration int, totalBobot float64, partialScoring, showScore, strictPage bool, jadwalName string, jadwalEnd *time.Time, ruang, pesertaName, pesertaUsername string, tests []examRedisTest) {
	if !a.isRedisReady() {
		return
	}
	ttl := examComputeTTL(duration)
	loginData := map[string]string{
		"pesertaId": pesertaID, "jadwalId": jadwalID,
		"start": examTimeISO(start), "duration": strconv.Itoa(duration),
		"totalBobot":     strconv.FormatFloat(totalBobot, 'f', -1, 64),
		"partialScoring": examBoolString(partialScoring), "showScore": examBoolString(showScore), "strictPage": examBoolString(strictPage),
		"jadwalName": jadwalName, "jadwalEnd": "", "ruang": ruang,
		"currentNumber": "0", "end": "",
	}
	if jadwalEnd != nil {
		loginData["jadwalEnd"] = examTimeISO(*jadwalEnd)
	}
	if err := a.Redis.HSet(ctx, examLoginKey(loginID), loginData).Err(); err != nil {
		return
	}
	_ = a.Redis.Expire(ctx, examLoginKey(loginID), ttl).Err()

	// Placeholder exists only to make the dirty key TTL-able.
	_ = a.Redis.SAdd(ctx, examDirtyKey(loginID), "__init__").Err()
	_ = a.Redis.Expire(ctx, examDirtyKey(loginID), ttl).Err()
	_ = a.Redis.SRem(ctx, examDirtyKey(loginID), "__init__").Err()

	if len(tests) > 0 {
		pairs := make(map[string]string, len(tests))
		for _, test := range tests {
			payload := map[string]any{
				"num":       test.Num,
				"type":      test.Type,
				"corrects":  examTextJSON(test.Corrects),
				"relations": examTextJSON(test.Relations),
				"answer":    examTextString(test.Answer),
				"bobot":     test.Bobot,
				"jawaban":   examTextJSON(test.Jawaban),
				"nilai":     test.Nilai,
				"text":      test.Text,
				"options":   examTextJSON(test.Options),
				"labels":    examTextJSON(test.Labels),
			}
			pairs[strconv.Itoa(test.ID)] = examJSON(payload)
		}
		_ = a.Redis.HSet(ctx, examTestsKey(loginID), pairs).Err()
		_ = a.Redis.Expire(ctx, examTestsKey(loginID), ttl).Err()
	}
	_ = a.Redis.Set(ctx, examActiveKey(pesertaID), loginID, ttl).Err()
	if ruang != "" && jadwalID != "" {
		entry := map[string]any{"loginId": loginID, "name": pesertaName, "username": pesertaUsername,
			"start": examTimeISO(start), "end": nil, "totalNilai": 0, "dikerja": 0,
			"totalSoal": len(tests), "currentNumber": 0, "duration": duration}
		_ = a.Redis.HSet(ctx, examMonitorKey(jadwalID, ruang), pesertaID, examJSON(entry)).Err()
		_ = a.Redis.Expire(ctx, examMonitorKey(jadwalID, ruang), ttl).Err()
	}
}

func examTextJSON(s string) any {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	var v any
	if json.Unmarshal([]byte(s), &v) == nil {
		return v
	}
	return s
}
func examTextString(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func (a *App) examGetActiveLoginID(ctx context.Context, pesertaID string) string {
	if !a.isRedisReady() {
		return ""
	}
	v, err := a.Redis.Get(ctx, examActiveKey(pesertaID)).Result()
	if err != nil {
		return ""
	}
	return v
}

type examRedisSession struct {
	ID             string  `json:"id"`
	PesertaID      string  `json:"pesertaId"`
	JadwalID       string  `json:"jadwalId"`
	Start          string  `json:"start"`
	Duration       int     `json:"duration"`
	TotalBobot     float64 `json:"totalBobot"`
	PartialScoring bool    `json:"partialScoring"`
	ShowScore      bool    `json:"showScore"`
	StrictPage     bool    `json:"strictPage"`
	JadwalName     string  `json:"jadwalName"`
	JadwalEnd      *string `json:"jadwalEnd"`
	Ruang          *string `json:"ruang"`
	CurrentNumber  int     `json:"currentNumber"`
	End            *string `json:"end"`
}

func (a *App) examGetSession(ctx context.Context, loginID string) *examRedisSession {
	if !a.isRedisReady() {
		return nil
	}
	d, err := a.Redis.HGetAll(ctx, examLoginKey(loginID)).Result()
	if err != nil || len(d) == 0 {
		return nil
	}
	duration, _ := strconv.Atoi(d["duration"])
	total, _ := strconv.ParseFloat(d["totalBobot"], 64)
	cur, _ := strconv.Atoi(d["currentNumber"])
	var jadwalEnd, ruang, end *string
	if d["jadwalEnd"] != "" {
		v := d["jadwalEnd"]
		jadwalEnd = &v
	}
	if d["ruang"] != "" {
		v := d["ruang"]
		ruang = &v
	}
	if d["end"] != "" {
		v := d["end"]
		end = &v
	}
	return &examRedisSession{ID: loginID, PesertaID: d["pesertaId"], JadwalID: d["jadwalId"], Start: d["start"], Duration: duration,
		TotalBobot: total, PartialScoring: examParseBoolString(d["partialScoring"]), ShowScore: examParseBoolString(d["showScore"]), StrictPage: examParseBoolString(d["strictPage"]),
		JadwalName: d["jadwalName"], JadwalEnd: jadwalEnd, Ruang: ruang, CurrentNumber: cur, End: end}
}

type examRedisTest struct {
	ID        int     `json:"id"`
	Num       int     `json:"num"`
	Type      string  `json:"type"`
	Corrects  string  `json:"corrects"`
	Relations string  `json:"relations"`
	Answer    string  `json:"answer"`
	Bobot     float64 `json:"bobot"`
	Jawaban   string  `json:"jawaban"`
	Nilai     float64 `json:"nilai"`
	Text      string  `json:"text"`
	Options   string  `json:"options"`
	Labels    string  `json:"labels"`
}

func (a *App) examGetTests(ctx context.Context, loginID string) map[string]map[string]any {
	if !a.isRedisReady() {
		return nil
	}
	d, err := a.Redis.HGetAll(ctx, examTestsKey(loginID)).Result()
	if err != nil || len(d) == 0 {
		return nil
	}
	out := make(map[string]map[string]any)
	for id, raw := range d {
		var v map[string]any
		if json.Unmarshal([]byte(raw), &v) == nil {
			out[id] = v
		}
	}
	return out
}

func (a *App) examSaveAnswers(ctx context.Context, loginID string, updates map[string]map[string]any) bool {
	if !a.isRedisReady() || len(updates) == 0 {
		return false
	}
	pipe := a.Redis.TxPipeline()
	ids := make([]any, 0, len(updates))
	for testID, data := range updates {
		pipe.HSet(ctx, examTestsKey(loginID), testID, examJSON(data))
		ids = append(ids, testID)
	}
	pipe.SAdd(ctx, examDirtyKey(loginID), ids...)
	pipe.SAdd(ctx, examDirtyLoginsKey, loginID)
	_, err := pipe.Exec(ctx)
	return err == nil
}

func (a *App) examGetTestsRawByIDs(ctx context.Context, loginID string, ids []string) (map[string]string, error) {
	if !a.isRedisReady() || len(ids) == 0 {
		return map[string]string{}, nil
	}
	vals, err := a.Redis.HMGet(ctx, examTestsKey(loginID), ids...).Result()
	if err != nil {
		return nil, err
	}
	raw := make(map[string]string, len(ids))
	for i, v := range vals {
		if s, ok := v.(string); ok && s != "" {
			raw[ids[i]] = s
		}
	}
	return raw, nil
}

func examDecodeRawTests(raw map[string]string) map[string]map[string]any {
	out := make(map[string]map[string]any, len(raw))
	for id, payload := range raw {
		var test map[string]any
		if json.Unmarshal([]byte(payload), &test) == nil {
			out[id] = test
		}
	}
	return out
}

func (a *App) examUpdateCurrentNumber(ctx context.Context, loginID string, num int) {
	if !a.isRedisReady() {
		return
	}
	cur, _ := strconv.Atoi(a.Redis.HGet(ctx, examLoginKey(loginID), "currentNumber").Val())
	if num > cur {
		_ = a.Redis.HSet(ctx, examLoginKey(loginID), "currentNumber", strconv.Itoa(num)).Err()
	}
}

func (a *App) examUpdateMonitor(ctx context.Context, jadwalID, ruang, pesertaID string, patch map[string]any) {
	if !a.isRedisReady() || jadwalID == "" || ruang == "" {
		return
	}
	key := examMonitorKey(jadwalID, ruang)
	raw, err := a.Redis.HGet(ctx, key, pesertaID).Result()
	entry := map[string]any{}
	if err == nil {
		_ = json.Unmarshal([]byte(raw), &entry)
	}
	for k, v := range patch {
		if v != nil {
			entry[k] = v
		}
	}
	_ = a.Redis.HSet(ctx, key, pesertaID, examJSON(entry)).Err()
}

// examSyncMonitorTotalNilai keeps the live monitor entry (when it exists) in
// sync after a manual score edit; otherwise jadwalMonitor would keep serving
// the pre-edit total from Redis over the updated database value.
func (a *App) examSyncMonitorTotalNilai(ctx context.Context, jadwalID, ruang, pesertaID string, totalNilai float64) {
	if !a.isRedisReady() || jadwalID == "" || ruang == "" || pesertaID == "" {
		return
	}
	key := examMonitorKey(jadwalID, ruang)
	if a.Redis.HExists(ctx, key, pesertaID).Val() {
		a.examUpdateMonitor(ctx, jadwalID, ruang, pesertaID, map[string]any{"totalNilai": math.Round(totalNilai*100) / 100})
	}
}

func (a *App) examGetDirtyTestIDs(ctx context.Context, loginID string) []string {
	if !a.isRedisReady() {
		return nil
	}
	members, err := a.Redis.SMembers(ctx, examDirtyKey(loginID)).Result()
	if err != nil {
		return nil
	}
	out := make([]string, 0, len(members))
	for _, m := range members {
		if m != "__init__" {
			out = append(out, m)
		}
	}
	return out
}

// examClearDirtyTestIDsIfUnchanged removes a dirty ID only when Redis still holds
// the exact payload that was flushed. A concurrent autosave therefore keeps its
// dirty marker and is picked up by the next flush.
func (a *App) examClearDirtyTestIDsIfUnchanged(ctx context.Context, loginID string, flushed map[string]string) error {
	if !a.isRedisReady() || len(flushed) == 0 {
		return nil
	}
	args := make([]any, 0, len(flushed)*2+1)
	for id, payload := range flushed {
		args = append(args, id, payload)
	}
	args = append(args, loginID)
	return examCompareAndClearDirtyScript.Run(ctx, a.Redis, []string{examTestsKey(loginID), examDirtyKey(loginID), examDirtyLoginsKey}, args...).Err()
}

func (a *App) examRemoveDirtyLogin(ctx context.Context, loginID string) {
	if a.isRedisReady() {
		_ = a.Redis.SRem(ctx, examDirtyLoginsKey, loginID).Err()
	}
}

func (a *App) examMarkEnded(ctx context.Context, loginID, pesertaID, jadwalID, ruang string) {
	if !a.isRedisReady() {
		return
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	_ = a.Redis.HSet(ctx, examLoginKey(loginID), "end", now).Err()
	_ = a.Redis.Del(ctx, examActiveKey(pesertaID)).Err()
	if jadwalID != "" && ruang != "" {
		a.examUpdateMonitor(ctx, jadwalID, ruang, pesertaID, map[string]any{"end": now})
	}
	d := time.Duration(examTTLBufferSeconds) * time.Second
	_ = a.Redis.Expire(ctx, examLoginKey(loginID), d).Err()
	_ = a.Redis.Expire(ctx, examTestsKey(loginID), d).Err()
	_ = a.Redis.Expire(ctx, examDirtyKey(loginID), d).Err()
}

func (a *App) examRemoveMonitorEntry(ctx context.Context, jadwalID, ruang, pesertaID string) {
	if a.isRedisReady() && jadwalID != "" && ruang != "" {
		_ = a.Redis.HDel(ctx, examMonitorKey(jadwalID, ruang), pesertaID).Err()
	}
}
func (a *App) examCleanup(ctx context.Context, loginID, pesertaID string) {
	if !a.isRedisReady() {
		return
	}
	_ = a.Redis.Del(ctx, examLoginKey(loginID), examTestsKey(loginID), examDirtyKey(loginID), examActiveKey(pesertaID)).Err()
	_ = a.Redis.SRem(ctx, examDirtyLoginsKey, loginID).Err()
}

func (a *App) examGetAllDirtyLoginIDs(ctx context.Context) []string {
	if !a.isRedisReady() {
		return nil
	}
	ids, err := a.Redis.SMembers(ctx, examDirtyLoginsKey).Result()
	if err != nil {
		return nil
	}
	return ids
}

var _ redis.Cmdable
var _ = fmt.Sprint
