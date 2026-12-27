# BlockLog Guard - Hệ thống bảo vệ toàn vẹn log an ninh mạng bằng Blockchain

Đồ án chuyên ngành: Ứng dụng Blockchain (Solidity Smart Contract) kết hợp hàm băm SHA-256 để lưu vết, kiểm tra tính toàn vẹn và phát hiện chỉnh sửa trái phép đối với log an ninh mạng.

- Demo online: https://levungocduy.io.vn
- Mã nguồn: https://github.com/ngocduy910j-jpg/blockchain-log-system

## Đối soát website nạp thẻ

Trên Render, mở [Đối soát nạp tiền](https://levungocduy.io.vn/deposits.html) bằng tài khoản quản trị của dịch vụ. Bấm **Mở ví khách** và **Mở trang cộng tác viên** để tạo hai phiên thao tác. [Kịch bản trình diễn](integration/napthe/README.md) hướng dẫn tạo đơn, thay đổi ví nhận và đối chiếu bằng chứng. Chỉ dùng tiền thử. Mỗi dịch vụ có dữ liệu và phiên đăng nhập riêng.

Chưa có hosting, mở `start-napthe-local.bat` rồi vào [đơn thử D001](http://127.0.0.1:3120/deposits.html). Khi có domain thử nghiệm, dùng `npm run napthe` hoặc `start-napthe.bat`. Xem [hướng dẫn cài một file PHP và chạy thử](integration/napthe/README.md). Chế độ này chạy riêng trên máy cá nhân, dùng Hardhat và SQLite trong RAM.

## Demo Windows Event Log trên máy thật

Sau khi cài gói bằng `npm ci`, nhấp đúp `start-windows.bat` hoặc chạy `npm run windows`. Mở [Windows Event Log](http://127.0.0.1:3110/windows.html) và đăng nhập tài khoản demo `admin` / `admin123`. Nếu cổng đang bận, đặt `$env:DEMO_PORT = '3111'` trong PowerShell trước khi chạy lệnh và mở cổng tương ứng.

- Chế độ này chỉ chạy tại máy Windows cục bộ. Không tạo log mẫu. SQLite và Hardhat nằm trong RAM, dừng chương trình sẽ kết thúc phiên. Lần chạy mới đọc lại lịch sử Windows còn trên máy và tạo bằng chứng mới.
- Mỗi kênh đọc tối đa 10 sự kiện gần nhất lúc khởi động. Sau đó đọc các bản ghi mới sau Record ID đã xử lý, tối đa 50 sự kiện mỗi kênh mỗi đợt, nghỉ 10 giây giữa các đợt. Bảng nguồn tự cập nhật. Dashboard còn có log phát sinh từ chính ứng dụng.
- **System** đọc thông báo Winlogon 7001 và 7002. **Security** đọc sự kiện 4624 và 4625 khi tài khoản có quyền đọc và Windows đã ghi nhận sự kiện. Khi thiếu quyền, vẫn có thể demo với System. Bộ thu thập không đổi chính sách audit hoặc quyền hệ thống.
- Mở `eventvwr.msc` → Windows Logs → System, lọc nguồn Winlogon và ID 7001, 7002. Đối chiếu thời gian, Event ID và EventRecordID trong Details → XML với trang Windows Event Log. Với Security, lọc 4624 và 4625.
- Chọn bản ghi → Kiểm tra toàn vẹn → Mô phỏng giả mạo → Kiểm tra lại → Khôi phục → Kiểm tra lại. Thao tác chỉ sửa bản sao trong database. Trạng thái đăng nhập thất bại và trạng thái bản ghi bị sửa là hai thông tin độc lập.
- Chỉ thu metadata gồm kênh, nhà cung cấp, Event ID, Record ID, thời gian UTC và loại đăng nhập nếu có. Không lấy tên tài khoản Windows, địa chỉ IP, SID hay toàn bộ XML. Hash bao phủ bản ghi đã chuẩn hóa. Bằng chứng không chứng minh toàn bộ nội dung EVTX hoặc các sự kiện trước khi thu thập.
- Để xem trạng thái và bản ghi qua API, dùng `GET /api/windows-events?page=1&event=7001` với phiên đã xác thực. Bộ thu thập và API này chỉ được bật khi chạy chế độ Windows. Không dùng tài khoản demo để công khai dữ liệu lên Internet.

## Chạy nhanh để bảo vệ

Sau khi cài bằng `npm ci`, chạy `npm test` và `npm run demo`. Mở http://localhost:3100/login. Chế độ này tự triển khai hợp đồng, tạo SQLite trong RAM và giới hạn máy chủ ở localhost. Dữ liệu thử mất khi dừng. Xem [kịch bản 7 phút](BAO-VE.md) và [CSV mẫu](examples/demo.csv).

## 1. Giới thiệu đề tài

Trong quá trình vận hành hệ thống, file log là nguồn dữ liệu quan trọng để theo dõi truy cập và điều tra sự cố. Tuy nhiên, nếu log chỉ lưu ở cơ sở dữ liệu thông thường thì khi máy chủ hoặc DB bị xâm nhập, kẻ tấn công có thể sửa hoặc xóa log để che giấu dấu vết.

Hệ thống giải quyết bài toán này theo hướng:
1. Khi tiếp nhận log mới, backend tính mã băm SHA-256 của nội dung log.
2. Thông tin chi tiết log được lưu vào SQLite/Turso để tìm kiếm, lọc và thống kê.
3. Mã băm SHA-256 được ghi lên Smart Contract (`LogIntegrity.sol`) trên mạng Blockchain để lưu bất biến.
4. Khi kiểm tra toàn vẹn (Verify), hệ thống tính lại SHA-256 từ dữ liệu hiện tại trong DB rồi đối chiếu với hash gốc trên Blockchain để phát hiện log có bị thay đổi hay không.

### Công dụng của hệ thống
- **Bảo toàn bằng chứng an ninh mạng:** Mã băm log được lưu trên Blockchain không thể bị sửa hoặc xóa âm thầm, giúp đảm bảo độ tin cậy khi điều tra sự cố (forensics) và kiểm toán bảo mật.
- **Phát hiện sai lệch khi kiểm tra:** Chỉ cần 1 ký tự trong bản ghi log bị thay đổi trong cơ sở dữ liệu, quá trình đối chiếu hash sẽ cảnh báo sai lệch ngay lập tức và hiển thị rõ hai chuỗi hash để đối chứng.
- **Giám sát và kiểm soát truy cập tập trung:** Hỗ trợ theo dõi biến động log theo mức độ nguy hiểm, phân quyền rõ ràng giữa người vận hành (`ANALYST`), kiểm toán viên (`AUDITOR`) và quản trị viên (`ADMIN`), kèm lịch sử Audit Trail cho mọi thao tác.

## 2. Công nghệ sử dụng

- **Frontend:** HTML, CSS, JavaScript, Chart.js
- **Backend:** Node.js, Express.js, JWT (HMAC-SHA256) và `crypto.scrypt`
- **Cơ sở dữ liệu:** SQLite (`better-sqlite3` cho môi trường local, `@libsql/client` / Turso khi chạy online)
- **Blockchain:** Solidity `^0.8.19`, Hardhat, Ethers.js v6
- **Kiểm thử:** Hardhat Toolbox (Mocha, Chai)

## 3. Các chức năng chính

- **Đăng nhập, đăng ký và phân quyền (RBAC):** Chia 3 nhóm quyền (`ADMIN`, `ANALYST`, `AUDITOR`). Người dùng có thể tự đăng ký tài khoản mới (`ANALYST` hoặc `AUDITOR`) tại trang `/login`.
- **Dashboard thống kê:** Tổng hợp số lượng log theo mức độ (`CRITICAL`, `ERROR`, `WARNING`, `INFO`), số log đã ghi On-Chain, số log bị giả mạo và biểu đồ 7 ngày gần nhất.
- **Quản lý và tìm kiếm log:** Xem danh sách phân trang, tìm theo IP/mô tả/loại sự kiện/username, lọc theo cấp độ hoặc trạng thái toàn vẹn, thêm log mới, tự động ghi nhận các sự kiện an ninh thực tế từ chính website (đăng nhập thành công/thất bại, truy cập trái phép 403) và đồng bộ On-Chain.
- **Kiểm tra toàn vẹn (Verify):** Verify từng log hoặc verify hàng loạt, hiển thị đối chiếu trực tiếp hash hiện tại trong DB và hash gốc trên Blockchain, lưu lịch sử kiểm tra.
- **Mô phỏng tấn công và khôi phục (Demo):** Admin có thể sửa thử rồi khôi phục từ bản sao mô phỏng. Xóa thật chỉ áp dụng cho sự kiện DEMO_DELETE có trên chuỗi, không khôi phục bằng giao diện.
- **Audit Trail và quản lý tài khoản:** Ghi lại lịch sử thao tác hệ thống (`USER_LOGIN`, `USER_REGISTERED`, `LOG_CREATED`, `LOG_VERIFIED`, `LOG_TAMPERED`, `LOG_RESTORED`,...) và cho phép Admin tạo/khóa tài khoản.

## 4. Phân quyền và tài khoản thử nghiệm

| Vai trò | Username | Mật khẩu | Quyền hạn chính |
|---|---|---|---|
| Admin (`ADMIN`) | `admin` | `admin123` | Toàn quyền quản trị, thêm/seed log, đồng bộ On-Chain, mô phỏng giả mạo/khôi phục, quản lý tài khoản |
| SOC Analyst (`ANALYST`) | `analyst` | `analyst123` | Xem Dashboard, xem/tìm kiếm log, thêm log mới lên Blockchain, Verify, xem Audit Trail |
| Auditor (`AUDITOR`) | `auditor` | `auditor123` | Chỉ xem dữ liệu, xem Audit Trail và thực hiện Verify toàn vẹn |

Khi khởi tạo lần đầu trên DB trống, hệ thống tự tạo sẵn 3 tài khoản trên cùng 10 bản ghi log mẫu (9 bản ghi nguyên vẹn và 1 bản ghi mô phỏng bị chỉnh sửa) để tiện kiểm tra ngay.

### Cách sử dụng nhanh trên giao diện Web
1. **Đăng nhập hoặc đăng ký:** Mở `/login` (hoặc https://levungocduy.io.vn), đăng nhập bằng một trong các tài khoản trên hoặc chuyển sang tab **Đăng Ký** để tạo tài khoản mới (`ANALYST` / `AUDITOR`).
2. **Xem tổng quan:** Tại **Dashboard**, theo dõi tổng số log, tỷ lệ theo mức độ (`CRITICAL`, `ERROR`, `WARNING`, `INFO`), số log đã ghi On-Chain và trạng thái kết nối Blockchain.
3. **Thêm log và ghi Blockchain:** Vào **Danh Sách Log** → bấm **Thêm Log** (tài khoản `admin` hoặc `analyst`), điền thông tin sự kiện để hệ thống tự tính SHA-256 và ghi lên Smart Contract.
4. **Kiểm tra toàn vẹn (Verify):** Trong **Danh Sách Log** hoặc trang **Chi tiết log**, bấm **Kiểm tra** (hoặc **Kiểm tra tất cả**) để đối chiếu hash hiện tại trong DB với hash gốc trên Blockchain.
5. **Thử nghiệm phát hiện giả mạo (tài khoản `admin`):** Chọn một log nguyên vẹn → bấm **Giả mạo** để mô phỏng kẻ tấn công sửa nội dung log trong DB → bấm **Kiểm tra** để xem hệ thống cảnh báo sai lệch hash → bấm **Khôi phục** để đưa log về nguyên trạng.
6. **Kiểm tra nhật ký hệ thống:** Vào **Audit & Tài Khoản** (`/audit`) để xem toàn bộ lịch sử thao tác (Audit Trail), lịch sử verify và quản lý tài khoản người dùng.

## 5. Cấu trúc thư mục

```text
blockchain-log-system/
├── contracts/
│   └── LogIntegrity.sol       # Smart Contract lưu và đối chiếu hash log
├── database/
│   ├── schema.sql             # Script SQL tạo bảng và index
│   └── seed.sql               # Script SQL dữ liệu mẫu tham khảo
├── scripts/
│   ├── deploy.js              # Deploy Smart Contract lên mạng Blockchain
│   ├── init-db.js             # Khởi tạo schema và tài khoản mặc định
│   ├── seed.js                # Khởi tạo dữ liệu mẫu và ghi hash on-chain
│   └── start-render.js        # Script chạy gộp Hardhat node + deploy + server
├── test/
│   └── LogIntegrity.test.js   # Unit test cho Smart Contract
├── backend/
│   ├── auth.js                # Xử lý JWT, hash mật khẩu và middleware phân quyền
│   ├── blockchain.js          # Kết nối Smart Contract qua Ethers.js
│   ├── database.js            # Kết nối SQLite local / Turso Cloud
│   ├── seedService.js         # Tạo dữ liệu mẫu và đồng bộ log off-chain
│   ├── utils.js               # Tính SHA-256 và sinh dữ liệu mẫu
│   ├── server.js              # Express REST API và serve giao diện
│   └── config/
│       └── deployment.json    # Địa chỉ contract và ABI sau khi deploy
├── frontend/
│   ├── login.html             # Trang đăng nhập và đăng ký
│   ├── index.html             # Trang Dashboard
│   ├── logs.html              # Trang danh sách, verify và mô phỏng giả mạo
│   ├── detail.html            # Trang chi tiết log và so sánh hash
│   ├── audit.html             # Trang Audit Trail và quản lý tài khoản
│   ├── css/style.css
│   └── js/shared.js
├── .env.example
├── hardhat.config.js
├── render.yaml
└── package.json
```

## 6. Hướng dẫn cài đặt và chạy chương trình

Yêu cầu: Node.js `>= 18` (khuyến nghị `20.x`) và npm.

### Bước 1: Clone source và cài thư viện

```bash
git clone https://github.com/ngocduy910j-jpg/blockchain-log-system.git
cd blockchain-log-system
npm install
```

### Bước 2: Cấu hình biến môi trường (nếu cần)

```bash
cp .env.example .env
```

Mặc định không cần sửa `.env` nếu chạy local. Khi triển khai online trên Render hoặc VPS, cấu hình thêm `JWT_SECRET`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` (nếu dùng Turso Cloud SQLite).

### Bước 3: Chạy Blockchain node và deploy Smart Contract

Terminal 1:
```bash
npm run node
```

Terminal 2:
```bash
npm run compile
npm run deploy
```

### Bước 4: Khởi tạo cơ sở dữ liệu và chạy server

```bash
npm run db:init
npm run db:seed
npm start
```

Mở trình duyệt tại `http://localhost:3000/login`.

Nếu chạy trên môi trường 1 tiến trình (như Render), dùng lệnh build `npm install && npm run compile` và lệnh chạy `npm run start:render`.

### Chạy kiểm thử Smart Contract và tích hợp

```bash
npm test
```

## 7. Danh sách API chính

- `GET /api/health` - Kiểm tra trạng thái server
- `GET /api/blockchain/status` - Trạng thái kết nối Blockchain
- `POST /api/auth/register` - Đăng ký tài khoản mới (`ANALYST` / `AUDITOR`)
- `POST /api/auth/login` - Đăng nhập lấy JWT token
- `GET /api/auth/me` - Thông tin user hiện tại
- `GET /api/users`, `POST /api/users`, `PATCH /api/users/:id/toggle` - Quản lý tài khoản (`ADMIN`)
- `GET /api/logs`, `GET /api/logs/stats`, `GET /api/logs/:id` - Truy vấn và thống kê log
- `POST /api/logs` - Tạo log mới và ghi hash lên Blockchain (`ADMIN`, `ANALYST`)
- `POST /api/logs/:id/verify` - Verify toàn vẹn log
- `POST /api/logs/:id/tamper`, `POST /api/logs/:id/restore`, `DELETE /api/logs/:id/simulate-delete` - Mô phỏng tấn công/khôi phục (`ADMIN`)
- `POST /api/logs/seed`, `POST /api/logs/sync-blockchain` - Tạo log mẫu và đồng bộ On-Chain (`ADMIN`)
- `GET /api/verify/recent`, `GET /api/audit` - Lịch sử verify và Audit Trail

- `POST /api/logs/import` nhận JSON gồm name và content, dành cho ADMIN và ANALYST.
- `POST /api/scan` khởi động quét toàn bộ hoặc trả về lượt đang chạy. `GET /api/scan` hiển thị tiến độ, kết quả và chu kỳ.
- `GET /api/report` cung cấp dữ liệu in. `GET /api/report?format=xlsx` tải Excel.

## 8. Nhập dữ liệu và kiểm toán

Trong **Danh sách log**, mở **Nhập tệp log** rồi chọn tệp. Chỉ nhập dữ liệu được phép lưu. Mỗi lần chọn tệp sẽ ghi bản ghi mới, tối đa 500 bản ghi UTF-8, 1 MiB mỗi tệp. Tệp được kiểm tra trước khi ghi. Lỗi ghi từng dòng được liệt kê riêng. Mỗi log cần một giao dịch nên tệp lớn có thể mất nhiều thời gian và phát sinh chi phí trên mạng ngoài.

- CSV có tiêu đề, JSON một đối tượng hoặc mảng, JSONL một đối tượng mỗi dòng. Cần description hoặc message. Hỗ trợ timestamp theo ISO 8601, level (INFO, WARNING, ERROR, CRITICAL), event_type, source_ip, destination_ip, source_port, destination_port, protocol, username, action, status. Có ánh xạ cơ bản các cột Message, TimeCreated, Id, LevelDisplayName của Windows.
- TXT và LOG đọc mỗi dòng thành một sự kiện. Nhận diện mẫu access log HTTP thông dụng và đăng nhập SSH. Dòng khác giữ nguyên nội dung. Khi thiếu thời điểm được nhận dạng, hệ thống dùng thời gian nhập. Hash bảo vệ từng bản ghi đã chuẩn hóa, không phải toàn bộ byte của tệp.
- Nút **Kiểm tra tất cả** và báo cáo áp dụng trên toàn hệ thống, độc lập với tìm kiếm. Excel gồm tổng quan, ID thiếu và dữ liệu chi tiết. Dùng **In / PDF** rồi chọn lưu PDF trong trình duyệt.

## 9. Vận hành và giới hạn

- Khi khởi động, ứng dụng bổ sung cột cho SQLite hoặc Turso hiện có. Kết quả cũ được đánh dấu legacy do trước đây có thể chỉ đối chiếu DB. Nên sao lưu DB trước khi nâng cấp. Kiểm tra mới dùng integrity với bốn giá trị pending, verified, tampered và unavailable. Lịch sử tương thích dùng is_intact = -1 khi chưa thể xác minh. Cờ is_tampered chỉ phục vụ mô phỏng.
- Đặt VERIFY_INTERVAL_MINUTES trong .env, mặc định 60 phút, số nguyên từ 1 đến 35791, đặt 0 để tắt lịch. Có một lượt kiểm tra sau lần kết nối và đồng bộ khởi động. Chế độ demo dùng một phút. Lịch chỉ chạy khi tiến trình hoạt động. Khóa tránh quét trùng nằm trong từng tiến trình, nên chạy một instance. Lịch sử và audit tăng theo từng lượt.
- Nếu RPC lỗi, kết quả là không thể xác minh và danh sách thiếu ID có thể chưa xác định. Một mã giao dịch cũ trong DB không đảm bảo hợp đồng hiện tại còn ID. Lượt quét cảnh báo riêng trường hợp này. Hệ thống không tự ghi lại các log đã có mã giao dịch sau khi đổi mạng.
- Hardhat của start:render mặc định đặt lại khi tiến trình khởi động lại. Để dùng hợp đồng tồn tại lâu dài, cấu hình biến môi trường của dịch vụ gồm CONTRACT_ADDRESS của hợp đồng LogIntegrity đã triển khai, BLOCKCHAIN_RPC và PRIVATE_KEY riêng của ví thử. Khi có CONTRACT_ADDRESS, start:render bỏ qua bước tạo mạng và hợp đồng mới. Cần giữ đúng ABI trong backend/config/deployment.json. Không dùng khóa mẫu trên mạng ngoài.
- Đây là ứng dụng đồ án với tài khoản mặc định và chức năng mô phỏng. Chỉ dùng dữ liệu thử trong bản demo. Trước khi công khai dữ liệu thực cần thay tài khoản mặc định, giới hạn đăng ký và quyền nhập, giới hạn phí, bảo vệ khóa và kiểm soát ví ghi hợp đồng.
