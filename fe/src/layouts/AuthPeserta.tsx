import React, { useCallback, useEffect } from 'react'
import { useRecoilValue } from 'recoil';
import { useNavigate } from 'react-router-dom';
import { userDataAtom } from '../recoil/atom/userAtom';
import BaseAuthLayout from './BaseAuthLayout';

export default function AuthPeserta({ title, children, success = null, error = null }: any) {
  const userData = useRecoilValue(userDataAtom);
  const navigate = useNavigate();

  useEffect(() => {
    if (!userData?.username) {
      navigate('/');
    }
  }, [navigate, userData?.username]);

  const processError = useCallback(() => error, [error]);

  if (!userData?.username) {
    return null;
  }

  return (
    <BaseAuthLayout title={title} success={success} processError={processError} showTitle={false}>
      {children}
    </BaseAuthLayout>
  )
}
