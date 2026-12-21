import axios from 'axios';
import { Button, Modal } from 'flowbite-react';
import React, { useEffect, useMemo, useState } from 'react';

const SECTION_KEYS = ['sekolah', 'users', 'mapel', 'peserta', 'soal', 'jadwal', 'history', 'assets'];

export default function BackupSekolahModal({
  open,
  onClose,
  title,
  sekolahName,
  downloadUrl,
  defaultInclude,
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

  const [include, setInclude] = useState(initInclude);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setInclude(initInclude);
    }
  }, [open, initInclude]);

  const buildInclude = (obj) => {
    return Object.entries(obj)
      .filter(([, v]) => Boolean(v))
      .map(([k]) => k)
      .join(',');
  };

  const doDownload = async () => {
    const inc = buildInclude(include);
    if (!inc) {
      onError && onError('Pilih minimal 1 data untuk dibackup');
      return;
    }
    if (!downloadUrl) {
      onError && onError('URL backup tidak valid');
      return;
    }

    setLoading(true);
    try {
      const sep = downloadUrl.includes('?') ? '&' : '?';
      const res = await axios.get(`${downloadUrl}${sep}include=${encodeURIComponent(inc)}`, { responseType: 'blob' });
      const blob = new Blob([res.data], { type: 'application/zip' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');

      const dispo = res.headers?.['content-disposition'] || '';
      const match = dispo.match(/filename="?([^";]+)"?/i);
      const filename = match?.[1] || `backup-${Date.now()}.zip`;

      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      onSuccess && onSuccess('Backup berhasil diunduh');
      onClose && onClose();
    } catch (err) {
      onError && onError(err?.response?.data?.message ?? 'Gagal mengunduh backup');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal show={open} size='lg' onClose={() => (!loading ? onClose && onClose() : null)}>
      <Modal.Header>{title || `Backup Data Sekolah${sekolahName ? `: ${sekolahName}` : ''}`}</Modal.Header>
      <Modal.Body>
        <div className='flex flex-col gap-3'>
          <div className='text-sm text-slate-600'>Pilih data yang dibackup:</div>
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
          <div className='flex justify-end gap-2'>
            <Button color='gray' disabled={loading} onClick={() => onClose && onClose()}>Batal</Button>
            <Button color='info' disabled={loading} onClick={doDownload}>
              {loading ? 'MEMPROSES ...' : 'UNDUH BACKUP'}
            </Button>
          </div>
        </div>
      </Modal.Body>
    </Modal>
  );
}
