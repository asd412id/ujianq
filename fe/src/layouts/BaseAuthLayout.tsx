import React, { useEffect, useRef, useState } from 'react'
import Notifications from '../components/Notifications';
import { useAppStore } from '../store/appStore';
import Breadcrumb from '../components/Breadcrumb';
import NavbarMenu from './NavbarMenu';
import SidebarMenu from './SidebarMenu';

export default function BaseAuthLayout({ title, children, success = null, processError, showTitle = true, breadcrumb = null }: any) {
  const [notifSuccess, setNotifSuccess] = useState(null);
  const [notifError, setNotifError] = useState(null);
  const sidebarToggle = useAppStore((state) => state.expandSidebar);
  const setSidebarToggle = useAppStore((state) => state.setExpandSidebar);
  const monitoringPeserta = useAppStore((state) => state.monitoringInterval);
  const setMonitoringPeserta = useAppStore((state) => state.setMonitoringInterval);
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
      <div className='app-shell-bg min-h-[100dvh] bg-background text-foreground'>
        <NavbarMenu />

        {sidebarToggle && (
          <button
            type='button'
            aria-label='Tutup menu'
            className='fixed inset-0 z-20 bg-slate-950/30 backdrop-blur-sm md:hidden'
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSidebarToggle(false);
            }}
          />
        )}

        <SidebarMenu />

        <main
          id='app-scroll-container'
          className={
            'h-[100dvh] overflow-y-auto pt-14 transition-[padding] duration-200 ease-out ' +
            (sidebarToggle ? 'md:pl-[264px]' : 'md:pl-0')
          }
        >
          <div className='mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8'>
            {showTitle && (
              <div>
                <Breadcrumb items={breadcrumb} />
                <h1 className='text-xl font-bold tracking-tight text-foreground sm:text-2xl'>{title}</h1>
              </div>
            )}
            <div className='relative'>{children}</div>
          </div>
        </main>
      </div>
    </>
  )
}
