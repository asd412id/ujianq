import axios from 'axios';
import React, { useEffect, useMemo, useState } from 'react';
import { Button } from './ui/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Checkbox } from './ui/checkbox';
import { Loader2 } from 'lucide-react';
import { apiErrorMessage } from '../lib/apiError';

const SECTION_KEYS = ['sekolah', 'users', 'mapel', 'peserta', 'soal', 'jadwal', 'history', 'assets'];

const SECTION_LABELS = {
  sekolah: 'Sekolah',
  users: 'User',
  mapel: 'Mata pelajaran',
  peserta: 'Peserta',
  soal: 'Soal',
  jadwal: 'Jadwal',
  history: 'Riwayat',
  assets: 'Berkas'
};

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
      onError && onError('Berkas tidak dapat diproses. Silakan coba lagi.');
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
      onError && onError(apiErrorMessage(err, 'Gagal mengunduh backup'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen && !loading) onClose && onClose(); }}>
      <DialogContent className='sm:max-w-lg'>
        <DialogHeader>
          <DialogTitle>{title || `Backup Data Sekolah${sekolahName ? `: ${sekolahName}` : ''}`}</DialogTitle>
        </DialogHeader>
        <DialogBody>
        <div className='flex flex-col gap-3'>
          <div className='text-sm text-muted-foreground'>Pilih data yang akan dicadangkan:</div>
          <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
            {SECTION_KEYS.map((k) => (
              <label key={k} className='flex items-center gap-2 text-sm'>
                <Checkbox
                  disabled={loading}
                  checked={Boolean(include?.[k])}
                  onCheckedChange={() => setInclude((p) => ({ ...p, [k]: !p[k] }))}
                />
                <span>{SECTION_LABELS[k] || k}</span>
              </label>
            ))}
          </div>
        </div>
        </DialogBody>
        <DialogFooter>
          <Button variant='outline' disabled={loading} onClick={() => onClose && onClose()}>Batal</Button>
          <Button disabled={loading} onClick={doDownload}>
            {loading ? <><Loader2 className='h-4 w-4 animate-spin' /> Memproses</> : 'Unduh Backup'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
