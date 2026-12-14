# Demo giao diện đồng nhất (bản chạy thử trên trình duyệt)

Bản thiết kế giao diện mới (16 màn, nền sáng và nền tối) chạy như web thật để bấm thử. Đây là **bản mẫu với dữ liệu giả**, không nối API và không lưu gì.

## Chạy

```powershell
node docs/design/demo-ui-dong-nhat/serve.mjs
```

Mở `http://127.0.0.1:4198`. Nút mặt trăng / mặt trời ở góc phải thanh trên chuyển nền sáng – tối. Đổi cổng bằng biến `PORT`.

## Thành phần

- `*.dc.html`: các màn; đây là bản chuẩn (canvas thiết kế cũ chỉ tới bước đổi logo). Màn `*Toi` là nền tối, sinh bằng cách đổi màu từ bản sáng.
- `runtime.js`: bộ chạy tối giản cho định dạng `.dc.html` (`{{...}}`, `sc-for`, `sc-if`, `dc-import`, `onClick`/`onChange`/`onInput`, link giữa các màn).
- `serve.mjs`: máy chủ tĩnh chỉ nghe ở `127.0.0.1`.
