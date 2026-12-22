import { handleDownload } from './Helpers';

describe('handleDownload', () => {
  const originalFetch = (global as any).fetch;
  const originalCreate = window.URL.createObjectURL;
  const originalRevoke = window.URL.revokeObjectURL;

  afterEach(() => {
    (global as any).fetch = originalFetch;
    window.URL.createObjectURL = originalCreate;
    window.URL.revokeObjectURL = originalRevoke;
  });

  it('tidak membuat unduhan saat respons HTTP gagal', async () => {
    (global as any).fetch = jest.fn().mockResolvedValue({ ok: false, status: 404, blob: jest.fn() });
    const createObjectURL = jest.fn();
    window.URL.createObjectURL = createObjectURL as any;
    const onError = jest.fn();

    const result = await handleDownload('/templates/template_peserta.xlsx', 'DATA PESERTA UJIAN.xlsx', onError);

    expect(result).toBe(false);
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('mengunduh berkas saat respons sukses', async () => {
    const blob = new Blob(['data']);
    (global as any).fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, blob: jest.fn().mockResolvedValue(blob) });
    const createObjectURL = jest.fn().mockReturnValue('blob:uji');
    window.URL.createObjectURL = createObjectURL as any;
    window.URL.revokeObjectURL = jest.fn() as any;
    const click = jest.fn();
    const originalCreateElement = document.createElement.bind(document);
    const spy = jest.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      const el = originalCreateElement(tag);
      if (tag === 'a') {
        (el as HTMLAnchorElement).click = click;
      }
      return el;
    }) as any);

    const result = await handleDownload('/templates/template_peserta.xlsx', 'DATA PESERTA UJIAN.xlsx');

    expect(result).toBe(true);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
