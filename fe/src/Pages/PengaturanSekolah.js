import axios from 'axios'
import { Button, Label, Spinner, Textarea, TextInput } from 'flowbite-react'
import React, { useEffect, useRef, useState } from 'react'
import { MdCloudUpload } from 'react-icons/md';
import { formatBytes, splitBytes } from '../utils/Helpers';
import Auth from '../layouts/Auth'
import BackupSekolahModal from '../components/BackupSekolahModal'
import RestoreSekolahModal from '../components/RestoreSekolahModal'

export default function PengaturanSekolah() {
  const [data, setData] = useState(null);
  const [storage, setStorage] = useState({ storageUsedBytes: 0, maxStorageBytes: 0 });
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true);
  const [notifSuccess, setNotifSuccess] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [kopPreview, setKopPreview] = useState(null);
  const [file, setFile] = useState(null);
  const inputFile = useRef(null);

  const [backupModal, setBackupModal] = useState(false);
  const [restoreModal, setRestoreModal] = useState(false);

  const refreshSekolahData = async () => {
    const [res, st] = await Promise.all([
      axios.get('/sekolah'),
      axios.get('/sekolah/status')
    ]);
    setData(res.data);
    setKopPreview(res.data?.opt?.kop);
    setStorage({
      storageUsedBytes: st.data?.storageUsedBytes ?? 0,
      maxStorageBytes: st.data?.maxStorageBytes ?? 0
    });
  };


  const initInclude = {
    sekolah: true,
    users: true,
    mapel: true,
    peserta: true,
    soal: true,
    jadwal: true,
    history: true,
    assets: true
  };

  useEffect(() => {
    const getData = async () => {
      try {
        await refreshSekolahData();
        setLoading(false);
        setLoaded(true);
      } catch (error) {
        setError(error?.response?.data?.message ?? 'Gagal memuat data')
        setLoading(false);
      }
    }

    getData();
  }, [])




  // Using imported splitBytes from Helpers


  const handleChange = (e) => {
    const { name, value: inputValue } = e.target;

    if (name.startsWith('opt.')) {
      const akey = name.split('.')[1];
      setData((prev) => ({
        ...prev,
        opt: { ...(prev?.opt || {}), [akey]: inputValue }
      }));
    } else {
      setData((prev) => ({ ...prev, [name]: inputValue }));
    }
  }

  const handleImage = (e) => {
    if (e.target.files.length) {
      const img = e.target.files[0];
      if (img.size <= 2 * 1024 * 1024) {
        if (kopPreview && kopPreview.startsWith('blob:')) {
          URL.revokeObjectURL(kopPreview);
        }
        setKopPreview(URL.createObjectURL(img));
        setFile(img);
      } else {
        setError('Ukuran file kop tidak boleh lebih dari 2MB');
        setTimeout(() => {
          setError(null);
        }, 3000);
        setFile(null);
      }
    }
  }

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    const formData = new FormData();
    Object.keys(data).forEach(k => {
      let dta = data[k];
      if (k === 'opt') {
        dta = JSON.stringify(dta);
      }
      formData.append(k, dta);
    });
    formData.append('kop', file);
    try {
      const res = await axios.post('/sekolah', formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });
      setNotifSuccess(res.data.message);
      setTimeout(() => {
        setNotifSuccess(null);
      }, 3000);
      setLoading(false);
    } catch (error) {
      setLoading(false);
      setError(error?.response?.data?.message ?? 'Gagal menyimpan data')
      setTimeout(() => {
        setError(null);
      }, 3000);
    }
  }

  return (
    <Auth title={`Pengaturan Sekolah`} success={notifSuccess} error={error}>
      {!loaded && <div className="flex inset-0 justify-center h-60 items-center">
        <Spinner size={`xl`} />
      </div>}
      <BackupSekolahModal
        open={backupModal}
        onClose={() => setBackupModal(false)}
        sekolahName={data?.name}
        downloadUrl='/sekolah/backup'
        defaultInclude={initInclude}
        onSuccess={(msg) => {
          setNotifSuccess(msg);
          setTimeout(() => setNotifSuccess(null), 3000);
        }}
        onError={(msg) => {
          setError(msg);
          setTimeout(() => setError(null), 3000);
        }}
      />

      <RestoreSekolahModal
        open={restoreModal}
        onClose={() => setRestoreModal(false)}
        sekolahName={data?.name}
        restoreUrl='/sekolah/restore'
        defaultInclude={initInclude}
        onSuccess={async (msg) => {
          try {
            setLoading(true);
            await refreshSekolahData();
          } catch (err) {
            setError(err?.response?.data?.message ?? 'Data sekolah berhasil direstore, tetapi gagal menyegarkan data terbaru');
            setTimeout(() => setError(null), 4000);
          } finally {
            setLoading(false);
          }
          setNotifSuccess(msg);
          setTimeout(() => setNotifSuccess(null), 3000);
        }}
        onError={(msg) => {
          setError(msg);
          setTimeout(() => setError(null), 4000);
        }}
      />
      {loaded && <form onSubmit={submit} className='flex flex-col gap-2 bg-white rounded-lg shadow p-5'>
        <div className='mb-2 grid grid-cols-1 gap-2 sm:grid-cols-2'>
          <div className='rounded-lg border border-slate-200 bg-slate-50/70 p-3'>
            <div className='text-xs font-semibold tracking-wider text-slate-500'>STORAGE</div>
            <div className='mt-1 text-lg font-bold leading-tight text-slate-800'>
              {(() => {
                const used = splitBytes(formatBytes(storage.storageUsedBytes));
                const maxRaw = Number(storage.maxStorageBytes) > 0 ? formatBytes(storage.maxStorageBytes) : '∞';
                const max = splitBytes(maxRaw);
                return (
                  <div className='flex flex-col gap-0.5 tabular-nums text-slate-800 sm:flex-row sm:items-baseline sm:gap-2'>
                    <span className='inline-flex items-baseline gap-1'>
                      <span className='text-lg font-bold leading-none sm:text-xl'>{used.num}</span>
                      {used.unit && <span className='text-[10px] font-semibold text-slate-500 sm:text-xs'>{used.unit}</span>}
                    </span>
                    <span className='hidden text-slate-300 sm:inline'>/</span>
                    <span className='inline-flex items-baseline gap-1'>
                      <span className='text-slate-300 sm:hidden'>/</span>
                      <span className='text-base font-bold leading-none sm:text-lg'>{max.num}</span>
                      {max.unit && <span className='text-[10px] font-semibold text-slate-500 sm:text-xs'>{max.unit}</span>}
                    </span>
                  </div>
                );
              })()}
            </div>
          </div>
          <div className='rounded-lg border border-slate-200 bg-slate-50/70 p-3'>
            <div className='text-xs font-semibold tracking-wider text-slate-500'>BACKUP / RESTORE</div>
            <div className='mt-2 flex flex-wrap gap-2'>
              <Button
                type='button'
                size='sm'
                color='info'
                disabled={loading}
                onClick={() => {
                  setBackupModal(true);
                }}
              >
                UNDUH BACKUP
              </Button>
              <Button
                type='button'
                size='sm'
                color='failure'
                disabled={loading}
                onClick={() => {
                  setRestoreModal(true);
                }}
              >
                RESTORE
              </Button>
            </div>
            <div className='mt-2 text-xs text-slate-500'>
              Restore akan meminta konfirmasi mode: hapus data lama atau append data (dengan validasi).
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <Label>Nama Sekolah</Label>
          <TextInput type={`text`} value={data?.name} name='name' onChange={handleChange} disabled={loading} />
        </div>
        <div className="flex flex-col gap-1">
          <Label>Alamat</Label>
          <Textarea rows={5} value={data?.opt?.address} name='opt.address' onChange={handleChange} disabled={loading} />
        </div>
        <div className="flex flex-col gap-1">
          <Label>KOP Sekolah</Label>
          <div>
            <Button type='button' size={'sm'} color='success' onClick={() => inputFile.current.click()}><MdCloudUpload className='h-5 w-5 mr-2' />Upload KOP</Button>
          </div>
          {kopPreview &&
            <div>
              <img src={kopPreview} alt="" className='w-full max-w-xl my-1' />
            </div>
          }
          <input type="file" ref={inputFile} className='hidden' onChange={handleImage} accept='.jpg,.jpeg,.png' />
        </div>
        <div className="flex gap-1 justify-end">
          <Button type='submit' disabled={loading}>{loading ? 'MEMPROSES ...' : 'SIMPAN PENGATURAN'}</Button>
        </div>
      </form>}
    </Auth>
  )
}
