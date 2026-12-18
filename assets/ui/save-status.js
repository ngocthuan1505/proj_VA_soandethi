export function saveFailureMessage(error, conflict = false) {
  if (conflict) return 'Có bản mới ở cửa sổ khác. Chọn bản để tiếp tục; không tự ghi đè.';
  if (error?.localSaveFailed) return 'Không lưu được bản tạm trên máy. Giữ trang mở và tải bản sao trước khi thử lại.';
  if (error?.status === 413) return 'Chưa đồng bộ · Kho dữ liệu vượt giới hạn máy chủ. Giảm tệp đính kèm hoặc liên hệ quản trị viên.';
  if ([401, 403].includes(error?.status)) return 'Chưa đồng bộ · Phiên đăng nhập hoặc quyền truy cập không còn hợp lệ. Đăng nhập lại đúng tài khoản.';
  if (error?.status === 429) return 'Chưa đồng bộ · Máy chủ đang giới hạn số lần lưu. Chờ một lúc rồi thử lại.';
  if (error?.status >= 500) return 'Chưa đồng bộ · Máy chủ đang gặp lỗi. Bản chờ đồng bộ được giữ để thử lại.';
  return 'Chưa đồng bộ · Không kết nối được máy chủ hoặc chưa nhận xác nhận lưu. Kiểm tra mạng rồi thử lại.';
}
