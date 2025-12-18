import axios from 'axios';
import { Button, Label, Modal } from 'flowbite-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';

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

const formatBytes = (bytes) => {
  const b = Number(bytes) || 0;
  if (b <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(b) / Math.log(1024)), units.length - 1);
  const val = b / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
};

export default function RestoreSekolahModal({
  open,
  onClose,
  title,
  sekolahName,
  restoreUrl,
  defaultInclude,
  onSuccess,
  onError
}) {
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

  useEffect(() => {
    if (open) {
      setMode('replace');
      setInclude(initInclude);
      setFile(null);
      setDragActive(false);
      setMismatchModal(false);
      setMismatchInfo({ fromSekolahId: null, toSekolahId: null });
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, [open, initInclude]);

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
    try {
      const formData = new FormData();
      formData.append('mode', mode);
      formData.append('include', inc);
      if (allowDifferentSchoolId) {
        formData.append('allowDifferentSchoolId', '1');
      }
      formData.append('backup', file);

      const res = await axios.post(restoreUrl, formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });

      setMismatchModal(false);
      onSuccess && onSuccess(res.data?.message ?? 'Restore berhasil');
      onClose && onClose();
    } catch (err) {
      const status = Number(err?.response?.status);
      const data = err?.response?.data;
      if (status === 406 && data?.message === 'Backup tidak sesuai sekolah' && data?.fromSekolahId && data?.toSekolahId) {
        setMismatchInfo({ fromSekolahId: data.fromSekolahId, toSekolahId: data.toSekolahId });
        setMismatchModal(true);
      } else {
        onError && onError(data?.message ?? 'Gagal restore');
      }
    } finally {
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

            <div className='flex justify-end gap-2'>
              <Button color='gray' disabled={loading} onClick={() => onClose && onClose()}>Batal</Button>
              <Button color='failure' disabled={loading} onClick={() => doRestore(false)}>
                {loading ? 'MEMPROSES ...' : 'RESTORE'}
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
              <div className='mt-2 text-xs text-slate-500'>Lanjutkan hanya jika kamu yakin ingin import data ke sekolah tujuan.</div>
            </div>
            <div className='flex justify-end gap-2'>
              <Button color='gray' disabled={loading} onClick={() => setMismatchModal(false)}>Batal</Button>
              <Button color='failure' disabled={loading} onClick={() => doRestore(true)}>
                {loading ? 'MEMPROSES ...' : 'LANJUTKAN'}
              </Button>
            </div>
          </div>
        </Modal.Body>
      </Modal>
    </>
  );
}
