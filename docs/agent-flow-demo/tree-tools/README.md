# Bộ tool cây tiến độ (bản thử)

Một MCP server viết bằng Node, không cần cài thư viện, chưa nối vào app.

## Cách dùng chính: gắn vào agent đang code

    node server.mjs --vai phien --repo <repo> --du-lieu du-lieu --mau ../tree-sidebar-ai.html --ra ../tree-sidebar-tool.html

Agent có 2 tool: `xem_cay` và `cap_nhat_cay`. Lời dặn khi nào cập nhật nằm trong `instructions` của server, nên agent tự làm ở cuối lượt có thay đổi, không cần ai nhắc. Server biết phiên qua biến `CLAUDE_CODE_SESSION_ID` để dò lại lời người dùng. Agent khác Claude Code vẫn ghi được, nhưng chỉ nhận bằng chứng git.

## Dựng cây lần đầu từ lịch sử cũ

Hai agent riêng, mỗi agent chỉ thấy tool của mình:

| Vai | Tool | Việc |
|---|---|---|
| `nhat-ky` | `phien_moi` | phiên nào có tin chưa ghi |
| | `doc_phien` | đọc khúc lời thoại chưa ghi, đã che khoá/email |
| | `kiem_bang_chung` | PR/commit có thật và đã merge chưa |
| | `ghi_nhat_ky` | ghi dòng nhật ký, đánh dấu đã đọc tới đâu |
| `cay` | `doc_cay` | xem cây |
| | `doc_nhat_ky` | dòng nhật ký chưa gắn vào cây |
| | `sua_cay` | thêm nút, gắn dòng, đổi trạng thái, ghi chú, ghi hướng xử lý |

Luật do tool giữ, không trông vào việc agent nhớ:
- "xong" phải có câu người dùng (tool dò lại nguyên văn) hoặc mã đã merge (tool hỏi git).
- Đề bài agent cha viết cho phiên con không tính là lời người dùng.
- Đánh dấu xong mà còn việc dở thì phải nói việc đó nằm ở nút nào, hoặc vì sao bỏ qua.
- Nút cha không thể xong khi việc con chưa xong; thêm việc con dở thì cha tự mở lại.
- Hướng: "bỏ" phải trích đúng câu người dùng nói, không có thì là "agent bỏ, bạn chưa quyết"; "chốt" cần câu người dùng chọn hoặc mã đã merge; mỗi nút chỉ một hướng chốt.
- Hướng từng chốt mà không còn đúng thì chuyển sang "đã bị thay", trỏ tới cái thay nó. Mỗi lần chốt hướng mới, tool liệt kê các hướng chốt cũ cùng mảng để agent soát.
- Không có lệnh xoá, gộp, dời, đổi tên. Một thao tác sai thì cả loạt không được ghi.

Tool KHÔNG kiểm được nghĩa: câu trích có thật, nhưng có đúng là lời xác nhận hay không thì vẫn do agent hiểu.

Dữ liệu là hai file chỉ ghi thêm: `nhat-ky.jsonl`, `thao-tac.jsonl`. Cây được dựng lại từ `thao-tac.jsonl`, nên xem lại được cây ở mọi thời điểm.

    node --test test.mjs
    node server.mjs --vai nhat-ky --nguon <thư mục log Claude> --repo <repo> --du-lieu <thư mục lưu>

Đổ cây vào mockup (chạy lại sau mỗi lần cây đổi):

    node ve.mjs --nguon <log> --repo <repo> --du-lieu du-lieu --mau ../tree-sidebar-ai.html --ra ../tree-sidebar-tool.html

`du-lieu/` có trích lời người dùng nên bị chặn khỏi git. `du-lieu/tam/` là bản lưu tạm, xoá được.

Đọc bù những phiên không gắn MCP (chạy tay). Thêm `--thu` để chỉ xem sẽ làm gì, `--theo-doi 60` để chạy mãi:

    node cap-nhat.mjs --nguon <log> --repo <repo> --du-lieu du-lieu --mau ../tree-sidebar-ai.html --ra ../tree-sidebar-tool.html --yen 10

`du-lieu/ban-goc/` là cây người dùng đã duyệt ngày 25/12/2026; chép đè hai file trong đó để quay lại.

Chưa có: đọc phiên OMP, nối vào app.
