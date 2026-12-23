// Assistant (company LLM chat, /api/v1/assistant): error texts by the server's code.
export const assistant = {
  en: {
    error: {
      LLM_NOT_CONFIGURED: 'The assistant is not set up on the server.',
      LLM_UNAVAILABLE: 'The assistant service cannot be reached. Try again later.',
      LLM_TIMEOUT: 'The assistant took too long to answer. Try again or ask a shorter question.',
      LLM_FORBIDDEN: 'The assistant service refused the request. Ask the administrator to check its access.',
      LLM_SSO_FAILED: 'The sign-in to the assistant service failed. Check that the SSO agent runs on the server PC.',
      LLM_ERROR: 'The assistant service failed. Try again later.',
      LLM_BAD_ANSWER: 'The assistant service gave an answer that cannot be read.',
      LLM_EMPTY_MESSAGE: 'Write a question first.',
      LLM_MESSAGE_TOO_LONG: 'The question is too long. Shorten it.',
      other: 'The question could not be sent.',
    },
  },
  vi: {
    error: {
      LLM_NOT_CONFIGURED: 'Máy chủ chưa cài đặt trợ lý.',
      LLM_UNAVAILABLE: 'Không kết nối được dịch vụ trợ lý. Hãy thử lại sau.',
      LLM_TIMEOUT: 'Trợ lý trả lời quá lâu. Hãy thử lại hoặc hỏi ngắn hơn.',
      LLM_FORBIDDEN: 'Dịch vụ trợ lý từ chối yêu cầu. Nhờ quản trị viên kiểm tra quyền truy cập.',
      LLM_SSO_FAILED: 'Không đăng nhập được dịch vụ trợ lý. Kiểm tra SSO agent đang chạy trên máy chủ.',
      LLM_ERROR: 'Dịch vụ trợ lý bị lỗi. Hãy thử lại sau.',
      LLM_BAD_ANSWER: 'Không đọc được câu trả lời của dịch vụ trợ lý.',
      LLM_EMPTY_MESSAGE: 'Hãy nhập câu hỏi trước.',
      LLM_MESSAGE_TOO_LONG: 'Câu hỏi quá dài. Hãy rút ngắn.',
      other: 'Không gửi được câu hỏi.',
    },
  },
};
