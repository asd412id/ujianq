package app

import (
	"net/http/httptest"
	"testing"
)

func TestSuperadminSekolahIDHeaderAndEventsQuery(t *testing.T) {
	cases := []struct {
		name   string
		method string
		path   string
		header string
		want   string
	}{
		{
			name:   "header digunakan lebih dulu",
			method: "GET",
			path:   "/api/v1/jadwals/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/events?sekolahId=query-id",
			header: "header-id",
			want:   "header-id",
		},
		{
			name:   "query sekolahId diterima untuk GET events tanpa header",
			method: "GET",
			path:   "/api/v1/jadwals/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/events?sekolahId=query-id",
			want:   "query-id",
		},
		{
			name:   "query sekolahId diabaikan di luar endpoint events",
			method: "GET",
			path:   "/api/v1/jadwals/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222?sekolahId=query-id",
			want:   "",
		},
		{
			name:   "query sekolahId diabaikan untuk non-GET",
			method: "POST",
			path:   "/api/v1/jadwals/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/events?sekolahId=query-id",
			want:   "",
		},
		{
			name:   "header tetap diterima di path lain",
			method: "GET",
			path:   "/api/v1/users",
			header: "header-id",
			want:   "header-id",
		},
		{
			name:   "nilai di-trim",
			method: "GET",
			path:   "/api/v1/jadwals/a/b/events?sekolahId=%20query-id%20",
			want:   "query-id",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, nil)
			if tc.header != "" {
				req.Header.Set("X-Sekolah-ID", tc.header)
			}
			if got := superadminSekolahID(req); got != tc.want {
				t.Fatalf("superadminSekolahID() = %q, want %q", got, tc.want)
			}
		})
	}
}
