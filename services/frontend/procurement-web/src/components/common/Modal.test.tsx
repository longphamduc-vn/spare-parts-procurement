import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Modal } from './Modal';

vi.mock('../../context/LanguageContext', async () => {
  const { translator } = await import('../../i18n/translate');
  return { useLanguage: () => ({ language: 'en', t: translator('en') }) };
});

describe('Modal', () => {
  afterEach(cleanup);

  it('renders dialog with title, body, and footer', () => {
    render(
      <Modal title="Sample modal" subtitle="Helper text" onClose={vi.fn()} footer={<button type="button">OK</button>}>
        <p>Modal content</p>
      </Modal>,
    );
    expect(screen.getByRole('dialog', { name: 'Sample modal' })).toBeTruthy();
    expect(screen.getByText('Helper text')).toBeTruthy();
    expect(screen.getByText('Modal content')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'OK' })).toBeTruthy();
  });

  it('closes on Escape and close button', () => {
    const onClose = vi.fn();
    render(
      <Modal title="Closable" onClose={onClose}>
        <p>Body</p>
      </Modal>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('respects closeOnBackdrop', () => {
    const onClose = vi.fn();
    const { container } = render(
      <Modal title="Locked" closeOnBackdrop={false} onClose={onClose}>
        <p>Body</p>
      </Modal>,
    );
    fireEvent.click(container.firstChild as Element);
    expect(onClose).not.toHaveBeenCalled();
  });
});
