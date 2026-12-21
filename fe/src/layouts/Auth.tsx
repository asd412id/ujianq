import React, { useCallback, useEffect } from 'react'
import { useRecoilValue } from 'recoil';
import { useNavigate } from 'react-router-dom';
import { userDataAtom } from '../recoil/atom/userAtom';
import BaseAuthLayout from './BaseAuthLayout';

export default function Auth({ title, children, success = null, error = null, breadcrumb = null }: any) {
  const userData = useRecoilValue(userDataAtom);
  const navigate = useNavigate();

  useEffect(() => {
    if (!userData?.role) {
      navigate('/ujian');
    }
  }, [navigate, userData?.role]);

  const processError = useCallback(() => {
    if (userData?.role === 'SUPERADMIN' && error === 'Pilih sekolah terlebih dahulu') {
      if (window.location.pathname !== '/superadmin/sekolah') {
        navigate('/superadmin/sekolah');
      }
      return null;
    }
    return error;
  }, [error, navigate, userData?.role]);

  if (!userData?.role) {
    return null;
  }

  return (
    <BaseAuthLayout title={title} success={success} processError={processError} showTitle={true} breadcrumb={breadcrumb}>
      {children}
    </BaseAuthLayout>
  )
}
