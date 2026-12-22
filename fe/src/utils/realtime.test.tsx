import React from 'react';
import { render } from '../testUtils';
import { useExamEvents } from './realtime';

class MockEventSource {
  static instances: MockEventSource[] = [];
  url: string;
  options: any;
  onopen: any = null;
  onerror: any = null;
  listeners: Record<string, any[]> = {};

  constructor(url: string, options?: any) {
    this.url = url;
    this.options = options;
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, callback: any) {
    this.listeners[type] = [...(this.listeners[type] || []), callback];
  }

  removeEventListener(type: string, callback: any) {
    this.listeners[type] = (this.listeners[type] || []).filter((cb) => cb !== callback);
  }

  close() {}
}

function Harness({ onEvent }: any) {
  useExamEvents('kategori-1', 'jadwal-1', onEvent);
  return null;
}

describe('useExamEvents', () => {
  const originalEventSource = window.EventSource;

  beforeEach(() => {
    MockEventSource.instances = [];
    localStorage.clear();
    (window as any).EventSource = MockEventSource;
  });

  afterAll(() => {
    (window as any).EventSource = originalEventSource;
  });

  it('menyertakan sekolahId aktif pada URL SSE (EventSource tidak bisa kirim header)', () => {
    localStorage.setItem('activeSekolahId', 'sekolah-1');

    render(<Harness onEvent={() => {}} />);

    expect(MockEventSource.instances).toHaveLength(1);
    expect(MockEventSource.instances[0].url).toBe('/jadwals/kategori-1/jadwal-1/events?sekolahId=sekolah-1');
    expect(MockEventSource.instances[0].options).toEqual({ withCredentials: true });
  });

  it('tidak menambahkan sekolahId bila tidak ada sekolah aktif', () => {
    render(<Harness onEvent={() => {}} />);

    expect(MockEventSource.instances).toHaveLength(1);
    expect(MockEventSource.instances[0].url).toBe('/jadwals/kategori-1/jadwal-1/events');
  });
});
