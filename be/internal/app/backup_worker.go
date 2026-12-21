package app

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"
)

type backupJob struct {
	ID                   string         `json:"jobId"`
	Name                 string         `json:"name,omitempty"`
	State                string         `json:"state"`
	Progress             int            `json:"progress"`
	Result               map[string]any `json:"result,omitempty"`
	Error                string         `json:"error,omitempty"`
	SekolahID            string         `json:"sekolahId"`
	ParamID              string         `json:"paramId,omitempty"`
	Mode                 string         `json:"mode,omitempty"`
	Include              string         `json:"include,omitempty"`
	AllowDifferentSchool bool           `json:"allowDifferentSchoolId"`
	Super                bool           `json:"super,omitempty"`
	BackupFilePath       string         `json:"backupFilePath,omitempty"`
	BackupFileName       string         `json:"backupFileName,omitempty"`
	CreatedAt            time.Time      `json:"createdAt"`
}

type backupJobStore struct {
	mu   sync.RWMutex
	jobs map[string]*backupJob
}

var backupRestoreJobs = &backupJobStore{jobs: map[string]*backupJob{}}

func backupWorkerRandomID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(b)
}

func backupWorkerQueueJob(a *App, job *backupJob) {
	backupRestoreJobs.mu.Lock()
	backupRestoreJobs.jobs[job.ID] = job
	backupRestoreJobs.mu.Unlock()
	go func(j *backupJob) {
		if a == nil {
			backupWorkerFinish(j, nil, "Worker belum siap", 500)
			return
		}
		j.State = "active"
		j.Progress = 10
		b, err := os.ReadFile(j.BackupFilePath)
		if err != nil {
			backupWorkerFinish(j, nil, "Backup file not found on disk", 500)
			return
		}
		result, status := backupRestore(context.Background(), a, j.ParamID, j.SekolahID, j.Mode, j.Include, fmt.Sprintf("%v", j.AllowDifferentSchool), b, j.Super)
		if status >= 400 {
			errText, _ := result["error"].(string)
			backupWorkerFinish(j, nil, errText, status)
			return
		}
		backupWorkerFinish(j, result, "", status)
	}(job)
}

func backupWorkerFinish(job *backupJob, result map[string]any, errText string, status int) {
	backupRestoreJobs.mu.Lock()
	defer backupRestoreJobs.mu.Unlock()
	j := backupRestoreJobs.jobs[job.ID]
	if j == nil {
		return
	}
	j.Progress = 100
	if errText != "" {
		j.State = "failed"
		j.Error = errText
	} else {
		j.State = "completed"
		j.Result = result
	}
	if j.BackupFilePath != "" {
		_ = os.Remove(j.BackupFilePath)
	}
}

func backupWorkerGetJob(id string) *backupJob {
	backupRestoreJobs.mu.RLock()
	defer backupRestoreJobs.mu.RUnlock()
	j := backupRestoreJobs.jobs[id]
	if j == nil {
		return nil
	}
	copyJob := *j
	return &copyJob
}

func backupWorkerRestoreTmpDir(a *App) (string, error) {
	if a.Storage == nil || a.Storage.AssetsPath == "" {
		return "", fmt.Errorf("APP_ASSETS_PATH belum dikonfigurasi")
	}
	d := filepath.Join(a.Storage.AssetsPath, ".restore-tmp")
	if err := os.MkdirAll(d, 0755); err != nil {
		return "", err
	}
	return d, nil
}
