import React from 'react';
import { render, screen } from '../../testUtils';
import MonitorConfirm from './MonitorConfirm';

describe('MonitorConfirm', () => {
  it('memberi nama aksesibel pada dialog konfirmasi', () => {
    render(
      <MonitorConfirm open onClose={() => {}} onSubmit={() => {}}>
        <p>Yakin menghentikan ujian?</p>
      </MonitorConfirm>
    );

    expect(screen.getByRole('dialog', { name: 'Konfirmasi' })).toBeInTheDocument();
    expect(screen.getByText('Yakin menghentikan ujian?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ya, Saya Yakin' })).toBeInTheDocument();
  });
});
