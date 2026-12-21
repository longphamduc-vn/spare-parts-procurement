/** EBOM › Progress: coverage of the registration per machine or unit. */
export const ebomProgress = {
  en: {
    level: 'Level',
    byMachine: 'By machine',
    byUnit: 'By unit',
    hint: 'Progress measures coverage, not correctness. Click a line to open it in Register.',
    count: '{{n}} line(s)',
    empty: 'No machine in this process.',
    missing: 'Missing: {{list}}',
    differCount: '{{n}} assembly(ies)',
    codes: 'Codes of the process: {{n}}, {{open}} not placed',
    col: { target: 'Target', line: 'Line', assemblies: 'Assemblies with codes', required: 'Required types met', coarse: 'Machine/unit rows', differs: 'Differs from similar', updated: 'Updated' },
  },
  vi: {
    level: 'Cấp',
    byMachine: 'Theo máy',
    byUnit: 'Theo cụm',
    hint: 'Tiến độ đo độ phủ, không đo độ đúng. Bấm một dòng để mở ở tab Đăng ký.',
    count: '{{n}} dòng',
    empty: 'Công đoạn chưa có máy.',
    missing: 'Thiếu: {{list}}',
    differCount: '{{n}} bộ phận',
    codes: 'Mã của công đoạn: {{n}}, {{open}} chưa đặt',
    col: { target: 'Cơ cấu', line: 'Line', assemblies: 'Bộ phận có mã', required: 'Loại bắt buộc đạt', coarse: 'Dòng ở máy/cụm', differs: 'Khác cơ cấu tương tự', updated: 'Cập nhật' },
  },
};
