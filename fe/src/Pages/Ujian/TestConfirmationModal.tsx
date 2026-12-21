import axios from 'axios';
import React, { useEffect, useState } from 'react'
import { HiOutlineQuestionMarkCircle } from 'react-icons/hi'
import { useRecoilState, useSetRecoilState } from 'recoil';
import { DataUjian } from '../../recoil/atom/DataUjian';
import { ServerTimeOffset } from '../../recoil/atom/ServerTimeOffset';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogBody, DialogTitle } from '../../components/ui/dialog';

export default function TestConfirmationModal({
  open = false,
  children,
  jid,
  onClose,
  onSubmit,
  onError,
  confirmText,
  cancelText,
  confirmColor,
  icon: Icon,
  iconClassName,
  blockIfUnanswered = 0
}: any) {
  const [show, setShow] = useState(open);
  const [id, setId] = useState(jid)
  const [disabled, setDisabled] = useState(false);
  const [, setDataUjian] = useRecoilState(DataUjian);
  const setServerTimeOffset = useSetRecoilState(ServerTimeOffset);

  const isBlocked = blockIfUnanswered > 0;

  const IconComp = Icon ?? HiOutlineQuestionMarkCircle;
  const computedIconClassName = iconClassName ?? (Icon ? 'mx-auto mb-4 h-14 w-14 text-sky-600 dark:text-sky-200' : 'mx-auto mb-4 h-14 w-14 text-red-600 dark:text-red-200');

  useEffect(() => {
    setShow(open);
    setId(jid);
    setDisabled(false);
  }, [open, jid]);

  const submit = async () => {
    setDisabled(true);
    try {
      if (id !== undefined && id !== null) {
        const res = await axios.post('/ujian/tes', { id: id });
        if (res.data?.server_time) {
          setServerTimeOffset(res.data.server_time - Date.now());
        }
        setDataUjian(res.data);
      }
      onSubmit?.();
      onClose?.();
    } catch (error) {
      onError(error?.response?.data?.message ? error.response.data.message : 'Tidak dapat melanjutkan ujian');
      onClose?.();
    }
  }

  return (
    <Dialog open={show} onOpenChange={(v) => { if (!v) onClose?.(); }}>
      <DialogContent className='max-w-md'>
        <DialogTitle className='sr-only'>Konfirmasi Ujian</DialogTitle>
        <DialogBody className='py-6'>
        <div className="flex flex-col items-center text-center">
          <IconComp className={computedIconClassName} />
          <div className="w-full px-1">
            <div className="mx-auto flex max-w-md flex-col gap-3">
              {children}
            </div>
          </div>

          <div className="mt-5 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
            <Button
              className="w-full"
              variant={confirmColor === 'gray' ? 'outline' : confirmColor === 'failure' ? 'destructive' : 'default'}
              onClick={submit}
              disabled={disabled || isBlocked}
              title={isBlocked ? `Masih ada ${blockIfUnanswered} soal belum dijawab` : ''}
            >
              {confirmText ?? (id !== undefined && id !== null ? 'Mulai Ujian' : 'Ya, Saya Yakin')}
            </Button>
            <Button
              className="w-full"
              variant="outline"
              onClick={onClose}
              disabled={disabled}
            >
              {cancelText ?? 'Batal'}
            </Button>
          </div>
        </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
