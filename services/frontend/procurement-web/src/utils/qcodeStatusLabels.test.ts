import { describe, expect, it } from 'vitest';
import { qcodeStatusLabels, upStatusLabel } from './qcodeStatusLabels';

describe('qcodeStatusLabels', () => {
  it('includes all required EN and VI labels from §2.7', () => {
    const en = qcodeStatusLabels('en');
    const vi = qcodeStatusLabels('vi');

    expect(en.UP001).toBe('Price Registration');
    expect(vi.UP001).toBe('Đã đăng ký đơn giá');
    expect(en.UP004).toBe('Complete RFQ');
    expect(vi.UP004).toBe('Đã hoàn tất báo giá');
    expect(en.UP005).toBe('None Price');
    expect(vi.UP005).toBe('Chưa có giá');
    expect(en.STOP_PO).toBe('Stop PO');
    expect(vi.STOP_PO).toBe('Ngừng PO');
    expect(en.DISUSE).toBe('Manually locked');
    expect(vi.DISUSE).toBe('Khoá thủ công');
    expect(en.stop_po_reactivated).toBe('Stop PO lifted');
    expect(vi.stop_po_reactivated).toBe('Đã mở lại Stop PO');
  });

  it('names the price refresh with the standard EMS re-read text', () => {
    expect(qcodeStatusLabels('en').refreshPrices).toBe('Refresh from EMS');
    expect(qcodeStatusLabels('vi').refreshPrices).toBe('Cập nhật từ EMS');
  });

  it('falls back to raw code for unknown UP codes', () => {
    expect(upStatusLabel('UP001', 'en')).toBe('Price Registration');
    expect(upStatusLabel('UP006', 'en')).toBe('None RFQ');
    expect(upStatusLabel('UP006', 'vi')).toBe('Chưa có RFQ');
    expect(upStatusLabel('UP999', 'vi')).toBe('UP999');
    expect(upStatusLabel('', 'en')).toBe('');
  });
});
