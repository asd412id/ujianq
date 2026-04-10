import axios from 'axios';
import { Badge, Button, Table, TextInput } from 'flowbite-react';
import React, { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom';
import Auth from '../../layouts/Auth';
import dateFormat from 'dateformat';
import { FiEdit } from 'react-icons/fi';
import InputNilai from './InputNilai';
import SearchSelect from '../../components/SearchSelect';
import TableCard from '../../components/TableCard';

export default function Penilaian() {
  const { jid, id } = useParams();
  const [success, setSuccess] = useState(null);
  const [error, setError] = useState(null);
  const [title, setTitle] = useState('...');
  const [kategoriTitle, setKategoriTitle] = useState('...');
  const [ruangs, setRuangs] = useState([]);
  const [ruang, setRuang] = useState('');
  const [pesertas, setPesertas] = useState([]);
  const [search, setSearch] = useState('');
  const [tm, setTm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searchValue, setSearchValue] = useState('');
  const [confirm, setConfirm] = useState({
    show: false,
    text: '',
    url: ''
  });

  const hasInitialLoadedRef = React.useRef(false);

  const getJadwal = useCallback(async () => {
    try {
      const res = await axios.get(`/jadwals/${jid}/${id}`);
      setTitle(res.data.name);
    } catch (error) {
      errorResponse('Tidak dapat memuat data');
    }
  }, [id, jid]);

  const loadKategori = useCallback(async () => {
    try {
      const res = await axios.get(`/jadwal-kategories/${jid}`);
      setKategoriTitle(res.data.name);
    } catch (_) { /* breadcrumb fallback */ }
  }, [jid]);

  const getRuangs = useCallback(async () => {
    try {
      const res = await axios.get(`/jadwals/${jid}/${id}/ruangs`);
      setRuangs(res.data);
      if (res.data.length) {
        setRuang(res.data[0]);
      } else {
        hasInitialLoadedRef.current = true;
        setLoading(false);
      }
    } catch (error) {
      errorResponse('Tidak dapat memuat data');
      hasInitialLoadedRef.current = true;
      setLoading(false);
    }
  }, [id, jid]);

  const getPesertas = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get(`/jadwals/${jid}/${id}/ruangs/${encodeURIComponent(ruang)}?search=${encodeURIComponent(searchValue)}`);
      setPesertas(res.data);
      setLoading(false);
    } catch (error) {
      setLoading(false);
      errorResponse('Tidak dapat memuat data');
    } finally {
      hasInitialLoadedRef.current = true;
    }
  }, [id, jid, ruang, searchValue]);

  useEffect(() => {
    getJadwal();
    getRuangs();
    loadKategori();
  }, [getJadwal, getRuangs, loadKategori]);

  useEffect(() => {
    if (ruang) {
      getPesertas();
    } else {
      if (hasInitialLoadedRef.current) setLoading(false);
    }
  }, [getPesertas, ruang, searchValue]);

  const errorResponse = (message) => {
    setError(message);
    setTimeout(() => {
      setError(null);
    }, 3000);
  }

  const successResponse = (message) => {
    setSuccess(message);
    setTimeout(() => {
      setSuccess(null);
    }, 3000);
  }

 

  const handleSearch = (e) => {
    setSearch(e.target.value);
    if (tm) clearTimeout(tm);
    setTm(setTimeout(() => {
      setSearchValue(e.target.value);
    }, 500));
  }
  return (
    <Auth title={`Penilaian Ujian ${title}${ruang ? ' (' + ruang + ')' : ''}`} success={success} error={error}
      breadcrumb={[
        { label: 'Jadwal Ujian', to: '/jadwal' },
        { label: kategoriTitle, to: `/jadwal/${jid}` },
        { label: `Penilaian ${title}` }
      ]}>
      <InputNilai
        open={confirm.show}
        id={confirm.id}
        onClose={() => {
          confirm.show = false;
          setConfirm({ ...confirm });
        }}
        onSubmit={(e) => {
          confirm.show = false;
          setConfirm({ ...confirm });
          successResponse(e.data.message);
          getPesertas();
        }}
      />

      <div className="flex flex-col gap-1">
        <div className={"flex gap-1 flex-wrap justify-center items-center " + (ruang ? 'md:justify-between' : 'md:justify-end')}>
          {ruang &&
            <div className="flex items-center gap-1">
              <span>Ruang/Kelas:</span>
              <div className="w-48">
                <SearchSelect value={ruang ? { id: ruang, text: ruang } : null} options={ruangs.map(v => { return { id: v, text: v } })} placeholder='Pilih Ruang' onChange={e => {
                  setRuang(e.id);
                }} />
              </div>
            </div>
          }
          <div className="flex gap-1">
            <TextInput type='search' placeholder='Cari data ...' size={`sm`} value={search} onChange={handleSearch} />
          </div>
        </div>
        <TableCard
          loading={loading}
          empty={!pesertas?.length}
          emptyTitle='Data peserta ujian tidak tersedia'
          emptyDescription='Ubah ruang/kelas atau pencarian untuk melihat peserta.'
        >
          <div className="no-v-scroll">
              <Table hoverable={true} className='w-full'>
                <Table.Head>
                  <Table.HeadCell>
                    No.
                  </Table.HeadCell>
                  <Table.HeadCell>
                    ID Peserta
                  </Table.HeadCell>
                  <Table.HeadCell>
                    Nama
                  </Table.HeadCell>
                  <Table.HeadCell>
                    Waktu
                  </Table.HeadCell>
                  <Table.HeadCell>
                    Soal
                  </Table.HeadCell>
                  <Table.HeadCell>
                    Nilai
                  </Table.HeadCell>
                  <Table.HeadCell>
                    <span className="sr-only">
                      Aksi
                    </span>
                  </Table.HeadCell>
                </Table.Head>
                <Table.Body className="divide-y">
                   {pesertas?.map((v, i) => {
                    return <Table.Row className={"bg-white dark:border-gray-700 dark:bg-gray-800 " + ((v?.peserta_logins?.length > 0 && v?.peserta_logins?.[0]?.checked) && '!bg-cyan-100')} key={v.id}>
                      <Table.Cell className="whitespace-nowrap font-medium text-gray-900 dark:text-white">
                        {i + 1}.
                      </Table.Cell>
                      <Table.Cell>
                        {v.username}
                      </Table.Cell>
                      <Table.Cell>
                        {v.name}
                      </Table.Cell>
                      <Table.Cell>
                        {v?.peserta_logins?.length ?
                          <div className="flex gap-1 flex-wrap">
                            {v?.peserta_logins?.[0]?.start && <Badge className='whitespace-nowrap' color={`success`}>{dateFormat(v.peserta_logins[0].start, 'dd-mmm-yyyy HH:MM')}</Badge>}
                            {v?.peserta_logins?.[0]?.end && <Badge className='whitespace-nowrap' color={`failure`}>{dateFormat(v.peserta_logins[0].end, 'dd-mmm-yyyy HH:MM')}</Badge>}
                          </div>
                          : <div className='flex'><Badge className='whitespace-nowrap' color={`purple`}>Standby</Badge></div>}
                      </Table.Cell>
                      <Table.Cell>
                        {v?.peserta_logins?.length > 0 &&
                          (() => {
                            const stats = v?.peserta_logins?.[0]?.peserta_tests?.[0] || {};
                            const dikerja = Number(stats?.dikerja) || 0;
                            const total = Number(stats?.total_soal) || 0;
                            const done = total > 0 ? Math.min(dikerja, total) : dikerja;
                            const isComplete = total > 0 && done >= total;
                            return (
                              <div className="flex gap-1 flex-wrap">
                                <Badge color={isComplete ? 'success' : 'warning'}>
                                  {done}/{total}
                                </Badge>
                              </div>
                            );
                          })()
                        }
                      </Table.Cell>
                      <Table.Cell>
                        {v?.peserta_logins?.[0]?.peserta_tests?.[0]?.total_nilai ? parseFloat(v?.peserta_logins?.[0]?.peserta_tests?.[0]?.total_nilai).toFixed(2) : 0}
                      </Table.Cell>
                      <Table.Cell>
                        <div className="flex justify-end whitespace-nowrap">
                          {(v?.peserta_logins?.length > 0 && v?.peserta_logins?.[0]?.end) &&
                            <Button type='button' size={`xs`} pill={true} outline={true} color={`light`}
                              title='Periksa Ujian'
                              onClick={() => {
                                confirm.show = true;
                                confirm.id = v?.peserta_logins?.[0]?.id;
                                setConfirm({ ...confirm });
                              }}><FiEdit className='w-3 h-5' /></Button>
                          }
                        </div>
                      </Table.Cell>
                    </Table.Row>
                  })}
                </Table.Body>
              </Table>
            </div>
        </TableCard>
      </div>
    </Auth>
  )
}
