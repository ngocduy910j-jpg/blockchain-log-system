# BlockLog Guard · Kịch bản bảo vệ 7 phút

## Chuẩn bị

Chạy `npm ci` khi cài mới, sau đó `npm test` và `npm run demo`. Mở http://localhost:3100/login bằng Chrome. Dùng tài khoản thử `admin` với mật khẩu `admin123`. Cổng có thể đổi bằng biến `DEMO_PORT`. Đợi thông báo server đã chạy. Khi khởi động lần đầu, Hardhat có thể cần tải trình biên dịch. Chuẩn bị trước trên chính máy trình chiếu.

Mạng Hardhat và SQLite của chế độ demo chỉ tồn tại trong RAM. Nhấn Ctrl+C để dừng và chạy lại nếu cần dữ liệu mới. Dùng tệp [examples/demo.csv](examples/demo.csv) trong thư mục dự án, không đưa log nhạy cảm vào buổi trình chiếu.

## Trình tự trình diễn

| Thời gian | Thao tác | Điểm cần trình bày |
|---|---|---|
| 0–1 phút | Mở Dashboard và chỉ vào khối trạng thái blockchain | “Mục tiêu của em là phát hiện thay đổi sau khi tiếp nhận log. SQLite lưu nội dung để tra cứu. Smart Contract lưu ID, SHA-256, thời gian và ví ghi.” |
| 1–2 phút | Vào Danh sách log → Nhập tệp log → chọn demo.csv → Kiểm tra tất cả | Tệp có ba sự kiện. Lần quét ban đầu trên 10 log mẫu có 9 khớp, 1 bị sửa. Đăng nhập cũng sinh log nên tổng sẽ tăng. Chỉ công bố số đang hiển thị khi quét xong. |
| 2–3 phút | Tìm HTTP_OK, mở Chi tiết → Kiểm tra toàn vẹn | Chỉ hai chuỗi hash, mã giao dịch, số block và thời điểm ghi. Giải thích cách chuẩn hóa trường, sắp xếp khóa và băm JSON UTF-8. |
| 3–4 phút | Giả mạo (Demo) → nhập mô tả khác → Thực hiện → Kiểm tra toàn vẹn | Bản ghi vừa sửa cần xác minh lại. Chỉ khi đọc hash từ hợp đồng mới kết luận sai lệch. Nhấn Khôi phục log rồi kiểm tra lại. Dữ liệu gốc dùng để khôi phục đến từ bản sao mô phỏng trong DB. |
| 4–5 phút | Tìm DEMO_DELETE → Chi tiết → Xóa khỏi DB → xác nhận | Chỉ xóa bản ghi thử. Đợi quét xong, chỉ ID thiếu trong DB. Giải thích phép lấy hiệu tập ID trên hợp đồng và tập ID trong DB. Việc thiếu ID cần điều tra thêm để xác định nguyên nhân. |
| 5–6 phút | Mở Audit & Tài khoản, sau đó trở lại danh sách, xuất Excel và In / PDF | Xem người thao tác, thời điểm và kết quả. Trong hộp thoại in chọn Lưu dưới dạng PDF. Báo cáo gồm toàn bộ log hiện có và thông tin đối soát gần nhất, không giới hạn theo bộ lọc. |
| 6–7 phút | Quay lại Dashboard | Nêu lịch tự động mỗi phút của bản demo. Giải thích giới hạn, chi phí một giao dịch mỗi log và hướng phát triển. |

Nếu cần minh họa mất kết nối, chạy một phiên riêng trong cửa sổ PowerShell mới, chọn cổng RPC local đang trống và đóng cửa sổ sau khi thử.

```powershell
$env:PORT = "3101"
$env:BLOCKCHAIN_RPC = "http://127.0.0.1:37542"
$env:DB_PATH = ":memory:"
$env:TURSO_DATABASE_URL = ""
npm start
```

Mở http://localhost:3101/login và kiểm tra một bản ghi. Kết quả phải là **Không thể xác minh**. Nếu hash nội bộ khớp, điều đó vẫn chưa chứng minh dữ liệu khớp với blockchain.

## Câu hỏi phản biện

- **Tại sao cần blockchain?** Nếu nội dung và hash cùng nằm trong DB bị sửa đồng thời, so sánh nội bộ có thể vẫn khớp. Bản ghi độc lập trên hợp đồng cung cấp mốc đối chiếu, với điều kiện tin cậy mạng và địa chỉ hợp đồng.
- **Kẻ sửa log có thể chỉnh cờ mô phỏng không?** Kết quả kiểm tra được tính lại từ dữ liệu hiện tại và hash trên hợp đồng. Cờ mô phỏng chỉ phục vụ thao tác demo. Trạng thái lưu trong DB vẫn có thể bị sửa bởi người quản trị DB, nên cần quét lại khi điều tra.
- **Nếu log sai trước khi nhập?** Hệ thống không chứng minh nguồn sự kiện. Cần xác thực nguồn gửi, kiểm soát đường truyền và thời gian.
- **Có thể lấy lại log từ SHA-256 không?** Không. Cần sao lưu riêng. Nút khôi phục chỉ áp dụng cho mô phỏng sửa có bản sao.
- **Có phát hiện mọi lần xóa không?** Chỉ phát hiện ID còn trên hợp đồng đang kết nối. Nếu chưa ghi hoặc mạng bị đặt lại thì thiếu căn cứ. Hợp đồng hiện cho phép ví khác ghi ID mới, nên ID lạ cũng cần kiểm tra nguồn ghi.
- **Hardhat có phi tập trung không?** Bản trình diễn dùng một mạng thử cục bộ. Môi trường vận hành cần mạng có lưu trạng thái, kiểm soát người ghi, bảo vệ khóa, phân tách quản trị và giám sát RPC.
- **Khi có hàng triệu log thì sao?** Quét hiện tại đọc từng bản ghi và lấy toàn bộ ID trên chuỗi. Nên phân trang ID, xử lý nền theo lô và đánh giá gom hash theo cây Merkle. Chưa có số đo tải lớn để cam kết thông lượng.

## Bằng chứng kiểm thử

Chạy `npm test`. Các tình huống tích hợp nằm trong [test/Workflows.test.js](test/Workflows.test.js). Khi trình bày, phân biệt kiểm thử hợp đồng với kết quả chạy qua HTTP, SQLite và Hardhat. Có thể mở kiểm thử sửa trực tiếp trường description để minh họa phát hiện sai lệch mà không gọi chức năng giả mạo.
