export const items = {
  en: {
    errors: {
      CONFIG_CHANGED: 'Someone saved the crawl settings since you opened them; they were read again.',
      CONFIG_INVALID: 'A value is out of range; check the limits next to each field.',
      NO_CATEGORIES: 'Load the category list from EMS first (step 1).',
      NO_CATEGORY_CHOSEN: 'Tick at least one category to crawl.',
      OPSFLOW_UNAVAILABLE: 'ops-workflow does not answer; EMS cannot be reached.',
      PERMISSION_DENIED: 'Your role may not do this.',
      SYNC_ALREADY_RUNNING: 'A crawl is already running; wait for it or stop it first.',
      network: 'procurement-api does not answer.',
      other: 'The server refused ({{code}}): {{message}}',
    },
  },
  vi: {
    errors: {
      CONFIG_CHANGED: 'Có người đã lưu cài đặt crawl sau khi bạn mở; cài đặt đã được đọc lại.',
      CONFIG_INVALID: 'Có giá trị nằm ngoài giới hạn; xem giới hạn cạnh từng ô.',
      NO_CATEGORIES: 'Hãy tải danh sách nhóm hàng từ EMS trước (bước 1).',
      NO_CATEGORY_CHOSEN: 'Hãy chọn ít nhất một nhóm hàng để crawl.',
      OPSFLOW_UNAVAILABLE: 'ops-workflow không phản hồi; không kết nối được EMS.',
      PERMISSION_DENIED: 'Vai trò của bạn không được làm việc này.',
      SYNC_ALREADY_RUNNING: 'Đang có một lượt crawl chạy; hãy chờ hoặc dừng nó trước.',
      network: 'procurement-api không phản hồi.',
      other: 'Máy chủ từ chối ({{code}}): {{message}}',
    },
  },
};
