import axios from 'axios';
import { Button, Label, Modal, Spinner } from 'flowbite-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatBytes } from '../utils/Helpers';

const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes max

const SECTION_KEYS = ['sekolah', 'users', 'mapel', 'peserta', 'soal', 'jadwal', 'history', 'assets'];

const buildInclude = (obj) => {
  return Object.entries(obj)
    .filter(([, v]) => Boolean(v))
    .map(([k]) => k)
    .join(',');
};

const allSelected = (obj) => {
  return Object.values(obj).every(Boolean);
};

export default function RestoreSekolahModal({
  open,
  onClose,
  title,
  sekolahName,
  restoreUrl,
  defaultInclude,
  canOverrideSchool = false,
  onSuccess,
  onError
}: any) {
  const initInclude = useMemo(() => {
    return defaultInclude || {
      sekolah: true,
      users: true,
      mapel: true,
      peserta: true,
      soal: true,
      jadwal: true,
      history: true,
      assets: true
    };
  }, [defaultInclude]);

  const [mode, setMode] = useState('replace');
  const [include, setInclude] = useState(initInclude);
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef(null);

  const [mismatchModal, setMismatchModal] = useState(false);
  const [mismatchInfo, setMismatchInfo] = useState({ fromSekolahId: null, toSekolahId: null });
  const [pollingStatus, setPollingStatus] = useState(null); // null | 'uploading' | 'processing' | 'completed' | 'failed'
  const pollingRef = useRef(null);
  const abortRef = useRef(false);

  const stopPolling = useCallback(() => {
    abortRef.current = true;
    if (pollingRef.current) {
      clearTimeout(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (open) {
      setMode('replace');
      setInclude(initInclude);
      setFile(null);
      setDragActive(false);
      setMismatchModal(false);
      setMismatchInfo({ fromSekolahId: null, toSekolahId: null });
      setPollingStatus(null);
      abortRef.current = false;
      if (fileInputRef.current) fileInputRef.current.value = '';
    } else {
      stopPolling();
    }
  }, [open, initInclude, stopPolling]);

  useEffect(() => {
    return () => stopPolling();
  }, [stopPolling]);

  const formatFileSize = (f) => {
    if (!f) return '';
    return formatBytes(f.size);
  };

  const doRestore = async (allowDifferentSchoolId) => {
    const inc = buildInclude(include);
    if (!inc) {
      onError && onError('Pilih minimal 1 data untuk direstore');
      return;
    }
    if (!file) {
      onError && onError('File backup belum dipilih');
      return;
    }
    if (!['replace', 'append'].includes(mode)) {
      onError && onError('Mode restore tidak valid');
      return;
    }
    if (mode === 'replace' && !allSelected(include)) {
      onError && onError('Mode hapus data lama hanya bisa untuk restore semua data. Silakan centang semua atau gunakan mode append.');
      return;
    }
    if (!restoreUrl) {
      onError && onError('URL restore tidak valid');
      return;
    }

    setLoading(true);
    setPollingStatus('uploading');
    abortRef.current = false;
    try {
      const formData = new FormData();
      formData.append('mode', mode);
      formData.append('include', inc);
      if (allowDifferentSchoolId && canOverrideSchool) {
        formData.append('allowDifferentSchoolId', '1');
      }
      formData.append('backup', file);

      const res = await axios.post(restoreUrl, formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });

      setMismatchModal(false);

      const jobId = res.data?.jobId;
      if (!jobId) {
        // Fallback: if no jobId, treat like old behavior (direct response)
        onSuccess && onSuccess(res.data?.message ?? 'Restore berhasil');
        onClose && onClose();
        setLoading(false);
        setPollingStatus(null);
        return;
      }

      // Poll for job completion
      setPollingStatus('processing');
      const statusUrl = `${restoreUrl}/${jobId}`;
      const startTime = Date.now();

      const poll = async () => {
        if (abortRef.current) return;
        try {
          const statusRes = await axios.get(statusUrl);
          const { state, result, error } = statusRes.data || {};

          if (state === 'completed') {
            stopPolling();
            setPollingStatus('completed');
            setLoading(false);
            onSuccess && onSuccess(result?.message ?? 'Restore berhasil');
            onClose && onClose();
            return;
          }

          if (state === 'failed') {
            stopPolling();
            setPollingStatus('failed');
            setLoading(false);
            onError && onError(error ?? 'Restore gagal');
            return;
          }

          // Timeout check
          if (Date.now() - startTime > POLL_TIMEOUT_MS) {
            stopPolling();
            setPollingStatus(null);
            setLoading(false);
            onError && onError('Restore timeout, silakan cek status secara manual');
            return;
          }

          // Continue polling (waiting/active/delayed)
          pollingRef.current = setTimeout(poll, POLL_INTERVAL_MS);
        } catch {
          // Network error during polling, retry
          if (!abortRef.current && Date.now() - startTime < POLL_TIMEOUT_MS) {
            pollingRef.current = setTimeout(poll, POLL_INTERVAL_MS);
          } else {
            stopPolling();
            setPollingStatus(null);
            setLoading(false);
            onError && onError('Gagal mengecek status restore');
          }
        }
      };

      pollingRef.current = setTimeout(poll, POLL_INTERVAL_MS);
    } catch (err) {
      setPollingStatus(null);
      const status = Number(err?.response?.status);
      const data = err?.response?.data;
      if (status === 406 && data?.message === 'Backup tidak sesuai sekolah' && data?.fromSekolahId && data?.toSekolahId) {
        setMismatchInfo({ fromSekolahId: data.fromSekolahId, toSekolahId: data.toSekolahId });
        setMismatchModal(true);
      } else {
        onError && onError(data?.message ?? 'Gagal restore');
      }
      setLoading(false);
    }
  };

  return (
    <>
      <Modal show={open} size='lg' onClose={() => (!loading ? onClose && onClose() : null)}>
        <Modal.Header>{title || `Restore Data Sekolah${sekolahName ? `: ${sekolahName}` : ''}`}</Modal.Header>
        <Modal.Body>
          <div className='flex flex-col gap-3'>
            <div className='text-sm text-slate-600'>
              Pilih mode restore:
              <div className='mt-2 flex flex-col gap-2'>
                <label className='flex items-start gap-2'>
                  <input
                    type='radio'
                    name='restoreMode'
                    value='replace'
                    checked={mode === 'replace'}
                    disabled={loading}
                    onChange={() => setMode('replace')}
                  />
                  <span>
                    <div className='font-semibold text-slate-800'>Hapus data lama (replace)</div>
                    <div className='text-xs text-slate-500'>Semua data sekolah saat ini akan dihapus lalu diganti dari backup.</div>
                  </span>
                </label>
                <label className='flex items-start gap-2'>
                  <input
                    type='radio'
                    name='restoreMode'
                    value='append'
                    checked={mode === 'append'}
                    disabled={loading}
                    onChange={() => setMode('append')}
                  />
                  <span>
                    <div className='font-semibold text-slate-800'>Tambahkan data (append)</div>
                    <div className='text-xs text-slate-500'>Data ditambahkan tanpa menghapus data lama. Akan divalidasi agar tidak bentrok.</div>
                  </span>
                </label>
              </div>
            </div>

            <div className='text-sm text-slate-600'>Pilih data yang direstore:</div>
            <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
              {SECTION_KEYS.map((k) => (
                <label key={k} className='flex items-center gap-2 text-sm'>
                  <input
                    type='checkbox'
                    disabled={loading}
                    checked={Boolean(include?.[k])}
                    onChange={() => setInclude((p) => ({ ...p, [k]: !p[k] }))}
                  />
                  <span className='capitalize'>{k}</span>
                </label>
              ))}
            </div>

            <div className='flex flex-col gap-1'>
              <Label>File Backup (.zip)</Label>
              <input
                ref={fileInputRef}
                type='file'
                className='hidden'
                disabled={loading}
                accept='.zip,application/zip'
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setFile(f);
                }}
              />

              <div
                className={`rounded-lg border-2 border-dashed p-4 transition ${dragActive ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-slate-50/50'}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!loading) setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  if (loading) return;
                  const f = e.dataTransfer?.files?.[0] || null;
                  if (!f) return;
                  if (!String(f.name || '').toLowerCase().endsWith('.zip')) {
                    onError && onError('File harus .zip');
                    return;
                  }
                  setFile(f);
                }}
                onClick={() => {
                  if (loading) return;
                  fileInputRef.current?.click();
                }}
              >
                {!file && (
                  <div className='flex flex-col gap-1 text-center'>
                    <div className='text-sm font-semibold text-slate-700'>Drag & drop file backup di sini</div>
                    <div className='text-xs text-slate-500'>atau klik untuk memilih file (.zip)</div>
                  </div>
                )}
                {file && (
                  <div className='flex items-center justify-between gap-3'>
                    <div className='min-w-0'>
                      <div className='truncate text-sm font-semibold text-slate-800'>{file.name}</div>
                      <div className='text-xs text-slate-500'>{formatFileSize(file)}</div>
                    </div>
                    <Button
                      type='button'
                      size='xs'
                      color='gray'
                      disabled={loading}
                      onClick={(e) => {
                        e.stopPropagation();
                        setFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                    >
                      Hapus
                    </Button>
                  </div>
                )}
              </div>
            </div>

            {pollingStatus === 'processing' && (
              <div className='flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800'>
                <Spinner size='sm' color='info' />
                <span>Restore sedang diproses di server, mohon tunggu...</span>
              </div>
            )}
            {pollingStatus === 'uploading' && (
              <div className='flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800'>
                <Spinner size='sm' color='info' />
                <span>Mengirim file backup...</span>
              </div>
            )}

            <div className='flex justify-end gap-2'>
              <Button color='gray' disabled={loading} onClick={() => { if (!loading) { stopPolling(); onClose && onClose(); } }}>Batal</Button>
              <Button color='failure' disabled={loading} onClick={() => doRestore(false)}>
                {loading ? (pollingStatus === 'processing' ? 'MEMPROSES ...' : 'MENGIRIM ...') : 'RESTORE'}
              </Button>
            </div>
          </div>
        </Modal.Body>
      </Modal>

      <Modal show={mismatchModal} size='lg' onClose={() => (!loading ? setMismatchModal(false) : null)}>
        <Modal.Header>Konfirmasi Restore</Modal.Header>
        <Modal.Body>
          <div className='flex flex-col gap-3'>
            <div className='text-sm text-slate-700'>
              Backup berasal dari sekolah lain.
              <div className='mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900'>
                <div><span className='font-semibold'>Asal sekolahId:</span> {String(mismatchInfo.fromSekolahId ?? '')}</div>
                <div><span className='font-semibold'>Tujuan sekolahId:</span> {String(mismatchInfo.toSekolahId ?? '')}</div>
              </div>
              <div className='mt-2 text-xs text-slate-500'>
                {canOverrideSchool
                  ? 'Lanjutkan hanya jika kamu yakin ingin import data ke sekolah tujuan.'
                  : 'Restore lintas sekolah hanya dapat dilakukan oleh Superadmin. Pilih file backup dari sekolah ini.'}
              </div>
            </div>
            <div className='flex justify-end gap-2'>
              <Button color='gray' disabled={loading} onClick={() => setMismatchModal(false)}>Tutup</Button>
              {canOverrideSchool && (
                <Button color='failure' disabled={loading} onClick={() => doRestore(true)}>
                  {loading ? 'MEMPROSES ...' : 'LANJUTKAN'}
                </Button>
              )}
            </div>
          </div>
        </Modal.Body>
      </Modal>
    </>
  );
}
