import React, { useEffect, useRef, useState } from 'react'
import { useRecoilState } from 'recoil';
import Notifications from '../components/Notifications';
import { expandSidebar } from '../recoil/atom/navigation';
import Breadcrumb from '../components/Breadcrumb';
import NavbarMenu from './NavbarMenu';
import SidebarMenu from './SidebarMenu';
import { MonitoringInterval } from '../recoil/atom/MonitoringInterval';

export default function BaseAuthLayout({ title, children, success = null, processError, showTitle = true, breadcrumb = null }: any) {
  const [notifSuccess, setNotifSuccess] = useState(null);
  const [notifError, setNotifError] = useState(null);
  const [sidebarToggle, setSidebarToggle] = useRecoilState(expandSidebar);
  const [monitoringPeserta, setMonitoringPeserta] = useRecoilState(MonitoringInterval);
  const monitoringPesertaRef = useRef(null);

  useEffect(() => {
    document.title = (title || 'Selamat Datang') + ' - ' + (process.env.REACT_APP_APPNAME || 'UjianQ');
  }, [title]);

  useEffect(() => {
    setNotifSuccess(success);
  }, [success]);

  useEffect(() => {
    if (processError) {
      const result = processError();
      setNotifError(result ?? null);
    }
  }, [processError]);

  useEffect(() => {
    monitoringPesertaRef.current = monitoringPeserta;
  }, [monitoringPeserta]);

  useEffect(() => {
    return () => {
      const tm = monitoringPesertaRef.current;
      if (tm) {
        clearTimeout(tm);
        setMonitoringPeserta(null);
      }
    };
  }, [setMonitoringPeserta]);

  useEffect(() => {
    if (window.innerWidth < 768) {
      setSidebarToggle(false);
    }
  }, [setSidebarToggle]);

  return (
    <>
      {notifSuccess && <Notifications message={notifSuccess} />}
      {notifError && <Notifications message={notifError} type='error' />}
      <NavbarMenu />
        <div className='relative flex h-[100dvh] overflow-hidden bg-gradient-to-b from-slate-50 via-slate-50 to-slate-100 text-slate-700'>
          <div className='pointer-events-none absolute inset-0'>
            <div className='absolute -top-24 -left-24 h-80 w-80 rounded-full bg-sky-500/10 blur-3xl' />
            <div className='absolute top-1/3 -right-28 h-96 w-96 rounded-full bg-violet-500/10 blur-3xl' />
            <div className='absolute -bottom-28 left-1/4 h-[28rem] w-[28rem] rounded-full bg-emerald-500/10 blur-3xl' />
            <div
              className='absolute inset-0 opacity-[0.04]'
              style={{
                backgroundImage: 'linear-gradient(to right, rgba(2,6,23,0.30) 1px, transparent 1px), linear-gradient(to bottom, rgba(2,6,23,0.30) 1px, transparent 1px)',
                backgroundSize: '56px 56px'
              }}
            />
          </div>

          {sidebarToggle && (
            <button
              type='button'
              aria-label='Close sidebar'
              className='fixed inset-0 z-20 bg-slate-900/30 backdrop-blur-sm md:hidden'
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setSidebarToggle(false);
              }}
            />
          )}
          <SidebarMenu />
          <main id='app-scroll-container' className={'w-full overflow-y-auto pt-20 transition-[padding] duration-200 ease-out ' + (sidebarToggle ? 'md:pl-80' : 'md:pl-0')}>
            <div className='px-4 sm:px-6 lg:px-10 py-6 flex flex-col gap-6'>
              {showTitle && (
                <div>
                  <Breadcrumb items={breadcrumb} />
                  <div className='flex items-center justify-between'>
                    <h2 className='font-bold tracking-tight text-2xl text-slate-800'>{title}</h2>
                  </div>
                </div>
              )}
              <div className="relative">{children}</div>
            </div>
          </main>
        </div>
    </>
  )
}
