import React, { useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../store/appStore';
import BaseAuthLayout from './BaseAuthLayout';

export default function AuthPeserta({ title, children, success = null, error = null }: any) {
  const userData = useAppStore((state) => state.userData);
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
