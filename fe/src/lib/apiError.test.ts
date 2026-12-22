import { API_ERROR_FALLBACK, apiErrorMessage, isTransientRequestError } from './apiError';

describe('apiErrorMessage', () => {
  it('menampilkan pesan server untuk respons 4xx', () => {
    const message = apiErrorMessage({
      response: { status: 406, data: { message: 'Username "budi" sudah digunakan' } },
    });
    expect(message).toBe('Username "budi" sudah digunakan');
  });

  it('memakai fallback untuk respons 5xx', () => {
    const message = apiErrorMessage({
      response: { status: 500, data: { message: 'Terjadi kesalahan pada server' } },
    });
    expect(message).toBe(API_ERROR_FALLBACK);
  });

  it('memakai fallback untuk error jaringan tanpa response', () => {
    expect(apiErrorMessage({ message: 'Network Error' })).toBe(API_ERROR_FALLBACK);
    expect(apiErrorMessage({ isAxiosError: true, name: 'AxiosError', message: 'Network Error' })).toBe(API_ERROR_FALLBACK);
    expect(apiErrorMessage(null)).toBe(API_ERROR_FALLBACK);
  });

  it('mempertahankan pesan Error lokal non-Axios', () => {
    expect(apiErrorMessage(new Error('Sheet "Soal" tidak ditemukan pada file Excel'))).toBe(
      'Sheet "Soal" tidak ditemukan pada file Excel'
    );
  });

  it('menerima pesan string yang sudah ramah pengguna', () => {
    expect(apiErrorMessage('Gagal membaca file Excel. Silakan coba file lain.')).toBe(
      'Gagal membaca file Excel. Silakan coba file lain.'
    );
  });

  it('mendukung objek response sintetis tanpa status', () => {
    const message = apiErrorMessage({ response: { data: { message: 'Gagal mengunduh dokumen Word' } } });
    expect(message).toBe('Gagal mengunduh dokumen Word');
  });

  it('mendukung data string dari server 4xx', () => {
    expect(apiErrorMessage({ response: { status: 400, data: '  Data tidak valid  ' } })).toBe('Data tidak valid');
  });
});

describe('isTransientRequestError', () => {
  it('menganggap error jaringan dan 5xx/408/429 sebagai transient', () => {
    expect(isTransientRequestError(null)).toBe(true);
    expect(isTransientRequestError({ message: 'Network Error' })).toBe(true);
    expect(isTransientRequestError({ response: { status: 500 } })).toBe(true);
    expect(isTransientRequestError({ response: { status: 503 } })).toBe(true);
    expect(isTransientRequestError({ response: { status: 408 } })).toBe(true);
    expect(isTransientRequestError({ response: { status: 429 } })).toBe(true);
  });

  it('menganggap penolakan 4xx final sebagai non-transient', () => {
    expect(isTransientRequestError({ response: { status: 406 } })).toBe(false);
    expect(isTransientRequestError({ response: { status: 410 } })).toBe(false);
    expect(isTransientRequestError({ response: { status: 404 } })).toBe(false);
  });
});
