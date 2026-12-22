import axios from 'axios';
import React, { useEffect, useState } from 'react'
import { Button } from '../../components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { HiOutlineQuestionMarkCircle } from 'react-icons/hi'

export default function MonitorConfirm({ open = false, children, url = null, onClose, onSubmit, onError }: any) {
  const [show, setShow] = useState(open);
  const [link, setLink] = useState(url);
  const [disabled, setDisabled] = useState(false);

  useEffect(() => {
    setShow(open);
    setLink(url);
    setDisabled(false);
  }, [open, url])

  const submit = async () => {
    setDisabled(true);
    try {
      const res = await axios.patch(link);
      onSubmit(res);
    } catch (error) {
      onError(error);
    } finally {
      setDisabled(false);
    }
  }
  return (
    <Dialog open={show} onOpenChange={(value) => { if (!value) onClose?.(); }}>
      <DialogContent className='max-w-lg'>
        <DialogTitle className='sr-only'>Konfirmasi</DialogTitle>
        <DialogBody>
          <div className="text-center">
            <HiOutlineQuestionMarkCircle className="mx-auto mb-4 h-14 w-14 text-destructive" />
            <h3 className="mb-5 text-lg font-normal text-muted-foreground">
              {children}
            </h3>
            <div className="flex flex-col-reverse justify-center gap-2 sm:flex-row">
              <Button variant='destructive' onClick={submit} disabled={disabled}>Ya, Saya Yakin</Button>
              <Button variant='outline' onClick={onClose} disabled={disabled}>Tidak</Button>
            </div>
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
