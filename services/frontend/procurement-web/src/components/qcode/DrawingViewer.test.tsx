import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { LanguageProvider } from '../../context/LanguageContext';
import { itemsApi, type DrawingImage } from '../../services/itemsApi';
import { permissionsFor } from '../../utils/permissions';
import { DrawingViewer } from './DrawingViewer';
import { DrawingCompareProvider } from './drawingCompare';

const perms = vi.hoisted(() => ({ role: 'REQUESTOR' as string }));
vi.mock('../../hooks/usePermissions', () => ({
  usePermissions: () => permissionsFor(perms.role as never),
}));

const img = (no: string, patch: Partial<DrawingImage> = {}): DrawingImage => ({
  id: Number(no.replace(/\D/g, '')) || 1,
  drawing_no: no,
  sha256: no.padEnd(64, 'a'),
  width: 800,
  height: 600,
  bytes: 1000,
  url: `/api/v1/drawings/${no}.webp`,
  thumb_url: `/api/v1/drawings/${no}.webp?size=thumb`,
  source: 'fdm',
  hidden: false,
  uploaded_by: '',
  ...patch,
});

const renderViewer = (code = 'QCAA31103', token: string | null = 't') =>
  render(
    <LanguageProvider>
      <DrawingCompareProvider>
        <DrawingViewer code={code} token={token} />
      </DrawingCompareProvider>
    </LanguageProvider>,
  );

describe('DrawingViewer', () => {
  beforeEach(() => {
    perms.role = 'REQUESTOR';
    // jsdom here has no usable localStorage; the language provider reads it.
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows one drawing large, switches with thumbnails, arrows and keys, and zooms', async () => {
    vi.spyOn(itemsApi, 'drawings').mockResolvedValue({ qcode: 'QCAA31103', images: [img('ND00357881'), img('ND00357882')] });
    renderViewer();
    expect((await screen.findByAltText('Drawing ND00357881')).getAttribute('src')).toMatch(/ND00357881\.webp$/);
    expect(screen.getByText('1 / 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show drawing ND00357882' }));
    expect(screen.getByAltText('Drawing ND00357882')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByAltText('Drawing ND00357881')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous drawing' }));
    expect(screen.getByAltText('Drawing ND00357882')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByText('150%')).toBeTruthy();
    expect((screen.getByAltText('Drawing ND00357882') as HTMLImageElement).style.width).toBe('1200px');
    fireEvent.click(screen.getByRole('button', { name: 'Fit to the frame' }));
    expect(screen.getByText('Fit')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Download/ }).getAttribute('download')).toBe('ND00357882.webp');
  });

  it('asks to sign in when there is no session', () => {
    renderViewer('QCAA31103', null);
    expect(screen.getByText('Sign in to see the FDM drawings.')).toBeTruthy();
  });

  it('adds a picture from a file and shows it first', async () => {
    vi.spyOn(itemsApi, 'drawings').mockResolvedValue({ qcode: 'QCAA31103', images: [] });
    const upload = vi.spyOn(itemsApi, 'uploadDrawing').mockResolvedValue(img('photo9', { source: 'upload', uploaded_by: 'VH000002' }));
    const { container } = renderViewer();
    expect(await screen.findByText('No drawing on FDM for this code.')).toBeTruthy();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['png-bytes'], 'photo9.png', { type: 'image/png' })] } });
    expect(await screen.findByAltText('Drawing photo9')).toBeTruthy();
    expect(upload).toHaveBeenCalledWith('t', 'QCAA31103', expect.objectContaining({ fileName: 'photo9.png', contentType: 'image/png' }));
    expect(screen.getByText(/Uploaded · VH000002/)).toBeTruthy();
  });

  it('shows the error of a refused upload', async () => {
    vi.spyOn(itemsApi, 'drawings').mockResolvedValue({ qcode: 'QCAA31103', images: [] });
    const { ApiError } = await import('../../services/procurementApi');
    vi.spyOn(itemsApi, 'uploadDrawing').mockRejectedValue(new ApiError(422, 'UPLOAD_NOT_IMAGE', 'no'));
    const { container } = renderViewer();
    await screen.findByText('No drawing on FDM for this code.');
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] },
    });
    expect((await screen.findByRole('alert')).textContent).toContain('not a picture');
  });

  it('lets an admin hide an FDM drawing; others do not see the button', async () => {
    vi.spyOn(itemsApi, 'drawings').mockResolvedValue({ qcode: 'QCAA31103', images: [img('ND1')] });
    renderViewer();
    await screen.findByAltText('Drawing ND1');
    expect(screen.queryByRole('button', { name: /Hide/ })).toBeNull();
    cleanup();

    perms.role = 'ADMIN';
    const hide = vi.spyOn(itemsApi, 'setDrawingHidden').mockResolvedValue(img('ND1', { hidden: true }));
    renderViewer();
    fireEvent.click(await screen.findByRole('button', { name: /Hide/ }));
    await waitFor(() => expect(hide).toHaveBeenCalledWith('t', 'QCAA31103', 1, true));
    expect(await screen.findByText('Every drawing of this code is hidden.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show hidden (1)' }));
    expect(screen.getByRole('button', { name: /Show again/ })).toBeTruthy();
  });

  it('picks pictures for the comparison and opens them side by side', async () => {
    vi.spyOn(itemsApi, 'drawings').mockResolvedValue({ qcode: 'QCAA31103', images: [img('ND1'), img('ND2')] });
    renderViewer();
    await screen.findByAltText('Drawing ND1');
    fireEvent.click(screen.getByRole('button', { name: /^Compare$/ }));
    const tray = screen.getByRole('region', { name: 'Pictures to compare' });
    expect((within(tray).getByRole('button', { name: 'Compare (1)' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Show drawing ND2' }));
    fireEvent.click(screen.getByRole('button', { name: /^Compare$/ }));
    fireEvent.click(within(tray).getByRole('button', { name: 'Compare (2)' }));
    const dialog = screen.getByRole('dialog', { name: 'Compare pictures' });
    expect(within(dialog).getAllByAltText(/Drawing ND[12]/)).toHaveLength(2);
    fireEvent.click(within(dialog).getByRole('button', { name: /Overlay/ }));
    expect(within(dialog).getByRole('slider', { name: 'Blend of the two pictures' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Compare pictures' })).toBeNull();
  });
});
