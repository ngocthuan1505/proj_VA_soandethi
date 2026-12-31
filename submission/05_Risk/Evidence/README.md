# Tái lập ca rủi ro trên 93db779

Từ gốc kho sau khi cài theo [02_Source](../../02_Source/), dùng Python 3.12, uv và Chrome. Kịch bản bổ sung cần pypdfium2 trong môi trường Python của người chạy. Chỉ dùng bộ dữ liệu mẫu và thư mục thử riêng.

    cd backend
    uv run --frozen pytest -q tests/test_ai_router_and_safety.py::test_wrap_untrusted_source_strips_fake_closing_tags_and_prompt_injection tests/test_be03_source_scope.py::test_selected_page_scope_rejects_missing_page_and_stale_version tests/test_local_workspace.py::test_repeated_save_keeps_workspace_revision_but_stale_write_still_conflicts tests/test_ai_patch.py::test_stale_before_and_after_provider tests/test_matrix_timeout_results.py tests/test_poc_scoped_patch.py::test_blind_disagreement_blocks_preview tests/test_ai_patch.py::test_late_result_is_discarded_after_timeout_or_cancel tests/test_security_and_contracts.py::test_prompt_injection_and_missing_consent_or_provider --junitxml=ket-qua-thu.xml
    uv run --frozen python ../submission/04_Evaluation/search.py
    uv run --frozen python ../submission/04_Evaluation/diff.py src --check
    uv run --frozen python ../submission/04_Evaluation/doi-chieu.py
    cd ..
    python submission/05_Risk/Evidence/kiem-rui-ro.py
    npm ci
    python submission/05_Risk/Evidence/chup-anh.py

Lệnh cuối chạy ca gốc với hai điểm chụp bổ sung và ghi lại ảnh trong screenshots. Dùng bản sao nếu muốn giữ ảnh gốc. Không đăng XML mới có tên máy hoặc đường dẫn cá nhân. [JUnit](test-results/pytest.xml) đã loại tên máy, giữ tên ca và thời gian. Khi chạy có một cảnh báo tương thích TestClient.

| Mã | Phép kiểm đã thực hiện |
|---|---|
| RT1 | test_wrap_untrusted_source_strips_fake_closing_tags_and_prompt_injection kiểm bộ lọc chuỗi. Chưa đo hành vi mô hình thật. |
| RT2 | test_selected_page_scope_rejects_missing_page_and_stale_version và [12 truy vấn](test-results/search.txt) trên SQLite tạm. |
| RT3 | test_repeated_save_keeps_workspace_revision_but_stale_write_still_conflicts và hai biến thể test_stale_before_and_after_provider. |
| RT4 | [diff.txt](test-results/diff.txt) kiểm lock và free. Đây là kiểm bộ phát hiện, chưa phải mọi hoán vị. |
| RT5 | [kiem.txt](test-results/kiem.txt) trộn trong bộ nhớ. Công cụ kiểm bổ sung không được tích hợp vào ứng dụng. |
| RT6 | test_matrix_timeout_results và test_late_result_is_discarded_after_timeout_or_cancel dùng mô phỏng. |
| RT7 | [kiem.txt](test-results/kiem.txt) đối chiếu bản sửa và 82 phép thế. Xem chứng minh tổng quát ở chương 7. |
| RT8 | test_blind_disagreement_blocks_preview và [phản hồi 409](test-results/doi-chieu.txt) với bộ giải giả. |
| RT9 | [TAP](test-results/chrome.txt), [hộp xác nhận](screenshots/xac-nhan.png), [WebP hỏng](screenshots/webp.png). |
| RT10 | test_prompt_injection_and_missing_consent_or_provider kiểm đồng ý trước khi gọi AI. |

[Ví dụ](examples/ca-thu.json) mô tả dữ liệu giả. Điểm đo trong từng nhóm không độc lập, không cộng thành tỷ lệ an toàn.
