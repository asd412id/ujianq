import React from 'react';
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { screen } from '@testing-library/react';

const mounted: Array<{ root: Root; container: HTMLDivElement }> = [];

export function cleanup() {
  while (mounted.length > 0) {
    const item = mounted.pop();
    if (!item) continue;
    act(() => {
      item.root.unmount();
    });
    item.container.remove();
  }
}

export function render(ui: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const item = { root, container };
  mounted.push(item);

  act(() => {
    root.render(ui);
  });

  return {
    container,
    unmount: () => {
      const index = mounted.indexOf(item);
      if (index >= 0) mounted.splice(index, 1);
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

export { screen };
