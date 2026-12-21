import axios from 'axios';
import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';
import { Button } from './ui/button';

export default function DeleteModal({ open = false, text = '', url = null, onClose, onSubmit, onError }: any) {
  const [show, setShow] = useState(open);
  const [title, setTitle] = useState(text);
  const [link, setLink] = useState(url);
  const [disabled, setDisabled] = useState(false);

  useEffect(() => {
    setShow(open);
    setTitle(text);
    setLink(url);
    setDisabled(false);
  }, [open, text, url]);

  const submit = async () => {
    setDisabled(true);
    try {
      const res = await axios.delete(link);
      setDisabled(false);
      onSubmit(res);
    } catch (error) {
      setDisabled(false);
      onError?.(error);
    }
  };

  return (
    <AlertDialog open={show} onOpenChange={(value) => !value && !disabled && onClose?.()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <div className='mb-1 flex h-11 w-11 items-center justify-center rounded-full bg-destructive/10 text-destructive'>
            <AlertTriangle className='h-5 w-5' />
          </div>
          <AlertDialogTitle>Hapus data ini?</AlertDialogTitle>
          <AlertDialogDescription>
            Data yang dihapus tidak dapat dikembalikan.
            {title ? <span className='mt-1 block font-semibold text-foreground'>{title}</span> : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={disabled} onClick={onClose}>
            Batal
          </AlertDialogCancel>
          <Button variant='destructive' onClick={submit} disabled={disabled}>
            {disabled ? <Loader2 className='h-4 w-4 animate-spin' /> : null}
            Ya, hapus
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
