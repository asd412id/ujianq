import React from 'react';
import { render, screen } from '../testUtils';
import FormField from './FormField';
import PasswordInput from './PasswordInput';
import SearchSelect from './SearchSelect';
import { NativeSelect } from './ui/native-select';

describe('FormField label associations', () => {
  it('menghubungkan label password ke input', () => {
    render(
      <FormField label='Password' htmlFor='password-test'>
        <PasswordInput id='password-test' value='' onChange={() => {}} />
      </FormField>
    );
    expect(screen.getByLabelText('Password')).toHaveAttribute('id', 'password-test');
  });

  it('menghubungkan label SearchSelect ke trigger', () => {
    render(
      <FormField label='Sekolah' htmlFor='sekolah-test'>
        <SearchSelect id='sekolah-test' options={[]} value={null} onChange={() => {}} />
      </FormField>
    );
    expect(screen.getByLabelText('Sekolah')).toHaveAttribute('id', 'sekolah-test');
  });

  it('menghubungkan label NativeSelect ke select', () => {
    render(
      <FormField label='Tipe Soal' htmlFor='tipe-test'>
        <NativeSelect id='tipe-test'>
          <option value='PG'>PG</option>
        </NativeSelect>
      </FormField>
    );
    expect(screen.getByLabelText('Tipe Soal')).toHaveAttribute('id', 'tipe-test');
  });
});
