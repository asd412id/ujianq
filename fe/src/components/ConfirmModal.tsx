import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from './ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';

export default function ConfirmModal({ open = false, children, accept = 'Ya', reject = 'Tidak', onSubmit, onClose, title = 'Konfirmasi' }: any) {
  const [show, setShow] = useState(open);
  const [disabled, setDisabled] = useState(false);

  useEffect(() => {
    setShow(open);
    setDisabled(false);
  }, [open]);

  const submit = () => {
    setDisabled(true);
    onSubmit();
  };

  return (
    <AlertDialog open={show} onOpenChange={(value) => !value && onClose?.()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
        </AlertDialogHeader>
        <div className='text-[13px] leading-relaxed text-muted-foreground'>{children}</div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={disabled} onClick={onClose}>
            {reject}
          </AlertDialogCancel>
          <Button variant='destructive' onClick={submit} disabled={disabled}>
            {disabled ? <Loader2 className='h-4 w-4 animate-spin' /> : null}
            {accept}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
