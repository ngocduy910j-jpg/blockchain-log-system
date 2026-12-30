# Đối soát đơn nạp trên domain thử nghiệm

## Bảo vệ đồ án trên Render

Mở [Đối soát nạp tiền](https://blocklog-napthe.onrender.com/deposits.html). Dùng tài khoản `admin` và mật khẩu `DEMO_ADMIN_PASSWORD` trong Environment của dịch vụ. Tránh chiếu màn hình chứa mật khẩu. Bản Render dùng nhánh `render-napthe`, commit `7613755` hoặc mới hơn.

1. Mở hai tab bằng các nút **Mở ví khách** và **Mở trang cộng tác viên**. Giữ tab quản trị để xem đối soát. Mỗi phiên thao tác do quản trị viên cấp, dùng trên máy trình diễn của mình.
2. Tại ví khách, tạo đơn 500.000 đ. Quay về quản trị để chỉ ra mã đơn và mốc gốc đã xác minh trên Hardhat.
3. Ở tab khách, chuyển tiền qua cổng thử. Cổng đã nhận tiền, chưa có bút toán cộng ví. Đây là trạng thái chờ duyệt.
4. Tại tab cộng tác viên, đổi KH001 thành KH002 và bấm **Lưu chỉnh sửa**. Trước khi duyệt, xem cảnh báo đổi ví ở trang quản trị. Sau đó bấm **Duyệt cộng ví** ở tab cộng tác viên.
5. Khách vẫn nhận 0 đ. Xem **Lịch sử thao tác** ở trang quản trị. Chọn **Xem bằng chứng** cạnh dòng sửa đơn của ctv01 để kiểm tra log. Một log còn nguyên vẹn có thể ghi lại một thay đổi sai.
6. Tạo đơn thứ hai và duyệt trực tiếp để so sánh với trường hợp cộng đúng.

Chỉ cổng chuyển tiền là mô phỏng. Website thử ghi đơn, giao dịch và số dư vào SQLite trong RAM. Dữ liệu và Hardhat mất khi dịch vụ khởi động lại. Tối đa 10 đơn mỗi phiên. Nhật ký cho biết tài khoản được cấp phiên thao tác, không xác định danh tính người thật.

## Demo 2 · Phát hiện sửa log trong database

1. Đăng nhập bằng quyền quản trị. Trong **Lịch sử thao tác**, chọn **Xem bằng chứng** cạnh **ctv01 · Sửa đơn**. Nếu log đang bị giả mạo từ lần thử trước, chọn **Khôi phục log** trước khi bắt đầu.
2. Chọn **Kiểm tra toàn vẹn** để trình bày kết quả ban đầu. Khi log đã được ghi lên Blockchain, chọn **Demo 2 · Sửa database**.
3. Chọn **Điền ví dụ che giấu thao tác** hoặc sửa riêng một trường, chẳng hạn đổi người dùng từ `ctv01` sang `ctv02`. Chọn **Ghi vào database**. Chỉ dùng log thử vì thao tác này cập nhật thật một dòng trong `security_logs`. Đơn nạp và số dư giữ nguyên.
4. Máy chủ đọc lại dòng vừa ghi, tính SHA-256 và tự đối chiếu Blockchain. Khi hash khác, trang hiện **Phát hiện thay đổi**. Bảng trước và sau dùng bản sao trong database. Blockchain chỉ cung cấp hash để kiểm chứng. Khi mất kết nối, kết quả là chưa thể xác minh.
5. Chọn **Khôi phục log** để trả lại các giá trị ban đầu và tự kiểm tra lần nữa.

Demo mô phỏng người có quyền ghi database. Nhật ký quản trị ghi nhận tài khoản chạy demo. Thao tác sửa từ công cụ ngoài ứng dụng được kiểm tra khi quét định kỳ hoặc khi chọn **Kiểm tra toàn vẹn**.

## Chạy trên máy cá nhân, không cần domain

Nhấp đúp `start-napthe-local.bat` từ thư mục gốc. Khi đã cài gói, cũng có thể dùng `npm run napthe:local`. Mở [Đối soát nạp tiền](http://127.0.0.1:3120/deposits.html) và đăng nhập `admin` / `admin123`. Dùng một chế độ tại một thời điểm vì hai chế độ cùng dùng cổng 3120.

- Mốc đầu của D001 là đơn chờ thanh toán. Khách cần chuyển 1.002.000 đ, gồm phí 2.000 đ. Ví phải nhận 1.000.000 đ.
- Chọn **Cộng đúng** rồi thử **Sai ví nhận**, **Chưa cộng ví** hoặc **Chỉ cộng 100.000 đ**. Xem bảng đối chiếu và chọn **Xem log thay đổi**. Chọn lại **Cộng đúng** để trở về kết quả khớp.
- Bộ thử chạy hàm đọc PHP của file tích hợp với ba bảng SQLite mô phỏng. Không chạy toàn bộ website PHP, không đọc .env của website và không kết nối ngân hàng. Dữ liệu thử và Hardhat trong RAM mất khi đóng tiến trình. Chỉ PHP đọc dữ liệu trong phiên; không cần cài PHP hệ thống.
- Khi cài trên máy khác, chạy `npm ci` ở thư mục gốc. File BAT tự cài thêm gói PHP lần đầu nếu thiếu. Với dòng lệnh, chạy `npm ci --prefix integration/napthe/local --ignore-scripts` trước khi khởi động.

## Cài trên domain thử nghiệm

1. Chép duy nhất `blocklog-deposit.php` vào thư mục gốc của bản website thử nghiệm, cạnh `index.php`, `.env` và `vendor/`. Dùng HTTPS, PHP 7.4 trở lên có PDO MySQL và bộ Dotenv của website. Không tải lên file SQL, khóa cá nhân hoặc thư mục BlockLog Guard.
2. Chạy `npm run napthe` từ dự án BlockLog Guard, hoặc nhấp đúp `start-napthe.bat`. Nhập URL thư mục gốc, ví dụ `https://demo.example.com`, và ID số của **tài khoản test** trong bảng users của website. Chương trình tạo `.env.napthe.local` trong dự án. File này đã được Git bỏ qua.
3. **Thêm** hai dòng `BLOCKLOG_TEST_USER_ID` và `BLOCKLOG_SHARED_KEY` từ file vừa tạo vào cuối `.env` của website. Giữ nguyên các dòng cũ. Không gửi khóa qua chat. Nếu đổi domain, sửa `BLOCKLOG_SOURCE_URL` trong file cục bộ thành URL HTTPS đầy đủ của file PHP rồi khởi động lại.
4. Mở [Đối soát nạp tiền](http://127.0.0.1:3120/deposits.html), đăng nhập bằng tài khoản demo BlockLog Guard `admin` / `admin123`. Đây là phiên localhost, không đưa server demo lên Internet.

PHP dùng DB_HOST, DB_DATABASE, DB_USERNAME, DB_PASSWORD sẵn có. Có thể đặt thêm BLOCKLOG_DB_USER và BLOCKLOG_DB_PASSWORD trong .env website để dùng tài khoản riêng chỉ có SELECT trên ba bảng liên quan. Các câu đọc chạy trong giao dịch READ ONLY. Tắt hiển thị lỗi PHP trên hosting và bảo đảm không thể tải .env từ web.

## Demo không cần chuyển tiền

- Dùng tài khoản thử tạo đơn nạp trên website. Để đơn chờ duyệt, lấy **mã đơn** (order_code), nhập vào BlockLog Guard và bấm **Theo dõi đơn**. Chờ thông báo mốc đã đối chiếu Blockchain.
- Mở **Mô phỏng trên bản sao cục bộ**. Thay số tiền hoặc chọn đổi ví nhận rồi bấm **So sánh thử**. Kết quả mô phỏng không ghi vào website, không tạo hóa đơn, không duyệt tiền và không thay đổi kết quả đối soát thật.
- Dùng **Xem bằng chứng gốc** để kiểm tra SHA-256. Muốn trình diễn sai hash, dùng chức năng mô phỏng giả mạo sẵn có trên bản ghi BlockLog Guard, sau đó khôi phục và kiểm tra lại.
- Nếu website thử nghiệm có thay đổi thật, bộ đọc tự kiểm tra các đơn đã chọn mỗi 10 giây sau khi hoàn tất đợt trước. Một thay đổi hợp lệ tạo DEPOSIT_UPDATE. Sai lệch tạo DEPOSIT_MISMATCH mức CRITICAL trong Nhật ký an ninh. Cảnh báo của đơn nằm ở trang Đối soát nạp tiền. Chính log cảnh báo vẫn có thể nguyên vẹn.

## Phạm vi

- Đọc wallet_orders_naptien theo mã đơn và ID tài khoản test. Sau lần đầu, theo dõi đúng ID dòng qua vé có chữ ký để phát hiện cả việc đổi chủ hoặc mất dòng. Đối chiếu tiền gồm phí với paygates_logs qua payment_trans_id và bank_code khi có. So tiền thực nhận, ví nhận với wallet_history theo order_code, type deposit và type_money +. Trả tối đa hai dòng mỗi nhóm để nhận biết trùng. ID ví và mã giao dịch được thay bằng bí danh.
- Trạng thái completed có thể xuất hiện trước dòng lịch sử cộng ví. Nếu cảnh báo thiếu lịch sử xuất hiện, kiểm tra lại ở lần đọc sau. Lịch sử ví không tự chứng minh số dư đã được cập nhật hoặc ngân hàng đã chuyển tiền.
- Chỉ phát hiện thay đổi quan sát được từ lần lấy mốc. Một thay đổi xảy ra rồi hoàn tác giữa hai lần đọc có thể bị bỏ qua. Đơn đã bị sửa trước khi lấy mốc cần chứng cứ khác. Không xác thực ảnh bill, không kết luận ai chỉnh sửa, không tự cộng hoặc hoàn tiền.
- Tối đa 10 đơn mỗi phiên. Dừng tiến trình sẽ mất dữ liệu và Blockchain trong RAM. Sau khi test, gỡ file PHP và hai dòng cấu hình trên domain nếu không dùng nữa.
