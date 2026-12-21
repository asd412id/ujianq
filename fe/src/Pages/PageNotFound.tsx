import React, { useEffect } from 'react'
import { FaHome } from 'react-icons/fa'
import { Link } from 'react-router-dom'
import { Button } from '../components/ui/button';

export default function PageNotFound() {
  useEffect(() => {
    document.title = 'Halaman Tidak Ditemukan';
  }, []);
  return (
    <section className="bg-white">
      <div className="py-8 px-4 mx-auto max-w-screen-xl lg:py-16 lg:px-6">
        <div className="mx-auto max-w-screen-sm text-center">
          <h1 className="mb-4 text-7xl tracking-tight font-extrabold lg:text-9xl text-blue-700">404</h1>
          <p className="mb-4 text-3xl tracking-tight font-bold text-rose-600 md:text-4xl">Halaman tidak ditemukan.</p>
          <p className="mb-4 text-lg text-gray-500">Maaf, kami tidak dapat menemukan halaman yang Anda cari!</p>
          <div className="flex justify-center">
            <Link to="/">
              <Button className='flex items-center rounded-3xl'><FaHome className='w-5 h-5 mr-2' />Kembali</Button>
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
